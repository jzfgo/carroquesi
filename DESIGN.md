---
name: CarroQueSí
description: A shared shopping list that becomes a receipt as you shop
colors:
  ground: "#efeff0"
  paper-0: "#f9f9fa"
  paper-1: "#e6e6e7"
  paper-2: "#d9d9da"
  paper-edge: "#b9b9ba"
  surface: "#ffffff"
  rule-dashed: "#b9b9ba"
  ink-0: "#15161b"
  ink-1: "#353742"
  ink-2: "#666976"
  ink-3: "#94969f"
  tinta-0: "#1a3fa0"
  tinta-1: "#2c56c1"
  verde-0: "#2f7a4a"
  tomate-0: "#c0392b"
  miel-0: "#c9941f"
typography:
  display:
    fontFamily: "Bree Serif, ui-serif, Georgia, serif"
    fontSize: "56px"
    fontWeight: 400
    lineHeight: 1.15
    letterSpacing: "-0.01em"
  headline:
    fontFamily: "Bree Serif, ui-serif, Georgia, serif"
    fontSize: "24px"
    fontWeight: 400
    lineHeight: 1.15
    letterSpacing: "normal"
  title:
    fontFamily: "Geist, ui-sans-serif, system-ui, sans-serif"
    fontSize: "24px"
    fontWeight: 600
    lineHeight: 1.3
    letterSpacing: "-0.02em"
  body:
    fontFamily: "Geist, ui-sans-serif, system-ui, sans-serif"
    fontSize: "16px"
    fontWeight: 400
    lineHeight: 1.5
    letterSpacing: "normal"
  label:
    fontFamily: "Geist, ui-sans-serif, system-ui, sans-serif"
    fontSize: "12px"
    fontWeight: 600
    lineHeight: 1
    letterSpacing: "0.1em"
  written:
    fontFamily: "Patrick Hand SC, Bradley Hand, cursive"
    fontSize: "18.9px"
    fontWeight: 400
    lineHeight: 1.3
    letterSpacing: "0.045em"
  written-sm:
    fontFamily: "Patrick Hand SC, Bradley Hand, cursive"
    fontSize: "13.5px"
    fontWeight: 400
    lineHeight: 1.3
    letterSpacing: "0.05em"
  data:
    fontFamily: "JetBrains Mono, ui-monospace, SF Mono, Consolas, monospace"
    fontSize: "17.5px"
    fontWeight: 600
    lineHeight: 1.3
    letterSpacing: "0.02em"
rounded:
  xs: "4px"
  sm: "6px"
  md: "10px"
  lg: "14px"
  xl: "20px"
  pill: "999px"
  sheet: "2px"
spacing:
  "1": "4px"
  "2": "8px"
  "3": "12px"
  "4": "16px"
  "5": "24px"
  "6": "32px"
  "7": "48px"
  "8": "64px"
  "9": "96px"
components:
  button-primary:
    backgroundColor: "{colors.tinta-0}"
    textColor: "{colors.paper-0}"
    rounded: "{rounded.md}"
    padding: "9px 16px"
    height: "44px"
  button-primary-hover:
    backgroundColor: "{colors.tinta-1}"
  button-quiet:
    backgroundColor: "{colors.paper-0}"
    textColor: "{colors.ink-0}"
    rounded: "{rounded.md}"
    padding: "12px 24px"
  button-fab:
    backgroundColor: "{colors.tinta-0}"
    textColor: "{colors.paper-0}"
    rounded: "{rounded.pill}"
    padding: "0 20px 0 16px"
    height: "48px"
  chip-filter:
    backgroundColor: "{colors.paper-1}"
    textColor: "{colors.ink-1}"
    rounded: "{rounded.pill}"
    padding: "4px 12px"
  chip-filter-active:
    backgroundColor: "{colors.tinta-0}"
    textColor: "{colors.paper-0}"
  input-field:
    backgroundColor: "{colors.paper-1}"
    textColor: "{colors.ink-0}"
    rounded: "{rounded.lg}"
    padding: "10px 12px"
  sheet-paper:
    backgroundColor: "{colors.paper-0}"
    rounded: "0px"
    padding: "0 0 8px"
  row-item:
    backgroundColor: "transparent"
    textColor: "{colors.ink-0}"
    padding: "8px 16px"
    height: "44px"
---

# Design System: CarroQueSí

> **This file is the system.** It describes CarroQueSí's visual world. Where
> this file and the current UI disagree, **this file wins** and the UI is what
> needs to change. It also wins over the design handoff where it names a frame
> it overrides, and on the points listed under
> _Where this file wins over the handoff_.
>
> The frontmatter carries light-mode values; every colour has a hand-authored
> dark counterpart in `colorsAndType.css`, noted in prose below. When you
> change the system, change the tokens, this file, and Linear together.

## Where this file wins over the handoff

The approved handoff in [docs/design/handoff/](docs/design/handoff/) is
canonical for the visuals. On these points, this file wins:

- One ground behind every screen, instead of per-list boards.
- Sheets that bleed to the screen edge.
- Separation by space instead of lines.
- The «Nueva lista» floating button, in place of the dashed card.
- No progress bar under the list header.
- The search pill takes the whole list header, without the back button.
- The 16px gutter, with mirrored icon columns.
- Near-neutral ground, paper and surface layers, with no veil over closed
  tickets. One cast for the list and the tickets, and 32px between them.
- The re-buy glyph on a purchase that is not today's: `--ink-2`, 22px, 1.75px
  stroke.
- The segmented control's selected pill: no lit edge and, in dark, no shadow
  (`--shadow-pill`).
- The bottom sheets' height and fixed foot, with the unreadable ticket's tips
  above its buttons.
- The notification invitation above the add bar.
- The secondary labels and descriptions that the Don't list rules out.

## Overview

**Creative North Star: "El Ticket"**

_El ticket_ is what a receipt is called in Spain, and it is the whole idea.
This is not a shopping-list app that happens to store prices; it is a list that
**becomes a receipt as you shop**. Before the shop, a line is an instruction —
six of these, that brand, that shop. After the shop, the same line is a record —
what was actually bought, what it actually cost. Two different documents, so
two different voices: you **write** the list; the till **prints** the receipt.

The physical model is **paper on a plain ground**. An open list is a sheet
(`--paper-0`) lying on the ground (`--ground`): one soft, neutral colour that
the header, the space between sheets and the system bars all share, so the
screen reads as one surface with paper on it. The sheets bleed to the screen
edge, like the cards of the GitHub app. Handwriting (Patrick Hand SC) is what
the list's members wrote; mono (JetBrains Mono) is what a machine printed; both
sheets carry their titles in the app's serif, because on real stock the header
is pre-printed. On either sheet, ink is **grayscale**: the two hands already
carry the state, so colour has nothing left to do there.

