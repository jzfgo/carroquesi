# E2E Tests (Playwright)

Run: `just frontend test-e2e-container`. Runs against the **preview build**, not the dev server — if you've made frontend changes, build first (`just frontend build`) or just let Playwright's `webServer` config do it for you.

The host recipe, `just frontend test-e2e` (alias: `corepack pnpm test:e2e`), is for Ubuntu 24.04 only; on any other host a guardrail hook denies it. The container recipe runs the suite in the same Playwright image as `update-snapshots`, and passes its arguments to `playwright test` (`just frontend test-e2e-container --project=webkit tests/smoke.spec.ts`). WebKit needs system libraries at the exact versions Ubuntu ships (ICU 74, libjxl 0.8), so it cannot run on a rolling distribution such as Arch. The screenshots also pass there, because the fonts are the ones the baselines were made with.

## When it runs

The suite runs only on a developer's machine. CI does not have it.

- **On `git push`.** The pre-push hook (`scripts/pre_push_e2e.py`) runs every browser when the pushed commits can change the result: anything under `frontend/` except Markdown, `backend/openapi.json`, or shared tooling. `scripts/ci-changed-areas.sh` holds the rule. A failure blocks the push.
- **By hand**, with `just frontend test-e2e-container`. Do this before merging a frontend dependency bump, or a frontend change a bot pushed: Dependabot PRs, commits made on GitHub, commits the `@claude` workflow pushes and PRs from forks do not go through the hook. A failure they bring in shows up on the next push that touches the frontend, or in the release.

The hook tests the files on disk. It refuses to run when the pushed commit is not this worktree's HEAD, or when `frontend/` has uncommitted changes. It runs with `--retries=0`, and keeps a trace of each failed test in `frontend/test-results/`.

Two runs never overlap, because every worktree shares the container's `node_modules` volume. The second one says it is waiting. On an ARM Mac the amd64 image is emulated, so a run takes longer.

lefthook installs the hook when it syncs, on the next commit, or with `just setup`.

## Fixtures

No backend runs here. `fixtures.ts` intercepts every `localhost:8000` call and answers it from `fixtures.json`.

The payloads sit in JSON rather than in the spec so that both ends can check them. `fixtures.ts` annotates each one with a type from `src/types`, so a frontend type change breaks this file. `backend/tests/test_e2e_contract.py` reads the same JSON and validates it against the response model each route actually declares, so a backend response-shape change fails the backend job. Neither check exists without the other: drop the annotations and a frontend rename passes, drop the pytest and a backend rename passes.

Two consequences worth knowing before you edit `fixtures.json`:

- The backend suite has to stay green. `scripts/ci-changed-areas.sh` counts this file as a backend change for exactly that reason.
- The types in `src/types.ts` are not hand-written: the API aliases re-export `src/apiSchema.generated.ts`, generated from `backend/openapi.json` with `just openapi`. The fixtures therefore satisfy the backend's _shapes_ by construction; what the pytest round-trip adds is _values_ — a key the backend silently defaults is invisible to OpenAPI `required` but fails the exact-equality check. Two freshness tests keep the generated pair honest: `backend/tests/test_openapi_snapshot.py` fails when the snapshot lags the app, and `pnpm openapi:check` (part of `pnpm lint`) fails when the types lag the snapshot.
- Write paths are covered through templates. A write mock answers by spreading the echoed request fields over a `SEED_*` template from this file, so the key set and every non-echoed value are validated like the read fixtures. What remains outside the guard: the echoed request fields themselves, and the two PATCH mocks (list and item), which spread a patch over an already-validated base — a patch body cannot invent keys, so a template would add nothing.

### How the mock behaves

- It keeps the item writes of a test, per page, and `/changes` answers with them: the app asks for the changes after each write, and an answer without the write would undo it on screen. Everything else is stateless. A cursor counts the writes, so a poll with nothing new gets an empty answer. `serveItems` replaces the lines of one list. `serveTrips` puts purchases, and their lines, in the same answer; calling it again counts as a change.
- A write mock answers what the real router answers. Where the router echoes a request field, the mock echoes it too: the receipt match step returns the submitted `receipt_date`, and the review sheet reads that field to decide whether to ask for the date again. Where the backend derives a value, such as an impulse buy's purchase time and closed trip, the value comes from the template. The mock never copies the backend rule.
- The shared mock serves an empty trip stack. A spec that needs trips on screen serves them itself with `serveTrips` (`SEED_TRIPS`, or its own), so a full stack never changes the other specs' screenshots.
- Receipt files go to a pretend bucket under `/__gcs__/` on the mocked backend origin. It answers every `GET` with `receipt-file.png`, so the miniature and the viewer show a real picture.
- A receipt scan is answered by the backend mock: `POST /lists/{id}/receipt-scans` returns `SEED_RECEIPT_RESULT`. `mockReceiptScan` changes part of that answer for one test.
- A JSON import widens a literal union (`"UNIT"`, `"granted"`) to `string`. Narrow that one field with a cast, as `narrowPriceType` does. Never cast the whole object: that cast would stop checking every other field.
- `serveReceiptConsent` replaces the seeded user's consent for one test. The seeded user has already granted it.
- Headless Chromium always reports `Notification.permission` as `'denied'`, and `context.grantPermissions()` does not change that. The `test` fixture overrides the getter to `'default'` before the app loads, so screenshots show the normal notification control. The denied branch has unit tests.

