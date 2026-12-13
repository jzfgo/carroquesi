# JAV-327 — undo a format taken from the name (approved 2026-12-13)

Approved frames for undoing a pack format that the name parser took out of
the name. Sometimes the word is part of the product: «Medias de malla» would
become «Medias» · malla, and its prices would join those of other «Medias».
Designed as a canvas («Deshacer formato del nombre · JAV-327») and copied here
verbatim. They build on `../jav-227-pack-format/` and `../jav-245-container/`;
what is not restated here is unchanged from there. Implementation: JAV-327.

Like the rest of this handoff, the frames are spec, not production code: read
the HTML/CSS and match the visual output. They load `./support.js`, but the
viewer script sits one folder up (`../support.js`), so the canvas runtime does
not load here. Open them as plain HTML or read the source. Shared classes are
in `cqs.css` (the same file as JAV-227's and JAV-245's). A dashed accent
outline marks UI that does not exist yet.

## Frames

| File                      | What it shows                                                           |
| ------------------------- | ----------------------------------------------------------------------- |
| `Main.dc.html`            | 1 · Item sheet (22a): format taken from the name, with «Deshacer»       |
| `FichaDeshecho.dc.html`   | 2 · Item sheet (22a): after undoing                                     |
| `Ajustar.dc.html`         | 3 · Ajustar producto (10d): format taken from the name, with «Deshacer» |
| `AjustarDeshecho.dc.html` | 4 · Ajustar producto (10d): after undoing                               |

`canvas.json` keeps the layout and the notes. They are restated below.

## Rules the frames encode

**Item sheet (22a).** «Deshacer» sits right after the source note: «del
nombre · Deshacer». It is blue with no underline, like «Registrar un precio».
It shows only when the format came from the name. A tap puts the text back in
the name («Medias» → «Medias de malla») and empties the format, so the
«Formato» row reads «Añadir formato», as in JAV-227. The product now groups
under the full name, so its history no longer mixes with other «Medias».

The «Formato» row can no longer be one button: «Deshacer» is its own button,
and the value and the chevron open the format editor. All three are 44 px
tall. The row's «del nombre» source label comes from JAV-245's frames and is
not in the code yet (today the row names only «de Open Food Facts» and «de tu
lista»).

**Ajustar producto (10d).** The note «Sacado del nombre del producto.
Corrígelo si no es así.» shows for a line that is already saved, so its name
is already cut («Medias»). «Deshacer» goes at the end of that note. A tap puts
the text back in the Producto field («Medias de malla»), empties units, weight
and container, and changes the note to: «malla» vuelve al nombre y se queda
en él. With the format empty, the figures (Precio / ud, En total) and
the «Sin peso…» line go, as with no format today. On «Hecho» the line saves as
it is, and the format is marked so the parser does not take the word out
again: not on this save, and not when the name is edited later.

**Size too.** If the format also had a size («Leche entera Brik 1l»),
«Deshacer» puts back the full text, size included, and empties the whole
format.

**Barcode.** Undoing does not clear the EAN and does not show JAV-245's
warning («Al cambiar el formato se quita el código de barras…»). It fixes a
parser mistake; it is not a new product, and the EAN belongs to the corrected
name.

**No redo.** After undoing, the format comes back only by hand, from «Añadir
formato».

**Only what came from the name.** The size and the container keep separate
sources. «Deshacer» empties only the parts whose source is the name: a
container typed by hand stays.

**Closed trips.** Undoing renames the line, so on a purchased line it moves
the line's prices to the full name's history, like any rename (AGENTS.md,
«Purchased item rules»). That is the point of undoing.

**Left for JAV-327.** Which text comes back if the line was renamed after the
cut. The «do not take it again» mark also changes the rule that a format in
the name moves out on every save; AGENTS.md and ADR-019 change with the
implementation.

## What the frames do not change

The parser's word list, the rule that keeps a container that is the name's
first word, and the history's grouping by name and brand stay as in JAV-245.
How the original name is stored and how the «do not take it again» mark is
kept are data decisions for JAV-327 and ADR-019.

## Changed after approval (2026-12-13)

The note after undoing in 10d read «"malla" vuelve al nombre. No se volverá a
sacar de él.» It now reads «"malla" vuelve al nombre y se queda en él.» The
mark that stops the parser is kept per line (`pack_from_name_disabled`), so a
new line with the same name is cut again. The new copy speaks only of this
line's name. The frame and the canvas sticky are updated to match.