**The paper stays inside the list** (_el papel se queda dentro de la lista_,
`16c`). Sheet, perforation and handwriting are the language of an _open list_;
everywhere else — dashboard, sign-up, settings, search — is the same ground
with flat interface on it. So entering a list means something. That
confinement is the single most load-bearing decision in the system.

**Key characteristics:**

- One full-bleed sheet on the ground, the receipt stack below it, all of one
  stock
- Handwriting for intent, monospace for record, serif for pre-printed
- Grayscale ink on the paper; one neutral ground behind everything, fused with
  the system bars
- Three item states — pending, in the cart, bought — and no strikethrough,
  ever
- Space separates, lines don't: hierarchy comes from an implicit grid,
  margins and grouping
- Flat by default; relief is reserved for objects that are genuinely separate,
  is thin and quiet, and never changes rank with the light
- Amounts sit in one right-aligned tabular column in both states; only their
  truth-value changes

## Colors

Near-neutral paper, cool ink, one neutral ground underneath. Hue is spent
almost nowhere.

Every colour in `colorsAndType.css` is written in `oklch()`, so a token's
lightness, chroma and hue read straight off its value. The ground, the papers
and the surfaces share one chroma and hue (`0.0013 283`, Linear's
`lch(… 0.5 282)`); only the lightness changes. Each value is chosen so it
rounds to an exact sRGB hex, which this document quotes. The places outside
the stylesheet that need the ground's colour (the `theme-color` meta tag,
`ThemeManager.tsx`, the web app manifest) keep the hex, because not every
browser accepts a modern colour there.

### Primary

- **BIC Pen Blue** (`--tinta-0`, `#1a3fa0`): the app's one brand accent —
  links, focus rings, primary buttons, active filter chips, the in-cart state.
  Named `tinta` after the ballpoint it came from. In dark it lifts to
  `#93aaff`, because the light value fails contrast on a near-black ground.

### The ground

One ground (`--ground`, `#efeff0` / `#09090a`) sits behind every screen: the list view,
the space between sheets, the list header and the dashboard. Its reference is
the background of the GitHub and Claude apps for Android, in Linear's
near-neutral tone: a soft grey in light, close to black in dark, with the
paper one step lighter on top. In dark it stops short of pure black.

The status bar takes `--ground` through the `theme-color` meta tag, so
the bar and the app read as one surface. In the installed Android app the
navigation bar follows the system theme instead: Chrome paints it from the
manifest's `theme_color`, which has no dark variant, so the manifest sets
none.

**One colour, everywhere, or none** (_el color, a toda la app o a ninguna
parte_). The ground may become a personal choice only if the choice reaches
every surface it covers, the system bars included. A colour that stops at the
header, or that only some screens take, breaks the one-surface reading the
ground exists for. Until that holds, the ground is the one value above
(ADR-021).

A list's emoji and name are its identity and stay shared with the list's
members (rule 20). Nothing about a list's look is personal.

### Semantic

Semantic only, never decorative. Dark counterparts in parentheses:

- **Grocer Green** (`--verde-0`, `#2f7a4a` / `#7bc68b`): a purchase confirmed,
  a price recorded. Not the toast: its bar only counts the time left, for good
  news and bad, so it is `--ink-2` on a lighter track of the same ink.
- **Red Pen** (`--tomate-0`, `#c0392b` / `#e68a82`): destructive actions,
  errors, corrections.
- **Highlighter** (`--miel-0`, `#c9941f` / `#e6c56a`): attention, promotion,
  due-again. At 2.4:1 on the sheet it is **never a text colour**.

### Neutral

There are three layers, from the back:

- **Ground** (`--ground`, `#efeff0` / `#09090a`): behind everything — see
  _The ground_. `--bg` resolves to it.
- **Composition Paper** (`--paper-0`, `#f9f9fa` / `#181819`): what stands for
  a real material — the «Por comprar» sheet and every ticket, open or closed,
  on the same face. Also the fields inside a sheet, which sit a little below
  the surface. One step lighter than the ground in both lights, as the cards
  of the GitHub app are.
- **Surface** (`--surface`, `#ffffff` / `#202021`): what is interface, not
  material — bottom sheets, popovers, menus, the toast, the search pill and
  the add bar. In light it is the lightest step; in dark it steps **up** from
  the paper — see the dark rules below.

The paper rungs below share the paper's chroma and hue:

- **Recessed Paper** (`--paper-1`, `#e6e6e7` / `#313132`): inputs, list beds,
  the sunken state.
- **Hover Paper** (`--paper-2`, `#d9d9da` / `#404041`): pointer feedback only.
  `--series` (secondary chart series) follows it, stepping up in dark.
- **Paper Edge** (`--paper-edge` → `--border`, `#b9b9ba` / `#4f4f50`): the
  edge of a control (an input, a quiet button), never a divider.
  `--border-strong` (`#a2a2a3` / `#555556`) is the grabbable step — the
  status circle's stroke.
- **Dashed stroke**: `--rule-dashed` (`#b9b9ba` / `#444445`) draws what is not
  real yet (_The Dashed-Means-Not-Yet Rule_): an empty slot, an unconfirmed
  price. It is a step stronger than a solid stroke, because dashes have half
  the pixels (rule 19). It never divides: rows and sections separate by
  space (_The Space-Not-Lines Rule_).
- **Ink ramp**: `--ink-0` (`#15161b` / `#f0f1f5`) → `--ink-1` (`#353742` /
  `#c9cbd3`) → `--ink-2` (`#666976` / `#92959f`) → `--ink-3` (`#94969f` /
  `#7b7e88`). Only the first three carry text; `--ink-3` is for borders and
  inactive marks, never words. Its two remaining `::placeholder` consumers are
  a recorded WCAG 1.4.3 defect, tracked on the epic.

### Chart series

Eight fixed colours, given in order from the most bought store or brand to the
least. From the ninth on, and for «Sin marca» and «Sin tienda», the series is
`--ink-2`. Stores rank over the whole list, so each keeps its colour in every
category. Brands rank within the category. A colour is never chosen to match a
chain's own.

|             | Light     | Dark      |
| ----------- | --------- | --------- |
| `--chart-1` | `#257de0` | `#338ced` |
| `--chart-2` | `#f47230` | `#e76624` |
| `--chart-3` | `#00b894` | `#00a888` |
| `--chart-4` | `#f2a600` | `#d28e05` |
| `--chart-5` | `#ee7fac` | `#e24d8b` |
| `--chart-6` | `#008a17` | `#0aac23` |
| `--chart-7` | `#6a4ce2` | `#9887ef` |
| `--chart-8` | `#ec4647` | `#eb6263` |

