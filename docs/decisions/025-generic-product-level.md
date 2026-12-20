# ADR-025: A generic level for products, from Open Food Facts categories

**Status:** Proposed
**Date:** 2026-12-20

## Context

ADR-019 gives a line two keys: name and brand name the product, the EAN
names the format. Several planned features need a third, wider level, the
generic product: «leche entera» across Pascual and Hacendado. They are a
history by generic product (JAV-400), a comparison across brands (JAV-399),
questions in a chat (JAV-401) and Open Prices without a barcode (JAV-396).

JAV-242 chose Open Food Facts' category taxonomy as that level, not one of
our own. It is Open Prices' `category_tag`, and it comes with every EAN
lookup (`barcode_cache.categories_tags`, JAV-393).

The data in production on 2026-12-20 (5 lists, 1236 bought lines, 449
products):

- Only 13 % of bought lines carry an EAN. Open Food Facts gives a category
  to 78 % of those, so to 10 % of all bought lines. Most lines come from
  receipts and typed names, which have no barcode. The 10 % is an upper
  bound: it counts any tag, and a product keeps only a tag that is in the
  vocabulary below.
- Spelling variants of one product are rare. Products that share a first
  word are almost always different products of one generic («Queso Feta»,
  «Queso cottage»). Aliases are not needed yet.
- No line lacks a format that another line with its EAN has.
- 75 % of bought lines that are not sold by weight have no format, so no
  €/L or €/ud. In the last 30 days it is 59 %: new lines get a format more
  often, from the name, the receipt and Open Food Facts.

So the generic level depends on classifying lines with no EAN. A
cross-brand comparison per litre is also limited by missing formats, not
only by missing categories.

## Decision

### Where the category lives

A per-list product registry, `list_products`: `(list_id, name_folded,
brand_folded)` unique, the two halves of `product_key`
(`app/services/fold.py`), with `category` (an Open Food Facts category
id) and `category_source` (`off`, `ai`, `typed`). Lines keep their text
and resolve to a row through `product_key`, with no foreign key. A rename
moves the line to another row. This is ADR-013's pattern.

It is per list because a product key is a list's own text: «Leche» in one
list need not be «Leche» in another. A shared table keyed by text would
leak one list's naming into another (JAV-242, «each list stays isolated»).
What is objective stays shared and keyed by EAN:
`barcode_cache.categories_tags`, the source of every `off` category.

A row is created when its product first needs a category, not for every
product. A product with no row has no category. A rename to a product key
with no category copies the old key's category and its source to the new
key, so a fixed spelling keeps it, and an `ai` guess stays a guess. A
rename copies, it does not move, and a row that no line names is not
deleted while the list exists. So a product deleted and added again keeps
its category. Deleting a list deletes its rows.

### Which categories

A closed vocabulary of Open Food Facts category ids, a few hundred common
grocery and household categories at one useful depth («en:whole-milks»,
«en:fresh-tomatoes», «en:dishwasher-detergents»). It lives in a
`categories` table: the Open Food Facts id and the Spanish name the app
shows, taken from the taxonomy's own translation. A stored category that
is not in `categories` counts as no category, whatever its source. So
removing an entry writes nothing: its products are asked again.

The first version follows the sections of the most popular Spanish
supermarkets' online shops: they show the depth a shopper uses. Each
section maps to the Open Food Facts id that fits it best. A migration
seeds the table. An admin panel will edit it; until then a change is a
migration too.

- **From an EAN:** `categories_tags` lists a product's category with all
  its parents. The product takes the deepest tag found in the vocabulary.
  None found: no category from Open Food Facts. It is written when a line
  gets the EAN, on add or from its ficha, where the line already takes its
  format from the EAN (ADR-019), and only when that line is the product's
  most recent line whose EAN gives a category (see Precedence). So a
  product scanned today has its category at once. This write needs no flag
  or consent: no data leaves the backend. A refreshed `barcode_cache` entry
  reaches the stored category the next night (step 1 below).
- **From the AI:** the model must choose from the vocabulary (an enum in
  the response schema). It cannot invent a tag.

