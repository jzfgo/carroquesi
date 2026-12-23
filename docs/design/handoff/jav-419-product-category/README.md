# JAV-419 — a product's category in the item sheet (approved 2026-12-22)

Approved frames for showing a product's category in the item sheet (22a),
accepting or dropping the AI's guess, and changing the category from the
closed vocabulary of ADR-025. Designed as a section of the canvas
«CarroQueSí — Diseño de la app» (page «Producto») and copied here verbatim.
Implementation: JAV-419.

Like the rest of this handoff, the frames are spec, not production code: read
the HTML/CSS and match the visual output. They load `./support.js`, but the
viewer script sits one folder up (`../support.js`), so the canvas runtime does
not load here. Open them as plain HTML or read the source. Each frame carries
its own styles. They are drawn from `ItemFichaSheet.css`, with sample data.

## Frames

| File                    | What it shows                                                             |
| ----------------------- | ------------------------------------------------------------------------- |
| `Main.dc.html`          | 1 · AI guess: the name in normal weight, a Sparkles badge for the chevron |
| `Tooltip.dc.html`       | 2 · Tooltip open: «Sugerido por IA», ✕ and ✓                              |
| `Confirmada.dc.html`    | 3 · After ✓ or a pick, not saved; footer «Guardar»                        |
| `OFF.dc.html`           | 4 · Category from the EAN: «de Open Food Facts»                           |
| `Vacia.dc.html`         | 5 · No category, also what ✕ leaves: «Sin categoría»                      |
| `Larga.dc.html`         | 6 · A guess with a long name                                              |
| `Selector.dc.html`      | 7 · Picker: the current one on top, then all, A to Z                      |
| `Buscar.dc.html`        | 8 · Picker: searching                                                     |
| `SinResultados.dc.html` | 9 · Picker: nothing matches                                               |

`canvas.json` keeps the layout and the canvas notes. They are restated below.

## The row

- «Categoría» goes after «Marca»: name, brand and category belong to the
  product, the other fields to the line. It applies to every line of that
  product in the list.
- Any member can edit it.
- **AI guess** (`ai`): weight 400, `--ink-1`. The badge and the tooltip are
  the ones JAV-257 uses for Open Food Facts suggestions (`.ficha__badge`,
  `.ficha__tip`), with `Sparkles` in place of `Lightbulb`. The tooltip does
  not repeat the name, since the row shows it.
- The tooltip does not open by itself, and the badge does not pulse: nothing
  has just arrived.
- **Fact** (`off`, `typed`): weight 500, `--ink-0`, with a chevron. Only `off`
  carries a source note, «de Open Food Facts».
- **None:** «Sin categoría», like «Sin marca». It does not say why: no flag,
  no consent and no answer from the AI look the same.
- Tapping the row opens the picker in every state.

## ✓ and ✕

- ✓ keeps the guess in the draft, as a fact. «Guardar» appears.
- ✕ drops the guess, as it does for Open Food Facts. The badge goes and the
  row reads «Sin categoría». So a guess never looks like a fact (PRODUCT.md,
  principle 5).
- ✕ is not a change: it does not bring up «Guardar» and nothing is sent. The
  guess comes back when the sheet is opened again, because the backend stores
  no refusals.
- An empty category never blocks «Guardar».
- Accepted limit: a guess on a product that fits no category cannot be
  silenced for good. Storing refusals is a separate change, if it proves
  annoying in use. Do not add a «Quitar» here.

## The picker

- A sub-view with a search field and a list. A tap picks and goes back to the
  sheet, like the suggestions in «Renombrar». There is no «Hecho» and no free
  text.
- With no search: the current category on top, under «Sugerida» (with
  `Sparkles`) or «Actual», then all of them, A to Z. With no category there
  is no top block.
- With a search: the ones with a word that starts with each typed word,
  without accents (`foldText`).
- Picking the suggested one is the same as ✓.
- There is no «Quitar»: a category is changed, not cleared.

## Saving

- The category waits in the draft for «Guardar», like the other fields.
  Closing the sheet drops it.
- A confirmed or picked category is saved as `typed`, which neither Open Food
  Facts nor the AI replaces (ADR-025).
- The category is sent only when it was accepted or picked in this draft. If
  the same draft changes the name or the brand, it is written to the new
  product.
- If it was not touched, the rename's own rule decides: the old category is
  copied only to a product that has none (ADR-025). A product that already has
  a category keeps it.

## The «≈» glyph

The category has no sigil in the Smart Input bar. It fills in by itself and
comes from a closed list, so typing it saves nothing. «≈» is not on the
keyboard, so it does not invite anyone to try it, like «Aa». A sigil may make
sense later, to filter or to ask in a chat. It would be `=`, in the sheet and
in the bar at once.

## Not in these frames

The receipt review (13a/13b) does not show the category.
