# Admin email notifications for waitlist and feedback

## Why

Waitlist signups and in-app feedback are stored in Postgres, with no alert when they arrive. The maintainer has to query the database or check the admin endpoint to learn about them, delaying replies to feedback and early-access approval for invited users.

## Goal

Send an email to the configured admin inbox whenever someone joins the waitlist or submits in-app feedback.

## Non-goals

- Sending confirmation emails to the person who signed up or submitted feedback.
- Adding a digest, scheduler, or admin UI to manage notification preferences.
- Querying admin users from Firebase (`is_admin` is a JWT claim, not stored in Postgres).

## Anti-goals

- A mail failure or SMTP outage must never fail or reject a waitlist signup or feedback submission.
- Duplicate waitlist submissions for the same email must not spam the inbox.
- Staging must never bypass `EMAIL_REDIRECT_TO` ([ADR-020](../../decisions/020-email-over-plain-smtp.md)).

## Constraints

- Cloud Run scales to zero and throttles CPU after a response returns ([ADR-010](../../decisions/010-web-push-via-fcm.md)), so `BackgroundTasks` cannot be trusted for delivery. Emails send synchronously after the database commit with a short SMTP socket timeout (`5s` per operation, so one send can take longer), catching every failure.
- Email goes through `app/services/mailer.py` over plain SMTP ([ADR-020](../../decisions/020-email-over-plain-smtp.md)), so `EMAIL_REDIRECT_TO` and the empty-SMTP kill switch apply automatically.
- No schema migrations and no API contract changes (`openapi.json` stays untouched).

## Approaches

1. **Synchronous best-effort send through `mailer.py`** — chosen. Reuses the existing SMTP mailer, redirect safety, and zero-infrastructure deployment model; fits low-volume alerts and keeps delivery immediate.
2. **Scheduled digest via Cloud Scheduler.** Adds latency and new scheduler wiring for events the maintainer wants to see right away.
3. **Provider SDK or external webhook.** Duplicates `mailer.py` and breaks host-agnostic email ([ADR-020](../../decisions/020-email-over-plain-smtp.md)).

## Design

- **Configuration:** new `ADMIN_NOTIFICATION_EMAIL` setting (`Settings.admin_notification_email`, default `""`). Accepts one email address or a comma-separated list of addresses. Empty or whitespace-only disables admin notifications. Wired into `.github/workflows/deploy-backend.yml` and documented in `backend/.env.example` and `AGENTS.md`.
- **Timeout:** `mailer.send(email, *, timeout=TIMEOUT_SECONDS)` accepts an optional timeout so interactive notification paths cap each SMTP socket operation at `5s` while scheduled reports keep `15s`. It is a per-operation bound, not a deadline for the whole send.
- **Recipient resolution:** split `admin_notification_email` on commas, trim whitespace, drop empty entries, and send one `Email` per recipient so `EMAIL_REDIRECT_TO` works cleanly for each.
- **Format:** plain text and clean HTML (with HTML escaping and preserved message line breaks), in Spanish, formatted in `REPORT_DEFAULT_TIMEZONE` (falling back to UTC). Any dynamic text placed into an email header (`Subject`, `Reply-To`) is flattened onto a single line so line breaks never cause `mailer.send()` to drop the email.
- **Waitlist notification (`POST /waitlist`):**
  - Fires on a newly created `WaitlistSignup`, and also when an existing signup without an `invite_token` receives one for the first time.
  - Does not fire on silent duplicates (including concurrent-insert races that return the winning row).
  - Subject: `Nueva alta en la lista de espera: <email>` (or `Invitación añadida en lista de espera: <email>` when an invite token is added to an existing signup).
  - Body: email address, timestamp, and invite context when `invite_token` is present (invited list name and inviter name/email looked up from `list_invites`, falling back to the raw token if not found).
- **Feedback notification (`POST /feedback`):**
  - Fires on every saved `FeedbackSubmission`.
  - Subject: `Nuevo feedback de <display_name or user.email>`.
  - `Reply-To` header set to `feedback.email` when provided; omitted when the user cleared the optional contact email.
  - Body: full message, account name and email, contact email (or «No indicado»), `source`, `user_agent` (when present), and timestamp.

## Left to the builder

- Exact HTML markup and inline styles for the two operational emails.
- Test file layout and helper structure inside `app/services/admin_notifications.py`.