## Visual regression

Key screens are also checked for pixel-level visual regressions via Playwright's `toHaveScreenshot()`, wrapped in the `expectScreenshot(page, name)` helper in `fixtures.ts`. Only the `chromium` and `Mobile Chrome` projects carry visual baselines — `expectScreenshot` no-ops on the other three (`firefox`, `webkit`, `Mobile Safari`), which still run full functional assertions.

Baseline PNGs live alongside each spec file (e.g. `smoke.spec.ts-snapshots/`) and are committed to git.

### Tolerance

`playwright.config.ts` allows a fixed number of differing pixels per screenshot (`maxDiffPixels`), not a share of the image (`maxDiffPixelRatio`). The distinction matters more than it looks. A ratio scales with the capture, so the 1280×720 desktop shot was allowed 921 differing pixels while the 360-wide mobile shot got 263 — for the same screen. Since a small text button costs around 600 pixels, desktop could gain or lose one and still pass. `fullPage` is a second reason to keep the budget absolute, though it has not bitten yet: every capture today is exactly viewport-sized, but the first screen that grows past its viewport would buy itself a bigger allowance under a ratio, for page height alone.

The number is 50, and it comes from a measurement rather than a guess (#216, JAV-70). It was taken when the suite ran in CI, on a runner with its own fonts. The budget used to be 250, which was only known to be _enough_: CI passed every screen on a runner that installs its own fonts while the baselines come out of a container, so the gap between those two machines was known only as "at most 250" — a passing run cannot say how much less. Zeroing the budget on a branch made every comparison report its exact figure: twelve of the twenty-eight screens matched the container baselines pixel for pixel, and the other sixteen differed by 6 to 23 pixels, identically across all three attempts of each retry — deterministic font-rasterization noise, not flake. The budget is roughly twice that worst case, so a font update has some room to drift before the suite fails, and it sits well below the roughly 75 pixels that deleting the purchased-item strikethrough costs — still the only measurement of what a visible affordance is worth. A change smaller than 50 pixels without its own assertion still slips through, so treat the number as one to lower, never to raise.

Take that measurement as a reason to assert style directly. When the thing you are protecting **is** a style rule, assert the computed style and let the screenshot cover what no assertion can name. A budget can only ever catch what is bigger than itself. `receipt-thumbnails.spec.ts` asserts the solid and dashed thumb borders this way, and `smoke.spec.ts` the panel row geometry.

The suite runs against the production build, where CSS rule order can differ from the dev server. Two rules once lost a same-specificity tie only in the build: the `#root` text alignment and the priming card's background. `smoke.spec.ts` asserts both computed values.

The dark baselines use the OS dark scheme with no stored preference, so they cover the media-query path. The appearance-override test in `smoke.spec.ts` covers the stored preference, which must beat the media query.

Per-pixel colour sensitivity (`threshold`) is also lowered from Playwright's `0.2` default to `0.03` (JAV-236). Under `0.2` — and even `0.1` or `0.05` — a shift between two close dark-mode tokens of that time, `#252731` and `#2e313b` (YIQ distance `0.0368`), counted as zero differing pixels, so `maxDiffPixels: 50` never applied and stale baselines kept passing. `0.03` was chosen specifically to clear that pair; even closer tokens still need computed-style assertions. The light `--paper-0` (`#f9f9fa`) and `--surface` (`#ffffff`) are such a pair (YIQ distance `0.022`), and the dark ones (`#181819`, `#202021`, `0.031`) sit right at the threshold: `smoke.spec.ts` asserts their painted colours in both themes instead. Lowering it caused no rendering failure in three `--retries=0` CI runs (74/74 each time), made when CI ran the suite in the same `mcr.microsoft.com/playwright` container as `update-snapshots`. Keep asserting computed styles when a test specifically guards a colour or CSS rule, and keep `0.03` so close-token regressions cannot hide behind the pixel threshold.

A baseline that passes while depicting the wrong UI does not heal. It becomes the reference for every later run, so the missing element stays invisible and the next change near it is measured against a picture that was already wrong.

### Parallelism

The suite uses Playwright's default number of workers. The measurements below are from when it ran in CI, on a four-core runner with two workers and `retries: 2`. They still explain why retries stay off.

Two workers were about 15% faster than one — measured as a paired comparison inside single jobs, because the runner drifted enough between runs to hide an effect that size. A worker was not worth one core: each drives a browser that renders and composites on threads of its own, so two already used the machine. Three and four came out no faster.

Raising the count surfaced one bug rather than causing it. An offline-queue drain that flushed nothing still asked the list to be read again, and that read carried the state from before whatever the test had just done — so a purchase or a newly added item vanished from the screen. It failed only sometimes because it was a race, and `retries: 2` turned the failures into passes. Two workers made the window wider and the race easier to see.

Take the general lesson rather than the specific fix: a suite that is green only because it retries can hide a real defect indefinitely. When judging a change to parallelism, run with `--retries=0` and read the _first-attempt_ result, or the measurement answers a different question than the one asked.

### Anything the screenshot shows must be pinned

A screenshot captures whatever was on screen, including today's date. `purchase-lifecycle.spec.ts` and `receipt-scanning.spec.ts` both pin the browser clock with `page.clock.setFixedTime` for exactly this reason: purchase dates are stamped client-side, so on a real clock every baseline would describe the day it was written and drift a little further from the truth every day after. Any new spec that screenshots a date, a relative time, or a random value needs the same treatment.

A spec can be clock-pinned and still lose a race to a timer. `setFixedTime` pins only what `Date` answers; `setTimeout` keeps running on the real clock, so anything that dismisses itself — a toast, a transient badge — can leave the screen between an assertion and the capture that follows it, and no retry brings it back. `page.clock.install` is the member of the API that fakes the timer functions themselves: under it the dismissal never fires unless the test advances the clock. Scope it to the test that screenshots the transient thing rather than the whole file, so the other tests keep running timers. No spec needs it today.

The clock is not the only fixture of this kind. `playwright.config.ts` also pins `timezoneId` to `Europe/Madrid` for the whole suite, so every committed baseline is rendered at that offset and a spec does not have to pin the zone itself. Dates in this app are local calendar days throughout — receipt dates are built from local components and reduced back to the viewer's calendar — so an unpinned zone would make the machine's offset an input to what renders.

The zone is Madrid, not UTC, on purpose. Almost every user is on +1 or +2; the Canaries are on +0 in winter. UTC is ruled out because it is the one offset where local midnight and UTC midnight are the same instant, so an offset bug cannot show there. Any nonzero offset exposes the bug class, and Madrid is the one most users are on.

One consequence is easy to get wrong. `timezoneId` pins the **browser**, and Playwright does not touch the Node process the test file runs in. So an expectation about an instant leaving the browser has to be written as a literal: computing it in the spec builds it at the runner's zone, which is not the one under test. `receipt-scanning.spec.ts` checks the submitted receipt date against the literal `'2026-07-10'`. The same asymmetry means the vitest suite is still on the machine's zone, so a unit test touching dates has to be made zone-less on its own.

One thing to know before you pin a spec that also adds items: `useListItems` builds the optimistic temporary id from the clock, so under a frozen one two adds in the same test produce the same id. No spec hits this today — the one that adds items is not pinned — but the combination is easy to reach from here.

An optimistic write can put a second state on the screen, and it needs the same treatment as a date. The app draws an added item before the server answers. If that draft looks different from the item the server returns, both pictures are real, and `toHaveScreenshot` takes whichever it finds first. The baseline then records one of them, and the other one fails on a slow run. Waiting for the name is not enough, because the draft is what makes the name appear. Wait for something only the server's answer can produce. Today the draft and the returned item render the same, because an item row shows no author, so `smoke.spec.ts` needs no such wait.

Pin the clock at midday in the pinned zone, as the specs do: `10:00Z` is 12:00 in Madrid in July. The rendered day is then far from both day boundaries, so the fixture survives a change of pinned zone.

The settings sheet prints the app version, which every release changes. `smoke.spec.ts` sets its text to `v0.0.0` before the screenshot; a unit test checks the real value.

The notification priming card appears only after the member list arrives. It floats above the add bar, and the end of the scroll grows to make room for it. A baseline can match either frame, so the wrong one can keep passing. A spec whose baselines show the card calls `awaitPrimingCard` before the screenshot. A spec about something else calls `hidePrimingCard` to keep the card out of the frame. The card does not render on the iOS projects, so `awaitPrimingCard` waits only on the projects with baselines.

### Regenerating baselines

Baselines must be generated in the container, never on your own machine. Every committed PNG came out of that one image, so it is the only machine whose output the rest of them still agree with. That holds whatever you run, Ubuntu included — the image carries a fixed set of font packages, which is not the set a desktop install of the same distribution ends up with.

On macOS the mistake announces itself: Playwright suffixes the filename by platform, so a `-darwin.png` is simply never picked up by the container. On Linux nothing announces it. The host writes the same `-linux.png` the container expects, so a natively generated baseline is picked up and quietly disagrees. Measured once, on an Arch-based host against the Ubuntu-based container: the `chromium` screens landed within 68 pixels of the container's, while the `Mobile Chrome` ones were out by up to 1046. Under the old 250-pixel budget, 68 passed the gate — the silent-wrong-baseline failure this page is otherwise about, arriving by a second route. The measured 50-pixel budget is smaller than that drift, so a host-built baseline now probably fails the container run instead of passing; probably, not certainly, so the rule stays: generate in the container.

Run:

```bash
just frontend update-snapshots
```

This runs the official Playwright Docker image (version read straight from `package.json`, so it can't drift out of sync) with `frontend/` bind-mounted in, then `pnpm install`s and re-runs the suite with `--update-snapshots` inside the container. The container is pinned to `--platform linux/amd64`, the platform every baseline was made on. On any arm64 host the runtime otherwise defaults to pulling the native `arm64` image, which can render fonts subtly differently and reintroduce the exact false-positive diffs this whole workflow exists to avoid. An Apple Silicon Mac is the common case, not the only one.

Rootless podman works too, via the `docker` shim in `podman-docker`. The recipe ends by giving the generated files back to whoever owns the checkout, and asks the mounted directory who that is rather than passing an id in from outside. The runtimes disagree on the answer: a rootless one maps container root to your account, so a chown to `$(id -u)` lands on an id far above it that resolves to nobody on the host. Reading the owner off the mount is right for both, without testing which is in use. One thing not exercised here: on a host with SELinux enforcing, the container may be denied the mount until it is relabelled, which is `-v "$(pwd):/work:z"` on the mount itself rather than anything you can add afterwards. Know what you are agreeing to before reaching for it — `:z` writes a shared label onto the checkout on your host, not just inside the container.

Two things are deliberately kept **out** of the `frontend/` bind mount, each via its own named volume, so the container's `pnpm install` can never bleed onto your host:

- `node_modules` → `carroquesi-playwright-node-modules`, mounted over `/work/node_modules`. Without this, the container's `pnpm install --frozen-lockfile` overwrites your host `node_modules` with linux-amd64 native bindings (esbuild, rollup, etc.), silently breaking `pnpm dev`/`vite` until you reinstall natively. This is not only a macOS problem — the run is pinned to `--platform linux/amd64`, so an arm64 Linux host gets the wrong bindings for the same reason.
- pnpm's content-addressable store → `carroquesi-playwright-pnpm-store`, mounted at `/pnpm-store` with `store-dir` pointed there via `pnpm --config.store-dir=/pnpm-store install` (pnpm v11 defaults the store to a project-relative `.pnpm-store/` rather than a `$HOME`-based path — the `npm_config_store_dir` env var is _not_ honored for this key, the explicit `--config.store-dir` flag is required). Without it, the container dumps a multi-hundred-MB untracked `.pnpm-store/` into the bind-mounted `frontend/` on the host.

Only source files and the generated PNGs cross the bind mount; both volumes are cached across runs, so only the first invocation pays the full `pnpm install` cost. If either ever gets into a bad state, drop it: `docker volume rm carroquesi-playwright-node-modules carroquesi-playwright-pnpm-store`.

`--update-snapshots` only rewrites a baseline whose comparison **failed**, so it cannot repair one that is passing but wrong. If you have reason to think a baseline is stale, delete it and re-run: a _missing_ snapshot is always written. Prefer that to `--update-snapshots=all`, which also rewrites every unrelated screen with whatever noise that one run happened to produce.

The recipe passes its arguments after `--update-snapshots`, so a mode must come first: `just frontend update-snapshots changed tests/x.spec.ts`. A spec path in first place is read as the mode and fails. Mode `changed` skips a shift too small to fail the comparison. When such a shift is the change you made, use `all` with the spec path, so only that spec's screens are rewritten. `all` re-encodes screens whose pixels did not change: before committing, compare each rewritten PNG with `HEAD` on the decoded **RGB** pixels and revert the identical ones. Pillow's `getbbox()` on an RGBA difference looks only at alpha, so it reports real changes as identical.

Commit the updated PNGs **in the same PR** as the UI change that caused them to change — a visual diff failing on an unrelated PR is a real regression signal, not noise to dismiss.

Review a failing visual check in `frontend/playwright-report/index.html`, which every run writes — it renders expected/actual/diff images side-by-side.
