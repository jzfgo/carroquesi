# ADR-022: Concurrent writes meet at a constraint, not at a lock

**Status:** Accepted
**Date:** 2026-12-01

## Context

Several writes can race with the same write from another member or device:
two taps that both open the day's trip, two devices that both open a list for
the first time, two report triggers, two clicks on an unsubscribe link, two
members closing the same trip. Each path first reads ("is there a row?") and
then writes. Two requests can both pass the read.

## Decision

**The database decides who wins.** A unique constraint or index holds the
real rule, and the code turns the loser's failure into the winner's result.
No path takes a lock.

**A racing INSERT runs in a savepoint.** `trips.open_trip_for`,
`list_board._insert_guarded`, `monthly_report._claim` and
`report_opt_out.opt_out` share one shape:

- Read first, outside the savepoint. With autoflush, that read flushes the
  caller's pending changes into the outer transaction (`update_item` sets
  `purchased_at` before it asks for a trip). A savepoint that rolls back on a
  lost race then drops only its own INSERT, never the caller's write. Moving
  the read inside `begin_nested()`, or turning autoflush off, would roll back
  the caller's write too.
- `flush()` inside the savepoint, so the unique violation is raised there and
  caught, not at a later autoflush somewhere else.
- On `IntegrityError`, `open_trip_for` and `_insert_guarded` read the
  winner's row with `.first()`, not `.one()`. `IntegrityError` covers any
  constraint, not only the race. When the second read finds nothing, the code
  raises the original error, so an unrelated failure (a foreign key, say)
  shows as itself.
- `opt_out` and `_claim` need no row back, so they do not read again: on any
  `IntegrityError` they stop. An unrelated failure, such as a foreign key on
  a list deleted mid-request, is swallowed there.
- Four older inserts take the same rule without a savepoint: a list's
  `create_key` (`POST /lists`), a push token, a `barcode_cache` row and a
  waitlist signup. They commit (the list only flushes), roll back the whole
  session on `IntegrityError`, read the winner and handle it as a sequential
  repeat would: the push token claims it for the caller and commits again,
  the others answer with it. The rollback is safe because the insert is the
  request's only write.

For `open_trip_for`, the rule is the partial unique index
`uq_purchases_open_per_list`: at most one open trip per list and boundary.

**A racing UPDATE is conditional.** `trips.close` and the retry branch of
`monthly_report._claim` write with a `WHERE` that re-checks the state they
read (`closed_at IS NULL`, `status = 'failed'`). Zero rows updated means
another request got there first, and the caller refuses.

**A row that may be cached is read with a filtered SELECT.** `trips.close`
reads a named trip with `select(...).where(closed_at IS NULL)`, not
`session.get`. `get` answers from the identity map, so a close another member
committed in the meantime would be invisible, and its confirmed total
silently overwritten.

**Where the constraint wins, it wins.** `list_board.set_board` may race a
first open that assigns a board lazily. Whichever row survives, the explicit
choice is written over it.

**Writes in one save see each other.** `article_mappings.remember_article`
relies on autoflush: a second line with the same article in one save finds
the row the first line added, and updates it instead of inserting twice.

## Alternatives considered

- **`SELECT … FOR UPDATE`.** It serialises the readers on Postgres, but
  SQLite (local dev and the test suite) ignores it, so no test could show
  the guard works. A constraint fails the same way on both.
- **Catch and retry the whole request.** The loser would redo work it does
  not need: the winner's row is already the answer.

## Consequences

- This needs READ COMMITTED, the Postgres default and the deployed setting.
  The second read must see a row committed after this transaction began.
  Under REPEATABLE READ, `open_trip_for` would find no winner and fail the
  tap, and the filtered SELECT in `trips.close` would read an old snapshot
  and stop refusing. For the in-place close, the conditional UPDATE still
  holds.
- The split branch of `trips.close` writes no conditional UPDATE: it only
  moves items off the open trip. Its only guard against a concurrent close is
  the filtered SELECT.
- Every new "one row per …" rule needs a unique constraint first. Without
  one, this pattern guards nothing. `list_members.is_default` is the known
  gap (JAV-268).
