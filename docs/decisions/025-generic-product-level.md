# ADR-025: A generic level for products, from Open Food Facts categories

**Status:** Accepted, amended 2026-12-21 after the pilot  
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

*(Amended 2026-12-21: the pilot found grocery categories that Open Food
Facts lacks. The vocabulary now also takes ids from the other Open\*Facts
taxonomies and a few of our own; see Which categories. Open Food Facts
stays the main source, and the only one Open Prices takes.)*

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
(`app/services/fold.py`), with `category` (an id from the vocabulary
below) and `category_source` (`openfoodfacts`, `ai`, `typed`). Lines keep their text
and resolve to a row through `product_key`, with no foreign key. A rename
moves the line to another row. This is ADR-013's pattern.

It is per list because a product key is a list's own text: «Leche» in one
list need not be «Leche» in another. A shared table keyed by text would
leak one list's naming into another (JAV-242, «each list stays isolated»).
What is objective stays shared and keyed by EAN:
`barcode_cache.categories_tags`, the source of every `openfoodfacts` category.

A row is created when its product first needs a category, not for every
product. A product with no row has no category. A rename to a product key
with no category copies the old key's category and its source to the new
key, so a fixed spelling keeps it, and an `ai` guess stays a guess. A
rename copies, it does not move, and a row that no line names is not
deleted while the list exists. So a product deleted and added again keeps
its category. Deleting a list deletes its rows.

### Which categories

A closed vocabulary of category ids, a few hundred common grocery and
household categories at one useful depth («en:whole-milks»,
«en:fresh-tomatoes», «en:dishwasher-detergents»). It lives in a
`categories` table: the id, the Spanish name the app shows, and the
taxonomy the id comes from (`taxonomy`: `food`, `products`, `beauty`,
`petfood` or `cqs`). These names differ from `category_source`, where
`openfoodfacts` means «from an EAN lookup», whatever taxonomy the id is in.

*(Amended 2026-12-21: the Open Food Facts food taxonomy has no
household, hygiene or pet categories. So an id may come from any of the
four Open\*Facts taxonomies (food, products, beauty, pet food), with
their Spanish name. A category none of them has gets an id of our own,
with the `cqs:` prefix, so it is never taken for a taxonomy id. Of the
pilot's 393 ids, 340 came from the food taxonomy, 20 from Open Products
Facts and Open Beauty Facts, and 33 from none. A closer look found most
of those 33 in a taxonomy under another name; the seeded vocabulary has
7 `cqs:` ids. Open Prices takes only
food taxonomy ids, so JAV-396 sends only those. All four taxonomies
share one id space, and `categories.id` is unique. Most ids start with
`en:`, but an id keeps the prefix its taxonomy gives it (`es:cava`,
`xx:tofu`), since that is the string `categories_tags` holds. So an id found in
more than one taxonomy is stored once, under `food` when the food
taxonomy has it, since that is the one Open Prices takes, else under the
first taxonomy that has it, in the order above.)*

A taxonomy's Spanish name is used unless it is wrong («Salmóns»). Then
the `categories` row holds the corrected name; no other field is needed.
A stored category that is not in `categories` counts as no category,
whatever its source. So removing an entry writes nothing: its products
are asked again, those chosen by hand included. The exception is an entry
that means the same as another one: its products move to that one, so a
choice made by hand is kept.

The first version follows the sections of the most popular Spanish
supermarkets' online shops: they show the depth a shopper uses. Each
section maps to the vocabulary id that fits it best: an Open\*Facts id,
or a `cqs:` one when none fits. A migration seeds the table. An admin
panel will edit it; until then a change is a migration too.

