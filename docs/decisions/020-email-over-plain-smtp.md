# ADR-020: Email goes out over plain SMTP

**Status:** Accepted  
**Date:** 2026-11-30

## Context

The monthly report ([ADR-018](018-scheduled-jobs-via-a-token-guarded-endpoint.md))
is the app's first email. The canonical deployment relays through Resend, but
the app must stay host-agnostic, like it is with Postgres. Staging runs on a
copy of real users' data, so a staging email can reach a real person.

## Decision

**Plain SMTP, any provider.** `app/services/mailer.py` speaks SMTP and nothing
else: Resend, SES or a local Mailpit all work. An empty `SMTP_HOST` or
`EMAIL_FROM` turns email off. Port 465 is TLS from the start; any other port
upgrades with STARTTLS when the server offers it.

**One redirect, in one place.** `EMAIL_REDIRECT_TO` sends every message to one
address, with the real recipient in the subject and `X-Original-To`. Every
environment except production sets it. `send()` applies it, so no caller can
forget. The deploy workflow refuses a staging deploy with `SMTP_HOST` set and
no redirect.

**Unsubscribe links never expire.** They are HMAC-signed with
`EMAIL_TOKEN_SECRET`. Changing the secret breaks every link already sent, so
it is not rotated as routine.

## Alternatives considered

- **A provider SDK (Resend's API).** Richer delivery data, but it ties the app
  to one provider. Delivery is debugged with the provider's own tools instead.
- **Expiring unsubscribe links.** An old email must still unsubscribe; RFC 8058
  one-click needs a link that works whenever the mail client uses it.

## Consequences

- `send()` never raises on a delivery failure; it logs and returns False.
- A deployment without SMTP settings simply sends no email.
- `send()` refuses to log in without TLS. Someone in the middle can strip the
  STARTTLS offer, and the password would then go out in clear text. A server
  that offers no TLS and needs no login (a local Mailpit) still works.
- An error at QUIT, after the server accepted the message, is not a failed
  send. Counting it would make the caller retry and send the email twice.
- A header cannot hold a line break; `send()` reports such a message as not
  sent instead of raising. A subject built from a list name joins its lines.
- The unsubscribe token signs a purpose prefix with the payload, so its
  signature can never pass as another kind of token. It can only stop a
  report, so a leaked link can do no worse than that.
