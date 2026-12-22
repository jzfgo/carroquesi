# ADR-026: The e2e suite runs in the pre-push hook, not in CI

**Status:** Accepted  
**Date:** 2026-12-22

## Context

The Playwright suite ran as a job in `ci.yml`. The job was advisory: a PR
could merge with it red. Its median time was 6.5 minutes, so its answer came
late and nobody waited for it. The same suite in the local container takes
about 90 seconds on a 16-thread machine, in the image the screenshot baselines
come from.

Cost is not a reason. The repo is public, so Actions minutes are free.

## Decision

`lefthook.yml` runs `scripts/pre_push_e2e.py` on every push. When the pushed
commits can change an e2e result, it runs the whole suite in the container, and
a failure blocks the push. CI has no e2e job.

- `scripts/ci-changed-areas.sh` decides which paths count, for CI and for the
  hook. If the classification fails, the suite runs.
- The suite tests the files on disk. So the hook refuses a commit that is not
  the worktree's HEAD, and uncommitted changes in `frontend/`.
- Retries are off. They hid a real bug when the suite ran in CI.
- The deploy PR comes from no push. The release flow records the commit the
  suite passed on, and compares its tree with the release commit.

## Alternatives considered

- **Keep the CI job as well.** Rejected: it is a second copy of a check nobody
  waits for.
- **Make the CI job required.** Rejected: every frontend PR would wait over six
  minutes for an answer the push can give in 90 seconds.
- **Post the local result as a GitHub status.** Rejected: it proves only that a
  script on someone's machine said so.

## Consequences

- A failure shows up before the code leaves the machine, and it blocks.
- A push that touches the frontend takes over a minute, and needs Docker.
- Nothing on a PR shows whether the suite ran. Some commits never pass through
  the hook: Dependabot's, those made on GitHub, those the `@claude` workflow
  pushes, those in forks, and those from a clone without the hook installed.
  Their failures show up on the next push that touches the frontend, or in the
  release. The maintainer runs the suite by hand before merging a frontend
  dependency bump or a frontend change a bot pushed.
- If PRs that skip the hook start to break `develop`, a manually started e2e
  workflow outside `CI gate` is the next step.
