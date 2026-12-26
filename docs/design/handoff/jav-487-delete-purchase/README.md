# JAV-487 — delete a saved purchase (approved 2026-12-27)

Approved frames for deleting a closed purchase from «Corregir la compra».
Designed as a section of the canvas «CarroQueSí — Diseño de la app» (page
«Compra y ticket») and copied here. Implementation: JAV-487.

Like the rest of this handoff, the frames are spec, not production code: read
the HTML/CSS and match the visual output. Each frame carries its own styles.
The data is made up.

## Frames

| File                      | What it shows                                     |
| ------------------------- | ------------------------------------------------- |
| `corregir.dc.html`        | 1 · «Corregir la compra» with «Eliminar compra»   |
| `confirmar.dc.html`       | 2 · Confirmation, in the same sheet               |
| `confirmar-vacia.dc.html` | 3 · Confirmation: no store, no products, no total |

The frames load `./support.js`, but the viewer script sits one folder up
(`../support.js`), so the canvas runtime does not load here. Open them as plain
HTML or read the source.
`canvas.json` keeps the layout and the canvas note. It is restated below.

## The button

- «Eliminar compra» is the last thing in the sheet, under «Guardar cambios».
  The two form the footer, which stays fixed at the bottom (JAV-482).
- Same style as «Eliminar lista»: red text, no background.
- It is not in «Guardar un ticket», which shares the component.

## The confirmation

- A step of the same sheet, never a second one.
- It names the purchase: store, date, number of products and total. These are
  the saved values, not the unsaved ones in the form.
- With no store: «Sin tienda». With no products: «sin productos», and the text
  leaves out the line about products and prices. With no total, it is left out:
  «sáb 19 dic · 12 productos».
- «Cancelar» on the left, «Eliminar» in red on the right. The confirmation of
  «Eliminar lista» stacks its buttons: do not copy that layout here.
- «Cancelar» goes back to frame 1 with the unsaved changes intact.

## Not in these frames

- Dark mode: use the app's tokens, as the other sheets do.
- Deleting in progress, a failed delete and no connection. JAV-487 says what
  happens in the last two.
