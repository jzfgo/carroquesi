# ADR-001: Short-polling for real-time list sync

**Status:** Accepted  
**Date:** 2024

## Context

CarroQueSí is a collaborative grocery list app where multiple users share lists and mark items as purchased in real time. We needed a sync strategy so that when one user checks off an item, other users see the change promptly.

The main candidates were:

| Approach | Notes |
|---|---|
| **Short-polling** | Frontend polls a lightweight endpoint every N seconds |
| **WebSockets** | Persistent bidirectional connection per client |
| **Server-Sent Events (SSE)** | Server pushes updates over a persistent HTTP connection |
| **Firebase Realtime DB / Firestore** | Managed real-time sync, already in the stack for Auth |

## Decision

Use short-polling: the list screen calls `GET /lists/{list_id}/changes?since=<cursor>` every 5 seconds. The answer brings only what changed since the cursor ([ADR-029](029-per-list-change-log.md)), and the app applies it to the copy of the list it keeps in IndexedDB.

## Rationale

**Simplicity over marginal latency.** Grocery shopping tolerates 5-second staleness. A co-shopper seeing an item checked off with a ~5s delay causes no real harm.

**WebSockets add operational complexity for no meaningful gain here.** They require connection management, reconnection logic, and stateful infrastructure. Cloud Run scales to zero and handles concurrent connections differently than a long-lived socket server — this would complicate deployment.

**SSE is simpler than WebSockets but still requires persistent connections**, which conflicts with Cloud Run's request-based scaling model.

**Firestore was already rejected** for all data storage (see the project architecture): keeping all CRUD in FastAPI + PostgreSQL avoids a split data model and keeps auth as the only Firebase dependency. Adding Firestore just for sync would reintroduce the complexity we chose to avoid.

**The polling endpoint is cheap.** With nothing new, `changes` returns the same cursor and empty lists. The whole list comes only on a first download, or when the server does not know the cursor. Under typical usage (one list open, 5s interval) this is ~720 requests/hour per active client — negligible.

## Consequences

- **Accepted:** Up to 5s lag before a co-shopper sees a change.
- **Accepted:** Slightly higher request volume vs. push-based approaches.
- **Accepted:** A read can be in flight while the user writes, and it carries the list from before that write. Responses are therefore reconciled into the items on screen rather than replacing them (`frontend/src/lib/reconcileItems.ts`); any new read path has to do the same. The rule and the marking it depends on are in `frontend/AGENTS.md` under Key conventions.
- **Gained:** No persistent connection management, no WebSocket infra, no Firestore dependency.
- **Watch:** If the app moves toward higher-frequency collaboration (e.g. live cursor positions, typing indicators), revisit WebSockets or SSE.
- **Related:** [ADR-010](010-web-push-via-fcm.md) adds web push for out-of-app notifications. It complements this decision rather than replacing it — polling keeps an *open* app fresh, push reaches a *closed* one. Push is best-effort and unavailable to iOS users without an installed PWA, so it can never be relied on as a sync mechanism.
- **Accepted:** The copy on the device is a second place where a list can be wrong. Four rules keep it right:
  - The rows and the cursor are saved in one transaction.
  - A read that a local write raced does not move the cursor. The next poll asks again from the old one.
  - A tab saves an answer only if the stored cursor is the one it asked from. If not, it goes on from the stored copy.
  - Only what the server confirmed is stored.
- **Accepted:** The copy has a version number (`COPY_VERSION` in `frontend/src/lib/listStore.ts`). A release that changes the shape of a stored row raises it, and every device reads its lists whole once.
- **Related:** [ADR-029](029-per-list-change-log.md) defines the change log and its cursor.
