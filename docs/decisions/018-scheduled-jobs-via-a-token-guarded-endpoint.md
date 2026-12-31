# ADR-018: Scheduled jobs run through a token-guarded endpoint

**Status:** Accepted, second endpoint amended 2026-12-20  
**Date:** 2026-11-04

## Context

The monthly spend report is the app's first scheduled job. Until now
everything time-based was evaluated at read time (a trip tears off when
someone next looks at it), so there was no scheduler.

The backend runs on Cloud Run, which scales to zero: no process is awake to
run a timer. A self-hosted deployment may be always on and have plain cron
instead. Either way, a trigger can fire twice, fail halfway, or fire again
on retry, and none of these should send a report twice.

The month belongs to the list owner's calendar (ADR-012), but a scheduled
request has no `X-Client-Timezone` to read, and no table stored a zone.

## Decision

**One HTTP endpoint, any scheduler.** `POST /internal/reports/monthly` runs
the job. Cloud Scheduler calls it on Cloud Run; cron with `curl` calls it on
an always-on host. It is guarded by a shared secret in the `X-Trigger-Token`
header (`REPORT_TRIGGER_TOKEN`). An unset token turns the endpoint off with
a 404. It is kept out of the OpenAPI schema, because no app client calls it.

*(Amended 2026-12-20: a second job, the nightly product classification,
has its own endpoint, `POST /internal/products/classify`, with its own
token (`CLASSIFY_TRIGGER_TOKEN`) and scheduler entry, so a deployment can
run one job without the other. It fires once a night: unlike the report,
every extra firing costs a full run of model calls. It keeps no ledger,
because its writes converge. Like the report endpoint, it is kept out of
the OpenAPI schema. See ADR-025.)*

**The trigger may fire as often as it likes.** The intended cadence is a few
times every morning: the canonical deployment uses `0 8,9,10 * * *`. A later
trigger sends the lists whose report failed and skips those already sent.
Each list's period is "last month" in its owner's zone, worked out at run
time, so owners in different zones each get theirs on the first trigger
after their own month ends.

**A `report_runs` row per (list, period) makes repeats safe.** A run claims
its row before it sends: an insert for a new period, a conditional update to
take back a `failed` one. Both are atomic, so of two racing triggers only one
sends. Statuses are `running`, `sent` and `failed`.

- `failed` is retried by the next trigger. This can send a report twice in
  one case: the mail server takes the message but its answer is lost, so the
  run is marked `failed`.
- `running` is never retried automatically. The process may have sent the
  email before it died, and sending twice is the worse mistake. A row still
  `running` an hour after it started (Cloud Run's request limit) comes back
  in the response's `stuck` list and is logged at ERROR. A person checks it
  and sets it to `failed` to retry.
- While a deployment cannot send email (no SMTP host, sender or
  `EMAIL_TOKEN_SECRET`), the trigger claims nothing, so the month that is
  pending when email is set up is still sent.

**The owner's zone is the one their browser last declared.** Authentication
stores `X-Client-Timezone` in `users.timezone` when it changes, so a normal
request costs no write. A missing or unknown zone never overwrites a good one.
`get_current_user` reads the header off the request instead of declaring it
as a `Header` parameter: declared, it would appear on every authenticated
operation in the API schema. An owner never seen with a valid zone falls back
to `REPORT_DEFAULT_TIMEZONE`, then UTC.

**Who gets a report is a feature flag on the owner** (`monthly_report`, off by
default), until the email's final design ships. An owner who followed the
unsubscribe link for a list is skipped before anything is claimed. The
opt-out is keyed by user and list, not by list alone: the report goes to the
owner, and a new owner after a transfer has not opted out of anything.

## Alternatives considered

- **Cloud Scheduler OIDC tokens** instead of a shared secret. Stronger on
  GCP, but cron on a self-hosted box has no identity provider. One mechanism
  for both wins.
- **An in-process scheduler** (APScheduler and the like). It does not run on
  scale-to-zero Cloud Run, and several instances would each fire it.
- **A timezone setting in the UI.** More precise for travellers, but it needs
  a design and a screen. The last declared zone is right for nearly everyone.
- **Retrying `running` rows after a timeout.** Automatic, but it can send a
  report twice. Silence is avoided by reporting stuck rows instead.

## Consequences

- Deployments that want reports set `REPORT_TRIGGER_TOKEN` and create a
  scheduler job that POSTs to the endpoint with that header.
- The report's scheduler job should have a few retries, at least a minute
  apart. `report_runs` makes them safe: two triggers never send the same
  report at once, and a `sent` one is not repeated. They cover a request that
  fails as a whole (no answer, or one outside 2xx), such as a database error
  before the first list. A report the failed request left `running` is not
  sent again.
- A list whose report fails does not cause a retry by itself. The endpoint
  still answers 200, with the list in `failed`. The next trigger covers
  it, usually the same morning. A trigger that finds email not set up also
  answers 200.
- Only last month is ever sent. If the trigger is down for more than a
  whole month, the month it missed is never sent. Daily triggers make that
  unlikely, and catching up would only send old news.
- A report for a month that has passed is never recomputed or resent. Late
  receipts still change what the app shows for that month (the engine reads
  live), just not the email already sent.
- The next scheduled job can reuse the same router and the same ledger
  pattern.
- "Can send email" also needs `FRONTEND_URL` on https. The opt-out link is
  built on it, its default points at a dev server, and mail clients offer
  one-click unsubscribe only over https.
- A list created after the month ended is skipped: it has nothing to report.
- One list that fails does not stop the others. Its row is set to `failed`
  and the next trigger retries it.