### Named Rules

**The Grayscale Ink Rule** (_dentro de la hoja, solo tinta_, rule 2, `11c`).
Inside a sheet, ink is achromatic, and what the members wrote is _written_:
names, quantities, brands, shops, prices, totals are ink, with no UI glyph
ever replacing a word of content. Icons live in the affordance — the circle,
the chevron, the pencil. One declared exception sits in the item ficha's
«Producto» section. Each field label carries a quiet monospace glyph (`Aa`,
`#`, `≈`, `+`, `*`, `@`, `|`) in `--ink-2`. The glyph is neither content nor a
control; it echoes the Smart Input bar's sigils alongside the word rather
than replacing it. `Aa` (Nombre) and `≈` (Categoría) have no sigil in the bar. `tinta` and `verde` both resolve to `--ink-1` on
paper, and that is the point: the typography already encodes who wrote each
line, so colour would repeat a signal that is carried better. This governs
**content**, not controls — the status circle keeps its colour because it is
an affordance reporting its own state, not ink on paper. Outside a sheet the
palette applies in full.
One more exception is the series of a chart: the price history draws one line
per store or brand in the chart colours (`--chart-1` to `--chart-8`), and the
dot on each row is the legend. The names and figures beside them stay ink.

**The Surface-Relative Ink Rule** (_la tinta se elige por la superficie que
hay detrás_, rule 4, `11c`). A token does not pass or fail in the abstract —
it passes _over something_. Measured: `--ink-2` is valid on `--paper-0`
(5.19:1 in light, 5.93:1 in dark), on `--surface` (5.46:1 / 5.44:1) and on
`--ground` (4.75:1 in light, 6.66:1 in dark). The light ground is the
tightest pairing: do not darken the ground beneath it or lighten `--ink-2`
without measuring again. It is **not** valid on the recessed rungs (4.38:1 on
`--paper-1` in light, 4.35:1 in dark), where secondary text becomes `--ink-1`
(9.5:1 / 8.0:1). The item ficha's leading field glyphs sit on `--surface` in
`--ink-2`, which gives 5.46:1 in light and 5.44:1 in dark instead of
decorative `--ink-3`. Single-character sigils use `--font-mono` at 17px / 500;
`≈` is one of them; `Aa` uses 14px / 500 at `-0.04em` tracking. The same duty
applies to every new pairing: measure against the surface it will actually
sit on, in both lights.

**The Dim-By-Ink Rule** (_atenuar es cambiar de tinta, no bajar la opacidad_,
rule 5, `11c`). An `opacity` on a row eats the contrast of its text and its
affordance too. Secondary is said with `--ink-2` and weight; controls stay at
full opacity.

**The Dark-Is-A-Re-Theme Rule.** Dark mode is authored, not inverted — the
same desk at night. It is delivered by `@media (prefers-color-scheme: dark)`
plus `.theme-light` / `.theme-dark` overrides for the three-way appearance
switcher; the override classes are **full mirrors** of the token set, because
a token omitted from them silently falls through to the media query. Every
colour has a hand-picked dark counterpart in `colorsAndType.css`; never derive
one with `filter: invert()`. Two rules govern the authoring:

- _En oscuro lo secundario no se hunde: se levanta menos_ (rule 19). There is
  no room below the sheet at night. Everything that was "one tone less" in
  light becomes one tone **more** in dark, always below the primary — which is
  why `--surface` and `--series` step up instead of down. Corollary: thin
  and dashed strokes go up one ink step, because they have half the pixels and
  read half as well at the same colour (`--rule-dashed`, and the dashed status
  circle).
- In dark, as in light, the paper sits one step above the ground
  (`#09090a` → `#181819`). What changes is how the step is drawn: the sheet
  is seen by its lighter face and its lit edge, not by a shadow.

**The Surfaces-Keep-Their-Colour Rule.** Grayscale is a rule about _content_,
not about the world. The ground and the paper keep Linear's faint cast
(chroma 0.5 in LCH), never zero. Desaturating them fully produces a
monochrome mockup, not a photograph; a stronger blue reads as cold.

## Typography

**Display Font:** Bree Serif (with Georgia, serif)
**Body Font:** Geist (with system-ui)
**Written Font:** Patrick Hand SC (`--font-written`, with Bradley Hand,
cursive)
**Data Font:** JetBrains Mono (with SF Mono, Consolas)
**House Voice:** Caveat (`--font-hand`)

**Character:** each face has a reason to exist. Bree Serif is the pre-printed
stationery. Geist is the application talking. Patrick Hand SC is a member
writing the list. JetBrains Mono is a machine printing a total. Caveat is the
brand's own hand — the wordmark, the blank-sheet message — and a different
thing from the members' writing; don't mix them. A sixth voice would have
to justify
itself against those five.

### Hierarchy

- **Display** (400, 56px, 1.15): sign-in and waitlist screens only.
- **Headline** (400, 20–26px, 1.15): screen titles in the list header and
  dashboard, from the `--fs-20` to `--fs-26` steps.
- **Title** (600, 24px, 1.3): section titles inside sheets.
- **Body** (400, 16px, 1.5): the default. **15px (`--fs-15`) is the floor for
  content text** — anything a person reads to decide something. Labels and
  meta lines go smaller by design and are governed by contrast instead. One
  declared exception: `.stamp`, 11px uppercase at 0.09em, because the stamp is
  a mark and the 48px row containing it is the target.
- **Label** (600, 12px, 0.1em, uppercase): eyebrows and section headers.
- **Written** (400, `calc(var(--fs-21) * var(--written-scale))` = 18.9px,
  0.045em, uppercase): content the members wrote. The face ships one
  weight, so it is never bolded. The small step is
  `calc(var(--fs-15) * var(--written-scale))` = 13.5px, 0.05em, for written
  meta.
- **Data** (600, 17.5px from `--fs-17-5`, 0.02em, uppercase, tabular):
  printed content. Its meta step is 12.5px (`--fs-12-5`), matched to written
  meta by cap height. The unit price under a row's amount is `--fs-13`: a
  second figure in the amount column, not meta. Covers all prices, EANs,
  totals. Money is `5,34 €` — comma decimal, the sign after
  the figure, joined by a no-break space; thousands group with a dot from
  four digits (`1.234,50 €`). Unit prices carry the sign and the
  unit: `8,82 €/kg`, `0,89 €/ud` (`€/KG`, `€/UD` in the caps voice). Never a
  bare amount, never the unit in words. A range names the unit once, at the
  end (`entre 11,95 y 12,60 €/kg`). Over a caption, the unit moves to the
  caption (`Precio / kg` over `8,82 €`). `frontend/src/lib/formatPrice.ts` holds the
  formatters.

### Named Rules

