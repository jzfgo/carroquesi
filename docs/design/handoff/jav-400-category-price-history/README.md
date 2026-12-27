# JAV-400 — price history by category (approved 2026-12-22)

Approved frames for the price block of the item sheet (22a) and the history it
opens. The history covers a category («Leche entera»), across brands, formats
and stores, instead of one product. Designed as a section of the canvas
«CarroQueSí — Diseño de la app» (page «Producto») and copied here.
Implementation: JAV-400.

Like the rest of this handoff, the frames are spec, not production code: read
the HTML/CSS and match the visual output. Each frame carries its own styles.
Data is real, from one list, on 2026-12-22.

## Frames

| File                         | What it shows                                                  |
| ---------------------------- | -------------------------------------------------------------- |
| `ficha.dc.html`              | 1 · Item sheet: the product's last price, the category's chart |
| `ficha-3-meses.dc.html`      | 2 · Item sheet, less than 3 months of data                     |
| `por-tienda.dc.html`         | 3 · By store, 1 year                                           |
| `por-tienda-3-meses.dc.html` | 4 · By store, 3 months (15-day steps)                          |
| `por-tienda-1-mes.dc.html`   | 5 · By store, 1 month (daily)                                  |
| `por-tienda-oscuro.dc.html`  | 6 · 3 in dark                                                  |
| `por-marca.dc.html`          | 7 · By brand, 1 year                                           |
| `por-marca-oscuro.dc.html`   | 8 · 7 in dark                                                  |
| `formatos.dc.html`           | 9 · Choosing formats: the list open, two ticked                |
| `un-formato.dc.html`         | 10 · One format chosen: 1 L                                    |
| `cervezas.dc.html`           | 11 · Purchases with no price per litre, in grey                |
| `hamburguesas.dc.html`       | 12 · Per unit; no brands, so no control                        |
| `limpiadores.dc.html`        | 13 · Per unit, by brand, mixed products                        |
| `papel-de-cocina.dc.html`    | 14 · One written brand, so no control                          |
| `prototipo.dc.html`          | 15 · Animated prototype, with real taps                        |

The still frames load `./support.js`, which is not here: open them as plain
HTML. `prototipo.dc.html` needs the viewer script, so its path points at
`../support.js`. Serve the `handoff/` folder over HTTP to run it; it also loads
React from a CDN.

`canvas.json` keeps the layout and the canvas notes. They are restated below.

## The item sheet

- The large price is the last one of **this product** (name + brand), with its
  format, store and date.
- The chart is the **category's**: the line is the mean of each step, the band
  goes from its minimum to its maximum. It has no label, on purpose.
- A product with no price shows the category's last one, with its brand or its
  name on a line above the format.
- The whole block is one button that opens the history. The chevron sits to
  the right of the chart, in the same column as the ones in «Producto».
- No price at all: no block. No purchase in the last year: no chart.
- The «Categoría» row (JAV-419) says when the category is an AI guess. A guess
  is used like any other category (ADR-025).
- A product with no category keeps a history of its own. Its title is the
  product's name, with no «Categoría:».

## The history

- Title: «Categoría:» in `--ink-2`, then the name as the vocabulary has it. It
  wraps to two lines if it does not fit.
- «Por tienda» or «Por marca», with the segmented control of Ajustes ›
  Apariencia. It opens on «Por tienda». The control shows only with two
  written brands or more; «Sin marca» does not count.
- One row per store or brand, latest purchase first. Every row is closed on
  entry and after a change of view; the frames have one open to show its
  purchases. A tap opens a row, and only one is open at a time. It shows four
  purchases; with five or more, «Ver las 20» shows them all, and «Ver menos»
  goes back.
- Each purchase says what the group does not: the brand in «Por tienda», the
  store in «Por marca». It adds the product's name when the category holds
  several.
- A tap on a purchase opens the item sheet of that line, in the same sheet
  (JAV-486, no frame). The purchase has the chevron of the item sheet's rows.
  Its «Último precio» does not open another history. Saving or leaving goes
  back to the same view, period, formats, open row and scroll. If the purchase
  is no longer in the history, a toast says «Ya no está en Leche entera».
- To the left of a row, the colour dot next to the name, and the grey chevron
  below it, next to the summary: right when closed, down when open. The dot is
  10px with 16px on each side. Names and purchases start at 42px. A row's price
  ends at the 16px gutter; a purchase's, before its chevron.
