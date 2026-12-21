# ADR-024: Agent guardrails are Claude Code hooks

**Status:** Accepted  
**Date:** 2026-12-07

## Context

AGENTS.md has a few rules that must hold every time: work in a worktree,
never edit `main` or `develop`, never skip the git hooks, create worktrees
with `wt`. As markdown, an agent can skim them or talk itself out of them.
A rule that needs full compliance has to be enforced, not read.

## Decision

Each such rule is a Python script in `.claude/hooks/`, wired in
`.claude/settings.json` for Claude Code and in `.agents/hooks.json` for
Antigravity through `agy_bridge.py`. The scripts use only the standard library,
so they run before `uv sync` and need no Node on PATH. A denial names its
reason and its remedy.

**`block_main_edits.py` (PreToolUse, Edit|Write).** It denies a write whose
target is on `main` or `develop`. `develop` is long-lived and takes only
squash-merged PRs, so a direct edit there is the same mistake.

- The branch comes from the **target path**, not from the hook's cwd. A
  session can write into another checkout by absolute path. Keyed on cwd,
  the hook let a worktree session write straight into the main checkout,
  which is the one thing it exists to stop. That failure was silent; only
  the harmless one (a wrong block) ever got reported.
- The file and its parents may not exist yet, so the hook runs git in the
  nearest directory that does.
- A parsed payload with no usable `file_path` falls back to cwd, so a
  missing path is not an escape hatch. A payload that does not parse as a
  JSON object is allowed, like in every other hook.
- When git fails (not a repo, no git), it allows. A tooling problem is not
  this check's business.

**`block_no_verify.py` (PreToolUse, Bash).** It denies `--no-verify`,
`git commit -n`, `LEFTHOOK=0` and `LEFTHOOK_EXCLUDE=`. Text that only
mentions them is blanked first, with the same rule as `enforce_worktrunk.py`
below (`prose.py`), so a commit message that mentions the flag passes. Each
heredoc block is removed on its own; cutting at the first `<<` would also
hide commands chained after it. A flag counts as a word when it sits next to
`(`, `)`, a backtick or a shell operator too, so `"$(git commit --no-verify)"`
is caught.

**`block_host_e2e.py` (PreToolUse, Bash).** Off Ubuntu 24.04 it denies
`playwright test`, `test:e2e` and `test-e2e`, and names
`just frontend test-e2e-container` as the remedy. On another host WebKit does
not start and the screenshots fail on fonts, so a host run reports failures
that are not the change's. The docs already said this, and a session still
ran `npx playwright test` directly, past every recipe the docs name. The
host is read from `/etc/os-release`; a missing file counts as another host.
Ubuntu 24.04 is allowed because CI and the container run there. Text that
only mentions the commands is blanked first, with the same rule as
`enforce_worktrunk.py` below, imported from `prose.py`.

**`enforce_worktrunk.py` (PreToolUse, EnterWorktree|ExitWorktree|Bash).**
Worktree *lifecycle* goes through `wt`; *navigation* is free.
`wt switch --create` runs the project's hooks (direnv, deps, migrate, seed).
A worktree made any other way looks fine and fails on the first command.

| Denied | Allowed |
|---|---|
| `EnterWorktree(name=…)`, `EnterWorktree()` | `EnterWorktree(path=…)` |
| `ExitWorktree(action="remove")` | `ExitWorktree(action="keep")` |
| `git worktree add\|remove\|prune\|move` | `git worktree list` |

The missing `path` is what marks a create. Global flags are matched too, so
`git -C /r worktree add` is caught.

Text that only mentions a command is not running it, so heredoc bodies and
`--body`, `--title` and `-m` arguments are blanked before matching. This was
found when `gh pr create` with a body that described the guard tripped the
guard. Blanking may only ever justify *allowing*; it must never hide a call
the shell will run. Bash runs `$(…)` and backticks before the outer command,
so `--body "$(git worktree add x)"` really creates a worktree. A span is
blanked only when it is inert: single quotes, or a quoted heredoc delimiter
(`<<'EOF'`). A double-quoted span or an unquoted heredoc that contains a
substitution stays visible. `cat << EOF`, with a space, counts as a heredoc.

**`stop_checks.py` (Stop).** Before the turn ends, it lints what changed.

- "Changed" is the working tree against `HEAD` plus untracked files. Lefthook
  sees only staged files, so the Stop hook does not go through it.
- A side runs only when it changed. Lint gets the changed files. The
  typecheck covers the whole side, because a type error often shows in a
  file that did not change. Formatting is left to lefthook at commit time.
- The frontend typecheck runs through `npm run`, not pnpm: a machine may
  have no pnpm on PATH.
- A missing tool is skipped, not reported. A machine that never installed a
  side must not be blocked by it.
- On failure it exits 2, which makes Claude Code continue the turn with the
  output as context. When `stop_hook_active` is set, it has already forced
  one continuation, so it lets the turn end. Lefthook is the backstop.

**`agy_bridge.py` + `.agents/hooks.json`.** Antigravity discovers workspace
hooks in `.agents/hooks.json` and runs commands with `.agents/` as cwd. Its
hook payloads use a camelCase protojson contract (`toolCall.name`/`args`,
`decision`/`reason`, `continuationActive`, `terminationReason`,
`conversationId`, `artifactDirectoryPath`). To avoid duplicating the guard
logic, `agy_bridge.py` translates each payload into the Claude Code shape and
invokes the matching script in `.claude/hooks/`. It then translates denials
(`{"decision": "deny", "reason": ...}`) and `Stop` exit-2 continuations
(`{"decision": "continue", "reason": ...}`) back. `Stop` runs checks only on
`NO_TOOL_CALL` so user cancellations and errors are not forced to continue.
Because Antigravity has no `EnterWorktree`, allowed edit tool calls record
their worktree root under the conversation's `conversationId`, and `Stop`
checks `cwd` plus only the worktrees that conversation edited (shell-only
edits without an edit tool call rely on `cwd` or lefthook).

**`test_hooks.py`** tests all hooks and the Antigravity and Codex adapters with
no pytest, so it runs in a bare checkout. Each guard case is a bug that
shipped, or the fix that caught it; the bridge cases cover both payload
contracts and their hook configuration. The guarded strings are built at run time
(`"git wor" + "ktree "`), so reading the file in a shell does not trip the
guard. A case whose answer depends on cwd passes `cwd` explicitly: left
implicit, the `block_main_edits` fallback cases passed in a worktree and
failed on `main`.

## Alternatives considered

- **Rules in AGENTS.md only.** Skimmed and reinterpreted; this is what the
  hooks replace.
- **`permissions.deny` on EnterWorktree.** It blocked harmless navigation and
  left `git worktree add` open through Bash. The guard was inverted.
- **Run the Stop check through lefthook.** Lefthook's pre-commit is keyed to
  staged files, and a turn's edits are mostly unstaged.
- **Hooks in Node.** The pattern they came from is Node; Python avoids
  needing Node on PATH when a hook fires.

## Consequences

- The hooks run in Claude Code, Antigravity, and Codex. Codex calls the shared hook scripts directly where its payload already matches their contract, and uses an adapter for patch path checks. Codex sessions start inside the worktree so Stop checks the tree that was edited. Other agents still meet lefthook at commit time.
- A hook that cannot parse its payload allows the call, except where that
  would let a parsed call slip past the guard (a missing write path).
- Prose stripping has to track bash quoting. A new prose-carrying flag goes
  into `INLINE_MESSAGE` with a test for both an inert and a live span.
