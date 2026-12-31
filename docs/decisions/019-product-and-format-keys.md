# ADR-019: Name and brand name the product; the EAN names the format

**Status:** Accepted  
**Date:** 2026-11-15 (amended 2026-12-22: the price history covers a category)

## Context

A product comes in formats: a 1,5 L bottle, a pack of 6 × 1,5 L, a 5 L
jug. Each format has its own EAN. Until now the price history grouped by EAN
when the item had one, and by name + brand otherwise. So a scanned item only
saw its own format, and was split from the same product typed by hand.

Lines now carry a pack format (`pack_count`, `pack_content`,
`pack_content_unit`), and prices are compared per kg, per L or per unit of
a pack, like a shelf label. That only helps if one history holds all the
formats. Grouping by EAN works against it.

## Decision

A line carries two keys, with different jobs.

**Name and brand name the product.** The price history and the spend
insights group by them, always, never by EAN. One history spans every
format, and prices are put on one basis (kg, L or ud of a pack). Only the
savings comparison also splits by format
([ADR-023](023-spend-insights-computed-live.md)). An entry
on another basis, or with no format, keeps its own price and stays out of
the minimum and the curve. Kilos and litres are never mixed. Name and brand
compare folded, like the pending guard below: «Plátanos» and «platanos» are
one product. One helper builds the key (`product_key` in
`app/services/fold.py`), and the price history, the insights and
`bought_by_weight` all use it. The price history reads only the item's own
list: another list's prices never show.

**The price history covers the category when there is one** (JAV-400,
amended 2026-12-22). With a category ([ADR-025](025-generic-product-level.md)),
the history holds every product of that category in the list, whatever its
name, brand or format, so two brands of whole milk compare. The source of the
category does not matter: a guess from the AI counts like any other, and the
item sheet marks it as a guess. A wrong guess mixes the history on screen until
someone corrects the category; it changes no stored price. A product with no
category, or with one that is not in the vocabulary, keeps a history of its
own. The product key does not change: it finds the product's category, and it
marks which purchases are this product's (`own`). The measure is the one most
purchases have, and the price of the package counts as one.

**The EAN names the format.** What belongs to the format still keys on the
EAN first (`bought_by_weight`). Scanning an EAN resolves to name, brand and
format. Re-buy keeps the line's EAN and format: the usual case is the same
format again. Changing the format by hand clears the line's EAN, because
that EAN named the old format; a scan in the same request sets the new one.
A missing EAN only costs a lookup; a wrong one would teach the barcode the
wrong format.
A format read off a receipt line fills only a line with no size, and the
line keeps its EAN. That read can come from a fuzzy match, so a wrong match
can give the EAN a wrong format. We accept this: the review shows the read
format before the save, and the case is rare.
A new line with an EAN takes its format from the list's last line with
that EAN. With none, it takes the package size Open Food Facts gives for
the code, when that size is plain («1,5 l», «6 x 33 cl»). The list's
own lines come first: they record what it bought, and Open Food Facts is
crowd-typed.
A new line with no EAN, from any path, inherits one from the same list's
lines of its product (name and brand, folded) when the choice is clear:
the product has one EAN there, or the line has a size and exactly one
EAN was seen with that size. With a size no EAN was seen with, the line
takes the one EAN seen only without a size, unless Open Food Facts gives
that EAN another size. Sizes compare in a base unit, so «50 cl» matches
«500 ml». A size the only EAN contradicts, several EANs and no size, or
a line sold by weight inherit nothing, and neither does a rename
(`services/ean_inheritance.py`). A line sold by weight lends no EAN
either. The inherited EAN brings its format like a scanned one when the
line has no size yet; a size the line already has stays, even a copied
one, since it picked the EAN. The duplicate check ignores the inherited
EAN, as it is a guess: only the EAN the client sent, or the one copied
from the re-bought line, matches a pending line under another name. The
user would not understand a refusal for an EAN they never gave.
A format copied from another line, by EAN or by re-buy, is a guess on the
new line, even when it was typed by hand on the line it came from. A typed
format is protected only on the line it was typed on, so a format typed in
the new line's name («Agua 6x1,5L») still replaces it.

