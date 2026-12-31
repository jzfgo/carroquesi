# Claude Design handoff — canonical for the redesign

This directory holds the approved design handoff exported from Claude Design
(claude.ai/design), project **«Design system polish and simplification»**,
exported 2026-08-03 (frames) / 2026-08-06 (bundle refresh).

**This handoff is the canonical visual reference for the 2026-08 redesign.**
[DESIGN.md](../../../DESIGN.md) is a summary derived from it — when the two
disagree, the frames here win, except on the points DESIGN.md lists under
[Where this file wins over the handoff](../../../DESIGN.md#where-this-file-wins-over-the-handoff).

## Contents

- `CarroQueSí - Handoff (aprobados).dc.html` — **the entry point.** Only the
  approved frames, grouped by area, with archive links into the full project
  file. Frame ids (13a, 21b, 30a, …) are the ones AGENTS.md and tickets cite.
- `CarroQueSí - UI Polish.dc.html` — the full working project the approved
  frames link into (earlier iterations, archived options).
- `github.md` — screen → code map and sync log from the design sessions.
- `_ds/` — the design-system bundle (tokens, `colors_and_type.css`) the frames
  import.
- `assets/`, `frontend/src/assets/` — images the frames reference (paths are
  load-bearing; don't move them).
- `support.js` — the export's viewer script.
- `jav-224-monthly-report/` — approved frames for the monthly spend report
  email, its opt-out pages and the in-app setting (2026-11-05). Its own
  README restates the copy templates and the rules the frames encode.
- `jav-225-weighed-label/` — approved frames for scanning a weighed-goods
  label at close, with and without a receipt (2026-11-10). Its README
  restates the rules the frames encode.
- `jav-226-markdowns/` — approved frames for reduced prices: the row
  marker, the item sheet and history, entering the old price by hand, and
  the report block (2026-11-12). Its README restates the rules the frames
  encode, including the «3,05 €» price format.
- `jav-227-pack-format/` — approved frames for a line's pack format
  («6 × 1,5 L»): the bought row, the item sheet, the price history in €/L
  with mixed formats, and correcting the format in 10d/13b (2026-11-15). Its
  README restates the rules the frames encode.
- `jav-257-scan-from-ficha/` — approved frames for adding or correcting a
  line's barcode from the item sheet: scanning or typing it, filling empty
  fields from Open Food Facts, and the catalogue's suggestions on fields that
  already have a value (2026-11-20). Its README restates the rules, and one
  change made after approval.
- `jav-246-pending-format/` — approved frames for showing a line's pack
  format on pending (30a) and in-cart (33a) rows, with the quantity column
  unchanged (2026-11-21). Its README restates the rules the frames encode.
- `jav-245-container/` — approved frames for the container as part of the
  pack format («6 × 1,5 L · botella», «brik» alone): the bought row, the item
  sheet, the price history, and the container field with its suggestion
  popover in 10d/13b (2026-12-12). Its README restates the rules the frames
  encode.
- `jav-327-undo-pack-from-name/` — approved frames for undoing a format the
  name parser took out of the name: the «Deshacer» link next to the source
  note in the item sheet (22a) and in 10d, and both screens after undoing
  (2026-12-13). Its README restates the rules the frames encode.
- `jav-351-ficha-field-icons/` — frames for the item sheet (22a) without
  its subtitle (decided), and four options for an icon or glyph before each
  «Producto» field label (open: the proposal is to drop them) (2026-12-19).
  Its README restates the rules and what each outcome changes in the design system.
- `jav-419-product-category/` — approved frames for a product's category in
  the item sheet (22a): the AI's guess with its badge and tooltip, a category
  from Open Food Facts, no category, and the picker over the closed
  vocabulary (2026-12-22). Its README restates the rules the frames encode.
- `jav-400-category-price-history/` — approved frames for the price history by
  category: the item sheet's price block (22a), the history by store and by
  brand with its chart, the format filter, and an animated prototype
  (2026-12-22). Its README restates the rules the frames encode.
- `jav-433-price-line-field/` — approved frames for the price of a bought line
  as one more field of the item sheet (22a): its block, with and without a
  price, and the editor per unit and per kilo (2026-12-22). Its README restates
  the rules the frames encode.
- `jav-487-delete-purchase/` — approved frames for deleting a saved purchase
  from «Corregir la compra»: the button under «Guardar cambios», and the
  confirmation, also for an empty purchase (2026-12-27). Its README restates
  the rules the frames encode.
- `jav-488-archive-lists/` — approved frames for archiving and unarchiving a
  list: home, list options, «Archivadas» and the toast (2026-12-27). Its README
  restates the rules the frames encode.
- `jav-234-close-and-review/` — one set of shared parts for closing a trip
  (10b/10d) and reviewing a receipt (13a/13b) (2026-11-11). It replaces those
  frames' header, table head, rows, total, help text, save button and
  line-detail styling. Its README lists each shared part.
- `BUNDLE-README.md` — the exporter's own README, kept as shipped.

## Provenance and pruning

Committed as static files, verbatim from the export, except:

- macOS junk removed (`.DS_Store`, AppleDouble files, `.thumbnail`) and
  NFD-normalized duplicate filenames dropped (byte-identical to the NFC ones
  kept).
- `design_handoff_carroquesi_ui/` (an older, superseded export of the same
  project) and `uploads/` (unreferenced sketches) were not committed.
- Frame 20a's note gained one sentence after approval (2026-11-25): a
  scanned own brand comes in with its chain, since the right store matters
  more than landing at the tail of «Sin tienda».

The frames are prototypes, not production code: read the HTML/CSS as spec and
match the visual output. Viewing them in a browser needs network access
(Google Fonts, lucide from unpkg).