*(Amended 2026-12-21, JAV-420: the vocabulary was checked against the
online sections of five chains: Consum, Dia, Carrefour, Alcampo and
Mercadona. The comparison, section by section, is in
[Categorías de CarroQueSí frente a los supermercados](https://claude.ai/artifact/TD122FoVZFdLPzqtGQU5RR).
It added 142 categories, mostly household, hygiene and pets, and split
those too coarse to compare prices (dried and cooked pulses, dry and
wet pet food). It removed 12 that overlapped others and renamed 5.
The vocabulary has 523 entries, 25 of them `cqs:`. The same migration
deleted every `ai` guess, so the nightly classify asks again: it only
asks about products with no category.)*

A category is too broad when its products do not replace each other at
home: its price history then shows a change of product as a change of
price. It is split when at least one of the parts is bought more than
once; otherwise there is no price to follow.

*(Amended 2026-12-22, JAV-434: the rule above, applied to the products
the pilot lists hold. The vocabulary has 528 entries, 28 of them `cqs:`.)*

| Category | Decision |
| -- | -- |
| Limpiadores del hogar | Replaced by «Limpiadores multiusos». JAV-420 had already given every other use its own category. A product set to it by hand has no category until it is placed again |
| Papelería | «Papel de regalo» and «Libros para colorear y de pegatinas» split off. Office supplies stay together: nobody follows the price of a stapler |
| Carne de vacuno | «Filetes de vacuno», «Solomillo, entrecot y chuletón» and «Vacuno para guisar» split off. It stays for the other cuts |
| Comida para gatos | Left. JAV-420 split it into dry, wet and treats; it stays for names that do not say which |
| Huevos | «Huevos de gallina» removed: it is the same product, and it cut the history in two. Egg whites are apart since JAV-420 |
| Cepillos de dientes | «Cepillos de dientes infantiles» split off |
| Hamburguesas | Left: they replace each other and their prices are close |

The backend guesses a category from one of two places:

- **From an EAN:** `categories_tags` lists a product's category with all
  its parents. The product takes the last tag, in the list's own order,
  that is in the vocabulary. None found: no category from the EAN
  lookup. *(Amended 2026-12-21: this replaces «the deepest tag». A
  product's tags often lie in several branches, so «the deepest» needs a
  rule to break ties. In the pilot, the last tag in the list's order
  agreed with the AI for 73 % of 60 products, the deepest in the tree for
  60 %. It also needs no stored tree.)* It is written when a line
  gets the EAN: on add or from its ficha, where the line already takes its
  format from the EAN (ADR-019), on a re-buy, and on a close's or a
  receipt's new line. The category written is
  the one of the product's most recent line whose EAN gives one (see
  Precedence), which may be another line than the one that got the EAN. So a
  product scanned today has its category at once. This write needs no flag
  or consent: no data leaves the backend. A refreshed `barcode_cache` entry
  reaches the stored category the next night (step 1 below).
