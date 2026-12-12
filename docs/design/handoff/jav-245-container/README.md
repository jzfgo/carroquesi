# JAV-245 — container in the pack format (approved 2026-12-12)

Approved frames for the container as part of a line's pack format
(«6 × 1,5 L · botella», «1 L · brik», or «brik» alone). Designed as a canvas
(«Envase en el formato · JAV-245») and copied here verbatim, minus the
discarded options. They build on `../jav-227-pack-format/`; what is not
restated here is unchanged from there. Implementation: JAV-245.

Like the rest of this handoff, the frames are spec, not production code: read
the HTML/CSS and match the visual output. They load `./support.js`, but the
viewer script sits one folder up (`../support.js`), so the canvas runtime does
not load here. Open them as plain HTML or read the source. Shared classes are
in `cqs.css` (the same file as JAV-227's). A dashed accent outline marks UI
that does not exist yet.

## Frames

| File                        | What it shows                                                          |
| --------------------------- | ---------------------------------------------------------------------- |
| `Main.dc.html`              | 1 · Bought rows (21b): the container as its own meta segment           |
| `Ficha.dc.html`             | 2 · Item sheet (22a): container and size                               |
| `FichaSoloEnvase.dc.html`   | 3 · Item sheet (22a): container only, no €/L                           |
| `Historial.dc.html`         | 4 · Price history (22b): formats with container                        |
| `Ajustar.dc.html`           | 5 · Ajustar producto (10d): container taken from the name              |
| `AjustarSoloEnvase.dc.html` | 6 · Ajustar producto (10d): container only                             |
| `AjustarEan.dc.html`        | 7 · Ajustar producto (10d): line with a barcode, warning on change     |
| `AjustarTexto.dc.html`      | 8 · Ajustar producto (10d): typing the container, suggestion popover   |
| `Linea13b.dc.html`          | 9 · Resolve a receipt line (13b): format with container, from the receipt |

`canvas.json` keeps the layout and the notes. They are restated below.

## Rules the frames encode

**Row (21b).** The container is its own segment in the meta, right after the
size: «2 UD · 6 × 1,5 L · BOTELLA · BEZOYA». Container only: «1 UD · BRIK ·
PASCUAL», with the price per unit bought beneath (as with no format today).
The container always sits in the same place, with or without a size, and
needs no plural («6 × botellas»). The meta no longer fits one line (about 27
characters at 11,5 px): it wraps to two, breaking only between segments. Each
segment is `white-space: nowrap`, with its separator attached to the segment
before it. The row grows from 54 to about 70 px.

**Item sheet (22a).** The format reads «6 × 1,5 L · botella», lowercase, the
same in «Último precio» and in the «Formato» row, with its source in grey.
Container only: the headline is the price per unit bought (1,45 €/ud), as with
no format; the store rows show €/ud; «Formato» says «brik», and beneath it
«Sin tamaño: no se compara por litro», so it is clear why there is no €/L and
where to add it.

**History (22b).** The full format goes under the date: «6 × 1,5 L ·
botella», «5 L · garrafa». A container-only entry («botella») is grey and
stays out of the minimum and the curve, like an entry with no format. The
footnote now says «Sin tamaño» instead of «Sin formato», because it covers
both cases: «Sin tamaño: no entra en el precio por litro, ni en el mínimo ni
en la curva.»

**Editing (10d, 13b).** A free-text field «Envase · opcional» under
«Unidades × Peso». There is no closed list: a closed list would shut out
containers nobody foresaw, and since the container does not change how the
history groups or the normalised price, a value outside the list breaks
nothing. It is only shown.

- Suggestions reuse the SmartInputBar list (`smart-input__suggestions`):
  full-width rows, the first in tinta, at most 5, prefix match ignoring
  accents (`foldText`, as in `clientSideSuggestions`). They come from two
  sources: the containers the user has already typed, so a new one is
  suggested from then on, and a fixed word list that JAV-245 adds (brik,
  botella, botellín, lata, bandeja, malla, tarro, bote, frasco, garrafa). No
  such list exists in the code yet.
- Order: the user's own containers first, most recently used first; then the
  fixed list, in alphabetical order. A word in both shows once, in the first
  group.
- The list is a popover anchored above the field, as wide as the field, with
  the list's shadow. It covers «Unidades × Peso» and pushes nothing. It closes
  on a pick, on blur, or when nothing matches. In the bar the list sits in
  flow, but the bar is fixed to the bottom (`.bottom-panel`), so it grows
  upwards; in a sheet it has to be positioned.
- On save the value is trimmed and lowercased («Botella » = «botella»).
- The name parser uses only the fixed list: it takes a container out of a
  name only when the word is on that list. A new container only comes in by
  hand.
- «Añadir formato» (empty) is unchanged from JAV-227.

**Barcode warning (10d, 13b).** Only when the line has a barcode: as soon as
any format field is touched (units, weight or container), a line shows under
the block: «Al cambiar el formato se quita el código de barras: ya es otro
producto.» It does not disable «Hecho». With no barcode, nothing shows. This
also covers the weight, which today clears the barcode without saying so.

**Receipt line (13b).** The same block as 10d (`PackFormatField` in
`ReceiptLineResolveBody`), with the container field and its popover. The
source note reads «Sacado de la línea del ticket. Corrígelo si no es así.»
Today the block shows no source note. A line like «LECHE ENT BRIK 1L» arrives
with 1 L and brik in the format, so the create bar is prefilled with «Leche
entera» only.

## What the frames do not change

If the container is the first word of the name, it is the product («Botella
de agua reutilizable») and stays in the name. The history still groups by name
and brand, and a format typed by hand is never replaced. The data rules
(container-only formats, filling a size later) are in JAV-245 and go into
ADR-019 with the implementation.