**The Written-Or-Printed Rule** (_escrito o impreso, según quién lo puso ahí_,
turn 28). Hand = intention; mono = record. Which face a line takes is decided
by who put it there, never by which screen it is on. A scanned receipt line is
shown verbatim in mono; the app's interpretation is an annotation below it.

**The Cap-Height Rule.** Faces are matched by measured **cap height**, never
by px value. Patrick Hand SC at 18.9px measures a 13.03px cap; JetBrains Mono
only reaches that at **17.5px**. Setting both to the same number leaves the
receipt a third too small. Any new face pairing is calibrated the same way,
with a per-face optical scale factor rather than a shared size.

**The Tabular Numerals Rule.** Every figure in the **amount column** — price,
unit price, total — plus every EAN is `font-variant-numeric: tabular-nums` in
JetBrains Mono. Amounts must stay aligned across rows; proportional digits
break the column and the column is the point. The exception is the quantity on
a pending line: it sits inline in the meta row, it is something a member
_wrote_, and alignment is not a property an inline figure has.

**The Uppercase Tracking Rule.** All caps costs the word-shape cue people scan
by, so tracking is always added back. Never set caps at default tracking. How
much depends on the face as much as the size — the written face is tracked
wider than the mono despite setting larger — so each role carries its own
figure in its frontmatter entry and this rule names none of them. Negative
tracking belongs to large lowercase type only and never appears on caps: a
negative value on an uppercase role is always a sign error, not a choice.

**The Type-In-Rem Rule.** Type is set in `rem` and geometry in `px`. Every
`font-size` resolves through the `--fs-*` scale, whose steps are in `rem`,
and the root stays at `100%`, so type follows the text size the person picks
in the browser or, through `<meta name="text-scale">`, in the phone's
settings. Spacing, margins, icons, borders, radii and touch areas stay in
`px`: the implicit grid depends on them. An emoji in a fixed tile and a
fixed-column field glyph in the item ficha are icons and keep their size in
`px`. A box that holds text takes `min-height`, never
`height`, so the text is not cut when it grows. A sheet's height is measured in
`dvh`, the visible screen, not in `vh`. Stylelint refuses any other
`font-size`. The px values on this page are the size at the default 16px.

**The Provisional Face Rule.** The written face is not settled and an
appearance section in settings is planned, so no face is hard-coded in a
component. Type always resolves through `--font-written`, `--font-mono`,
`--font-display`, `--font-sans` or `--font-hand`, and written sizes derive
from `--written-scale` — so a face can be swapped at runtime without touching
a stylesheet. `--font-hand` (Caveat) and `--font-written` (Patrick Hand SC)
are **different roles**; see _Character_ above.

## Layout

Mobile-first and single-column; the app is designed for one hand in a
supermarket aisle, not a desktop. `#root` caps at 1126px and is centred, so a
wide window reads as a phone on a page rather than a stretched app.

Spacing follows the 4px base scale (`--space-1`…`--space-9`).

**A bottom sheet is a body and a foot.** A bottom sheet fits its content and
grows up to 28px below the top of the screen, so half of the title bar stays in
sight. The top safe area and the environment band add to those 28px. When the
content does not fit, only the body scrolls. The buttons that finish the step
sit in the foot, always whole and in sight, with `--space-5` above them and no
line. An action that is one more row of the content («Salir de la cuenta»,
«Eliminar lista») scrolls with it. The unreadable ticket (18c) follows the same
rule: its tips are content, so they sit above the buttons.

**Sheets bleed.** The «Por comprar» sheet and the tickets span the full width
of the screen (of `#root`, on a wide window), with no side margin. Stacked
sheets are parted by `--space-6` (32px) of ground, never by a line. The gap is
wide on purpose: it is how the ground shows between the tickets.

**The implicit grid.** Alignment does the work a line would do. Every
screen, sheet and sheet-like surface shares one grid:

- **Gutter, 16px, both sides** (`--gutter`). Content starts 16px from the
  left edge and ends 16px from the right edge: the header's back button, a
  sheet's title, its rows, a ticket's header, the stack's doors, the filter
  chips and the input bar. The gutter is the inset of
  the content, not a margin around the paper. A full-width button, such as
  the empty home's «Crear la primera lista», runs from gutter to gutter at
  every width, with no cap that pulls it in on a wide phone.
- **Leading column.** A row's leading column (for the status circle, an
  icon, a list's emoji, a ticket's thumbnail) starts on the gutter. A
  product row's leading column is the thumbnail's 34px, in «Por comprar»,
  «Sueles comprar» and the tickets alike. The 24px circle, solid or
  dashed, and the re-buy icon centre in it, so a ticket's thumbnail and the
  icons below it share one centre line, and the text starts with a ticket's
  title. Stacked sheets share both columns. The item ficha's «Producto»
  section is the one exception. It has no thumbnail to align to, so its leading
  column is 18px on the 16px gutter and holds the centred monospace field
  glyph.
- **Text column.** Text that follows a leading element starts at one
  x-position per surface, whatever the size of the element in a given row.
  In a product row and a ticket's header, the space between the leading
  column and the text equals the gutter, so
  the thumbnail has the same space on both sides, and any icon centred in
  the column does too (16 · 34 · 16: text at 66px). A heading with no leading
  element starts on the gutter. In the item ficha's «Producto» section, a
  10px gap (`--ficha-gap`) puts the field labels at 44px (16 · 18 · 10). The
  title, eyebrows, price block and «Rastro» keep the 16px gutter. Only the six
  «Producto» rows carry leading glyphs, so they read as a self-contained group.
- **Trailing column.** The edit pencil's glyph ends on the right gutter.
  Chevrons, the fold chevron and the sheet's item count centre on the
  pencil. Amounts end on one line, a row's amount where the ticket's total
  ends, at twice the distance from the edge to the pencil's centre
  (`2 × gutter + 14px`). The pencil and each chevron then have the same space
  on both sides. A row with its own action icon (the ficha's scan, Open Food
  Facts bulb or undo) shows the icon in place of the chevron, on the same
  column. Its value still ends on the amount line.
- **Fold without moving.** Folding or opening a ticket moves nothing in its
  header: the thumbnail, the titles and the total keep their place, and the
  fold chevron yields its spot to the pencil.