- **From the AI:** the model must choose from the vocabulary (an enum in
  the response schema). It cannot invent a tag. *(Amended 2026-12-21: the
  enum holds short codes, `c0`, `c1` …, and the prompt holds the table of
  code and Spanish name. The backend maps each code back to its id.
  Gemini refused an enum of the real ids above about 100 to 200 entries;
  the limit is the schema's size, and 800 short codes pass.)*

Using the whole taxonomy was considered. It needs no upkeep, but its
depth varies by product, so two milks could land at different levels, and
a read would have to cut the tree at some depth. The AI also picks better
from a few hundred options than from thousands.

### Precedence

`typed` beats `openfoodfacts` beats `ai`: from the most deterministic source to the
least. A typed category is never replaced. An EAN that gives a category
replaces one from the AI. An `openfoodfacts` category stays when no line carries
its EAN any more. When a product's lines carry several EANs with
different categories, the most recent line whose EAN gives one wins: the
one with the latest `created_at`, which a pending line has too.

*(Amended 2026-12-21: in the pilot, where the `openfoodfacts` category and the AI
disagreed, the AI was better in about 11 of 16 products. The order stays
for now: only about 10 % of lines get a category from their EAN, so this
touches 2 to 3 % of them, and an `openfoodfacts` category needs no consent and is
not a guess. Revisit it with JAV-400's data.)*

### Classifying products with no EAN

The backend classifies once a night, through a second scheduled endpoint,
`POST /internal/products/classify`. It follows ADR-018: the
`X-Trigger-Token` header, with a token of its own
(`CLASSIFY_TRIGGER_TOKEN`; empty = endpoint off), so a deployment can run
the report without classifying. It has its own scheduler entry, which
fires it once a night. Unlike the report, every extra firing costs a full
run of model calls. ADR-018 names it in an amendment.

Each run works in two steps.

1. **Fill from the EAN lookup,** for every list. A product with no
   `typed` category takes the vocabulary tag of its most recent line whose
   EAN has one in `barcode_cache`, over an `ai` guess or an older `openfoodfacts`
   category. This is the backfill for lines that got their EAN before this
   ships, and the catch-up for an EAN that was not cached yet when its line
   got it. No data leaves the backend, so no flag or consent gates it. No
   product with a category from its EAN is sent to the AI.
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
   has `ai`. So an `openfoodfacts` or `typed` category stored while the batch runs
   is never overwritten. A «none» writes nothing to `list_products`. The
   first run reaches every product the list already has.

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
one bad name, or one batch too large, never blocks its list. A batch
splits at most 16 times, enough to isolate one or two bad names among
100; the parts left unsplit wait for the next night like a single failed
product. *(Amended 2026-12-21: with no cap, one bad batch could make
hundreds of calls.)*

A run also has a time budget of 280 seconds, counted from the request's
start, below the 300 seconds Cloud Run and Cloud Scheduler give the
request. No call, retry included, starts if its pause plus the client
timeout (90 seconds) would end past it. The batch that hits the budget
writes nothing and logs `out_of_time`, and the run stops, as it does on
a 429 or 5xx. *(Amended 2026-12-21: a long run could outlive the request
and leave a 504 in the scheduler's log.)*

Each batch writes one log line: the list id, how many products were sent,
placed, answered «none» and failed, and the reason of a failure. When
the batch stops the run, the line also gives the reason of any attempt
that failed before it. Never names. *(Amended 2026-12-21: this replaces
a database record of the products the AI could not place and a nightly
email of their names to the administrators. In the pilot no batch
failed and 1 % of products got «none», so the log is enough until those
numbers grow.)*

The model is Gemini, called from the backend, behind one service module.
This is a new backend dependency, with its service credential in Cloud
Run. ADR-004 called Gemini from the browser to keep the large receipt
image off the backend and the API key out of the bundle. Neither applies
here: a batch of names has no image, and the key stays server-side. The
browser call had an on-device fallback; a backend call has none, and that
is accepted. *(Amended 2026-12-24: receipts are read on the backend too,
ADR-004.)* *(Amended 2026-12-21: the canonical deployment uses
`gemini-helium` on Vertex AI, which answers only in the `global` region,
so names may be processed outside the EU. The consent text says so. The
region is set with the client library's own settings, not one of ours.)*
*(Amended 2026-12-21: the call keeps the model's default thinking. At
its minimum a batch of 100 took 12 to 16 s instead of 32 to 38 s, but 17
of 200 products changed category, most for the worse, and it answered
«none» less when unsure: cat litter as cat food, a sponge as shower gel.
After the first run each night sends few products, so speed matters
less than the guess.)*
ADR-004 points here in an amendment, since it is no longer the only
record of how Gemini is called. A backend call also lets a
self-hosted deployment bring its own model later. It stays one AI
provider.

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
members typed, and that the names may be processed outside the EU.
*(Amended 2026-12-21: the outside-the-EU clause is new. The clause that
let administrators see and analyse the names of unplaced products is
gone, with the record and the email it served.)* After an ownership
transfer, step 2 stops for the list until the new owner consents. A
declined consent stops future runs and keeps the `ai` guesses already
stored: consent gates future processing, not history (ADR-004).

### Review

Principle 5 says imperfect AI output stays behind human review. A category
from the AI is stored with `category_source = ai` and shown as a guess
wherever it shows, until a member confirms it or types another one. A
confirmation sets `typed`. Nothing waits for review: the history by
generic product can use guesses, and it says so.

Guesses are confirmed one at a time where the product already shows: its
item sheet (JAV-419). A «Categoría» row shows the guess behind a Sparkles
badge; ✓ confirms it, ✕ hides it until the sheet opens again, and a picker
changes it. The receipt review does not show the category. Guesses become
facts over time, and nobody sits down to review.

Options considered:

- **A blocking review sheet.** Nothing is used until each category is
  confirmed. Rejected: the first run alone finds hundreds of products,
  and a non-technical user will not review them (principle 4).
- **Silent use, with no marking.** Rejected: it shows a guess as a fact
  (principle 5).
- **Accept by confidence.** Rejected: the confidence a model states is
  not reliable, and it adds a branch.

A refusal is not stored, so a dropped guess comes back on the next open.
Storing one is a separate change, if it proves annoying in use.

### Formats

Nothing new. A format still belongs to the line (ADR-019), and the share
of lines with one grows with each new source. A comparison across brands
uses only lines with a format, and says how many it left out.

Copying a format from another line of the same product was considered.
It would reach 86 of the 922 lines with no format, and ADR-019 treats
such a copy as a guess, because formats change between purchases. Not
worth a new rule.

## Consequences

- Two new tables, `list_products` and `categories`, and a consent column
  with its date on `users`. No change to `list_items`.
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
- A new backend dependency on Gemini. Receipt parsing shares it
  (ADR-004).
- AGENTS.md is updated as each piece ships: the new tables and the
  consent column in Core Data Model, the classify endpoint in Scheduled
  jobs, and the `CLASSIFY_TRIGGER_TOKEN` and `CLASSIFY_MODEL` settings.
- **Watch:** the enum of short codes grows with the vocabulary. 800 codes
  passed in the pilot. Past Gemini's schema limit, the vocabulary goes in
  the prompt only and the answer is checked on the way back.
- **Watch:** if the products the AI answers «none» for grow, skip them
  until a vocabulary entry is added. That needs markers.
- **Watch:** lists go in id order, and «none» and failed products are
  sent again every night. If the first lists keep a run busy until Cloud
  Run stops it, the later ones never get a turn. Then rotate the first
  list by date.
