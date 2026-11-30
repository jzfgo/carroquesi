# JAV-257 — scan a barcode onto a line from the item sheet (approved 2026-11-20)

Approved frames for adding or correcting a line's barcode from the item sheet
(22a), filling empty fields from Open Food Facts, and offering the catalogue's
value as a suggestion when a field already has one. Designed as a canvas
(«Escanear código desde la ficha · JAV-257») and copied here verbatim.
Implementation: JAV-257.

Like the rest of this handoff, the frames are spec, not production code: read
the HTML/CSS and match the visual output. They load `./support.js`, but the
viewer script sits one folder up (`../support.js`), so the canvas runtime does
not load here. Open them as plain HTML or read the source. Shared classes are
in `cqs.css`. A dashed accent outline marks UI that does not exist yet.

## Frames

| File                     | What it shows                                                                  |
| ------------------------ | ------------------------------------------------------------------------------ |
| `Main.dc.html`           | 1 · Item sheet: «Sin código», row edits by hand, `ScanBarcode` button scans    |
| `Escaner.dc.html`        | 2 · Scanner opened from the sheet, «Código para · <name>»                      |
| `Rellenada.dc.html`      | 3 · After the scan: code, brand and format filled, not saved; footer «Guardar» |
| `Guardado.dc.html`       | 3b · After «Guardar»: sheet closed, toast over the list says what was filled   |
| `RellenadaLista.dc.html` | 3c · Format copied from another line of the list, not saved; footer «Guardar»  |
| `Nombre.dc.html`         | 4 · Catalogue disagrees on «Nombre»: bulb + tooltip open (✕ / ✓ discs)         |
| `Plegado.dc.html`        | 4b · Tooltips folded: a bulb per field, ripple on a bulb that just appeared    |
| `Deshacer.dc.html`       | 4c · Suggestion applied: bulb turns into undo, tooltip shows «Antes»           |
| `Reemplazar.dc.html`     | 5 · The line already had another code: confirm before replacing                |
| `Desconocido.dc.html`    | 6 · Code unknown to the catalogue: kept anyway, footer «Guardar»               |
| `AMano.dc.html`          | 7 · Type or correct the code by hand; «Hecho» keeps it in the sheet            |

`canvas.json` keeps the layout and the notes. They are restated below.

## Rules the frames encode

- **One flow, typed or scanned.** The EAN is looked up and only empty fields
  (brand, format) are filled. A format that was guessed (from Open Food Facts
  or copied from another line) counts as empty, so a new code that brings its
  own replaces it, as the backend does (ADR-019). This includes 5, replacing
  a code. A format the user typed is never replaced. The code and the filled
  fields stay in the sheet until «Guardar» is tapped; nothing is stored on
  the spot. Saving closes the sheet, and then a toast over the list says what
  was filled (3b). An unknown code is kept anyway. A line that already has a
  different EAN asks first. Pending or purchased line: same flow.
- **Where the format comes from.** The server first copies the format of the
  latest line in the list with the same code; if there is none, it uses the
  size Open Food Facts gives. The sheet needs this before anything is saved
  (3c), so the code lookup takes the list and answers with both: the list's
  format and the Open Food Facts data, in one request. The rule stays on the
  server; the client never searches its own lines for it. The format row
  shows its origin («de tu lista» or «de Open Food Facts»). A line sold by
  weight (€/kg) never gets a format.
- **Save.** Every edit in the sheet is a draft. While the draft differs from
  the line, the footer's main button is «Guardar» (lucide `Check`), with the
  style and the place of «Volver a comprar». A pending line, which has no
  footer button, gets it too. With no changes, or once the user undoes them
  by hand, the footer is as before: «Volver a comprar» on a purchased line,
  nothing on a pending one. «Guardar» is disabled while the code lookup
  (list and Open Food Facts) has not answered. It uses the design system's
  disabled style (40–50% opacity, `cursor: not-allowed`), with no spinner: no
  frame draws it. Closing the sheet without saving drops the draft, with no
  warning.