- A row with nothing in the chart has no dot.

## The chart

- One line per store or brand: the mean price of each step. The band goes from
  the minimum to the maximum. In «Por marca» only the open row has a
  band, so with every row closed there are none. The open row's line is
  thicker.
- Smooth monotone cubic curves: they pass through every mean and never go past
  the values.
- Between two purchases that are far apart, a dashed line holds the last price,
  then bends into the next mean over the last 26px at most. Only time decides
  it, not the store. Nothing is drawn before the first purchase or after the
  last.
- Fixed ranges that end today. The axis does not change with the data.

  | Range          | Step    | Dashed when there is | Note                                                           |
  | -------------- | ------- | -------------------- | -------------------------------------------------------------- |
  | 1 año, 6 meses | month   | an empty month       | «Meses sin compras: se mantiene el último precio.»             |
  | 3 meses        | 15 days | an empty step        | «Quincenas sin compras: se mantiene el último precio.»         |
  | 1 mes          | day     | more than 7 days     | «Más de una semana sin compras: se mantiene el último precio.» |

- First range shown: the shortest one that holds the category's first
  purchase, or 1 año. The item sheet's chart uses the same one.
- The range changes the chart, its «Entre … y …» and the note. The list always
  shows every purchase.
- **Measure:** the one most purchases of the category have: €/L, €/kg, €/ud
  within a pack, or €/ud (the price of the package or piece). Purchases
  without it stay in the list, in grey, and out of the chart.
- Per package or piece, the line «Por unidad, sin contar el tamaño.» goes under
  the chart, and there is no «Formato» button.
- **Axis height:** at least 50% of the central price, which is halfway between
  the minimum and the maximum. The data is centred in it. A few cents do not
  look like a crash. «Entre … y …» gives the real values.
- The chart goes from edge to edge of the screen; text and controls keep the
  16px gutter. A lone dot on the edge moves in to 7px; its dashed line still
  runs to the edge.

## Formats

- A «Formato» button above the chart, with what is chosen. It always opens on
  «Todos»: the choice is not remembered.
- It opens a list of checkboxes, from the most bought format to the least,
  with a small count. Several can be ticked. The chart changes at once, and
  the list stays open until a tap outside.
- None ticked means all. «Ver todos» clears them.
- If the choice does not fit in the button: «3 formatos».
- It filters the chart and the list: each row's count, last price and
  purchases. A store or brand without those formats is left out.
- Weighed goods are one more box, «A peso». With a single format there is no
  button.
- The item sheet always uses all formats.

## Colours

Eight, in this order, from the most bought store or brand to the least:

|     | Light     | Dark      |
| --- | --------- | --------- |
| 1   | `#257de0` | `#338ced` |
| 2   | `#f47230` | `#e76624` |
| 3   | `#00b894` | `#00a888` |
| 4   | `#f2a600` | `#d28e05` |
| 5   | `#ee7fac` | `#e24d8b` |
| 6   | `#008a17` | `#0aac23` |
| 7   | `#6a4ce2` | `#9887ef` |
| 8   | `#ec4647` | `#eb6263` |

- From the ninth on, grey. «Sin marca» is grey too, and takes no colour.
- Stores are ranked over the whole list, so each keeps its colour in every
  category. Brands are ranked within the category.
- A colour is never chosen to match a chain's own (DESIGN.md, PRODUCT.md).
- The dot on each row is the legend.

## Motion

- The pill of both controls slides under the labels: `--dur-slow`,
  `--ease-out`.
- The chart draws from left to right in 700ms; the bands come in at the end.
  It does so on entry and when the view, range or format changes.
- Rows come in 45ms apart, rising 10px, only when the list's data changes. A
  range change does not move them.
- Opening a row unfolds it, turns the chevron and brings its purchases in one
  by one. Its line gets thicker; the chart is not drawn again.
- With reduced motion, everything changes at once.
- A tap during an animation always works.

## What it changes in DESIGN.md

- The Grayscale Ink Rule gets one exception: the series of a chart.
- One new duration, 700ms, only for drawing charts.

## Not in these frames

- «Registrar un precio». It stays as a row of the item sheet, right under the
  price block, until the price is a field of the line (JAV-433). It is not
  inside the history.
- Reduced prices and purchases with no price. The rules of
  `jav-226-markdowns/` still hold: a reduced price is marked in the list and
  stays out of the lines, the bands and «Entre … y …».
- Whether categories become generic names (JAV-434).
