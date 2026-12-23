# ADR-004: Gemini via Firebase AI SDK for receipt scanning

**Status:** Accepted, backend use amended 2026-12-20, backend receipt parsing amended 2026-12-23  
**Date:** 2024

## Context

Receipt scanning requires a multimodal model that can read a photo of a receipt and extract structured data (store name, date, line items with prices). We needed to choose both the model provider and how to call it.

| Approach | Notes |
|---|---|
| **OpenAI GPT-4o via backend** | Backend proxies the API call; API key stays server-side |
| **Gemini API direct (backend)** | Same pattern; Gemini instead of OpenAI |
| **Gemini via Firebase AI SDK (client-side)** | Client calls Gemini directly; Firebase App Check gates access |
| **Custom OCR pipeline** | Tesseract or similar; structured parsing on top |

## Decision

Use **Gemini** as the model, called **client-side via the Firebase AI SDK** (`firebase/ai`). Firebase App Check (reCAPTCHA v3 in production) authorizes the request without exposing an API key in the bundle. The backend is not in the critical path for the AI call — it only receives the parsed result for fuzzy matching and price application.

*(Amended 2026-12-20: Gemini is also called from the backend, to classify
products by category. That call has no image and keeps its key
server-side, so the reasons this record gives for calling it from the
browser do not apply to it. See ADR-025.)*

*(Amended 2026-12-23: the backend can also read the receipt, with
`POST /lists/{list_id}/receipt-scans`. The browser call was chosen to allow
on-device inference, which works poorly. The app still reads in the browser
until it moves to this endpoint.*

- *The client sends the reduced photo in the request. Reading the stored
  original from the bucket was the alternative. It would make the user wait
  for an upload of up to 10 MB that today runs in the background, and it would
  not work with storage disabled.*
- *`services/ai.py` is the only module that knows the provider. It takes a
  prompt, a standard JSON Schema and an optional file, and raises its own
  errors. There is no provider switch until a second model has a caller.*
- *`RECEIPT_MODEL` names the model; empty turns the endpoint off. The canonical
  deployment uses `gemini-helium` on Vertex AI.*
- *The retry rule below stays: two retries, on 429, 5xx, a lost connection or a
  malformed answer. A timeout (60 s), a refusal or a rejected request is final.*
- *The database connection is released before the model is called.*
- *`POST /lists/{list_id}/receipt`, which takes a receipt already read, stays
  for open copies of older app versions.)*

**Scanning needs the user's consent.** `users.receipt_consent` is NULL when the
user was never asked, else `granted` or `declined`. `receipt_consent_at`
records when the current answer was given: a consent record needs a date to
be accountable. Declining after granting does not delete earlier scans.
Consent gates future processing, not history.

`receipt_scans.inference_source` keeps what the SDK reported: `on_device` or
`in_cloud`, NULL when it did not say. It is audit only, so the API takes any
string: a value a later SDK adds is recorded, not refused with a 422.

## Rationale

**No backend proxy needed.** Routing the image through the backend would add latency, bandwidth cost (receipt images are large), and a surface area for rate-limit errors. The Firebase AI SDK lets the client call Gemini directly with App Check as the auth gate.

**API key never in the client bundle.** A naive direct Gemini API call would require embedding a key in the frontend. The Firebase AI SDK resolves credentials server-side via App Check tokens — the client never sees the raw API key.

**Gemini over OpenAI for this stack.** Firebase Auth is already a Firebase dependency; adding Firebase AI SDK keeps the Google/Firebase surface cohesive. Gemini's multimodal performance on receipt photos is comparable to GPT-4o for this use case.

**Custom OCR was ruled out early.** Receipt layouts vary enormously across stores. A model-based approach handles variation (handwriting, logos, foreign characters) without a brittle parsing layer.

## Consequences

- **Accepted:** `VITE_RECAPTCHA_SITE_KEY` must be configured in production for App Check; without it, receipt scanning is disabled.
- **Accepted:** Client-side AI call means scan failures surface as client errors, not backend errors — error handling lives in `receiptAi.ts`.
- **Accepted:** The Firebase project enforces App Check, so local dev scans only with a registered debug token. Set `VITE_APPCHECK_DEBUG_TOKEN` in `frontend/.env` and register the same value in Firebase Console → App Check → Apps → Manage debug tokens. Dev also needs `VITE_RECAPTCHA_SITE_KEY`: debug mode still starts the reCAPTCHA provider. Without both, App Check stays off in dev and Gemini answers 401. The token is read only in dev builds. With it, dev loads the reCAPTCHA script again, so its Private Access Token console errors may come back; they are harmless. The SDK prints the token to the console on every load, and the token passes App Check for the whole project: keep it out of screenshots and logs, and revoke it in the console if it leaks.
- **Gained:** Backend stays out of the image transfer path; no bandwidth or latency overhead for large receipt photos.
- **Gained:** No API key rotation risk on the frontend — App Check tokens are short-lived and issued by Firebase.
- **A photo goes to the model at most 1000 px wide** (`MAX_RECEIPT_WIDTH`). That width was measured to still parse correctly, and it cuts a 0.5 MB photo to about 300 KB. The limit is on the width, not the long side: a receipt is portrait, and each printed character needs pixels across. Scaling the long side would make a longer receipt narrower and harder to read. The resize falls back to the original file when the photo is already narrow enough, when the browser cannot decode or encode it, when the decode takes more than 10 s, or when the JPEG comes out larger than the original.
- **A failed parse is retried only on a typed signal**, twice, with backoff (`isRetryable`). It never matches on an error message: the wording is not a contract, the same rule ADR-010 follows for pruning tokens. A config error is thrown before the retry loop.
  - Retried: HTTP 429 and 5xx, a malformed-response finish reason, text that is not JSON (a response cut off at the token limit), and `AIErrorCode.ERROR`, the SDK's catch-all for a call that failed before any response (a dropped connection, Safari's «Load failed», or a token refresh that rejected).
  - Not retried: a SAFETY, PROHIBITED_CONTENT or RECITATION finish, which is a verdict on the input; and anything unrecognised, above all the SDK's 180 s fetch timeout, a plain `DOMException` that would otherwise keep the user waiting nine minutes.
  - **Watch:** `AIErrorCode.ERROR` is broad; narrow it if a deterministic failure starts costing three attempts.
- **Every generation logs its inference source** (`console.info`), before the JSON parse. `PREFER_IN_CLOUD` falls back to the on-device model silently, so the log is the only way to tell which model misread a field, and a garbled response is the one most worth attributing.
- **The printed time degrades, the printed date does not** (`toReceiptInstant`). A malformed time becomes midnight, the same as no time: it only loses the order within one day. A malformed date, or one the `Date` constructor rolls over («2026-01-32»), becomes null, because a garbled date could point anywhere.
- **Watch:** If the Firebase AI SDK drops Gemini support or pricing changes significantly, the fallback is a backend proxy to Gemini or OpenAI — `receiptAi.ts` is the only file that would need to change.
