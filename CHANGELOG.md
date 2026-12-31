# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

---

## [0.43.1] — 2026-12-31

### Fixed
- **backend:** Say «últimos N meses» only for consecutive months (JAV-581) (#840)

- **backend:** Check pooled connections before use (JAV-579) (#839)

- **backend:** Compare stores only on the same pack format (JAV-578) (#841)


---
## [0.43.0] — 2026-12-31

### Added
- **frontend:** Ask for notifications above the add bar (JAV-558) (#831)


### Changed
- **frontend:** Drop labels that repeat what the layout says (#829)


### Fixed
- **frontend:** Keep list scroll position when Safari drops overflow-anchor (JAV-524) (#830)

- **frontend:** Never show an older search's list under a new one (JAV-565) (#833)


---
## [0.42.0] — 2026-12-30

### Added
- **api:** Log each list's changes and serve them since a cursor (JAV-554) (#820)

- **frontend:** Keep each list on the device and download only its changes (JAV-555) (#821)

- **frontend:** Paint past purchases from the copy on the device (JAV-556) (#822)

- **frontend:** Keep receipt thumbnails on the device (JAV-557) (#823)


### Fixed
- Remove stored lists when nobody is signed in (JAV-553) (#819)


---
## [0.41.0] — 2026-12-30

### Added
- **frontend:** Count waitlist visits and publish a privacy policy (#812)


### Fixed
- Read stored receipts with the purchases page (JAV-551) (#814)

- **deps:** Bump tar to 8.1.12 to close a symlink advisory (#816)


---
## [0.40.3] — 2026-12-28

### Fixed
- **frontend:** Read a barcode typed with spaces in the smart bar (JAV-529) (#809)

- **backend:** Suggest products by any part of the name (JAV-533) (#808)


---
## [0.40.2] — 2026-12-28

### Changed
- **backend:** Build each item read in one pass (#805)


### Fixed
- **frontend:** Keep sheets above the iOS keyboard (JAV-523) (#800)

- **backend:** Name the psycopg2 driver in the Postgres URL (#804)


---
## [0.40.1] — 2026-12-27

### Changed
- **backend:** Cache folded product names (#792)


### Fixed
- **backend:** Limit the length of a brand (JAV-495) (#793)

- Limit the Open Food Facts name and the learned receipt names (JAV-496) (#794)

- Limit the store and the product name in the receipt save (JAV-497) (#795)

- **frontend:** Find the API snapshot from the mutation sandbox (JAV-498) (#796)


---
## [0.40.0] — 2026-12-27

### Added
- Delete a recorded purchase (JAV-487) (#787)

- Archive and unarchive lists (JAV-488) (#788)

- Open a purchase's sheet from the price history (JAV-486) (#789)


### Changed
- Retire the Siri shortcut and its API keys (#783)


### Fixed
- **frontend:** Keep sheet buttons in sight and show every container suggestion (JAV-482, JAV-483) (#784)


---
## [0.39.3] — 2026-12-26

### Fixed
- **backend:** Migrate once per deploy, not at every container start (JAV-24) (#780)


---
## [0.39.2] — 2026-12-26

### Changed
- **backend:** Compress API responses (#775)


### Fixed
- **frontend:** Stop loading trips that were deleted (#774)


---
## [0.39.1] — 2026-12-26

### Fixed
- Skip the lost copy warning when receipt storage is off (#765)

- **frontend:** Centre the clear button in the input bar's round end (#766)

- **frontend:** Centre the segmented pill in its track in dark mode (#767)

- **frontend:** Refresh the items and the stack together (JAV-454) (#768)

- **frontend:** Keep the stack unfolded when the list empties (#771)


---
## [0.39.0] — 2026-12-24

### Added
- Upload a receipt once and keep the photo when a scan fails (JAV-438) (#761)


### Fixed
- **frontend:** Keep the photo of a HEIC receipt, or say it is not kept (#760)

- **frontend:** Show the icon when a receipt photo cannot be displayed (#762)


---
## [0.38.0] — 2026-12-24

### Added
- **frontend:** Add an «Acerca de» view that credits Open Food Facts (JAV-415) (#753)

- **backend:** Read receipts on the backend (#754)

- Read receipts on the backend instead of in the browser (JAV-413) (#755)


### Fixed
- **backend:** Refuse NaN and infinite prices on a line, rename leftover «off» sources (#752)


---
## [0.37.0] — 2026-12-23

### Added
- **backend:** Widen the category vocabulary from five supermarkets' menus (JAV-420) (#735)

- Show, confirm and correct a product's category (JAV-419) (#737)

- Show the price history by category (JAV-400) (#745)

- **backend:** Split the categories too broad to follow a price (JAV-434) (#746)

- **backend:** Match receipt names by circle, then by consensus (JAV-418) (#747)

- Make the price a field of the line in the item sheet (JAV-433) (#749)


### Changed
- Rename the «off» source to «openfoodfacts» (JAV-421) (#738)


### Fixed
- **backend:** Give the nightly classify a time budget and cap batch splits (JAV-416) (#731)

- **backend:** Ignore an inherited EAN in the pending-duplicate check (JAV-417) (#734)

- Show the scanned code in 13b and let it be removed (JAV-411) (#739)

- **backend:** Log the app at INFO and mark each classify run (#740)

- **backend:** Treat a lost Gemini connection as unavailable (JAV-432) (#742)


---
## [0.36.0] — 2026-12-21

### Added
- Inherit the EAN on new lines when it is unambiguous (JAV-410) (#718)

- Suggest the closest pending item when a receipt line falls just under the match threshold (JAV-409) (#719)

- **backend:** Generic product categories from Open Food Facts (#726)

- **backend:** Guess product categories with Gemini in the nightly classify (JAV-242 part 2) (#727)

- **frontend:** Ask for the product-classification consent in Ajustes (JAV-242) (#728)


---
## [0.35.0] — 2026-12-20

### Added
- Store Open Food Facts categories in barcode_cache (JAV-393) (#711)

- Cache the EANs list lines carry with no barcode_cache row in the OFF backfill (#713)


### Fixed
- Fold the product key and drop price history scope (JAV-392) (#710)

- Keep the scanned EAN when a suggestion is picked in 13b (JAV-408) (#712)

- Answer 503, not 404, when Open Food Facts is rate-limited or down (JAV-412) (#715)


---
## [0.34.0] — 2026-12-19

### Added
- **ficha:** Drop subtitle and show input-bar sigils before Producto fields (JAV-351) (#707)


### Fixed
- Optically match and soften the re-buy icon (#705)


---
## [0.33.1] — 2026-12-18

---
## [0.33.0] — 2026-12-17

### Added
- Home rows show only the emoji, the name and the last activity (JAV-335) (#657)

- «Nueva lista» becomes a floating button (JAV-336) (#658)

- Rows and sections part by space, not lines (JAV-337) (#660)

- Animate a ticket folding and unfolding (JAV-349) (#663)

- Per-worktree dev servers from Claude Code (devserver mod) (#668)

- Drop sheet Cancelar links, move primary CTAs down, and add field clear button (JAV-353, JAV-354) (#673)

- **items:** Move item actions to long-press sheet and add swipe-to-delete with undo (JAV-355) (#681)

- **backend:** Email admin on waitlist signups and in-app feedback (#686)


### Changed
- Read BACKEND_URL from lib/environment in sw.ts (JAV-356) (#679)


### Fixed
- One ground behind every list, fused with the system bars (JAV-332) (#652)

- Sheets bleed to the screen edge (JAV-333) (#653)

- The home header names the screen, not the app (JAV-334) (#655)

- Drop the list's progress bar (JAV-347) (#661)

- Put the ticket card on the grid (#662)

- Put the home on the grid (#664)

- Put the item ficha on the grid (#665)

- Keep sheets on the keyboard (JAV-352) (#666)

- Put the close sheet on the grid (#667)

- Let dev scan receipts with an App Check debug token (#670)

- Put the receipt review on the grid (#669)

- Expand list header button touch targets to 44px (JAV-350) (#672)

- Let search take the whole list header (JAV-348) (#671)

- Put «Sueles comprar» on the grid (#674)

- **dashboard:** Fix mobile drag-to-reorder on home list rows (JAV-343) (#680)

- Put settings and members on the grid (#682)

- Put the minor sheets on the grid (#683)

- **backend:** Cap waitlist admin alerts per hour (JAV-360) (#687)

- A 16px gutter, with icons centred in mirrored columns (#688)

- The camera scanner says so when there is no camera API (JAV-364) (#689)

- A near-neutral ground, paper and surface (JAV-361) (#690)

- Back from a list is an arrow, title centred between the icons (JAV-362) (#691)

- Type in rem, geometry in px (JAV-363) (#692)

- Match list header back arrow size to search and menu icons (#693)

- Leave the Android navigation bar to the system theme (#694)

- Bring the item row and the Impeccable sidecar back in line with DESIGN.md (#695)


---
## [0.32.0] — 2026-12-13

### Added
- Undo a format taken from the name (JAV-327) (#644)


### Fixed
- Count units only before a plural container (JAV-328) (#639)

- Say «Sacado del nombre» only when the whole format came from it (JAV-330) (#640)

- Say the word stays in this name after undoing a cut (#645)


---
## [0.31.0] — 2026-12-13

### Added
- The container as part of the pack format (JAV-245) (#633)


### Fixed
- Keep the mappings of weighed lines the backfill skips (#635)


---
## [0.30.1] — 2026-12-12

### Fixed
- **ci:** Compare the review workflow guard against the default branch (#624)

- **backend:** Refold name_folded once the old revision is gone (JAV-318) (#626)

- **frontend:** Render receipt barcode scanner inside sheet (#627)

- **frontend:** Drop barcode lookup results after scanner closes (JAV-324) (#628)


---
## [0.30.0] — 2026-12-09

### Added
- **frontend:** The ficha saves its edits with «Guardar» (#557)

- Show scanned code format in item sheet before save (JAV-264) (#617)

- Correct a saved purchase's store, date and total (JAV-316) (#620)


### Changed
- **frontend:** Read canonical tokens and drop the legacy aliases (#598)

- **backend:** Filter suggestions and elsewhere in SQL via name_folded (JAV-281) (#618)


### Fixed
- **backend:** Bump grpcio to 1.85 ahead of Google Cloud's PQC minimum (#582)

- **deps:** Override vulnerable cross-spawn, minimatch, tar and websocket-driver (#592)

- Build item responses explicitly, bound item names, count only settled trips (#595)

- **backend:** Stop swallowing unrelated errors, cap hung push sends, keep a scan on its purchase (#593)

- Refuse a receipt apply that links another list's scan or moves a linked one (JAV-302) (#597)

- **frontend:** Settle seven small debts in the list screen and its helpers (#596)

- **backend:** Mock httpx in the barcode format test so mutmut stops segfaulting on macOS (JAV-282) (#603)

- **frontend:** Let Sheet fade every step swap the same way (#602)

- **backend:** Enforce one default list per user in the database (JAV-268) (#605)

- **backend:** Refuse a second apply of the same receipt scan (JAV-305) (#604)

- **frontend:** Ask before a dismiss gesture drops a sheet's unsaved work (JAV-260) (#608)

- **ci:** Set GH_REPO so review-skipped can post its comment (JAV-261) (#609)

- **frontend:** Dismiss a swiped suggestion at once under reduced motion (JAV-286) (#610)

- **backend:** Answer 503 when token check cannot fetch Google certs (JAV-303) (#612)

- **backend:** Send epoch purchase_ends_at for bought items without a trip (JAV-306) (#614)

- **frontend:** Treat 409 on illegible-receipt save as already saved (JAV-304) (#613)

- **frontend:** Include label phase in Sheet step (JAV-307) (#616)

- **frontend:** Polish the «¿Descartar los cambios?» prompt (JAV-312) (#611)


---
## [0.29.3] — 2026-11-25

### Fixed
- **frontend:** Give a scanned own brand its chain (#549)


---
## [0.29.2] — 2026-11-22

### Fixed
- **frontend:** Steady the ficha's catalogue tips and refresh bought lines (#539)


---
## [0.29.1] — 2026-11-21

### Fixed
- Drop the legacy "quantity" pack source (#536)


---
## [0.29.0] — 2026-11-21

### Added
- Edita nombre, marca, cantidad y tiendas de una línea comprada (#525)

- Escanea o escribe el código de una línea desde su ficha (#527)

- Una línea al peso no tiene formato, venga de donde venga (#528)

- **frontend:** Show pack format on pending and in-cart rows (JAV-259) (#532)


### Fixed
- **items:** A repeat purchase that resends current values stays a repeat (#530)


---
## [0.28.2] — 2026-11-19

---
## [0.28.1] — 2026-11-18

### Changed
- **prices:** Drop the unused frontend price delete (JAV-247) (#496)

- **routers:** Register routes without decorators so mutmut mutates endpoints (JAV-248) (#498)


### Fixed
- **lists:** Make list creation idempotent and keep the name on failure (JAV-69) (#497)

- **items:** A repeat purchase no longer reopens the un-purchase grace (#502)

- **skills:** Stop babysit-pr counting failed reviews and missing CI as clean (#506)


---
## [0.28.0] — 2026-11-17

### Added
- **input:** * sigil sets the pack format (JAV-241) (#491)
- **prices:** the ficha offers «Registrar un precio» on a record with no price history yet (JAV-204) (#494)


---
## [0.27.2] — 2026-11-16

### Fixed
- A format copied from another line is a guess, not typed (#487)

- A line with one piece and no content doesn't hide an older format (#489)


---
## [0.27.1] — 2026-11-16

### Fixed
- Don't read a size like «18 x 18 cm» as a pack count (#484)


---
## [0.27.0] — 2026-11-16

### Added
- Price packs per kg, L or ud, and group price history by product (#472)

- **prices:** Show and edit pack formats on rows, sheets, history and editors (#473)

- Read the pack format out of item names (#475)

- Fill a line's pack format from its receipt line (#481)

- Fill a new line's pack format from Open Food Facts (#482)


### Fixed
- **close-trip:** Hide the receipt scan hand-off when scanning is off (#474)


---
## [0.26.1] — 2026-11-15

### Fixed
- **deps:** Raise @hono/node-server override to 2.1.6 (#461)

- **deps:** Override qs to patch two stringify DoS advisories (#469)


---
## [0.26.0] — 2026-11-13

### Added
- Put the euro sign after the figure on every price (#454)

- Group thousands, drop mixed-basis ranges, move the € in the handoff (#455)

- Record reduced-label prices and the price before (#457)

- Show and record reduced-label prices (JAV-221) (#458)


### Fixed
- Read the QR on reduced-price weighed labels (#459)


---
## [0.25.0] — 2026-11-11

### Added
- **receipt:** «Cantidad y precio» in the receipt line detail (#447)

- **chains:** Backend for scanning weighed-goods labels (#448)

- **scanner:** Scan a weighed label at close (#449)

- **close:** One set of parts for closing a trip and reviewing a receipt (#451)


---
## [0.24.0] — 2026-11-10

### Added
- **insights:** Backend spend-insight engine (#423)

- **chains:** Chain profiles module in the backend (#424)

- **reports:** Monthly report trigger with idempotent runs (#426)

- **reports:** Send the monthly report over SMTP, with a per-list opt-out (#430)

- **insights:** Baseline over up to 12 complete months, plus same month last year (#434)

- **insights:** Spend coverage alongside every report (JAV-217) (#435)

- **reports:** Monthly report email and opt-out pages per the approved design (#436)

- **reports:** Owner's monthly report switch in the list options sheet (#437)


### Fixed
- **e2e:** Pin the app version in the settings-sheet baselines (#420)

- **receipt:** Check the receipt date server-side and repair misread years (#425)

- **lists:** Delete a list that has trips or stores (#427)

- Read server timestamps with or without a zone suffix (#428)

- Store timestamps as timezone-aware UTC (timestamptz) (#429)

- **prices:** Default a bought line's price store to its trip's store (#443)

- **receipts:** Link a targeted attach's missed lines to the trip instead of duplicating them (JAV-232) (#444)


---
## [0.23.10] — 2026-11-03

### Fixed
- **deps:** Bump pyasn1 to 0.6.5 (#417)


---
## [0.23.9] — 2026-10-30

### Fixed
- **deps:** Bump serialize-javascript to 7.1.3 (#402)

- **deps:** Pin serialize-javascript to 7.1.3 via override (#410)


---
## [0.23.8] — 2026-10-27

### Fixed
- **search:** Ignore accents in filters and suggestions (#396)

- **frontend:** Infer an own brand's store on every path that sets a brand (#398)


---
## [0.23.7] — 2026-10-27

### Changed
- **backend:** Build settings, engine, and GCS client lazily via lru_cache (#390)


### Fixed
- **deps:** Bump transitive undici past the content-encoding DoS (#386)

- **deps:** Bump fast-uri to 3.1.9 (#391)

- **frontend:** Keep a signed-in user out of the waitlist on an offline cold start (#394)


---
## [0.23.6] — 2026-10-24

### Fixed
- **smart-input:** Quote multi-word sigil suggestions and skip values already added (#384)


---
## [0.23.5] — 2026-10-24

### Fixed
- **deps:** Bump Pillow to 13.0.0 for TIFF security fixes (#382)


---
## [0.23.4] — 2026-10-19

### Fixed
- Serve server-made receipt thumbnails instead of the original (#375)


---
## [0.23.3] — 2026-10-11

### Fixed
- **deps:** Bump urllib3 to 2.8.0 for security advisories (#364)

- **deps:** Patch 15 Dependabot advisories in the frontend lockfile (#366)


---
## [0.23.2] — 2026-10-11

### Fixed
- **receipt:** Past-day scans, one line per item, receipt dates, empty trips (JAV-208, JAV-209, JAV-210, JAV-211) (#361)


---
## [0.23.1] — 2026-10-11

### Changed
- **receipt:** Parse receipts with gemini-3.8-flash, replacing gemini-3.5-flash (#357)


---
## [0.23.0] — 2026-08-22

### Added
- **lists:** Add member names and cart count to ListRead (JAV-136) (#232)

- **data:** The Purchase entity — schema, migration, backfill, ADR (JAV-123) (#233)

- **trips:** Assign purchases to the open trip, stamped from the client timezone (JAV-124) (#234)

- **trips:** Close-trip endpoint — subset claim + batch price confirm (JAV-126) (#241)

- **purchases:** Purchase read endpoints — stack summaries, lines, archive (JAV-127) (#242)

- **storage:** GCS receipt storage — ADR-015, signed-URL service, retention hook (JAV-131) (#244)

- **auth:** Receipt-scanning consent — account preference, settings API, enforcement (JAV-132) (#246)

- **receipt:** File endpoints — signed upload, per-purchase reads, PDF support (JAV-133) (#248)

- **lists:** Per-user per-list board with rotation auto-assign (JAV-135) (#249)

- **suggestions:** Cross-list lookup for the empty-search line (JAV-138) (#251)

- **members:** Ownership transfer — hand off before leaving, targeted notices (JAV-137) (#252)

- Staging environment wiring and develop-branch workflow (#308)

- **redesign:** The 2026-08 redesign — lists, purchases, receipts, dark & a11y (JAV-112) (#312)

- **stack:** The last ten trips stand expanded, batched into one read (JAV-187) (#322)

- **lists:** Default-list switch dims when locked and explains itself (JAV-195) (#319)

- **sheets:** Store choice is a dropdown, not chips (JAV-196) (#320)

- **offline:** Anchor the connection band to the bottom edge (JAV-200) (#325)


### Changed
- Remove community price end-to-end (JAV-134) (#235)

- Replace the six same-day rule copies with the trip-open rule (JAV-125) (#237)


### Fixed
- **deps:** Override js-yaml to patched 4.3.0 (#231)

- **sheets:** Drag-anywhere dismissal, drop redundant cancel buttons (#314)

- **sheet:** Dark scrim, scrim fade, and overshoot skirt (JAV-192, JAV-193, JAV-194) (#315)

- **list:** Viewer z-order, input pill height and focus ring, folded trip padding (JAV-183, JAV-188, JAV-189) (#316)

- **list:** The sheet stays at zero, and search defers to the stack's read (JAV-186, JAV-191) (#317)

- **receipts:** Fold promos into their product, lock stray discounts, and let the review correct a line's amount (JAV-184, JAV-185) (#318)

- **search:** The pill takes the header title slot, with entry motion (JAV-190) (#321)

- **sheets:** Count the body scroll lock across overlapping sheets (JAV-199) (#324)

- **list:** Priming card per the approved frame; no inherited centering from #root (JAV-197, JAV-198) (#326)


---
## [0.22.0] — 2026-08-01

### Added
- **offline:** Replace the write queue with a read-only offline mode (#208)

- **stores:** Per-list store registry with canonical display names (JAV-82, PR-B) (#221)

- **frontend:** Derive API types from the backend OpenAPI schema (JAV-77) (#224)

- **receipts:** Log and persist inference source on receipt parses (JAV-57) (#228)


### Changed
- **e2e:** Run Playwright on two workers in CI (JAV-49) (#191)


### Fixed
- **test:** Visual baselines that can no longer pass while showing the wrong UI (JAV-60) (#181)

- **test:** Make the timezone a fixture and assert the strikethrough (JAV-70, JAV-71) (#183)

- **receipt:** Retry AI receipt scan on transient failure and split error messages (JAV-51) (#186)

- **e2e:** Close backend contract gap (JAV-48) (#187)

- **a11y:** Declare Spanish as the document language (JAV-11) (#190)

- **sync:** Stop an in-flight read from reverting a write (JAV-81) (#194)

- **push:** React to the enablePush outcome so the priming card retires (JAV-104) (#209)

- **offline:** Say «Sin conexión» when a list load never reached the server (JAV-106) (#210)

- **e2e:** Hold the toast timer under the price-delete-guard screenshots (JAV-102) (#211)

- **lists:** Leave a list that stops being yours (JAV-105) (#213)

- **ci:** Fail loudly when a PR edits the review workflow, and let the reviewer run commands (JAV-50) (#215)

- **items:** Let a fresh write revert a backdated purchase (JAV-46) (#217)

- **prices:** Judge same-day guards in the viewer's calendar (JAV-63) (#218)

- **hooks:** Format staged frontend files with Prettier before commit (JAV-109) (#220)

- **stores:** Compare store names by deterministic key (JAV-82, PR-A) (#219)

- **e2e:** Validate write-path mock responses against backend models (JAV-78) (#222)

- **frontend:** Construct Firebase and Gemini clients lazily (JAV-47) (#223)

- **prices:** Price_per is KILOGRAM or nothing, on the way in and out (JAV-111) (#225)

- **skills:** Anchor babysit-pr run-id grep to the View job link (JAV-79) (#227)


---
## [0.21.1] — 2026-07-29

### Fixed
- Let users confirm and correct a misread receipt date (JAV-54) (#137)

- **deps:** Patch react-router and fast-uri Dependabot advisories (#138)

- **deps:** Patch postcss path-traversal advisory (#139)

- Repair pnpm-lock.yaml broken by concurrent lockfile merges (#151)

- **ci:** The automatic PR review posts its findings again (#165)

- **skills:** Babysit-pr had the strict-checks policy backwards (#166)


---
## [0.21.0] — 2026-07-24

### Added
- Configure vitest coverage and fill test coverage gaps (#126)

- Add impulse buys from the receipt scan sheet (#127)

- Notify list members when items are added or purchased (#128)


### Fixed
- Retarget babysit-pr at @claude and make its loop terminate correctly (#120)

- Make Claude review runs findable, and review new PRs automatically (#122)

- Patch 31 Dependabot vulnerabilities in backend dependencies (#124)

- Patch 19 Dependabot vulnerabilities in frontend dependencies (#125)


---
## [0.20.0] — 2026-07-22

### Added
- Siri Shortcuts integration (JAV-7) (#111)

- Explicit per-user default list (JAV-43) (#113)


### Fixed
- Name the Siri shortcut 'Carro Que Sí' for better Siri recognition (#112)

- Make the hook tests cwd-independent and run them in CI (#116)

- Cut the barcode reticle out of the scanner veil (JAV-19) (#118)


---
## [0.19.3] — 2026-07-15

### Fixed
- Pin pnpm/action-setup to frontend's packageManager version (#100)

- Barcode scanner overlay illegible in dark mode (#99)

- Isolate Docker baseline-generation from host node_modules/pnpm store (#104)

- Restore host ownership of baseline PNGs after Docker snapshot regen (#105)

- Match receipt lines to recently purchased items within a date window (#108)


---
## [0.19.2] — 2026-07-08

### Fixed
- Restore dev-only App Check guard to unblock receipt scanning (#94)


---
## [0.19.1] — 2026-06-22

### Fixed
- Exclude unit-suffixed quantities from avg_quantity in due suggestions (#87)

- Allow text input in quantity field on mobile (#88)


---
## [0.19.0] — 2026-06-18

### Added
- Implement waitlist / early access gate (#79)


### Changed
- Remove redundant list() wraps in prices._query_by_scope


### Fixed
- Gate dashboard receipt scan option behind AI_RECEIPT_SCANNING flag (#81)

- Address Gemini review — restore WaitlistSignup import and harden hooks

- Address second Gemini review — sequential ruff, regex coverage, deleted-file guard

- Address third Gemini review — OSError guards for uv/pnpm and wider commit-msg regex

- Address fourth Gemini review — func.count() for cap checks and list[dict] types

- Address fifth Gemini review — isinstance guards for JSON hook inputs

- Address seventh Gemini review — correct 422 status and block git commit -n

- Guard against null command value in block_no_verify hook

- Use recursive glob patterns in lefthook.yml

- Update test and deprecation for 422 status change

- Use surgical heredoc regex instead of truncating at first <<

- Skip eslint in stop_checks if node_modules not installed


---
## [0.18.0] — 2026-06-03

### Added
- Per-user feature flags with ai_receipt_scanning gate (#70)


### Fixed
- Correct migration down_revision to restore single Alembic head (#71)


---
## [0.17.0] — 2026-06-01

### Added
- Support multiple agent harnesses via unified AGENTS.md (#63)

- Implement purchased quantity support (#64)

- Migrate to lucide-react icons and UI polish (#65)


### Fixed
- **ui:** Prevent add button overflow in SmartInputBar + swap ✨ for Sparkles icon (#66)

- **ui:** Replace remaining emoji stragglers with lucide icons (#67)


---
## [0.16.0] — 2026-05-31

### Added
- Add option to buy a purchased item again (Option 2) (#59)

- Add feedback submission model

- Replace FrequencySuggestionBanner with DueSuggestionsSheet (#58) (#60)

- Complete in-app feedback flow implementation and verification (#61)

- Suggest average quantity in due suggestions (#62)


### Fixed
- Delete receipt_scans before list to avoid FK violation (#57)

- Add autocomplete suggestions directly (#58)

- Merge alembic heads to unblock backend deployment

- Round avg_quantity to integer in due suggestions


---
## [0.15.0] — 2026-05-30

### Added
- Remove price entry from unpurchased items (#53)

- Offline support with stale-while-revalidate cache and write queue (#54)

- Redesign ReceiptScanSheet with unified row model and quantity support (#56)


### Fixed
- Correct receipt scan entry point and camera button description in CLAUDE.md

- Restore price logging on purchased items and history access on unpurchased


---
## [0.14.0] — 2026-05-28

### Added
- Add receipt parsers for 14 new Spanish supermarket chains

- Replace Cloud Vision OCR with Gemini AI receipt parsing (#52)


### Fixed
- Silence Workbox 'no route found' warning for backend API calls

- Repair receipt scanning with Firebase AI SDK fixes

- Move model and generationConfig into inCloudParams for hybrid inference

- Skip reCAPTCHA App Check init in dev to silence PAT errors

- Add image support and output language to on-device receipt scan session

- Set responseMimeType to application/json for structured AI receipt output

- Add json schema to on-device prompts

- Switch ai mode to prefer_in_cloud


---
## [0.13.0] — 2026-05-27

### Added
- Add receipt scanning implementation plan

- Receipt scanning (OCR bulk price logging) (#50)

- Show camera/gallery picker when scanning receipt on mobile


### Fixed
- Move receipt scan CTA inside ItemList scroll container

- Make FrequencySuggestionBanner visible via fixed bottom-panel wrapper

- Make PurchaseToast body opaque

- Render receipt-scan-cta before purchased section, not at end of scroll

- Resolve GCP credential errors and style ReceiptScanSheet

- Rewrite receipt parsers to handle Cloud Vision columnar OCR output


---
## [0.12.1] — 2026-05-26 — PWA asset fixes

### Fixed
- Replace favicon with spec-correct simplified silhouette

- Set monochrome icon purpose to 'monochrome maskable'

- Remove clip-rule attributes from monochrome SVG

- Set monochrome icon purpose back


---
## [0.12.0] — 2026-05-21 — Design system & mascot

### Added
- Add mascot asset and shared Mascot component

- Add mascot to sign-in screen

- Add mascot to list empty state

- Add mascot to dashboard empty state

- Add mascot to invite screen

- Replace placeholder icons with mascot

- Design system — composition notebook theme, new fonts, OS dark mode (#49)

- Replace index.css token block with design system tokens

- Load design system fonts and update theme-color

- Remove terminal theme system

- ThemeManager follows OS prefers-color-scheme, toggles theme-dark on body

- Remove SettingsScreen and theme switcher UI

- Add Wordmark component (Caveat + verde tick)

- Restyle SignInScreen — Wordmark, Caveat annotation, lifted CSS

- Restyle DashboardScreen with new tokens and Wordmark

- ListHeader title uses Bree Serif display font

- ProgressBar variant prop (primary=tinta, success=verde)

- Restyle ListCard with progress bar variant and new tokens

- ItemCard avatar uses self/other rule; price tag uses verde tokens

- Restyle CreateListCard with dashed border and display font

- FrequencySuggestionBanner — solid tinta add button, miel bg

- Restyle Toast, PurchaseToast, InstallBanner with new tokens

- Restyle SmartInputBar and FilterBar with new tokens

- Restyle all action sheets with shared chrome tokens

- Restyle BarcodeScanner overlay and reticle

- Update brand assets for new design system


### Changed
- Resize mascot PNG from 1024×1024 to 512×512 (940 KB → 265 KB)


### Fixed
- Filter bar visibility and search vs chip store behaviour (#48)

- Add og:image to invite share page for WhatsApp previews

- Add AuthContext mock to ItemList.test.tsx after ItemCard gained useAuth

- Replace fallback hex values with canonical tokens in ItemCard and ItemList CSS

- Remove stray closing parens in LogPriceSheet.css from sed token replacement

- Complete design system — brand assets and token cleanup


---
## [0.11.1] — 2026-04-26

---

## [0.11.0] — 2026-04-26 — Price history normalization

### Added

- Normalize mixed-unit price history to €/kg (#47)

### Fixed

- **frontend:** Ensure typecheck uses tsconfig.app.json (#46)

---

## [0.10.0] — 2026-04-24 — List filtering & quoted sigils

### Added

- `FilterBar` above the item list: chip mode (one chip per store, "Todas" resets) and search mode (slide-in text input with full sigil syntax) (#44)
- Quoted sigil values in `SmartInputBar` — spaces now allowed inside `#`/`@` values when wrapped in `"` or `'` (e.g. `@'Ahorramas express'`) (#43)

### Added

- Delete a logged price entry with a same-day guard: button only visible when `purchased_at` is today, backend enforces the same rule (422 otherwise) (#42)

---

## [0.9.0] — 2026-04-18 — Deep-linkable lists & store UX polish

### Added

- `/lists/:id` route so individual list screens are deep-linkable (#39)
- Last-used store pre-fill in `LogPriceSheet` persisted via `cqs_last_price_store` localStorage (1 h TTL) (#40)

### Fixed

- Dashboard list cards refresh silently when returning from a list (no flash) (#41)
- Deduplicate stores when the same `@` sigil appears multiple times (#38)

---

## [0.8.0] — 2026-04-10 — Own-brand inference & duplicate guard

### Added

- Auto-infer `@store` from ~50 Spanish supermarket own-brand names (e.g. `#Hacendado` → `@Mercadona`) via `lookupOwnBrandStore` (#35)
- Block adding a duplicate unpurchased item to the same list (#34)

### Added (infra)

- GitHub Actions CI pipeline (#33)

---

## [0.7.0] — 2026-04-07 — Cost totals & progress bar

### Added

- Running cost totals next to section labels: estimated total (accent) for unpurchased, daily spent (green) for purchased date groups; `≥` prefix when any item lacks a resolvable price (#31)
- `parseQuantityFactor` handles SI units (`g kg ml cl dl l`), count multipliers, and pack descriptors (#31)

### Fixed

- Progress bar scoped to the current shopping session, not all-time data (#30)
- Community price tooltip deduplicated; mobile ⓘ button interaction fixed (#29)

---

## [0.6.0] — 2026-04-03 — Inline price logging (`$` sigil)

### Added

- `$`/`€` sigil in `SmartInputBar` for logging a price at item creation; accepts comma/dot decimal and optional `/kg` suffix (#28)
- Price preview pill shown in input preview when a valid price is parsed (#28)

### Fixed

- Pause polling when tab is hidden; catch up on `visibilitychange` (#27)
- Add `User-Agent` header to Open Prices API requests; fix wrong response key (`items` not `results`) (#23, #24)
- Surface community price in `PriceHistorySheet` (#21)

---

## [0.5.0] — 2026-03-30 — Price tracking & barcode scanning

### Added

- Price tracking: community prices (Open Prices API), user-logged prices, price history grouped by store with SVG sparklines (#12)
- `LogPriceSheet` for manually recording prices; `PriceHistorySheet` with expanded chart + last/min/max stats (#12)
- Manual EAN input (`|` sigil, 8 or 13 digits); barcode lookup via OpenFoodFacts + local `barcode_cache` table (#20)
- `BarcodeScanSheet` pre-fills brand/store from lookup result (#20)
- Price fields moved onto `list_items` (dropped separate `price_records` table) (#15)

### Added (backend)

- `community_price.py` service with negative-cache for Open Prices API (#12)
- `barcode.py` router (`GET /barcode/{ean}`) (#20)
- `prices.py` router (`GET/POST/DELETE /lists/{id}/items/{item_id}/prices`) (#12, #42)

---

## [0.4.0] — 2026-03-25 — Purchased-item rules & frequency suggestions

### Added

- Purchase frequency auto-suggestions via `FrequencySuggestionBanner` — cycles every 6 s, dismissals in localStorage with backend-computed TTL (#11)
- Purchased items are read-only: rename/quantity/brand/store edits disabled; `ItemCard` renders tags as `<span>` for purchased items (#18)
- Prevent unchecking items after the calendar day changes (#17)
- Item list ordered by status/date; purchased items grouped by date (#16)

### Added (backend)

- `GET /lists/{id}/due-suggestions` endpoint (#11)
- `GET /lists/{id}/updated-at` polling endpoint (#11)

---

## [0.3.0] — 2026-03-20 — Theme system & settings

### Added

- 25 built-in themes (including Monokai Pro, Cobalt, Dracula) accessible from the user menu (#14)
- Settings screen with theme customization (#13)
- Price history grouped by item name + brand for manually added items (#13)

---

## [0.2.0] — 2026-03-10 — Invite system & core list UX

### Added

- `SmartInputBar` sigil system: `+` quantity, `#` brand, `@` store (multiple), parse preview (#parseInput)
- `ItemCard` with tag CTAs, `Toast` auto-dismiss, `ListHeader`, `ProgressBar` components
- Invite system: shareable UUID link, email-match enforcement, opt-in acceptance flow
- OG meta-tag preview page for invite links (`GET /i/{invite_id}`)
- Prefix-match autocomplete suggestions (`GET /lists/{id}/updated-at` + 5 s poll)

### Fixed

- Case-insensitive dedup in suggestions; stable sort order
- List owner cannot be removed; existing members cannot be re-invited

---

## [0.1.0] — 2026-02-28 — Foundation

### Added

- FastAPI backend with PostgreSQL (SQLModel + Alembic migrations)
- Firebase Auth integration — Google Sign-In; `get_current_user` / `require_member` / `require_owner` dependencies
- `POST /auth/sync` upsert endpoint
- Full lists, members, items, and invites CRUD
- React + TypeScript frontend (Vite + PWA via `vite-plugin-pwa`)
- Dev auth bypass (`DEV_AUTH_BYPASS` + `X-Dev-User-Id` header)
- Docker setup for backend; Firebase Hosting target for frontend
- In-memory SQLite test suite (no Postgres required)
