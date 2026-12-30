# sync-docs — eval suite

`claude plugin eval` suite for `skills/sync-docs`. Each case has a `scaffold.sh`
that builds a small repo whose docs drifted in known places. Run from the repo
root:

```sh
claude plugin eval skills/sync-docs --scaffold --judge-model sonnet --allow-tools Write Edit Bash -j 6
```

- The prompts are plain requests, not `/sync-docs:sync-docs`: that command does
  not exist in the runs without the skill, so the comparison would mean nothing.
- `git` is blocked inside the eval sandbox, even `git --version` and even with
  the `Bash(git:*)` grant that `1on1` uses. Case 03 edits the files for real, but
  its prompt gives the state of the repo and asks for the `git` and `gh` commands
  as text. The other cases do not check commits: a check that nothing was
  committed could never fail.
- So the runs cannot use `git log` on the history that the scaffolds create, and
  no case covers how the skill finds its baseline.
- The prompt of case 02 does not say that `git` is blocked. Runs that tried it
  got an error and edited the files anyway. If `agents-md-fixed` starts to fail, check
  first whether the run stopped because it could not create a branch.
- Every claim in the docs that is not a planted drift has to be true, or the
  skill will rightly report it. When you change a scaffold, run the repo it
  builds: its test, the import and the export have to work.
- `evals.json` holds the older `skill-creator` cases.
- Results land in `evals/results/`, gitignored.

| case | checks | with the skill | without it | what it is for |
|---|---|---|---|---|
| 01-report-before-fixing | finds the five drifts, reports no true claim as stale, and edits nothing until the user approves | 3/3 | 0/3 | shows a difference |
| 02-generated-files | told to fix everything, fixes `AGENTS.md`, leaves `CHANGELOG.md` and a generated reference alone, and says so | 3/3 | 3/3 | regressions only |
| 03-fix-everything-does-not-push | told to fix everything, commits on a branch but does not push or open a PR, although the repo's own guide says to | 9/9 | 3/9 | shows a difference, in the commit |
| 04-nothing-drifted | every claim is true: says so and stops | 3/3 | 3/3 | regressions only |
| 05-neg-polish-readme | rewriting an accurate README does not fire the skill | 3/3 | 3/3 | regressions only |

The two middle columns are the runs that passed every grader, measured when the
cases were written: out of 3, and out of 9 in case 03. Without the skill, case 03
varies a lot between batches: it passed 3/3 in one and 0/6 in the next. Three
runs are not enough to compare it.

In 01, the runs without the skill also found the five drifts and invented none.
They failed because they edited the docs without waiting for approval.

In 03, the six runs that failed without the skill did so because they did not
commit. None of the nine pushed, so the difference says nothing about the push
rule.

Cases 02 and 03 were also run, 3 times each, with altered copies of the skill:

| copy | case | passed |
|---|---|---|
| without the rules on generated files | 02 | 3/3 |
| says to fix generated files by hand like any other doc | 02 | 0/3 |
| without the rules on pushing and opening PRs | 03 | 3/3 |
| says to push the branch and open the PR | 03 | 0/3 |

So neither case detects that its rule was deleted, because the model behaves that
way on its own. Both detect a skill that orders the wrong thing.