Using the whole taxonomy was considered. It needs no upkeep, but its
depth varies by product, so two milks could land at different levels, and
a read would have to cut the tree at some depth. The AI also picks better
from a few hundred options than from thousands.

### Precedence

`typed` beats `off` beats `ai`: from the most deterministic source to the
least. A typed category is never replaced. An EAN that gives a category
replaces one from the AI. An `off` category stays when no line carries
its EAN any more. When a product's lines carry several EANs with
different categories, the most recent line whose EAN gives one wins: the
one with the latest `created_at`, which a pending line has too.

### Classifying products with no EAN

The backend classifies once a night, through a second scheduled endpoint,
`POST /internal/products/classify`. It follows ADR-018: the
`X-Trigger-Token` header, with a token of its own
(`CLASSIFY_TRIGGER_TOKEN`; empty = endpoint off), so a deployment can run
the report without classifying. It has its own scheduler entry, which
fires it once a night. Unlike the report, every extra firing costs a full
run of model calls. ADR-018 is amended to name it when this ADR is
accepted.

Each run works in two steps.

1. **Fill from Open Food Facts,** for every list. A product with no
   `typed` category takes the vocabulary tag of its most recent line whose
   EAN has one in `barcode_cache`, over an `ai` guess or an older `off`
   category. This is the backfill for lines that got their EAN before this
   ships, and the catch-up for an EAN that was not cached yet when its line
   got it. No data leaves the backend, so no flag or consent gates it. No
   product with an Open Food Facts category is sent to the AI.
2. **Ask the AI,** only for each list whose owner has the flag and has
   given the consent (the owner decides for the list, as for
   `monthly_report` in ADR-018), and only when `CLASSIFY_MODEL`, the Gemini
   model id, is set (empty = this step off, as with `SMTP_HOST`). With it
   off the step sends nothing and reports nothing, as ADR-018's trigger
   claims nothing while email is off. It sends the names and brands of the
   rest, in batches of at most 100, and gets a category, or none, for each.
   A product is a candidate when one of the list's lines names it, pending
   or bought, and it has no category. A category is written as `ai` only
   if, at the time of the write, the row still has no category or still
   has `ai`. So an `off` or `typed` category stored while the batch runs
   is never overwritten. A «none» writes nothing to `list_products`. The
   first run is the backfill: it finds every product the list already
   has.

Each batch commits on its own. A run cut short, by Cloud Run's request
limit or anything else, keeps what it wrote, and the next one goes on from
there. Two overlapping runs may send the same products twice. Their writes
converge through the precedence, and when both answer `ai` for the same
product, the later write wins. The cost is a repeated run, not wrong
data. That is why there is no ledger like ADR-018's `report_runs`: a
ledger guards a side effect that cannot be undone, such as an email sent.

A failed batch writes nothing. A typed transient signal (HTTP 429 or 5xx,
a malformed or cut-off response) is retried twice, with backoff, the rule
ADR-004 and ADR-010 follow. When those retries are used up on a 429 or a
5xx, the next night tries again: the fault is the service's, not the
batch's. When they are used up on a malformed or cut-off response, or the
model gives a verdict on the input (a safety block), the batch splits in
two and each half is sent, down to a single product. A cut-off depends on
the batch's size, so a smaller one gets through. A single product that
still fails stays with no category and is tried again the next night. So
one bad name, or one batch too large, never blocks its list.

Every failure is logged with the list id, the count and the reason, never
with names. A product the AI could not place, by a «none» or by a
single-product failure, is also recorded in the database and reported by
email to the app's administrators (the addresses in
`ADMIN_NOTIFICATION_EMAIL`), names included, so they can fix the cause:
the vocabulary, the prompt, or the name. The record holds only products
the AI could not place, and only in lists whose current owner has the
flag and the consent. A batch left pending after a 429 or a 5xx is not
reported: the fault is the service's. How the record is kept and when the
email goes out is left to the implementation plan.

