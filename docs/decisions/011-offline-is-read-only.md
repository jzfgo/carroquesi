# ADR-011: Offline is read-only

**Status:** Accepted  
**Date:** 2026-08-01

## Context

Reverses the offline-write half of the original sync design; PRODUCT.md
principle 3 was rewritten with it.

Item writes used to go through an IndexedDB queue (`lib/offlineQueue.ts`)
that replayed on reconnect (`useQueueDrain`), with tempId remapping so
offline-created items could be edited and deleted before they had a real
id. "Never lose a write" was a written product principle.

The queue bought that promise at a high price: a third write outcome
(applied / queued / failed) that every reader of `useListItems` had to
reason about, replay-ordering races that produced real bugs (see
`frontend/tests/README.md` on what `retries: 2` hid), and a drain whose
re-read could revert what a test or a user had just done. Meanwhile most
of the app was already read-only offline: dashboard CRUD, receipt
scanning, price logging, and the smart input were all blocked. The queue's
real coverage had narrowed to item-level writes.

## Decision

While the backend is unreachable the app is read-only. A fixed band
overlays the top of every screen; the copy of the list on the device stays
visible; every mutation is refused up front with a toast. No write is queued or replayed.

Connectivity is judged from evidence, last signal wins: browser
online/offline events, plus the outcome of every request through
`apiFetch` (any response proves reachability; a fetch `TypeError` proves
the opposite). The 5-second list poll doubles as the heartbeat, so the
flaky-signal case — `navigator.onLine` true, every request timing out —
is detected within one tick. The poll runs only on the list screen;
elsewhere the flaky case waits for the next request, while clean
disconnects still arrive through the browser event. The store is module state
(`lib/connectivity.ts`), not React context, because its producers
(`apiFetch`, window events) are not React.

## Consequences

- Ticking items off in a supermarket with no signal no longer works. This
  was the queue's strongest scenario and is knowingly given up.
- One write outcome pair (applied / rolled back). `startWrite`, `settleWrite` and
  `reconcileItems` stay — they guard online read-write races, which exist
  regardless of the queue.
- The list on screen offline is the copy in IndexedDB (`lib/listStore.ts`). It
  holds the full history, and only what the server confirmed. The past
  purchases under the list are built from it, so they can be read offline too.
  The miniatures of receipts already seen are kept with it. Search in past
  purchases and full-size receipts need the network. The browser may
  delete the copy, although the app asks for persistent storage. A missing copy is a
  first download, which needs the network.
- Reconnect needs no special handling: polling re-syncs within one tick.
- An offline cold start cannot ask the backend who the user is, though
  Firebase still knows they are signed in. `lib/cachedUser.ts` keeps the
  last profile the backend confirmed (`cqs_user`), guarded by the Firebase
  uid, so the app paints the dashboard instead of the waitlist. When
  storage is unavailable, that start waits for the network. Only a 401 or
  403 from the server can say the user has no access. Any other failed sync
  (no network, 5xx, 404, 429) keeps the cached profile, or keeps loading,
  and tries again every 5 s; it never shows the waitlist.
- The band can never appear in an E2E run: the fixtures fulfil unmocked
  routes with a 404, which is a response and therefore reachability
  evidence.
- Pre-removal clients may hold queued writes in IndexedDB; startup deletes
  the `cqs_offline` database so they do not sit stranded.
- ADR-010's polling/push complement is unaffected: polling keeps an open
  app fresh, push reaches a closed one, and neither depended on the write
  queue.

## Alternatives considered

- **Keep the queue only for the purchase toggle.** Preserves the aisle
  scenario, but keeps the drain, the replay ordering, and the third write
  outcome for one operation — most of the complexity for a fraction of
  the coverage.
- **React context for connectivity.** Rejected: the producers are not
  React, and the guards need a synchronous read, not a hook value in a
  stale closure.
