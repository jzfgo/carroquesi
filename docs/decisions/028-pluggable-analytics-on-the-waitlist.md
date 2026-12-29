# ADR-028: Analytics on the waitlist screen, behind a provider interface

**Status:** Accepted  
**Date:** 2026-12-29

## Context

The app is not advertised, and the maintainer wants to know if strangers find
it. A stranger sees the waitlist screen. Only the ones who leave an email leave
a trace. Other people deploy the app too, and may prefer another analytics
service, or none.

## Decision

**One screen is measured.** Only `WaitlistScreen` sends an event,
`waitlist_view`. Leaving the screen stops the provider, so nothing is measured
anywhere else. A signed-in user who is still on the waitlist sees this screen,
and is counted too.

**A small interface, one file per provider.** `frontend/src/lib/analytics/provider.ts`
is the contract, and `VITE_ANALYTICS_PROVIDER` picks the provider at build
time. Empty or unknown means off: no script and no notice.

**Google Analytics is the provider we ship.** The Firebase project is already a
dependency, and Search Console links to it.

**Consent comes first.** A provider with `needsConsent` loads only after
«Aceptar». The answer is stored per provider in `localStorage`, so a new
provider asks again. «Cambiar cookies» reopens the notice, and declining
deletes the provider's cookies. A provider with no cookies can set
`needsConsent: false`, and then no notice is shown.

**No invite token leaves the app.** The waitlist screen also opens on invite
links, and the URL holds the share token. The Google provider sends a fixed
page URL and title, and drops a referrer from our own site.

**Enhanced measurement stays off in GA4.** Its «page changes based on browser
history events» option may read the real URL, which our fixed one does not
cover. Turn enhanced measurement off in the web data stream before setting
`VITE_ANALYTICS_PROVIDER`.

## Adding a provider

1. Write `frontend/src/lib/analytics/<id>.ts`, exporting an
   `AnalyticsProvider`. Load its SDK inside `load()`, never at the top of the
   file. Never send `window.location` as it is.
2. Add it to the list in `frontend/src/lib/analytics/index.ts`.
3. Build with `VITE_ANALYTICS_PROVIDER=<id>`. A new `VITE_*` key also goes in
   `environment.ts`, `vite-env.d.ts`, `.env.example`, `playwright.config.ts` and
   the deploy workflow.

## Alternatives considered

- **A counter in Postgres.** No third party and no notice, but it needs a table,
  a public endpoint and bot filtering.
- **Cloudflare Web Analytics or Plausible.** No cookies, so no notice. The
  maintainer prefers to keep everything in Google.

## Consequences

- Visitors who decline or ignore the notice are not counted, so the numbers are
  a minimum. Search Console shows the clicks from Google without consent.
- Campaign parameters (`utm_*`) are dropped with the rest of the URL.
- Staging leaves the variable unset.
- The deploy workflow passes no measurement ID. The Firebase SDK reads it from the
  project, at the cost of one request after the visitor accepts.
- The privacy policy (`/privacy`) names the provider in use.