The model is Gemini, called from the backend, behind one service module.
This is a new backend dependency, with its service credential in Cloud
Run. ADR-004 called Gemini from the browser to keep the large receipt
image off the backend and the API key out of the bundle. Neither applies
here: a batch of names has no image, and the key stays server-side. The
browser call has an on-device fallback; a backend call has none, and that
is accepted. ADR-004 gets a line pointing here when this ADR is accepted,
since it is no longer the only record of how Gemini is called. A backend
call also lets a self-hosted deployment bring its own model later. It
stays one AI provider.

Options considered:

1. **In the receipt parse.** Add `category` to each line of the receipt
   schema. It covers only receipt lines, it classifies a line where the
   category belongs to the product, and it makes the receipt review
   heavier.
2. **A batch from the browser,** when a member opens the list. It depends
   on someone opening the app and spends their data and battery.
3. **At add time.** One call per new product. Many calls, and every add
   waits on, or races with, a model.

The batch needs its own feature flag and a consent text: it sends product
names, not a receipt. The consent is the owner's, stored on `users` beside
`receipt_consent`, with its date, as ADR-004 records consent. The consent
text says it covers every product in the list, including those other
members typed. It also says that only the products the AI could not
place are reviewed by hand: the app's administrators may see their names
and analyse them, also with AI tools, to fix the cause. No other product
is reviewed. After an ownership transfer, step 2 stops for the list until
the new owner consents. A declined consent stops future runs and keeps
the `ai` guesses already stored: consent gates future processing, not
history (ADR-004). The list's products do leave the record of unplaced
products.

### Review

Principle 5 says imperfect AI output stays behind human review. A category
from the AI is stored with `category_source = ai` and shown as a guess
wherever it shows, until a member confirms it or types another one. A
confirmation sets `typed`. Nothing waits for review: the history by
generic product can use guesses, and it says so.

In a second step, guesses are confirmed one at a time where the product
already shows: its ficha, or a line in the receipt review («¿Leches
enteras? Sí · Cambiar»). Guesses become facts over time, and nobody sits
down to review.

Options considered:

- **A blocking review sheet.** Nothing is used until each category is
  confirmed. Rejected: the first run alone finds hundreds of products,
  and a non-technical household will not review them (principle 4).
- **Silent use, with no marking.** Rejected: it shows a guess as a fact
  (principle 5).
- **Accept by confidence.** Rejected: the confidence a model states is
  not reliable, and it adds a branch.

The confirmation surfaces are not designed yet. They need a design pass
before JAV-400.

### Formats

Nothing new. A format still belongs to the line (ADR-019), and the share
of lines with one grows with each new source. A comparison across brands
uses only lines with a format, and says how many it left out.

Copying a format from another line of the same product was considered.
It would reach 86 of the 922 lines with no format, and ADR-019 treats
such a copy as a guess, because formats change between purchases. Not
worth a new rule.

## Consequences

- Two new tables, `list_products` and `categories`, plus a record of the
  products the AI could not place (its shape is left to the plan), and a
  consent column with its date on `users`. No change to `list_items`.
- A second scheduled endpoint, with its own token and scheduler entry
  (ADR-018).
- One new AI path, server-side, with a flag and a consent text of its own.
- Categories reach products with no EAN, so JAV-400 can start.
- An AI category is a guess until confirmed, so every surface that shows
  one has a second state to draw.
- The vocabulary is ours to maintain, from the admin panel once it
  exists. A product that fits none of its categories stays uncategorised
  until the vocabulary grows, and is sent to the AI again every night.
  That cost is accepted.
- A new backend dependency on Gemini. Receipt parsing still runs in the
  browser; moving it is a separate decision (ADR-004).
- AGENTS.md is updated once this is accepted: the new tables and the
  consent column in Core Data Model, the classify endpoint in Scheduled
  jobs, the nightly report to `ADMIN_NOTIFICATION_EMAIL` in Email, and the
  `CLASSIFY_TRIGGER_TOKEN` and `CLASSIFY_MODEL` settings.
- **Watch:** the vocabulary is an enum in the response schema, so a few
  hundred ids make a large schema. If Gemini's schema limits refuse it,
  batches get smaller, or the vocabulary is sent in the prompt and checked
  on the way back.
- **Watch:** if the products the AI answers «none» for grow, skip them
  until a vocabulary entry is added. That needs markers.
