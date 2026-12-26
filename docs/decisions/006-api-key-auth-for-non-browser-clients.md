# ADR-006: Static per-user API keys for non-browser clients

**Status:** Retired 2026-12-26  
**Date:** 2026-07-16

## Retired (2026-12-26)

The Siri shortcut and its API keys are gone: the `X-Api-Key` path, the
`/account/api-key` and `/shortcuts` routes, the signed `cqs.shortcut`, its build
script and the `api_keys` table. Firebase sign-in is the only way in.

- **Setup was too hard.** Download, install, grant access and paste a key. Most
  of that is Apple's model, so we could not remove it.
- **Nobody used it.** Production held two keys, and neither had been used since
  2026-07-17.
- **The key was a cost with no return.** It opened almost the whole account and
  never expired.

A native iOS app is the way back to Siri. It signs in with Firebase and reads
real list ids, so it needs neither a static key nor the `"default"` alias of
[ADR-007](007-per-user-default-list.md).

The rest of this record is the design as it was, kept for its reasons.

## Context

Siri Shortcuts (JAV-7) need to call the CarroQueSí API from a context where the existing Firebase Google Sign-In flow doesn't fit: a Shortcut action can't run an OAuth/interactive sign-in, but it can send a static credential in a header. An MCP server was planned as a second client; it was dropped in 2026-07 for failing the «regular users» bar, so Siri is the only one. [ADR-002](002-firebase-auth-only-postgres-for-data.md) established Firebase as the sole auth mechanism for the browser frontend; this decision is about the *second*, non-interactive path layered alongside it — not a replacement.

| Approach | Notes |
|---|---|
| **Static per-user API key (`X-Api-Key` header)** | One long-lived token per user, checked by a new dependency alongside the existing Firebase check |
| **OAuth 2.0 Authorization Server** | Standards-based, enables one-click connection from MCP client marketplaces without manual key distribution |
| **Firebase custom tokens minted server-side** | Reuse Firebase's token verification path entirely; short-lived, requires a minting endpoint and client-side refresh logic |

## Decision

Add an `ApiKey` table (one static key per user) and extend `get_current_user` (`backend/app/dependencies.py`) to accept `X-Api-Key` as a fallback authentication path, tried after the existing dev-bypass and Firebase-bearer checks. Requests authenticated this way always resolve `is_admin=False`, regardless of the underlying user's Firebase custom claims. A request that sends a bearer token never falls back to the key: if the token fails, the request fails, even with a valid `X-Api-Key`.

The key is stored as a single irreversible form:
- **`key_hash`** (SHA-256, indexed, unique) — used to look up the owning user from an incoming header value in O(1)

*(Amended 2026-07-17 — see below. The original design also stored a reversible `key_ciphertext`; that column never shipped and was dropped before merge once the reason for it stopped applying.)*

## Rationale

**OAuth is premature.** It pays off with marketplace one-click install, which only an MCP client would have used. Building an Authorization Server for one Siri Shortcut is speculative infrastructure; a static key ships it with a fraction of the surface area.

**Firebase custom tokens don't fit static, long-lived clients.** They're short-lived by design and expect a client SDK to handle refresh — reasonable for a browser session, awkward for a Shortcut action that just wants to send the same header on every request indefinitely.

**One-way hashing turned out to be enough — the case for reversibility didn't survive the shortcut redesign.** The original rationale for `key_ciphertext` was letting a `.shortcut` redownload silently re-embed the existing key without forcing rotation. That premise depended on the backend generating a unique `.shortcut` file per user at request time. iOS/macOS refuse to import unsigned `.shortcut` files outright — reproduced 2026-07-17 by opening the unsigned plist: *"Importing unsigned shortcut files is not supported. Please use another sharing option"* (see the design spec's 2026-07-17 addendum for the full evidence trail) — which forced a redesign to a single static, **signed** shortcut. There is no more per-user file, so there is nothing to re-embed a key into. The key now lives only as something the user pastes once into the Shortcut's `Text` action. With that use case gone, pure one-way hashing (the stronger default for API credentials — see GitHub PATs, never re-displayed) has no remaining downside here: "lost key → rotate and re-paste" is standard, acceptable UX, and it removes an entire at-rest exposure surface (`key_ciphertext` + `Fernet` + `api_key_encryption_secret`) that no longer bought anything. A freshly generated or rotated key is returned as plaintext exactly once, directly in the issuance/regenerate response body (never persisted in reversible form), for the user to copy into the Shortcut.

**Reuses the existing REST surface instead of bespoke endpoints.** Because the fallback lives in `get_current_user` itself, every existing `CurrentUser`-scoped endpoint (`items.py`, `lists.py`, `suggestions.py`) becomes API-key-authenticatable with zero router changes. The Siri Shortcut calls the same endpoints the frontend already uses.

## Consequences

- **Accepted:** A lost or reinstalled Shortcut requires the user to hit "Regenerar clave" and re-paste the new key manually — there is no silent re-embed path anymore. Acceptable: this is a one-Text-action edit, not a re-onboarding.
- **Accepted:** One key per user, with no scope and no expiry. The key authenticates the user's whole surface, not only the add-item call Siri makes: list delete, member removal, invites, price changes. The one bound is that it never carries `is_admin`. This is accepted on its own merits, not pending a later OAuth layer: the only client is one Shortcut per user, and a leaked key is rotated with «Regenerar clave». Add expiry or a read-only key when a second client or a real need for scoping appears.
- **Accepted:** Every request with a key writes `api_keys.last_used_at` and commits. At one Siri call per spoken item that cost is negligible. Nothing in the app reads the column. It is kept for an operator: after a suspected leak, it shows in the database whether the key is still in use.
- **Accepted:** API-key auth can never carry `is_admin=True`, even for admin users — a deliberate ceiling, not a gap to fix later.
- **The app imports the shortcut by navigating to the hosted file** (`openShortcutImport`). The browser downloads it and the OS opens it in Shortcuts. Two other ways were tried and failed: a fetch into a blob with `<a download>`, which iOS Safari never hands to Shortcuts; and `shortcuts://import-shortcut?url=…`, which refuses any URL that is not https and reachable by Apple, so it cannot point at our backend.
- **Accepted:** Signing needs macOS and a signed-in iCloud account, so it cannot run in CI. `backend/scripts/build_shortcut.py` writes the unsigned plist, a maintainer signs it with `shortcuts sign --mode anyone`, and the signed `backend/app/static/cqs.shortcut` is committed so the Cloud Run image can serve it. The magic variables (the pasted key in the `X-Api-Key` header, the spoken text in the JSON body) bind the same way in both places: an object-replacement character (U+FFFC) with an `ActionOutput` attachment.
- **Gained:** The shortcut takes its name, and so its Siri phrase, from the download filename. «Carro Que Sí» (spaced, accented) is far easier for Siri to recognise than «CarroQueSi». It goes in the RFC 6266 `filename*`, with an ASCII `filename` for clients that do not read the extended form.
