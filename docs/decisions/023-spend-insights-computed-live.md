# ADR-023: Spend insights are computed live, from what each list knows

**Status:** Accepted  
**Date:** 2026-12-01

## Context

The monthly email and the app both show a list's spending: totals, stores,
products, who asked for what, and where something was cheaper. The data is
uneven. Some trips have a confirmed total and some only have their lines.
Some lines have no price, or a per-kg price with no weight. Old purchased
lines predate trips. A wrong figure in a spending report costs more trust
than a missing one.

## Decision

**One entry point, read-only, computed live.** `compute_report` in
`app/services/insights` builds one list's report for one month. Every
surface renders its records and never recomputes money. Nothing is stored:
a receipt scanned late changes last month's report.

**Python, not SQL.** A line's money needs its free-text quantity parsed
(`services/quantity.py`), which SQL cannot do. So `load_window` loads the
trips and lines once, and every rule runs in memory, in one language. One
load covers the baseline, the five-month trend and the savings window.

**The caller picks the zone.** A month is cut at local midnights: the
owner's zone for the email ([ADR-018](018-scheduled-jobs-via-a-token-guarded-endpoint.md)),
the viewer's in the app. A naive datetime is refused, never read in the
server's zone.

**A line is filed by its trip's day**, not by the time it was tapped. A
back-dated close moves the trip, and every insight must file its lines the
same way. Purchased lines with no trip predate trips; their day and store
cannot be trusted, so no figure uses them. Coverage only counts them.

**A trip's money is its confirmed total**, else the sum of its lines, flagged
`approximate`. Money by store groups by the trip's store, because a confirmed
total belongs to one shop. Savings compare line prices, so they use each
line's own store.

**Comparisons use complete months only.** The baseline is the complete months
among the twelve before the month. A month is complete when it has trips and
every trip has a confirmed total: a line sum would read too low. Empty months
are left out too: a summer away is not a normal month. The year-ago delta needs
that month complete as well. Deltas are fractions, and None when there is
nothing to compare with.

**Products.**

- A product's average is its money per baseline month, with months it was
  not bought counting as zero. Product moves compare against the same
  baseline as the total, so they explain that figure.
- "New" looks at every earlier month in reach, complete or not: a product
  bought in a month with an unconfirmed trip is not new. With no earlier
  month at all, nothing is new.
- The most frequent product counts trips, priced or not; a tie goes to the
  one that cost more.
- A product's quantity is None when a line cannot say it, or when it was
  bought both by weight and by unit.

**Coverage travels with every ranking.** Rankings by product count priced
lines only, so every surface that shows one also shows how many lines were
priced. Each confirmed trip's total is compared with its own lines, rounded
per trip so float noise is not a gap. A higher total (unpriced lines) goes to
`unattributed`; higher lines (discounts the receipt does not itemise) go to
`lines_over`. They stay apart so one trip's gap cannot hide another's. Trips
with no confirmed total cannot tell, so they are left out. With no confirmed
trip at all both are None, because zero would claim a match nobody measured.

**Cheaper elsewhere: when in doubt, say nothing.** A wrong suggestion costs
more trust than a missing one.

- Only this list's own prices count, from the last `window_days`.
- A reduced price never counts, on either side: a one-off markdown is not a
  store being cheaper.
- Prices meet only on the same product in the same pack format
  ([ADR-019](019-product-and-format-keys.md)). A bigger pack is often cheaper
  per litre, and that is not a store being cheaper.
- A format is the pack's unit count, its size and its container. Sizes compare
  in a base unit, so 1000 ml is 1 L, but 2 × 500 g is not 1 kg. A pack's unit
  count alone (a pack of 12) is a format.
- The container must match too: a brik and a bottle of 1 L are two formats. A
  size with a known container never meets the same size with none, because the
  container may differ. Two sizes with no container do meet: most lines name
  none.
- A line with no format is never compared, not even with another one: nobody
  knows whether they are the same size. A container alone counts as no format. So
  does a size or a count written only in the quantity: «12 ud» there says how
  many were bought, not what the pack holds.
- Lines sold by weight need no format. They meet each other by €/kg, and a
  format hidden on one is ignored. They never meet a pack priced per kg.
- The thresholds in `SavingsThresholds` were agreed on real data.

**Markdowns count only lines with an old price** copied from the label
([ADR-017](017-chain-profiles-in-the-backend.md)). The saving is taken from
the rounded totals, so the sentence's subtraction checks out.

## Alternatives considered

- **SQL aggregates.** Faster, but SQL cannot parse a free-text quantity, and
  the rules would be split between two languages.
- **Stored monthly snapshots.** A sent email would match the app forever, but
  a late receipt would never fix the figure. Live is right while lists are
  small.
- **Line sums as the month's money.** Always available, but too low whenever
  a line has no price, which is common.

## Consequences

- A report can change after it was emailed. That is the intended meaning:
  the latest numbers are the right ones.
- Rules about money live in one place. A new surface adds rendering, never
  arithmetic.
- The whole window is in memory. Fine for a list's months; revisit if a
  list grows to many thousands of lines.
