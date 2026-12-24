# ADR-004: Gemini for receipt scanning, called from the backend

**Status:** Accepted, moved from the browser to the backend 2026-12-24  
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

Use **Gemini** as the model, called **from the backend**. The app sends the
photo or PDF to `POST /lists/{list_id}/receipt-scans`. The backend reads it,
matches the lines and answers with the result. `RECEIPT_MODEL` names the model;
empty turns scanning off. The canonical deployment uses `gemini-helium` on
Vertex AI, which answers only in the `global` region. A receipt may be processed
outside the EU, and the consent text says so.

*(Amended 2026-12-24: until then the browser called Gemini through the Firebase
AI SDK, with App Check as the gate. That was chosen to allow on-device
inference, which works poorly, and to keep large images off the backend. The
image is reduced before it is sent, so the second reason was weak. A backend
call puts every AI call in one place and lets a self-hosted deployment bring its
own model later. Replaying 20 stored receipts gave the same lines, amounts,
totals and stores as the browser had read. One date differed by a year, which
the server corrects after the read. The median read took 11.5 s and the slowest
22.4 s.)*

**Scanning needs the user's consent.** `users.receipt_consent` is NULL when the
user was never asked, else `granted` or `declined`. `receipt_consent_at`
records when the current answer was given: a consent record needs a date to
be accountable. Declining after granting does not delete earlier scans.
Consent gates future processing, not history.

`receipt_scans.inference_source` is audit only. The backend writes `in_cloud`.
Older rows may say `on_device`, or NULL when the SDK did not say.

## Rationale

**The photo travels in the request.** Reading it from the bucket was the
alternative. It would need an upload before the read, and it would not work with
storage disabled. The same request also stores the file once it is read
([ADR-015](015-gcs-receipt-storage-signed-urls.md)).

**One module knows the provider.** `services/ai.py` is the only one that imports
`google-genai`. It takes a prompt, a standard JSON Schema and an optional file,
and raises its own errors. The receipt parser and the product classifier
(ADR-025) both use it. There is no provider switch until a second model has a
caller.

**Custom OCR was ruled out early.** Receipt layouts vary enormously across
stores. A model-based approach handles variation (handwriting, logos, foreign
characters) without a brittle parsing layer.

## Consequences

- **A photo goes to the model at most 1600 px wide** (`lib/receiptImage.ts`).
  The read does not need that width: stored receipts read at 400 to 1200 px wide
  gave the same amounts, totals and dates as the originals. 1600 px was chosen
  for the kept photo, since the copy that is read is the copy that is stored.
  Full-resolution, blurred and dark phone photos were not measured. *(Amended
  2026-12-24: the limit was 1000 px, for a copy that was read and discarded.)*
  The limit is on the width, not the long side: a receipt is
  portrait, and each printed character needs pixels across. The app sends the
  original when the photo is already narrow enough, when the browser cannot
  decode or encode it, when the decode takes more than 10 s, or when the JPEG
  comes out larger. A PDF goes as it is.
- **A failed read is retried only on a typed signal**, twice, with backoff. It
  never matches on an error message: the wording is not a contract, the same rule
  ADR-010 follows for pruning tokens.
  - Retried: HTTP 429 and 5xx, a lost connection, and an answer that is cut off,
    is not JSON or does not fit the schema.
  - Not retried: a refusal, a rejected request, and a timeout (60 s), which would
    otherwise keep the user waiting for minutes.
- **A failed read answers 502 `receipt_unreadable`** and stores nothing. The app
  tells it apart from any other failure, keeps the photo in memory and offers to
  send it again.
- **The database connection is released while the model reads.** A read holds a
  request for 10 to 20 s, and a held connection would run the pool dry.
- **The printed time degrades, the printed date does not** (`receipt_instant`). A
  malformed time becomes midnight, the same as no time: it only loses the order
  within one day. A malformed date becomes null, because a garbled date could
  point anywhere. A negative total becomes null too.
