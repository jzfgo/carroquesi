# JAV-351 — item sheet: no subtitle, icons on the fields (exploration, 2026-12-19)

Frames for two changes to the item sheet (22a). One is decided: the header
loses its subtitle. The other is still open: whether the «Producto» fields get
a leading icon or glyph. Designed as a section of the canvas «CarroQueSí —
Diseño de la app» (page «Producto») and copied here verbatim. Implementation:
JAV-351.

Like the rest of this handoff, the frames are spec, not production code: read
the HTML/CSS and match the visual output. They load `./support.js`, but the
viewer script sits one folder up (`../support.js`), so the canvas runtime does
not load here. Open them as plain HTML or read the source. Each frame carries
its own styles; there is no shared stylesheet. The frames are drawn from the
tokens and styles in `ItemFichaSheet.css`, with sample data.

## Frames

| File                 | What it shows                                                           |
| -------------------- | ----------------------------------------------------------------------- |
| `Main.dc.html`       | A · Item sheet with no subtitle and no icons                            |
| `IconosInk3.dc.html` | B · Lucide icons before the field labels, in `--ink-3`                  |
| `IconosInk2.dc.html` | C · The same icons in `--ink-2`                                         |
| `Sigilos.dc.html`    | D · The Smart Input Bar's sigils as glyphs, in `--font-mono`, `--ink-2` |

`canvas.json` keeps the layout and the canvas note. The note is restated below.

## Decided: no subtitle

The header shows only the product name. The line under it («Marcilla · en
Mercadona y Carrefour») repeats the Marca and Tiendas rows of «Producto»,
where those values are also edited. All four frames show the header without
it.

- The gap from the header to the first block (last price or history) stays
  `GROUP_GAP` (24px), now measured from the title.
- `.ficha__subtitle` stays in the stylesheet: the barcode sub-view uses it
  («Código de barras»).
- `frontend/tests/item-ficha-grid.spec.ts` measures `GROUP_GAP` from
  `.ficha__subtitle` in two tests: the full geometry test and «a ficha with no
  last price keeps the group gap». Both move to `.ficha__title`. This holds
  whatever is decided about the icons.

## Open: icons or glyphs on the fields

**Glyphs per variant.**

| Field    | B and C (Lucide) | D (sigil) |
| -------- | ---------------- | --------- |
| Nombre   | `Tag`            | «Aa»      |
| Marca    | `Stamp`          | `#`       |
| Cantidad | `Layers`         | `+`       |
| Formato  | `Package`        | `*`       |
| Tiendas  | `Store`          | `@`       |
| Código   | `Barcode`        | `\|`      |

`Hash` is not used for Cantidad: `#` is the brand sigil in the Smart Input Bar.
The sigils come from `frontend/src/lib/parseInput.ts`. The name has no sigil,
so «Aa» in D stands for plain text, not for something to type.

**Grid.** In B, C and D the glyph starts on the 16px gutter, in an 18px
column. The label starts 10px after it (`--ficha-gap`), at 44px. Lucide icons
are 18px with a 1.75px stroke. Sigils are 17px, and «Aa» is 14px so it fits
the column. The 34px leading column of product rows is not used: the sheet has
no thumbnail to align with. Values, chevrons and the scan button keep their right edge. The label
column gives up 28px (18 + 10), so a long value wraps sooner.

**Proposal: drop the icons.** The reasons, from the canvas note:

- B, C and D move the labels to 44px only in «Producto». The title, the
  eyebrows, «Historial» and «Rastro» stay at 16px. That is two text columns in
  one sheet (_The implicit grid_).
- Each icon repeats the word next to it. With six rows, it does not help
  anyone find a field.
- Código would show `Barcode` (decoration) and `ScanBarcode` (a button) in
  the same row.
- `--ink-3` is for borders, not text. `--ink-2` competes with the labels
  (`--ink-1`).
- D teaches the input bar's syntax, but «Aa» is not a sigil, and «+» reads as
  «add».

## What the decision changes in the design system

Neither `DESIGN.md`, `PRODUCT.md` nor `.impeccable/design.json` mentions the
subtitle, so removing it changes no doc.

If the icons are dropped: add a _Don't_ to `DESIGN.md` so the idea is not
reopened, and regenerate `.impeccable/design.json` with Impeccable.

If the icons are kept, in the same PR:

- _The Grayscale Ink Rule_ gets an exception: a glyph before a field label is
  neither content nor a control.
- _The implicit grid_ (_Leading column_, _Text column_) gets the sheet's
  exception: 16 · 18 · 10, label at 44px.
- With `--ink-3`, state that it is allowed for a decorative glyph. With D,
  state that the glyphs are `--font-mono` characters, and that the Smart Input
  Bar section must list the sheet as a second place that shows the sigils.
- `.impeccable/design.json` is regenerated, and
  `frontend/tests/item-ficha-grid.spec.ts` asserts the leading column and the
  label's x.