- **Sub-editors.** Name, brand, quantity, code (7) and stores end in «Hecho»,
  like Formato. They only put the change in the sheet; they do not save it.
- **Suggestions.** When the catalogue disagrees with a field the line already
  has (name, brand, format), nothing is overwritten. The field gets a bulb
  (lucide `Lightbulb`; Sparkles is reserved for AI) before its chevron.
  Tapping it opens a tooltip with the catalogue value, «de Open Food Facts»,
  and the 10d discs: ✕ red (ignore) on the left, ✓ green (use) on the right.
  Either one changes only the draft.
- **Opening.** Right after a scan, the first differing field's tooltip opens
  on its own; the rest show folded. Tapping outside folds it. Reopening the
  sheet later shows no bulbs (see the note below).
- **Ripple.** A bulb that just appeared plays a filled disc growing from under
  the button to 1.6× while fading, 2–3 times, then stops (looped in 4b only so
  the frame shows it). None with `prefers-reduced-motion`.
- **Undo.** ✓ turns the bulb into undo (`RotateCcw`, same accent treatment,
  never ripples); its tooltip shows «Antes» and ✓ restores, bringing the bulb
  back. Undo lives only while the sheet is open.
- **Ignore.** ✕ removes the bulb while the sheet stays open. Nothing is
  stored (see the note below).
- **Empty fields.** «Sin marca», «Sin cantidad», «Sin formato», «Sin tiendas»,
  «Sin código» in italics and `--ink-2`, never «—». Dashes in figure cells
  stay.
- **Button order.** Negative on the left, affirmative on the right.

## Changed after approval (2026-11-20)

Suggestions are not stored. They come only from the lookup a scan or a typed
code makes, and live while the sheet stays open. Reopening the sheet shows no
bulbs, so an ignored one comes back only if the same code is scanned again.
The canvas sticky now says so too.

## Changed after approval (2026-11-30)

Sheet edits no longer save on the spot; they save on «Guardar». Frames 3, 4,
4b, 4c and 6 now show «Guardar» in the footer, 3 and 6 lose their toast, and
the new 3b shows that toast over the list once the sheet has closed. Frame 7's
button reads «Hecho». The canvas sticky is updated to match.

## Toast after «Guardar» (added 2026-11-21, shown over the list since 2026-11-30)

Every toast leads with «Código guardado.» and appears over the list once the
sheet has closed (3b). The canvas sticky next to 3c lists all of them.

| Case                                             | Text after the lead                                                               |
| ------------------------------------------------ | --------------------------------------------------------------------------------- |
| Brand and format from Open Food Facts (3 → 3b)   | «Marca y formato añadidos desde Open Food Facts.»                                 |
| Brand from Open Food Facts                       | «Marca añadida desde Open Food Facts.»                                            |
| Format from Open Food Facts                      | «Formato añadido desde Open Food Facts.»                                          |
| Format copied from the list (3c)                 | «Formato copiado de otra línea de tu lista.»                                      |
| Brand from Open Food Facts, format from the list | «Marca añadida desde Open Food Facts. Formato copiado de otra línea de tu lista.» |
| Unknown to Open Food Facts (6)                   | «Open Food Facts no lo conoce, así que no hay más datos que añadir.»              |
| Unknown to Open Food Facts, format from the list | «Open Food Facts no lo conoce. Formato copiado de otra línea de tu lista.»        |

A line sold by weight (€/kg) never mentions the format: the toast names only
the brand, or shows only «Código guardado.».

Cases with no row above (decided 2026-11-30):

- The code is known to Open Food Facts but nothing is filled (nothing is
  left empty: the brand is set and the format was typed by hand, or it brings
  neither): the toast shows only «Código guardado.».
- A save that does not change the code (a rename, a store): no toast.
- A suggestion accepted with ✓ (4, 4c) adds nothing to the toast; the change
  is visible in the sheet before saving.
