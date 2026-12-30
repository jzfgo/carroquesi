# ADR-029: A change log per list, so clients sync only what changed

**Status:** Accepted  
**Date:** 2026-12-30

## Context

`GET /lists/{id}/items` returns every line the list ever had, and the app reads
it again after each change. The cost grows with every purchase. The app needs
the full history on the device: the item sheet and the suggestions use it, also
offline. So the answer is not to send less history, but to send it once.

A timestamp cannot say what changed. Some edits leave `list_items.updated_at`
alone on purpose, because the un-purchase grace reads it. A delete leaves no
trace. And some fields of a line come from other rows, so one write can change
many lines.

## Decision

**A log of pointers.** `list_changes` holds one row per changed thing: list,
revision, kind (`item`, `purchase`, `store`, `member`, `list`) and id. It holds
no content. The other tables stay the source of truth, so this is not event
sourcing, and deleted data does not stay in the log.

**One revision per commit.** `lists.revision` goes up by one in the transaction
that makes the change. The update locks the list's row, so revisions follow the
commit order. The lines that a change reaches through another row are looked up
after the lock, so two writers at once cannot miss each other's lines.

**The session writes the log, not the endpoints.** `LoggedSession`
(`backend/app/db/change_log.py`) sees every row a flush adds, changes or
deletes, and writes the log just before the commit. A new endpoint is logged
with no work of its own. A bulk `update()` or `delete()` on a logged table does
not pass through a flush, so the session refuses it. Two cases are allowed.
`update_purchase` notes the change itself: closing a trip needs an atomic claim.
A bulk update of `ListMember` passes, because the columns it can change are
personal marks and not part of the answer.

**The list's row is locked before its products.** The nightly categories and a
member's own category write the same `list_products` rows, and both take the
list's lock at commit. `product_category` takes that lock first, or the two could
block each other.

**`GET /lists/{id}/changes?since=<cursor>`** answers the current state of each
changed row, once, and the ids of the deleted ones. A pointer whose row is gone
is a deletion.

**The cursor is the id of a log row, not the revision.** The server answers the
whole list when it does not know the cursor. One rule covers a first read, a
pruned log and a database restored from a backup. After a restore, revision
numbers repeat, but ids do not.

**The last 1,000 revisions of each list are kept.** Each write prunes its own
list. A client further behind reads the whole list, which costs what every
change costs without the log.

## Alternatives considered

- **`updated_at` as the marker.** See Context: it misses edits, deletes and
  derived fields.
- **A call to a log service in every endpoint.** A forgotten call leaves a copy
  wrong, with no error.
- **Database triggers.** They would also catch raw SQL. But the tests run on
  SQLite and production on Postgres, so each trigger would exist twice.
- **Event sourcing, or a ledger with hashes.** Replaying history is of no use
  here: a client needs the current state, and the server settles conflicts.
- **Pruning by age.** It needs a scheduled job. A count needs none.

## Consequences

- Each write costs three more statements, and one more when it reaches other
  lines.
- A row can come again with no change. Applying it twice is safe.
- A plain `Session` writes no log. Migrations use one, because an old schema has
  no log table. A migration or script that changes what a client can see, the
  names in `categories` included, calls `restart_change_logs` at the end. Every
  client then reads the whole list once.
- The foreign key to `lists` deletes the log with its list. The backend version
  from before the log can then still delete lists, during a deploy or after a
  rollback.
- The app keeps a copy of each list and reads only `changes`. `GET /items`,
  `GET /purchases` and `updated-at` stay for older clients.
- ADR-001's polling stays. Only what the poll reads can change.