- **Vertical centring.** A trailing control centres on the line it acts on
  (the pencil on the ticket's total). Two lines beside a thumbnail centre as a
  block on the thumbnail.
- **Equal insets.** A box insets its content by the same amount on opposite
  sides; a thumbnail's frame is as wide at the sides as at the top and bottom.
- **Geometry in px.** The grid is measured in `px` and does not grow with
  the text size; only type does (see _The Type-In-Rem Rule_).
- **Grouping by space.** Rows in a group touch, separated only by their own
  height. Groups part with `--space-5` (24px) and a label in the group's own
  ink. The space between groups is always larger than the space inside one.

Measured geometry:

- **Rows**: list rows 44px short (the `--hit-min` floor), 59px with meta
  (56px once bought, in mono); home list rows 52px; settings rows 52px;
  item-detail rows 48px; the seal row 48px.
- **A home list row** shows the emoji, the name and, at the right edge, the
  date of the list's last activity in `--ink-2`, with an accent star before
  it on the default list. Nothing else: no counts, no members, no menu. The
  whole row opens the list; the list's options live inside it. The
  «Archivadas» row follows the lists after 24px, in `--ink-1`, with its count
  and a chevron, only when there is one.
- **Status circle** 24px, stroked with `--border-strong`; on non-today
  bought rows it yields its slot to the bare re-buy glyph (`--ink-2`,
  optically matched at 22px outer diameter and 1.75px stroke, overriding
  the handoff's `--ink-1` / 20px / 2px). Emoji column in the panel 36px,
  glyph 28px.
- **Pickers**: the appearance segment 44px.

Touch targets are floor-tested, not assumed: `--hit-min: 44px` (the WCAG/iOS
minimum), `--hit-tap: 48px` for primary affordances, `--hit-sheet: 56px` for
sheet rows and large CTAs. The `.hit` pattern (transparent padding plus
negative margin) grows the target without moving anything, and
`box-sizing: border-box` goes on every bordered control. The list header is
56px and sticky; the Smart Input bar is fixed to the bottom; bottom sheets and
toasts respect `env(safe-area-inset-bottom)`. The system bars are covered in
_The ground_.

### Named Rules

**The One-Place Rule** (_un dato, un sitio_, rule 3, `11c`). One place per
screen for any given figure. A total, a count, a price appears once; a second
copy will disagree with the first eventually.

**The Two-Targets Rule** (_dos objetivos táctiles por fila_, rule 7, `11c`).
A row has exactly two touch targets: the circle and the row itself. Painted
things may be small; touchable things never go below 44px (`.hit`).

**The Space-Not-Lines Rule** (_separar con espacio, no con líneas_). Hierarchy
comes from negative space, margins and the implicit grid, as in the GitHub and
Claude apps, never from hairlines. Rows in a sheet, sections in a sheet, the
list header and the screen below it, groups on the dashboard: none of them is
divided by a rule. If two things need telling apart, give them more space, a
label, or a different face. Three strokes remain, because none of them is a
divider: the die-cut (`.perf`), which is the paper's own cut; a dashed stroke,
which means "not real yet"; and the edge of a control (an input, the status
circle, a quiet button).

**The Aisle Wins The Tie Rule.** When the composing-at-home moment and the
in-store moment want different layouts, design for the store. It is the harder
scene and the one the product exists for.

## Elevation & Depth

**Flat by default.** Surfaces sit flat and separate with space or a change of
tone (paper on ground), never with a line. Relief is reserved for objects that
have genuinely left the page — and for the sheets on the ground, where it is
thin and quiet.

### Named Rules

**The Same-Relief Rule** (_el orden no cambia con la luz; cambia cómo se
dibuja_, rule 17). The sheet is always above the ground. In light, relief is
shadow; in dark, it is the edge — because a dark shadow on a dark ground is
taken on trust, and **if you can't see it, it isn't there**. The sheet's CSS
is identical in both modes: it always carries `border-top` (`--edge-lit-*`),
`border-bottom` (`--edge-cast-*`) _and_ `box-shadow` (`--paper-cast` or
`--sheet-cast`), and each mode switches off what it doesn't use through the
tokens.

- **Light**: the edges are `transparent`; the list sheet and the receipts
  cast the same `--paper-cast` (the handoff's `--sheet-cast-receipt`). It is
  subtle and fine — a sheet that bleeds has no side edges to carry it, so the
  cast only marks where the paper starts and stops. `--sheet-cast` (the
  handoff's `--sheet-cast-list`) is the deeper cast of the bottom sheets and
  the add bar, not of paper on the ground. The receipt's cut edge
  carries `--sheet-rim`, a **1.5px** light rim — 58% white over the first pixel, 22%
  over the remaining half, then nothing. The falloff is the point: a flat band
  reads as a drawn line, not a lit edge. Do not round it to 2px to match
  `--r-sheet`; the rim and the sheet radius are unrelated geometry. It is a
  background layer, not a border.
- **Dark**: the rim is `none` and relief moves to the edges — `--edge-lit-1/2/3`
  at **15 / 8 / 4%** white on top, `--edge-cast-1/2/3` at **55 / 45 / 30%**
  black below, by height rung (bottom sheets down to inline paper scraps).
  The list sheet and the receipts share the second rung.
  The 4% rung ships untested on OLED/cheap-LCD hardware by decision (2 Aug 2026) — accepted risk, on record in the handoff; don't re-flag it.
- **One shipped exception, on purpose**: dark sheets **keep a cast shadow**
  (`--sheet-cast: 0 3px 0 -1px…, 0 8px 16px -7px…`;
  `--paper-cast: 0 3px 0 -1px…`). The handoff README says dark
  switches the shadow off, but the approved dark canonical screen (`33a`)
  carries it, and the document beats the README. The tokens follow the
  document.
- The **die-cut hole** shows `--void`: `transparent` in light (the ground
  shows through), `#080809` in dark — deeper than the ground.
- The **scrim** (`--scrim`) behind a modal sheet is near-black in both
  themes: it must always darken, so it never rides a token that inverts with
  the theme. It deepens in dark: 10% in light, 45% in dark.

**The Spaced-Not-Raised Rule.** Separation inside a screen is space or a
tone change, never a shadow and never a line (_The Space-Not-Lines Rule_).
Shadows are reserved for: bottom sheet, dropdown menu, toast, dragging card,
the «Nueva lista» floating button, the add bar and the notification invitation
above it, the sheets on the ground, and, in light only, the selected pill of a
segmented control.

**The Sheets-On-The-Ground Exception.** The list sheet and the receipts are
genuinely separate physical objects, so each casts real relief — onto the
**ground**, not onto each other. They bleed to the screen edge, so the relief
is only the thin cast below and the lit edge above, and the ground between
two sheets does the rest. The list sheet and the receipts cast the same
relief: what tells them apart is the perforation, the rim light on the
receipt's cut edge and its miniature. A closed ticket has the same face and
the same cast as the live sheet: no layer dims it. This
is the **only** sanctioned in-page relief besides the segmented control's pill
(`--shadow-pill`, below), and it does not generalise to cards, rows, or
sections.

### Shadow Vocabulary

For objects that leave the page (values are the light set; dark uses
pure-black equivalents at higher opacity):

- **`--shadow-sm`**: a card lifted off the stack; suggestion popovers.
- **`--shadow-md`**: dropdown and avatar menus, and the «Nueva lista»
  floating button.
- **`--shadow-lg`**: toasts and a card being dragged.
- **`--shadow-sheet`**: bottom sheets — note it casts **upward**.

All four are two-layer (a tight contact shadow plus a soft ambient one) and
tinted cool blue-grey in light so they read against the paper instead of
smudging over it.

One in-page exception, **`--shadow-pill`**: the selected pill of a segmented
control. It is `--shadow-sm` in light and `none` in dark: there the pill is
darker than its track, so a shadow would blur its lower edge and make it look
off-centre. The pill carries no lit edge in either theme: in dark, that edge
lands on the track's own colour.

## Shapes

Two radius languages, and which one applies says what a thing is.

**Interface** is gently rounded: `--r-xs` tags, `--r-sm` small buttons,
`--r-md` inputs and menus, `--r-lg` cards and the Smart Input bar, `--r-xl`
large surfaces, `--r-pill` filter chips, the printed seal and the floating
button. Bottom sheets
round their top corners only (`16px 16px 0 0`), because they arrive from
below.

**Paper** is cut, not rounded: a sheet that bleeds to the screen edge is
square, and paper that does not bleed (an inline scrap) uses `--r-sheet`
(2px), near-square. Paper does not have a border radius; a sheet with a 14px
corner reads as a card, and the whole distinction collapses.

Borders belong to controls only: 1px, or 1.5–2px where a control must feel
grabbable — the Smart Input row, the status circle, a focused field. A border
is never a divider.

### Named Rules

**The Cut-Edge Rule.** Anything representing paper is square at a bleed edge
and gets the sheet radius (`--r-sheet`, `rounded.sheet`) elsewhere. Anything
representing interface gets the interface scale. Never mix them on one
element.

**The Dashed-Means-Not-Yet Rule** (_un hueco vacío no es un control_, rule 6,
`11c`; _discontinuo es rellenable, macizo ya existe_, turn 28). Dashed means
"not real yet", and only that: an empty tag slot, a suggestion's unwritten
row, a proposed price awaiting confirmation, the offline status circle. Solid
already exists. Because dashes have half the pixels, a dashed stroke takes a
colour one step stronger than its solid equivalent (rule 19 corollary —
`--rule-dashed`).

## Interaction

### Named Rules

**The One-Path Rule** (_una acción, un camino_, rule 1, `11c`). One action,
one way, same control and name everywhere. A second path means one of them is
redundant. And the surviving path must be visible without hunting: if it needs
explaining, it isn't solved.

**The Already-Told Rule** (_no preguntes lo que ya te han dicho_, rule 8,
`11c`). Typing "kg" picks the unit; the form derives and shows the result
instead of asking for a declaration.

**The Paper-Wins Rule** (_el papel no se discute_, rule 9, `11c`). A scanned
receipt line is shown verbatim in mono; the app's interpretation is an
annotation below it — visually distinguishable, always editable, never
asserted. No sum is ever adjusted to reconcile.

**The Confirmed-Price Rule** (_ningún precio sin confirmar_, rule 10, `11c`).
Every amount in history is one someone confirmed — the precondition for ever
detecting price rises. An inherited or suggested amount renders dashed and
does not enter history until confirmed.

**The One-Primary Rule** (_un formulario, un primario_, rule 11, `11c`).
Label above field, one 48px primary, destructive separated, closing does not
save.

**The Empty-State Rules** (`16c`). Every empty offers the action that fills
it, in the place where it will be done (_todo vacío ofrece la acción que lo
llena_). The mascot appears once per session at most, and only where there is
nothing behind it (_la mascota, una vez por sesión como mucho_). "All bought"
keeps the sheet: the "Por comprar" head stays at zero — over the blank-sheet
message when the cart is empty too, or straight over the die-cut and the
talón (one cut, nothing above it). No ¡listo! line, no day
total. This overrides the handoff's fourth-state prose, where the sheet
disappeared behind the day's ticket. The full
no-results search card is likewise reserved for when both reads are empty —
pending sheet _and_ the stack's history search; over history results, nothing
paints above them.

### Motion

`--dur-fast` 120ms, `--dur-base` 200ms, `--dur-slow` 320ms, and
`--dur-draw` 700ms, only for drawing a chart; `--ease-out` by default,
`--ease-spring` for sheets only. Press is scale 0.97 on buttons, 0.99
on cards, ~120ms ease-out, **no colour change** — a finger covers it. Sheets
open with `--ease-spring` at 320ms. No parallax, no scroll-jacking, no
`backdrop-filter`.

## Components

There is **no shared button class** in this codebase; every component builds
its controls from tokens directly. That is a real property of the system, not
an oversight to be tidied away silently — but it means the rules below are the
contract, since no stylesheet enforces them.

### Buttons

- **Shape:** gently rounded (`--r-md`), pill for filter chips (`--r-pill`).
- **Primary:** `--accent` ground, `--accent-fg` text, 600 weight, min 44px
  tall.
- **Hover / Focus:** background shifts to `--accent-hover`; focus shows
  `--focus-ring` (`0 0 0 3px` of the accent at 30%). No lift, no glow.
- **Quiet:** transparent ground, `--border` hairline, `--ink-0` text.
- **Destructive:** `--danger` text on transparent, or `--danger` ground when
  the action is the sheet's primary confirm.
- **Disabled:** `--border` ground or 40–50% opacity, plus
  `cursor: not-allowed` — never a dimmed row (_The Dim-By-Ink Rule_).
- **Floating button (extended FAB):** «Nueva lista» on the dashboard,
  modelled on the «New project» button of the Claude app. A `+` glyph and the label, Geist
  600 at `--fs-15`, `--tinta-0` ground, `--accent-fg` text, `--r-pill`,
  48px tall (`--hit-tap`), 16px inset before the glyph and 20px after the
  label. It floats bottom-right, on the right gutter, above
  `env(safe-area-inset-bottom)`, and casts `--shadow-md`: it has genuinely
  left the page. Scrolling down the list folds it to a 48px circle with the
  glyph alone, and scrolling up unfolds the label, over 200 ms (none under
  reduced motion); at the top of the page it is always unfolded. Press is
  scale 0.97 like any button. It is the dashboard's
  one primary; there is no second way to create a list (_The One-Path
  Rule_). The empty dashboard has no list to float over: its «Crear la
  primera lista» call stands in for the button, which does not show.

### Chips

- **Filter chip:** `--paper-1` ground, `--border` hairline, pill, 13px.
- **Selected:** `--tinta-0` ground, `--accent-fg` text, border matches ground.
- **Tag chip:** `--paper-1`, 5px radius, 11.5px — a data label, not a control.
- **Dashed chip:** a slot that is empty or an action not yet taken.

**Store choice is a dropdown, not chips** (`StoreSelect`). The store pickers
in «Cerrar compra» and «Guardar un ticket» are a styled
native `<select>` — chips wrapped to two rows from the third store on and
broke the row's height against the date control. The «+ otra» entry is the
last option; where the store is optional, «Sin tienda» is the first. This
overrides the chip rows in frames 10b/26a.

### Cards / Containers

- **Corner:** `--r-lg` for interface cards; square for a sheet that bleeds,
  `--r-sheet` for other paper.
- **Background:** `--paper-0` for paper on the `--ground`; `--paper-1` when
  recessed; `--surface` for interface: a modal sheet, a popover, a menu.
- **Shadow:** none at rest; `--shadow-lg` while dragging.
- **Border:** none. A container is told apart from the ground by its tone.
- **Rows:** no dividers. Rows separate by their height and the grid; groups
  by `--space-5` and a label (_The Space-Not-Lines Rule_).

### Inputs / Fields

- **Style:** `--paper-1` ground, 1.5px `--border`, `--r-lg` radius.
- **Focus:** border becomes `--accent`; the ring is on the wrapper, not the
  input, so the whole control reads as focused.
- **Placeholder:** `--ink-2`. Not `--ink-3` — the shipped components still use
  `--ink-3` and that is recorded as a defect (see _Neutral_).
- **Error:** `--danger` text beneath, never colour alone.
- **The input pill** (`5d`) has no border: its cast is its elevation. With the
  keyboard open it takes a 2px accent `outline`. Not a shadow ring: a ring
  antialiases unevenly against the cast's own layers, and an outline follows
  the radius without joining the shadow stack.
- **Shared sigils:** `FIELD_SIGILS` in `frontend/src/lib/parseInput.ts` is the
  single definition of `#`, `+`, `*`, `@` and `|`. The parser, the Smart Input
  bar, the store filter and the item ficha's «Producto» rows all read it,
  alongside `Aa` for the sigil-less name and `≈` for the category. Neither is
  a sigil, and neither goes in `FIELD_SIGILS`: a name needs none, and a
  category comes from a closed list, so typing it would save nothing. Changing
  a sigil updates every consumer together.
- **Suggestion badges:** a field value nobody typed, offered for review, sits
  behind a badge (`.ficha__badge`) whose tooltip (`.ficha__tip`) carries ✕ and
  ✓. The icon names the source: `Lightbulb` for Open Food Facts, `Sparkles`
  for the AI. An AI guess also reads at weight 400 in `--ink-1`, so it never
  looks like a fact.

### Navigation

The list header is 56px, sticky, on the `--ground`, with no bottom hairline:
it is the same surface as the screen and the status bar above it. Back
is an accent-coloured arrow alone on the left, named «Volver a las listas».
Its 32px column mirrors the menu's, and its 44px hit area spills
over that column. The title is Bree Serif at the headline size, centred in
the space between back and the actions and truncated there, so it keeps the
same distance from the icons on both sides. The actions are on the right.
Back inside a sheet stays a chevron with the name of the step it returns to:
in a stack of sheets the way back is not obvious.

**Searching takes the whole header** (overriding `21b` / `5c`, where back
beside the pill read as a way out of search): the pill takes the place of
back, the title and the action cluster inside the same 56px row, flush to the
16px side gutters and centred vertically in the header row. Exiting search is
the close disc inside the pill or `Escape`, returning focus to the search
button. The pill is `--surface` with the 1.5px accent as a shadow ring (a
fractional border renders unevenly). It eases in over `--dur-base`; closing
returns the store chips, their row growing over `--dur-base` and their fade
over `--dur-fast`.

### Item Row

The signature component. **Three states, not two** — and the third is the one
the app exists for:

- **Pending — an instruction.** Empty status circle. What to buy: quantity
  needed, desired brand, target shop, set in the written face, uppercase. No
  price: the app does not yet know what this will cost, and inventing an
  estimate would present a guess with the authority of a record.
- **In the cart — the trip happening.** The circle takes the cart glyph on
  `--tinta-0`. The row moves below the die-cut into the cart stub. Names stay
  written (you wrote them, also on the stub); the stub's rubric and seal are
  printed, because from the cut down the sheet is a counterfoil.
- **Bought — a record.** Check on `--verde-0` on today's rows, yielding its
  slot to the bare re-buy glyph in `--ink-2` on earlier rows. What happened:
  actual quantity or weight, the shop, what it actually cost, unit price
  beneath — printed in mono, uppercase, with the amount in the right-hand
  column in `--ink-1` (the Grayscale Ink Rule; only the tick is green).

**The die-cut.** The boundary between pending and cart is a perforation
(`.perf`), not a divider: it is the paper's own cut, the one stroke across
a sheet that the Space-Not-Lines Rule keeps. The holes show `--void`: the
ground in light, a hole deeper than the ground in dark.

**The cart is torn off, not expired.** Crossing midnight, whatever is still
in the cart detaches along the die-cut and falls into the previous-purchase
area as a receipt with gaps — a real purchase missing data, not a reminder.
Nothing is asked of the user, and the date already says how old it is.

**The stack shows its last ten trips expanded** (overriding frame `18a`,
which folded all but one, so most shops ended up as headers or behind the
door). The «Compras anteriores» door keeps everything older than the tenth.
The stack's first
page carries its lines in one batched read (`include_items`), so ten open
receipts cost one request, not ten.

**No strikethrough — anywhere in the app.** It defaces the one field that did
_not_ change — the product's identity — while giving no acknowledgement to
the fields that did, and it makes re-buying feel like undoing something dead,
when re-buying is a primary function. The state is carried by the circle, the
sheet, the typeface and the amount column. No token or class draws a
strike.

### Paper Sheet

One sheet on the ground, the receipts below, each spanning the full
width of the screen and parted by 32px of ground. The sheet's title sits on
the gutter with no underline beneath it. What tells them apart at a
glance — and carries the paper metaphor — is the **rim light** on the
receipt's cut edge in light, the **perforation** and the receipt's miniature.
Both sheets share one face (`--paper-0`) and one relief (cast in light, edge
in dark — _The Same-Relief Rule_). Those read one-handed in an aisle.

The crease (a static treatment for the live product, a procedural generator
for marketing surfaces) is **not built**. Its analysis is on record in
[docs/design/crease-archive.md](docs/design/crease-archive.md); its tokens
(`--paper-facet-*`, `--paper-relief-*`, `--paper-seed`, `--paper-amp`) ship
unused.

### Bottom Sheets

Every bottom sheet builds on the shared `Sheet` primitive
(`frontend/src/components/Sheet.tsx`) — portal, scrim, grabber, dismissal,
focus trap, scroll lock and the open/close slide live there once. See
AGENTS.md for the behavioural contract.

**The panel's relief and its skirt** (`Sheet.css`). A modal panel carries the
lit top edge and the cast; the theme zeroes the one it does not draw. Its
bottom edge stays undrawn, because the panel is anchored to the screen edge.
The spring entrance overshoots by up to about 10% of the panel's height, so
no fixed sink covers every sheet. Instead, the skirt paints solid copies of the
panel, stepped down by 8vh, before the cast: the bounce shows more sheet,
never the wall behind it, and the sheet never casts onto its own skirt. The
copies stay contiguous only while the panel is taller than the 8vh step, so a
new sheet must not be shorter than that. They
are offset copies, not one spread shadow, because a spread inflates the
corner radius and paints into the notches beside the rounded top corners.
The exit is a transition, not an animation, so a dismiss mid-entrance slides
down from where the panel is; `Sheet.tsx` reads that transition's duration to
time the unmount.

**Set-only switch** (list options sheet, `21a`). The default-list switch has
no off gesture — the default moves by marking _another_ list (ADR-007). While
on, it renders dimmed (opacity 0.5, `aria-disabled`); the tap still lands and
is answered with a toast naming the way out. This overrides the plain switch
in frame `21a`.

### Notification Invitation

The question «¿Activar notificaciones?» floats above the add bar, in the bar's
own layer: same surface, same width, same cast (`--pill-cast`). The ground is
kept for content, so the invitation never sits among the sheets. This replaces
the rounded card under the list header in the handoff (JAV-558).

It answers with the two discs of the ficha, no then yes (`ChoiceDiscs`). Each
disc is 28px with a 44px touch area, and the 16px gap keeps the two areas
apart. On an iPhone without the install there is no question: it explains the
install and carries a plain ✕.

The answer is shown before the card goes. «No»: the green disc fades, the red
one slides to its place, and the card sinks behind the add bar. «Yes»: the red
disc slides under the green one, which turns into a spinner while the title
says «Activando notificaciones…»; then the card sinks, which is the
confirmation: there is no success toast. After a failure a toast says so and
the question comes back. Under reduced motion nothing moves.

It gives way to typing, to the search and to any toast. The end of the scroll
keeps room for it, so it never covers the last row.

## Do's and Don'ts

### Do:

- **Do** set type through `--font-*` variables and size it from the scale
  (`--fs-*`, or a `calc()` against `--written-scale`). A runtime appearance
  setting is planned; hard-coded faces and sizes would break it.
- **Do** use the semantic type classes (`.t-h2`, `.t-price`, `.t-caption`)
  when adding new UI. They are defined in `colorsAndType.css` and they are the
  intended hierarchy.
- **Do** reference canonical tokens: `--ink-1`, `--paper-0`, `--tinta-0`.
- **Do** give every figure **in the amount column** — and every EAN —
  `font-variant-numeric: tabular-nums` in JetBrains Mono. Inline quantities
  are exempt; see _The Tabular Numerals Rule_.
- **Do** match paired faces by measured cap height, not by px value.
- **Do** keep touch targets at `--hit-min` (44px) or larger; the design scene
  is one-handed use in a supermarket aisle.
- **Do** author dark-mode values by hand for every new colour — in the media
  query **and** in both `.theme-*` mirrors.
- **Do** measure a new ink against the surface it will sit on, in both lights
  (_The Surface-Relative Ink Rule_).
- **Do** add tracking whenever setting uppercase.
- **Do** keep the accent rare — it marks what is interactive, not what is
  present.
- **Do** put content on the grid: the 16px gutter on both sides, one leading
  edge, one text column, one trailing edge.

### Don't:

- **Don't** write a raw `font-size` in px in a component; sizes come from the
  scale. The exceptions are an emoji in a fixed tile and a fixed-column
  field glyph in the item ficha (The Type-In-Rem Rule).
- **Don't** add a second name for a token. Components read the canonical
  tokens in `colorsAndType.css`; an alias lets a theme change miss one name.
- **Don't** strike through purchased items — no strikethrough anywhere.
- **Don't** dim a row with `opacity`; secondary is said with ink and weight.
- **Don't** show a price on a pending item unless it is a real recorded
  figure, and then style it as a hint: the Data face at `--fs-12`, `--ink-2`,
  never bold, in the amount column, dashed while unconfirmed. Never italic —
  no family in this system loads an italic face, so `font-style: italic` is
  synthesized oblique, and on the written face that shears an already-slanted
  script into something that reads as broken.
- **Don't** round paper. Sheets are square at a bleed edge and `--r-sheet`
  elsewhere; a 14px corner turns paper into a card.
- **Don't** let the paper leave the list. Sheet, perforation and handwriting
  belong to an open list; the rest of the app is flat interface on the same
  ground.
- **Don't** draw a line between rows, sections, or the header and the screen.
  Use space, a label and the grid (_The Space-Not-Lines Rule_).
- **Don't** add a secondary label or description that repeats what the layout
  already says. Keep the copy that prevents a mistake: destructive actions,
  consent, units, and accessible names. This wins over the handoff's copy.
- **Don't** give one screen or one list a ground of its own. The ground is
  one colour across the app and the system bars, or the choice is not
  offered.
- **Don't** illustrate the paper metaphor. No torn edges, no photographic
  paper texture, no curled corners, no coffee stains. The material lives in
  the palette, the geometry and the light.
- **Don't** add a shadow between sections, rows, or cards inside a screen. The
  sheets-on-the-ground relief is an exception for genuinely separate objects,
  not licence.
- **Don't** desaturate surfaces when applying the grayscale ink rule.
- **Don't** derive dark mode with `filter: invert()`, and don't take a dark
  shadow on trust — if you can't see it, it isn't there.
- **Don't** use `backdrop-filter`, parallax, or scroll-jacking; don't change
  colour on press.
- **Don't** build a glossy consumer look: gradient hero cards, large rounded
  blobs, confetti, celebratory animation on a checkmark. Buying milk is not an
  achievement; the confirmation is the record and the total.
- **Don't** build an enterprise dashboard: dense sortable grids, sidebar nav,
  KPI tiles. This is a phone in an aisle with one hand occupied.
- **Don't** style a store name as a brand. Store names are user-entered
  **data** and get no brand colour, no logo, no chrome of their own —
  PRODUCT.md forbids implied supermarket endorsement and this is its visual
  counterpart.

---

Options decided against (aisle mode, the floating close-trip pill, per-list
or shared boards, ticket stitching) are on record in the design handoff
(claude.ai design project `dfaf3276`). Don't propose them again without new
evidence.
