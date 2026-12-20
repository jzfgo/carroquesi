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
  receipts and typed names, which have no barcode.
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

A per-list product registry, `list_products`: `(list_id, product_key)`
unique, with `category` (an Open Food Facts category id) and
`category_source` (`off`, `ai`, `typed`). Lines keep their text and resolve
to a row through `product_key` (`app/services/fold.py`), with no foreign
key. A rename moves the line to another row. This is ADR-013's pattern.

It is per list because a product key is a list's own text: «Leche» in one
list need not be «Leche» in another. A shared table keyed by text would
leak one list's naming into another (JAV-242, «each list stays isolated»).
What is objective stays shared and keyed by EAN: `barcode_cache.category`.

A row is created when its product first needs a category, not for every
product. A product with no row has no category. A rename to a product key
with no category copies the old key's category to the new key, so a fixed
spelling keeps it.

### Which categories

A closed vocabulary of Open Food Facts category ids, a few hundred common
grocery and household categories at one useful depth («en:whole-milks»,
«en:fresh-tomatoes», «en:dishwasher-detergents»). Every stored category is
in it. It lives in a `categories` table: the Open Food Facts id and the
Spanish name the app shows, taken from the taxonomy's own translation.

The first version follows the sections of the most popular Spanish
supermarkets' online shops: they show the depth a shopper uses. Each
section maps to the Open Food Facts id that fits it best. A migration
seeds the table. An admin panel will edit it; until then a change is a
migration too.

- **From an EAN:** `categories_tags` lists a product's category with all
  its parents. The product takes the deepest tag found in the vocabulary.
  None found: no category from Open Food Facts.
- **From the AI:** the model must choose from the vocabulary (an enum in
  the response schema). It cannot invent a tag.

Using the whole taxonomy was considered. It needs no upkeep, but its
depth varies by product, so two milks could land at different levels, and
a read would have to cut the tree at some depth. The AI also picks better
from a few hundred options than from thousands.

### Precedence

`typed` beats `off` beats `ai`: from the most deterministic source to the
least. A typed category is never replaced. An EAN
that gives a category replaces one from the AI. When a product's lines
carry several EANs with different categories, the most recent line wins.

### Classifying products with no EAN

The backend classifies, in the scheduled job (ADR-018), once a night. For
each list whose flag and consent allow it, it sends the names and brands
of the products with no category, in batches of at most 100, and gets a
category, or none, for each. It writes them as `ai`, never over `off` or
`typed`. A batch that fails writes nothing and the next night retries it.
The first run is the backfill: it finds every product already bought.

The model is Gemini, called from the backend, behind one service module.
This is a new backend dependency, with its service credential in Cloud
Run. ADR-004 called Gemini from the browser to allow on-device inference,
which no longer matters. A backend call also lets a self-hosted deployment
bring its own model later. It stays one AI provider.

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
names, not a receipt.

### Review

Principle 5 says imperfect AI output stays behind human review. A category
from the AI is stored with `category_source = ai` and shown as a guess
wherever it shows, until a member confirms it or types another one. A
confirmation sets `typed`. Nothing waits for review: the history by
generic product can use guesses, and it says so.

Next, guesses are confirmed one at a time where the product already
shows: its ficha, or a line in the receipt review («¿Leches enteras? Sí ·
Cambiar»). Guesses become facts over time, and nobody sits down to review.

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

- Two new tables, `list_products` and `categories`. No change to
  `list_items`.
- One new AI path, server-side, with a flag and a consent text of its own.
- Categories reach products with no EAN, so JAV-400 can start.
- An AI category is a guess until confirmed, so every surface that shows
  one has a second state to draw.
- The vocabulary is ours to maintain, from the admin panel once it
  exists. A product that fits none of its categories stays uncategorised
  until the vocabulary grows.
- A new backend dependency on Gemini. Receipt parsing still runs in the
  browser; moving it is a separate decision (ADR-004).