**The container is part of the format.** A format can name its container
(brik, botella, lata…) in `pack.container`, and a format may be a container
alone, with no size. Changing the container by hand is a format change, so
it clears the EAN like any other. The container never changes how the
history groups or the normalised price. A container alone gives no €/L,
€/kg or €/ud: its price is per unit bought, as with no format.
A container-only format counts as having no size when a size is filled.
A receipt, Open Food Facts or a line with the same EAN adds its size and
keeps the container, whatever the container's source, because adding a
size replaces nothing (`fill_size` in `services/pack_from_name.py`, and the
ficha's scan fill). A container that comes with a size fills only an empty
container. The container keeps its own source (`pack_container_source`),
apart from the size's (`pack_source`). A guessed size can join a typed
container and still be replaced later, while the typed container stays
through a rename, a new EAN or a switch to €/kg. A rename that reads a
size but no container keeps the line's container, and so does a new EAN
unless another code gave it. The name parser reads a container only from
its fixed word list, with or without a size, and never when it is the
name's first word («Botella de agua reutilizable» is the product). A
number counts units only before a plural container: «6 latas» is 6 ×
lata, but in «Coca-Cola 33 lata» the 33 stays in the name. «1 lata» is
one unit. A
container typed by hand can be any word: it is only shown.

**A cut from the name can be undone.** Sometimes the word is part of the
product: «Medias de malla» is not «Medias» in a malla. The cut keeps the name
as typed (`name_as_entered`). «Deshacer» (`undo_pack_from_name` on the item
PATCH and on a close line) puts that name back, empties the parts of the
format whose source is the name, and keeps the EAN: it fixes a parser
mistake, it is not a new product. It also sets `pack_from_name_disabled`, so
the parser never cuts that line's name again, on this save or on a later
rename. A rename that cuts nothing forgets `name_as_entered`, so a line
renamed after its cut, or cut before the column existed, has nothing to
undo. An undo with nothing to undo answers 409, on the PATCH and on the
close alike; the close refuses before it writes anything, since a stale draft
would otherwise put the word back in the name and keep it in the format. A
weighed line that drops its format forgets `name_as_entered` too. On a
purchased line the undo is a rename, and moves the line's prices
to the full name's history.

**The pending-duplicate guard stays at name level.** One product, one
pending line, whatever the format. The pending list says what to buy, not
which format. Names compare folded: case and accents ignored, whitespace
collapsed (`find_pending_duplicate` in `app/services/pending_duplicate.py`,
through `fold_name` in `app/services/fold.py`). `addItem` in
`useListItems` repeats that fold to refuse a duplicate before it sends, so
a change to one must change the other. Everything that says what to buy
keys on the folded name alone, without the brand: the guard, autocomplete,
the «elsewhere» match and the due suggestions. A due suggestion that the
guard would refuse is never offered.

## Considered

- **Keep grouping by EAN.** Each format keeps a clean history, but the
  user never sees that the 5 L jug is cheaper per litre, which is the
  point of normalising.
- **A product entity with formats under it.** The right model in the long
  run, but a large change to every write path. Tracked separately.

## Consequences

- Name matching is the weak point, as it already was for unscanned
  items: the fold joins case and accent variants, but two wordings
  («Leche entera» and «Leche entera UHT») still split a history. [ADR-013](013-store-registry.md)
  takes the same stance for stores (deterministic keys, no fuzzy merges),
  for the same reason: a wrong merge silently fuses price histories.
- An EAN shared by two names no longer joins their histories.
- A PATCH that sends `pack` replaces the whole format: a field left out is a
  default, not "keep". Its `pack_source` applies only when the format
  actually changes, so sending a typed format back labelled as a guess never
  lets a later rename replace it. The EAN is compared before the format
  clears it, so a request that sends the same code back has not changed it.
  So a client sends `pack` only when the user changed the format (the close
  sheet's `DraftLine.packEdited`): resending the format a sheet opened with
  would undo a co-shopper's correction and clear the EAN.
- A format read from a name counts only when it is plain
  (`services/pack_from_name.py`). A name with two sizes, a figure grouped in
  thousands («1.000»), a size glued to a letter («B12»), or nothing left once
  the format is out is left alone. A wrong format skews every €/L the
  product shows; a missing one costs nothing. «x 18» after a figure is a size
  («18 x 18 cm»), not a count. Names longer than 200 characters are not
  parsed at all, which bounds the cost of the patterns on free text.
- A receipt's abbreviated text is the weakest read, so it never replaces a
  format the line already has. Open Food Facts' «℮» only says the size is an
  average and is dropped before the size is read.
- A receipt name mapping learned before formats left names may still say
  «Agua 6x1,5L» for an item now called «Agua». The matcher compares both
  without their format.
- `PackFormat` bounds its figures: `count` from 1 to 1000, `content` from
  0.001 to 100,000. A price per L, kg or ud divides by them, and a near-zero
  content would give an infinite price, which no JSON response can carry.
- A weighed line whose quantity is a volume counts its litres as kilos when
  its amount is computed (`quantity.parse_quantity_factor`), as it did before
  formats.
