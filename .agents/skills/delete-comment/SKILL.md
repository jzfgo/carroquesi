---
name: delete-comment
description: Remove code comments from a slice of CarroQueSí and lower the comment ratchet. Sorts each comment into tautology, stale, excuse or decision record; deletes it; files a Linear issue for an excuse; moves a decision record into an ADR. Use when the user says "/delete-comment", "delete comments in X", "next comment pass" or "lower the comment baseline". Pass a path (file or folder) to scope the pass; with none, pick the folder with the most comments.
---

# Delete comments

The codebase bans comments. Two ratchets let the existing ones go down, never up:

- **Python and CSS:** `scripts/comment_ratchet.py`, baseline in `scripts/comment-baseline.json` (count per file; docstrings count).
- **TypeScript:** the `local/no-comments` ESLint rule (`frontend/eslint-rules/no-comments.js`), baseline in `frontend/eslint-suppressions.json`.

Only Python, CSS and TypeScript are in scope. JavaScript config (`eslint.config.js`, `eslint-rules/*.js`), shell scripts, YAML and every other file keep their comments: leave them alone.

Both fail when a file has more comments than its baseline, and also when it has fewer, so every drop is locked in. Tool directives (`# noqa`, `# type:`, `eslint-disable`, `@ts-expect-error`, `stylelint-disable`, …) are not comments.

## 1. Pick the slice

Work in a worktree. Keep a pass reviewable: about 100–300 comments.

```bash
python3 -c "import json;d=json.load(open('scripts/comment-baseline.json'));[print(n,f) for f,n in sorted(d.items(),key=lambda x:-x[1])[:20]]"
python3 -c "import json;d=json.load(open('frontend/eslint-suppressions.json'));[print(v['local/no-comments']['count'],f) for f,v in sorted(d.items(),key=lambda x:-x[1]['local/no-comments']['count'])[:20]]"
uv run --project backend --no-sync python scripts/comment_ratchet.py --list <files>      # py/css comments with line numbers
printf '{}' > "$TMPDIR/no-suppressions.json"
cd frontend && node_modules/.bin/eslint --pass-on-unpruned-suppressions --suppressions-location "$TMPDIR/no-suppressions.json" <files>   # ts/tsx
```

## 2. Sort every comment

Read the code around it. One category per comment:

| Category | Test | Action |
|---|---|---|
| **Tautology** | The code already says it: a name, a type, a docstring that restates the signature. | Delete. |
| **Stale** | Names code, behaviour, history or tickets that are gone or no longer true. | Delete. |
| **Excuse** | Defends a hack, a missing constraint, a "for now", a "possible future hardening", a paragraph arguing a workaround is fine. | Delete, and file a Linear issue to fix the code (step 3). |
| **Decision record** | A non-obvious why a reader would ask about: a rejected alternative, an invariant, a race, a consequence. | Move it into an ADR (step 4), then delete. |

When a comment is both, the excuse wins: the issue is what makes the hack go away.

A decision record is often already written down. Grep `docs/decisions/`, `AGENTS.md` and the nested `AGENTS.md` files first. If it is there and still true, just delete the comment.

If the code is only clear with its comment, the comment is not the fix. Rename the variable, extract a named function or constant, or add a test that pins the behaviour. Then delete.

## 3. Excuses → Linear

One issue per hack, in the «CarroQueSí» project of the JAV team, label **Tech Debt**. Search first (`list_issues` with a query) to avoid duplicates. Title says the fix, not the comment. Body: what the code does today, what it should do, and one line saying it came from a comment pass. Put file paths and steps in an «Agent notes» collapsible.

Do not put the issue ID in the PR title, body or branch: Linear would close it on merge.

## 4. Decision records → ADRs

- **An ADR already covers the topic:** add the point to its Decision or Consequences section, in its style. Edit in place.
- **No ADR covers it, and it is a real trade-off:** write the next `NNN-…md` in `docs/decisions/` with Status, Date, Context, Decision, Alternatives considered, Consequences. Group related comments into one ADR; never one ADR per comment.
- **It is a convention, not a trade-off:** put it in the right `AGENTS.md` instead.

Write in plain, short English. Name tables, columns and functions, never line numbers.

## 5. Delete and lock in

```bash
uv run --project backend --no-sync python scripts/comment_ratchet.py --strip <files.py>   # removes every comment and docstring, keeps directives
```

Edit TypeScript and CSS by hand. Then format, lint, typecheck and test the touched side. Removing a docstring from a FastAPI route or schema changes the OpenAPI text. If the text says something a client needs, move it to `description=` on the route's registration or `Field(description=...)` on the field; otherwise let it go. Then run `just openapi` and commit the regenerated files.

Lower both baselines:

```bash
just comments-baseline
```

The script refuses to raise a count. Commit the baseline files with the deletions.

## 6. Report

Per category: how many comments, and where each decision record went (ADR or AGENTS.md) and each issue ID. Then the remaining totals from both baseline files.
