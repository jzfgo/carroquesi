# JAV-433 — the price as a field of the line (approved 2026-12-22)

Approved frames for the price of a bought line in the item sheet (22a). The
price becomes one more field of the draft. «Registrar un precio» and its form,
«Registrar compra», go away. Designed as a section of the canvas
«CarroQueSí — Diseño de la app» (page «Producto») and copied here.
Implementation: JAV-433.

Like the rest of this handoff, the frames are spec, not production code: read
the HTML/CSS and match the visual output. Each frame carries its own styles.
The data is made up.

## Frames

| File                        | What it shows                               |
| --------------------------- | ------------------------------------------- |
| `ficha.dc.html`             | 1 · Item sheet: a bought line with a price  |
| `ficha-sin-precio.dc.html`  | 2 · Item sheet: a bought line with no price |
| `editor-por-unidad.dc.html` | 3 · Editor, per unit                        |
| `editor-por-kilo.dc.html`   | 4 · Editor, per kilo                        |

The frames load `./support.js`, which is not here: open them as plain HTML.
`canvas.json` keeps the layout and the canvas notes. They are restated below.

## The item sheet

- A block of its own, «En esta compra», after «Producto» and before «Rastro»:
  the price belongs to the purchase, not to the product. The purchase's store
  and date sit to the right of its title. They are not editable here:
  «Corregir la compra» changes them.
- Only bought lines have the block, in the cart or on a closed purchase.
  Pending lines do not.
- The row is «Precio», with the glyph «€». Like «≈» and «Aa», it is not a sigil
  of the input bar.
- The value is the price with its unit, «1,02 €/ud» or «5,95 €/kg». Under it,
  the quantity and the amount: «6 ud · 6,12 €». With no amount to work out, only
  the price.
- With no price: «Sin precio».

## The editor

- One field, the price, and its unit: «€/ud» or «€/kg», with the segmented
  control of Ajustes › Apariencia. It does not ask for the quantity.
- The unit it opens on:

  | The line has                           | Opens on          |
  | -------------------------------------- | ----------------- |
  | A price                                | That price's unit |
  | No price, a weight («500 g», «1,2 kg») | €/kg              |
  | No price, units, litres or no quantity | €/ud              |

  The unit can always be changed.

- Grams open on €/kg, as on labels and receipts. There is no €/L: the app works
  it out from the format.
- Changing the unit does not convert the number.
- «Importe» is worked out, with the quantity it uses next to it: what was bought
  or, if that is not known, «Cantidad». Per kilo with no weight, it is left
  out.
- «Hecho» puts the price in the draft. «Guardar» writes it with the other
  changes. Closing the sheet without saving drops it.

## Rules

- **Clearing the price:** only while the purchase is open. With the field empty,
  «Hecho» leaves «Sin precio». On a closed purchase a price can be corrected,
  not removed (today's rule, ADR-014): with the field empty, «Hecho» is
  disabled.
- **Reduced prices:** if the price changes, «Antes …» goes. If it does not, it
  stays.
- Correcting a price adds nothing to the history. It changes the entry of that
  purchase.

## Not in these frames

- Correcting the bought quantity. This is on purpose: it is a quantity error,
  not a price one. Closing the purchase (10d) and reviewing its receipt (13b)
  set it. This editor does not, and «Cantidad» does not change it either.
- The store of the price. A price change leaves the saved one as it is, and the
  sheet does not show it when it differs from the purchase's.
- Two states with no frame of their own: «Hecho» disabled, on a closed purchase
  with the field empty; and €/kg with no weight, which has no «Importe» line.
