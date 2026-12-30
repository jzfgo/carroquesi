# ADR-014: The Purchase entity, and a trip declared at reconciliation

**Status:** Accepted  
**Date:** 2026-08-02

## Context

A "shopping trip" has never been a stored fact. It is inferred by grouping
purchased `list_items` on their calendar day — a view, not a row. That
inference cannot express a shop that ended before midnight, two shops on one
day, or a total someone actually read off a receipt: summing the priced lines
gives `≥ € 11,20`, a running tally wearing a receipt's clothes, and no amount
of date grouping turns it into `€ 14,60`.

The absence of an entity shows up as duplication. "Is this purchase from
today" is implemented six times — three in the frontend, three in the
backend — and they disagree: some compare the viewer's local day, others the
UTC day. The inventory of that duplication was itself wrong at first: a grep
for date arithmetic found five, and the sixth — the dashboard progress counts
in `app/routers/lists.py`, spelled `func.date(purchased_at) ==
func.current_date()` — only surfaced during implementation, because a text
search cannot see into SQL. That an audit of the duplication missed a sixth
of it is evidence for the decision, not a footnote to it.

An earlier, cancelled iteration of this design (PR #175, spec v6) worked out
the entity and its semantics; this ADR carries those over with one deliberate
change to the boundary's timezone, noted below.

## Decision

**`Purchase` is a second entity, not a renamed `ReceiptScan`.** `ReceiptScan`
already carries `store`, `receipt_at` and `receipt_total`, so the two look
mergeable. They are not, because three cases are all reachable: a trip closed
with no scan at all (the ordinary manual close), a scan matching items already
filed under an older trip (`scan_receipt` matches across a ±3 day window), and
a scan row that commits before the user applies anything from it. Two tables,
with a nullable FK from scan to purchase, because `ReceiptScan` is *parsed
evidence* — what the OCR read, possibly wrong, possibly abandoned — and
`Purchase` is *confirmed truth*, what the list's members say the shop was.

Collapsing them would let a bad OCR read on a re-scan overwrite a total
someone confirmed, and there would be no error to signal it happened. That
silence is the whole reason for the split.

**A trip is declared at reconciliation, not inferred from tap timestamps.**
Tapping an item only puts it in the day's open trip — the cart. Nothing about
the shop is decided until someone reconciles — closing by hand, or applying a
receipt scan — and reconciling claims a *subset* of the open cart. That
subset is what lets two people who shopped at two shops on one evening end up
with a ticket each; until they reconcile they share one open trip, and
nothing has been claimed about who bought what where.

**"In the cart" is derived, not stored.** An item is in the cart when
`purchased_at` is set and its trip is still open; there is no item state
column. The whole family of same-day rules collapses into one question — is
this item's trip still open? — answered by `closed_at ?? tears_off_at`
against the clock. The six duplicated rules above are the motivation for the
entity; migrating them onto it is follow-up work, not part of the schema
change that introduces it.

**The boundary is stamped at trip creation, in the purchaser's client
timezone.** `tears_off_at` is the local midnight after `opened_at`, computed
from the timezone the client declares in `X-Client-Timezone`
([ADR-012](012-viewer-day-for-date-guards.md)) — members of a list are
assumed to share a zone, so whoever opens the trip speaks for it. Stamping an
instant rather than computing the boundary at read time keeps every "is this
trip still open" check a single comparison, gives the tear-off a schedulable
instant instead of a polled predicate, and means a later policy change cannot
re-file trips that have already torn off.

The cancelled iteration hardcoded `Europe/Madrid` as "the list's zone".
This design rejects that: the app already resolves date rules from the
client's declared zone, and a second timezone authority is exactly the kind
of duplicated rule this entity exists to remove. Madrid appears in one place
only — the one-time migration backfill that groups pre-existing purchases
into synthetic trips, because those rows predate any client declaration and
every existing user is in Spain. Backfilled trips keep `closed_at = NULL`
(nobody wrote those shops down) and `total = NULL` (a confirmed total that
was never confirmed is exactly what the column exists not to be).
The backfill groups by the Madrid local day, not the UTC day: two purchases
an hour apart around midnight are two trips, and a wrong merge could never
be undone, since the backfill runs once. A trip whose lines name two
different stores gets `store = NULL` rather than a guess. The migration
keeps its own copy of the tear-off arithmetic instead of importing
`app.services.trips`, so it keeps meaning what it meant the day it ran;
`tests/test_migrations.py` pins the copy to `tears_off_at_for`.

**Supporting choices:** `list_items.purchase_id` stays nullable permanently,
with *purchased ⇒ `purchase_id` set* enforced in-app the way
`list_members.is_default` is ([ADR-007](007-per-user-default-list.md));
"at most one open trip per list and boundary" is a partial unique index
(`uq_purchases_open_per_list`) rather than application discipline, because
two members tapping at the same instant can both miss a SELECT and both
INSERT. The index declares `sqlite_where` beside `postgresql_where`: tests
build the schema with `create_all`, and without it SQLite would enforce a
plain unique `(list_id, tears_off_at)`, which forbids a closed trip and a
fresh one sharing a boundary; and
`receipt_scans.purchase_id` links a scan to the one trip it reconciled, NULL
when it reconciled none or several. Reconciling is either the close the
scan's apply performed, or — since the targeted attach (JAV-180) — the
settled purchase the scan was explicitly aimed at from that purchase's own
header.

## Alternatives considered

- **Merge into `ReceiptScan`** — rejected: a re-scan would overwrite a
  confirmed total with a parsed one, silently. See above.
- **A single `lists.trip_closed_at` column** — rejected, and it was a real
  contender: one column buys the closed state and folds away the day-boundary
  duplication for almost none of the cost. It does not buy two shops on one
  day, a confirmed total distinct from the sum of the lines, or a link from a
  scan to what it reconciled. A column cannot hold a store, a total, and a
  history of past trips at once.
- **Resolve a trip from tap timestamps** — the cancelled iteration's first
  draft: find the trip whose window contains the tap instant, back-dating
  `opened_at` when the tap predates it. Four branches of machinery guessing
  at something nobody had said yet — and it merged two concurrent shoppers at
  two stores into one ticket, which no later UI phase could un-merge. A trip
  is something someone *says*, not something a window contains.
- **A fixed timezone (`Europe/Madrid`)** — the cancelled
  iteration's choice, rejected here: it duplicates the timezone rule ADR-012
  already settled, and it files a trip on the wrong ticket for any list
  outside Spain, permanently.

## Consequences

- Two people at two shops on one evening get two tickets once each
  reconciles, and share one open trip, honestly, until then.
- Every same-day rule is now one comparison against a stored instant: the
  six copies (including the SQL one in the dashboard counts) were replaced
  by the trip-open rule in JAV-125. `ItemRead.purchase_ends_at` carries the
  boundary to clients; the frontend mirror (`lib/isTripOpen.ts`) treats a
  missing value as open (for optimistic writes), while the backend treats a
  purchased item with no live trip row as closed and emits the Unix epoch
  (`1970-01-01T00:00:00Z`) in `purchase_ends_at` so clients read it as closed
  too — the write-grace window still rescues fresh writes either way.
- A repeat purchase (a retried request) of a purchased line never
  stamps `updated_at`, or it would reopen the grace window on a closed trip.
  The request stays a repeat when every other field it sends is a product
  correction or equals the current value.
- A scan spanning several trips reconciles none of them — ergonomics traded
  for truth. Closing that cart by hand is recoverable; a total attached to
  lines it does not describe is not.
- "A closed ticket is not re-priced by a later scan" governs the *generic*
  match pool. The targeted attach (JAV-180) is the deliberate carve-out: a
  scan launched from a settled purchase's own header re-prices exactly that
  ticket — filling missing prices, correcting differing ones, adding missing
  lines, and filling or correcting the total. The no-silent-overwrite
  concern that motivated the entity split is honored by the review sheet:
  every fill, correction, added line, and total change is user-confirmed
  before the write, and the record's dating and store stay untouched.
- Backfilled history is honest about what nobody recorded: synthetic trips
  carry no `closed_at`, no `total`, and a `store` only when the day's items
  named exactly one.
- Per-member trips stay reachable later without a schema change, since
  `list_items.purchased_by` is already populated and trips could be
  re-derived.
- A declared shop is dated the same way on every path. A close with a
  `date`, a receipt apply with a receipt date, and a manual purchase map
  the day in the client zone: its local midnight opens the trip and
  `trips.tears_off_at_for` ends it. All three refuse a future day. No shop
  happened there, and the stack sorts by `coalesce(closed_at,
  tears_off_at)`, so a future boundary would sort above the live cart.
- A dated close and a receipt apply set `closed_at` to `min(tears_off_at,
  now)`. A same-day close's tear-off is tonight, and with `closed_at` there
  `is_open` would read the closed trip as open until midnight. A manual
  purchase keeps `closed_at = tears_off_at`, even for today: it holds no
  lines, the stack tells it from the cart by its non-NULL `closed_at`, and
  that non-NULL value keeps it out of `uq_purchases_open_per_list`. Setting
  either to `now` would file a back-dated shop under the day it was typed.
- Correcting a purchase's store, date or total (`PATCH
  /lists/{id}/purchases/{purchase_id}`) refuses only the open cart: a trip
  with no `closed_at` whose `tears_off_at` is still ahead. It does not use
  `is_open`. A manual purchase of today keeps `closed_at` at tonight's
  midnight, so `is_open` reads it as open, yet it is a record on the stack
  and must be correctable at once.
- Deleting a purchase (`DELETE /lists/{id}/purchases/{purchase_id}`) follows
  the same rule as correcting it. Its lines are deleted, not returned to the
  pending list: a purchase saved by mistake or twice says nothing about what
  is still to buy. Its receipt scans and their files stay, with
  `purchase_id` NULL ([ADR-015](015-gcs-receipt-storage-signed-urls.md)).
  What the receipt taught (`receipt_name_mappings`,
  `chain_article_mappings`) stays too. There is no undo.
- A close needs a store; a manual purchase does not. Whoever closes a trip
  was in the shop, and a ticket belongs to one shop, so the store is stated
  once on the close and its lines carry none. Someone writing a shop down
  days later may not recall where, and a bare date is still a record. A
  close may name a `purchase_id`: a trip that tore off with nobody closing
  it, written down later. Without one it closes the open cart.
- `PurchaseSummary.has_receipt` derives from `receipt_scans.purchase_id`.
  Scans made before that link existed have none, so their trips read False.
  `PurchaseSummary.receipt` names the latest linked scan with a stored file,
  so the stack draws every trip's receipt from the page it already read.
- The stack's first page asks for its trips' lines in the same read
  (`include_items`), because it shows them expanded: one batched read, not
  one request per card. `items` is null when not asked for, and an empty
  list when the trip has no lines. The first page asks for 12 trips: the
  stack expands ten, and the open cart, which the client filters out, may
  take a slot. Later pages ask for 20, without lines.
- A close checks every amount it carries before it writes anything, and so
  does a receipt apply. A bad figure cannot leave half a sheet applied, and
  a stored NaN would break the feed for every member.
- A line closed with a dash is bought with no confirmed price. The close
  clears `price`, `price_per`, `price_store`, `price_reduced` and
  `price_before`: any figure the item still held came from an earlier shop.
  Pricing a line on a manual close never stamps `updated_at`, so filing a
  purchase does not reopen its un-purchase grace window. An impulse buy
  created on a close gets no `stores`: that column says where to buy a
  product, and this one is already bought.
- A trip summary carries two figures. `total` is the confirmed one.
  `PurchaseSummary.items_total` is provisional: the sum of each priced
  line's amount (`quantity.line_amount`, the figure the row draws), NULL
  when no line contributes. It is summed in Python, because the amount
  needs the quantity string parsed.
- An open trip goes away with its last item (`trips.prune_if_empty`):
  left alone it would take later taps, then tear off into a purchase with no
  lines. A trip a receipt scan points at stays, like a closed one: that paper
  is a record.
- More than one open trip can exist for a list when a fast clock or a
  timezone change between taps stamped a later boundary. `find_open_trip`
  takes the one with the earliest `tears_off_at`, so the choice is stable and
  a stale future boundary never hides the trip that tears off first.
- A close may name its trip (`purchase_id`). That is how a trip that tore off
  at midnight with nobody closing it gets written down the next morning. A
  named trip that is already closed is refused (`NothingToClose`): it holds a
  total someone confirmed for the lines it had then.
- A close refuses an item that is not in the trip's cart (`NotInTheCart`)
  instead of skipping it, so the ticket filed is the sheet the caller sent.
  A close settles cart items: lines added by hand ride along, but alone they
  close nothing, and the close sheet does not save until it holds a cart
  item.
- A ticket's `opened_at` is its earliest claimed tap. After a split, the trip
  left open takes the earliest tap that stayed on it.
- Races between members closing or opening trips are settled as
  [ADR-022](022-concurrent-writes-meet-at-a-constraint.md) describes.
