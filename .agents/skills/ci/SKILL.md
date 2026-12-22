---
name: ci
description: "The CI contract for this repo. Read before changing .github/workflows/, the changed-areas classifier (scripts/ci-changed-areas.sh and its test), the e2e pre-push hook, or Playwright config: the CI gate as the only required check, no paths: on ci.yml, a classifier that fails open, e2e outside CI, no retries."
user-invocable: false
paths:
  - ".github/workflows/**"
  - "scripts/ci-changed-areas.sh"
  - "scripts/test-ci-changed-areas.py"
  - "scripts/pre_push_e2e.py"
  - "scripts/run_locked.py"
  - "scripts/test-pre-push-e2e.py"
  - "lefthook.yml"
  - "frontend/playwright.config.ts"
---

# CI

All PR checks except the e2e suite live in `.github/workflows/ci.yml` and run only for the areas a PR touches. `scripts/ci-changed-areas.sh` classifies the diff; each job gates on its output with `if:`.

Three things about this are load-bearing and easy to break by accident:

- **`CI gate` is the only required status check.** Every other job may be renamed, split, or skipped freely — the ruleset no longer names them. Do not re-add per-job contexts; that is what made renaming a job (to add mypy, say) deadlock every open PR.
- **Never add `paths:` to `ci.yml`.** A workflow skipped by a path filter never posts its checks, so a required context waits for a status that will never arrive and the PR becomes unmergeable. A _job_ skipped by `if:` posts success. That asymmetry is the whole design — gate jobs, never the trigger.
- **The classifier must fail open.** Its output decides which jobs are skipped, and a skipped job reports **success** to a required check — so a crash there does not block a PR, it waves one through with a green checks page and nothing verified. Anything ambiguous resolves to "run everything". `CI gate` (`if: always()`) is the second line of defence.

When changing what a job covers, edit the classifier and add a case to `scripts/test-ci-changed-areas.py` — run both with `just test-tooling`. Both are dependency-free on purpose so they run on a bare checkout; if a test needs a dependency to reach the thing it tests, the thing is in the wrong place.

The test pins the fail-open paths more than the happy path:

- **A broken `grep` at every call site.** `at_shared` fails at the first call, the `SHARED` check. `per_area` lets `SHARED` miss cleanly and fails every later call, the `grep -vE "$DOCS"` filter for `e2e` included. Both give the right answer, so the test also counts the stderr lines (4) to prove `per_area` reached the per-area branch. If `SHARED` is rewritten so the stub no longer tells the calls apart, that count fails. `e2e_match` lets the Markdown filter work and fails only the `FRONTEND` match that follows it, the last way `e2e` can fail.
- **Three shells.** GitHub runs `run:` steps as `bash -e`, and `set -u` does not clear an inherited `-e`. This once made the classifier fail closed in CI while a local `bash -c` run looked healthy. Also, `/bin/sh` is bash on macOS but dash on the runner, so a bashism passes locally and breaks in CI. The test runs dash when it is installed (`brew install dash`).
- **A nested `AGENTS.md` runs its area's suite**, unlike the root one, because it matches the area prefix. That is the fail-open direction, so it stays.

**Do not exclude `*.md` from an area.** It was weighed and refused (JAV-67). The frontend job runs `prettier --check .`, and Prettier checks every `.md` under `frontend/`. A Markdown-only diff skipped there would pass with bad formatting. The backend reads no `.md`, but `backend/AGENTS.md` is its only one, so an exception saves almost nothing and splits the rule in two.

The `changes` job adds a renamed file's old path from the files API, because `--name-only` lists only the new one. So a file moved out of an area still runs that area's checks.

## The e2e suite runs before the push, not in CI

`lefthook.yml` runs `scripts/pre_push_e2e.py` on every push. It classifies each pushed commit's diff against `origin/develop` with the same `scripts/ci-changed-areas.sh`, and runs the container suite when `e2e=true`. Do not add a second list of paths. If the classification fails, in git or in the script, the suite runs.

- **`e2e` is the frontend area with every `*.md` left out.** No spec renders a `.md`. A failure while leaving the Markdown out sets `e2e=true`. The hook diffs with `--no-renames`, so a `.ts` renamed to `.md` still runs the suite.
- **A Python change does not run it.** No backend runs in the suite: `frontend/tests/fixtures.ts` mocks every route from `fixtures.json`, and a backend contract test checks that file against the real response models.
- **The hook refuses what it cannot test.** The container mounts `frontend/` from disk, so the pushed commit must be this worktree's HEAD, with nothing uncommitted under `frontend/`. No `docker` on PATH also blocks the push, since no CI job would catch the failure.
- **Runs take turns.** Every worktree shares the container's `node_modules` volume. The `_playwright-container` recipe holds a lock in the shared git directory through `scripts/run_locked.py`, so a run started by hand waits too.
- **The diff is against `origin/develop`, not the branch's remote SHA.** So a branch that touches the frontend runs the suite on every push. The remote SHA may be a commit the hook never tested, such as one the `@claude` workflow pushed.
- **`--retries=0` stays.** Retries absorb real defects as well as noise. `frontend/tests/README.md` records the bug they hid.

Nothing in GitHub runs the suite, so Dependabot PRs, commits made on GitHub, commits the `@claude` workflow pushes and PRs from forks do not get it. The root `AGENTS.md` says what to do about them, and [ADR-026](../../../docs/decisions/026-e2e-suite-in-the-pre-push-hook.md) says why the suite is not in CI.

## Deploys

`deploy-frontend.yml` and `deploy-backend.yml` do have `paths:`: no required check depends on them. Their `!` patterns leave out files that never reach the build, and must come after the pattern they narrow. Exclude a path only after checking that the Vite build or the backend image does not read it.
