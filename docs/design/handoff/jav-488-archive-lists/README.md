# JAV-488 — archive and unarchive lists (approved 2026-12-27)

Approved frames for archiving a list from its options and getting it back.
Designed as a section of the canvas «CarroQueSí — Diseño de la app» (page
«Panel y ajustes») and copied here. Implementation: JAV-488.

Like the rest of this handoff, the frames are spec, not production code: read
the HTML/CSS and match the visual output. Each frame carries its own styles.
The data is made up.

## Frames

| File                         | What it shows                             |
| ---------------------------- | ----------------------------------------- |
| `inicio.dc.html`             | 1 · Home, with the «Archivadas» entry     |
| `opciones.dc.html`           | 2 · List options, with «Archivar lista»   |
| `aviso.dc.html`              | 3 · Home after archiving, with «Deshacer» |
| `archivadas.dc.html`         | 4 · «Archivadas» screen                   |
| `opciones-archivada.dc.html` | 5 · Options of an archived list           |
| `todas-archivadas.dc.html`   | 6 · Home with every list archived         |

The frames load `./support.js`, but the viewer script sits one folder up
(`../support.js`), so the canvas runtime does not load here. Open them as plain
HTML or read the source.
`canvas.json` keeps the layout and the canvas note. The rules below
restate it and add the ones JAV-488 defines.

## Archiving

- Archiving is personal: the other members see no change.
- An archived list sends no push notifications to the member who archived it.
  If that member is the owner, it sends no monthly report either. Both go back
  to how they were on unarchiving.
- Archiving the default list clears the default, and no other list takes it.
  «Deshacer» gives it back; unarchiving later does not.

## Home

- «Archivadas» goes below the lists, with its count, only if there is any.
- With every list archived: «No tienes listas activas», no mascot, and the
  usual «Nueva lista» button.

## List options

- «Archivar lista» goes right above «Eliminar lista». No confirmation: back to
  home, with the toast «Lista archivada» and «Deshacer».
- An archived list shows «Desarchivar lista» in its place, and hides «Lista
  predeterminada» and «Informe mensual». Unarchiving there stays on the list,
  with the toast «Lista desarchivada».

## «Archivadas»

- Last archived first. Tapping a row opens the list.
- The icon (`ArchiveRestore`, 44px target) unarchives, with the toast «Lista
  desarchivada» and «Deshacer». Its accessible name is «Desarchivar» plus the
  list's name.
- Unarchiving the last one goes back to home.

## Not in these frames

- Dark mode: use the app's tokens, as the other screens do.
- The «Lista desarchivada» toast: same component as frame 3.
- A failed request and no connection. JAV-488 says what happens.
