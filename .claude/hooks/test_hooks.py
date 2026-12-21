#!/usr/bin/env python3

from __future__ import annotations

import json
import os
import pathlib
import subprocess
import sys
import tempfile

HOOKS = pathlib.Path(__file__).parent
WT = "git wor" + "ktree "
SUB_OPEN, SUB_CLOSE, BT = "$(", ")", chr(96)

failures: list[str] = []


def verdict(hook: str, payload: dict, cwd: pathlib.Path | None = None) -> str:
    proc = subprocess.run(
        [sys.executable, str(HOOKS / hook)],
        input=json.dumps(payload),
        capture_output=True,
        text=True,
        cwd=cwd,
    )
    return "deny" if proc.stdout.strip() else "allow"


def check(label: str, got: str, want: str) -> None:
    mark = "ok  " if got == want else "FAIL"
    if got != want:
        failures.append(f"{label}: expected {want}, got {got}")
    print(f"  {mark} {label:52s} {got}")


def bash(command: str) -> dict:
    return {"tool_name": "Bash", "tool_input": {"command": command}}


def test_enforce_worktrunk() -> None:
    print("enforce_worktrunk.py")
    h = "enforce_worktrunk.py"

    for label, ti, want in [
        ("EnterWorktree(name=...) creates", {"name": "x"}, "deny"),
        ("EnterWorktree() random name, creates", {}, "deny"),
        ("EnterWorktree(path=...) navigates", {"path": "/a/b"}, "allow"),
        ("EnterWorktree(path='') creates", {"path": ""}, "deny"),
    ]:
        check(label, verdict(h, {"tool_name": "EnterWorktree", "tool_input": ti}), want)

    for label, ti, want in [
        ("ExitWorktree(remove)", {"action": "remove"}, "deny"),
        ("ExitWorktree(keep)", {"action": "keep"}, "allow"),
    ]:
        check(label, verdict(h, {"tool_name": "ExitWorktree", "tool_input": ti}), want)

    for label, cmd in [
        ("bare mutating subcommand", WT + "prune"),
        ("add with args", WT + "add ../x -b y"),
        (
            "chained after a prose-carrying flag",
            "gh pr edit --title 'x' && " + WT + "remove z",
        ),
        ("on the line after a heredoc", "cat <<'E'\nhello\nE\n" + WT + "prune"),
        ("behind a -C global flag", "git -C /r " + WT.replace("git ", "") + "add ../q"),
    ]:
        check(label, verdict(h, bash(cmd)), "deny")

    for label, cmd in [
        (
            "heredoc body mentions it",
            'gh pr create --body "'
            + SUB_OPEN
            + "cat <<'E'\nrun "
            + WT
            + "prune\nE\n"
            + SUB_CLOSE
            + '"',
        ),
        ("--body flag mentions it", "gh pr create --body 'we block " + WT + "add'"),
        (
            "-m commit message mentions it",
            "git commit -m 'note: " + WT + "remove is gated'",
        ),
        ("heredoc written with a space: << E", "cat << 'E'\nmentions " + WT + "add\nE"),
        (
            "single quotes, no shell expansion",
            "gh pr create --body '" + SUB_OPEN + WT + "add /tmp/x" + SUB_CLOSE + "'",
        ),
        (
            "quoted heredoc delim suppresses expansion",
            "cat <<'E'\n" + SUB_OPEN + WT + "add x" + SUB_CLOSE + "\nE",
        ),
        (
            "double-quoted heredoc delim also suppresses",
            'cat <<"E"\n' + SUB_OPEN + WT + "add x" + SUB_CLOSE + "\nE",
        ),
        (
            "single-quoted -m with a backtick",
            "git commit -m '" + BT + WT + "add x" + BT + "'",
        ),
        ("read-only listing", WT + "list"),
        ("wt itself", "wt switch --create feat/x"),
        ("unrelated git", "git add -A && git commit"),
    ]:
        check(label, verdict(h, bash(cmd)), "allow")

    for label, cmd in [
        (
            "$(...) inside a double-quoted --body",
            'gh pr create --body "' + SUB_OPEN + WT + "add /tmp/evil" + SUB_CLOSE + '"',
        ),
        (
            "backticks inside a double-quoted --body",
            'gh pr create --body "' + BT + WT + "add /tmp/evil" + BT + '"',
        ),
        (
            "$(...) in an unquoted heredoc body",
            "cat <<E\n" + SUB_OPEN + WT + "add /tmp/evil" + SUB_CLOSE + "\nE",
        ),
    ]:
        check(label, verdict(h, bash(cmd)), "deny")

    check("malformed JSON", _raw(h, "not json"), "allow")
    check(
        "null tool_input",
        verdict(h, {"tool_name": "Bash", "tool_input": None}),
        "allow",
    )


def _raw(hook: str, text: str) -> str:
    proc = subprocess.run(
        [sys.executable, str(HOOKS / hook)], input=text, capture_output=True, text=True
    )
    return "deny" if proc.stdout.strip() else "allow"


def test_block_main_edits() -> None:
    print("\nblock_main_edits.py")
    h = "block_main_edits.py"

    with tempfile.TemporaryDirectory() as tmp:
        root = pathlib.Path(tmp)

        def run(*args: str, cwd: pathlib.Path) -> None:
            subprocess.run(args, cwd=cwd, capture_output=True, check=True)

        repo = root / "repo"
        repo.mkdir()
        run("git", "init", "-q", "-b", "main", ".", cwd=repo)
        (repo / "seed.txt").write_text("x")
        run("git", "add", "-A", cwd=repo)
        run(
            "git",
            "-c",
            "user.email=t@t",
            "-c",
            "user.name=t",
            "commit",
            "-qm",
            "init",
            cwd=repo,
        )

        tree = root / "wt"
        run("git", "worktree", "add", "-q", "-b", "feat/x", str(tree), cwd=repo)

        def at(path: pathlib.Path) -> str:
            return verdict(h, {"tool_input": {"file_path": str(path)}})

        check("path in a checkout on main", at(repo / "a.txt"), "deny")
        check("path in a worktree on a branch", at(tree / "a.txt"), "allow")

        run("git", "checkout", "-q", "-b", "develop", cwd=repo)
        check("path in a checkout on develop", at(repo / "a.txt"), "deny")
        run("git", "checkout", "-q", "main", cwd=repo)

        check("nonexistent nested dir under main", at(repo / "x/y/z.txt"), "deny")
        check("nonexistent nested dir under worktree", at(tree / "x/y/z.txt"), "allow")
        check("path outside any repo", at(root / "loose.txt"), "allow")

        no_path = {"tool_input": {"file_path": None}}
        check("null file_path, cwd on main", verdict(h, no_path, cwd=repo), "deny")
        check("null file_path, cwd on a branch", verdict(h, no_path, cwd=tree), "allow")
        check("no file_path key, cwd on main", verdict(h, {}, cwd=repo), "deny")
        check("malformed JSON", _raw(h, "not json"), "allow")

        run("git", "worktree", "remove", "--force", str(tree), cwd=repo)


FAKE_TOOL = """#!{python}
import os, sys
argv = [os.path.basename(sys.argv[0]), *sys.argv[1:]]
call = os.path.basename(os.getcwd()) + " " + " ".join(argv)
with open(os.environ["LOG"], "a") as f:
    f.write(call + "\\n")
if any(word and word in call for word in os.environ.get("FAIL", "").split(",")):
    print(call + " broke")
    sys.exit(1)
"""


def test_stop_checks() -> None:
    print("\nstop_checks.py")

    with tempfile.TemporaryDirectory() as tmp:
        root = pathlib.Path(tmp)
        bin_dir = root / "bin"
        bin_dir.mkdir()
        repo = root / "repo"
        (repo / "backend").mkdir(parents=True)
        (repo / "frontend" / "node_modules" / ".bin").mkdir(parents=True)
        tool = FAKE_TOOL.format(python=sys.executable)
        for path in [bin_dir / "uv", bin_dir / "npm", repo / "frontend/node_modules/.bin/eslint"]:
            path.write_text(tool)
            path.chmod(0o755)

        def git(*args: str) -> None:
            subprocess.run(["git", *args], cwd=repo, capture_output=True, check=True)

        git("init", "-q", "-b", "feat/x", ".")
        (repo / "seed.txt").write_text("x")
        git("add", "seed.txt")
        git("-c", "user.email=t@t", "-c", "user.name=t", "commit", "-qm", "init")

        log = root / "calls.log"

        def stop(
            changed: list[str], fail: str = "", looping: bool = False
        ) -> tuple[int, list[str]]:
            for rel in changed:
                (repo / rel).write_text("x = 1\n")
            log.write_text("")
            env = {**os.environ, "PATH": f"{bin_dir}{os.pathsep}{os.environ['PATH']}"}
            env.update(LOG=str(log), FAIL=fail)
            proc = subprocess.run(
                [sys.executable, str(HOOKS / "stop_checks.py")],
                input=json.dumps({"stop_hook_active": looping}),
                capture_output=True,
                text=True,
                cwd=repo,
                env=env,
            )
            for rel in changed:
                (repo / rel).unlink()
            return proc.returncode, log.read_text().splitlines()

        def same(got: object, want: object) -> str:
            return "ok" if got == want else f"{got!r} != {want!r}"

        backend = ["backend uv run ruff check main.py", "backend uv run ty check"]
        frontend = ["frontend eslint App.tsx", "frontend npm run --silent typecheck"]

        check("nothing changed: no checks", same(stop([]), (0, [])), "ok")
        check(
            "backend .py changed: ruff + ty only",
            same(stop(["backend/main.py"]), (0, backend)),
            "ok",
        )
        check(
            "frontend .tsx changed: eslint + typecheck only",
            same(stop(["frontend/App.tsx"]), (0, frontend)),
            "ok",
        )
        check(
            "non-code file changed: no checks",
            same(stop(["backend/notes.md", "frontend/notes.md"]), (0, [])),
            "ok",
        )
        check("ty failure continues the turn", str(stop(["backend/main.py"], "ty check")[0]), "2")
        check(
            "frontend typecheck failure continues the turn",
            str(stop(["frontend/App.tsx"], "typecheck")[0]),
            "2",
        )
        check(
            "failure on a second pass lets the turn end",
            str(stop(["backend/main.py"], "ty check", looping=True)[0]),
            "0",
        )


def test_block_no_verify() -> None:
    print("block_no_verify.py")
    h = "block_no_verify.py"

    for label, cmd in [
        ("--no-verify", "git commit --no-verify -m x"),
        ("git commit -n", "git commit -n -m x"),
        ("LEFTHOOK=0", "LEFTHOOK=0 git commit -m x"),
        ("LEFTHOOK_EXCLUDE=", "LEFTHOOK_EXCLUDE=lint git commit -m x"),
        ("push --no-verify", "git push --no-verify"),
        ("inside a double-quoted -m substitution", 'git commit -m "$(git commit --no-verify)"'),
        ("inside a body's substitution", 'gh pr comment --body "$(LEFTHOOK=0 git push)"'),
        (
            "in an unquoted heredoc with a substitution",
            "cat <<E\n$(git commit --no-verify)\nE\n",
        ),
        ("on the line after a heredoc", "cat <<'E'\nhi\nE\ngit commit --no-verify"),
    ]:
        check(label, verdict(h, bash(cmd)), "deny")

    for label, cmd in [
        ("mentioned in a single-quoted -m", "git commit -m 'never use --no-verify'"),
        ("mentioned in a double-quoted -m", 'git commit -m "never use --no-verify"'),
        ("mentioned in a PR body", 'gh pr create --body "LEFTHOOK=0 is denied"'),
        ("mentioned in a quoted heredoc", "git commit -F - <<'E'\nno --no-verify\nE\n"),
        ("plain commit", "git commit -m x"),
    ]:
        check(label, verdict(h, bash(cmd)), "allow")


def test_block_host_e2e() -> None:
    print("block_host_e2e.py")
    h = "block_host_e2e.py"

    with tempfile.TemporaryDirectory() as tmp:
        arch = pathlib.Path(tmp, "arch")
        arch.write_text('NAME="CachyOS Linux"\nID=cachyos\nID_LIKE=arch\n')
        noble = pathlib.Path(tmp, "noble")
        noble.write_text('NAME="Ubuntu"\nID=ubuntu\nVERSION_ID="24.04"\n')
        jammy = pathlib.Path(tmp, "jammy")
        jammy.write_text('NAME="Ubuntu"\nID=ubuntu\nVERSION_ID="22.04"\n')

        def on(release: pathlib.Path | None, command: str) -> str:
            env = {**os.environ, "CLAUDE_HOOK_OS_RELEASE": str(release or pathlib.Path(tmp, "none"))}
            proc = subprocess.run(
                [sys.executable, str(HOOKS / h)],
                input=json.dumps(bash(command)),
                capture_output=True,
                text=True,
                env=env,
            )
            return "deny" if proc.stdout.strip() else "allow"

        for label, cmd in [
            ("npx playwright test", "cd frontend && npx playwright test tests/smoke.spec.ts"),
            ("pnpm exec playwright test", "pnpm exec playwright test -g 'x'"),
            ("pnpm test:e2e", "corepack pnpm test:e2e"),
            ("npm run test:e2e", "npm run test:e2e"),
            ("just frontend test-e2e", "just frontend test-e2e"),
            ("chained after a build", "pnpm build && npx playwright test"),
            ("inside a body's substitution", 'gh pr comment --body "$(npx playwright test)"'),
            ("inside bash -c", "bash -c 'npx playwright test'"),
            ("with a runner flag", "pnpm -C frontend test:e2e"),
            ("with npx -y", "npx -y playwright test"),
            ("with an env var", "CI=1 npx playwright test"),
            ("after a pipe", "true | npx playwright test"),
            ("in a subshell", "(cd frontend && npx playwright test)"),
            ("under timeout", "timeout 600 npx playwright test"),
            ("under time", "time npx playwright test"),
            ("under xvfb-run", "xvfb-run npx playwright test"),
            ("by its bin path", "./node_modules/.bin/playwright test"),
            ("a pinned version", "npx --yes playwright@1.65.1 test"),
        ]:
            check(f"arch: {label}", on(arch, cmd), "deny")
            check(f"ubuntu 24.04: {label}", on(noble, cmd), "allow")

        check("ubuntu 22.04: npx playwright test", on(jammy, "npx playwright test"), "deny")
        check("no os-release: npx playwright test", on(None, "npx playwright test"), "deny")

        for label, cmd in [
            ("the container recipe", "just frontend test-e2e-container tests/smoke.spec.ts"),
            ("the snapshots recipe", "just frontend update-snapshots"),
            ("unit tests", "just frontend test"),
            ("quoted in a commit message", "git commit -m 'run npx playwright test'"),
            ("quoted in a PR body", 'gh pr create --body "use just frontend test-e2e"'),
            ("in a quoted heredoc", "git commit -F - <<'E'\nnpx playwright test\nE\n"),
            ("show-report", "npx playwright show-report"),
            ("searching package.json", 'rg -n "test:e2e" frontend/package.json'),
            ("searching the justfile", "grep -n test-e2e frontend/justfile"),
            ("searching the log", 'git log --grep "playwright test"'),
            ("echoed", "echo test-e2e"),
            ("a longer script name", "pnpm test:e2e:ui"),
        ]:
            check(f"arch: {label}", on(arch, cmd), "allow")


def test_agy_bridge() -> None:
    print("\nagy_bridge.py")
    bridge = HOOKS / "agy_bridge.py"
    agents_dir = HOOKS.parent.parent / ".agents"
    hooks_json_path = agents_dir / "hooks.json"

    def run_bridge(
        hook: str,
        payload: dict | str,
        env: dict[str, str] | None = None,
    ) -> dict:
        raw_input = payload if isinstance(payload, str) else json.dumps(payload)
        proc = subprocess.run(
            [sys.executable, str(bridge), hook],
            input=raw_input,
            capture_output=True,
            text=True,
            cwd=agents_dir,
            env=env,
        )
        if proc.returncode != 0:
            failures.append(f"agy_bridge {hook} exited {proc.returncode}: {proc.stderr}")
            return {}
        return json.loads(proc.stdout)

    hooks_cfg = json.loads(hooks_json_path.read_text())
    check("hooks.json parses as dict", "ok" if isinstance(hooks_cfg, dict) else "bad", "ok")

    sys.path.insert(0, str(HOOKS))
    import agy_bridge  # noqa: PLC0415

    sys.path.pop(0)

    def check_handler(label: str, handler: object) -> None:
        if not isinstance(handler, dict):
            failures.append(f"{label}: handler is not a dict")
            return
        cmd = handler.get("command", "")
        parts = cmd.split()
        if len(parts) != 3 or parts[0] != "python3":
            failures.append(f"{label}: unexpected command {cmd!r}")
            return
        bridge_target = (agents_dir / parts[1]).resolve()
        script_target = HOOKS / parts[2]
        check(
            f"{label} resolves to agy_bridge.py",
            "ok" if bridge_target == bridge.resolve() else str(bridge_target),
            "ok",
        )
        check(
            f"{label} targets existing hook script",
            "ok" if script_target.is_file() else str(script_target),
            "ok",
        )

    for hook_name, spec in hooks_cfg.items():
        if "PreToolUse" in spec:
            groups = spec["PreToolUse"]
            check(
                f"{hook_name} PreToolUse is grouped list",
                "ok"
                if isinstance(groups, list)
                and groups
                and all(isinstance(g, dict) and "matcher" in g and isinstance(g.get("hooks"), list) for g in groups)
                else "bad",
                "ok",
            )
            for group in groups:
                for handler in group["hooks"]:
                    check_handler(f"{hook_name}.PreToolUse", handler)
        if "Stop" in spec:
            handlers = spec["Stop"]
            check(
                f"{hook_name} Stop is flat handler list",
                "ok"
                if isinstance(handlers, list)
                and handlers
                and all(isinstance(h, dict) and "command" in h and "hooks" not in h for h in handlers)
                else "bad",
                "ok",
            )
            for handler in handlers:
                check_handler(f"{hook_name}.Stop", handler)

    edit_matcher = hooks_cfg["block-main-edits"]["PreToolUse"][0]["matcher"]
    check(
        "block-main-edits matcher equals EDIT_TOOLS",
        "ok" if frozenset(edit_matcher.split("|")) == agy_bridge.EDIT_TOOLS else edit_matcher,
        "ok",
    )

    res = run_bridge(
        "block_no_verify.py",
        {
            "hookEventName": "PreToolUse",
            "toolCall": {"name": "run_command", "args": {"CommandLine": "git commit --no-verify -m x"}},
        },
    )
    check("run_command --no-verify denied", res.get("decision", "allow"), "deny")
    check("deny has reason", "ok" if res.get("reason") else "missing", "ok")
    check(
        "deny uses only valid protojson keys",
        "ok" if set(res.keys()) <= {"decision", "reason"} else str(res.keys()),
        "ok",
    )

    res = run_bridge(
        "block_no_verify.py",
        {
            "hookEventName": "PreToolUse",
            "toolCall": {"name": "run_command", "args": {"CommandLine": "git commit -m x"}},
        },
    )
    check("run_command plain commit allowed", "allow" if res == {} else str(res), "allow")

    res = run_bridge(
        "enforce_worktrunk.py",
        {
            "hookEventName": "PreToolUse",
            "toolCall": {"name": "run_command", "args": {"CommandLine": WT + "add ../x -b y"}},
        },
    )
    check("run_command raw worktree add denied", res.get("decision", "allow"), "deny")

    res = run_bridge(
        "enforce_worktrunk.py",
        {
            "hookEventName": "PreToolUse",
            "toolCall": {"name": "run_command", "args": {"CommandLine": WT + "list"}},
        },
    )
    check("run_command worktree list allowed", "allow" if res == {} else str(res), "allow")

    with tempfile.TemporaryDirectory() as tmp:
        root = pathlib.Path(tmp)
        arch = root / "arch"
        arch.write_text('NAME="CachyOS Linux"\nID=cachyos\nID_LIKE=arch\n')
        env = {**os.environ, "CLAUDE_HOOK_OS_RELEASE": str(arch)}

        res = run_bridge(
            "block_host_e2e.py",
            {
                "hookEventName": "PreToolUse",
                "toolCall": {"name": "run_command", "args": {"CommandLine": "npx playwright test"}},
            },
            env=env,
        )
        check("run_command host e2e denied on arch", res.get("decision", "allow"), "deny")

        res = run_bridge(
            "block_host_e2e.py",
            {
                "hookEventName": "PreToolUse",
                "toolCall": {
                    "name": "run_command",
                    "args": {"CommandLine": "just frontend test-e2e-container"},
                },
            },
            env=env,
        )
        check("run_command container e2e allowed", "allow" if res == {} else str(res), "allow")

        def run_git(*args: str, cwd: pathlib.Path) -> None:
            subprocess.run(["git", *args], cwd=cwd, capture_output=True, check=True)

        repo = root / "repo"
        (repo / "backend").mkdir(parents=True)
        run_git("init", "-q", "-b", "main", ".", cwd=repo)
        (repo / "seed.txt").write_text("x")
        run_git("add", "-A", cwd=repo)
        run_git("-c", "user.email=t@t", "-c", "user.name=t", "commit", "-qm", "init", cwd=repo)
        tree = root / "wt"
        run_git("worktree", "add", "-q", "-b", "feat/x", str(tree), cwd=repo)

        res = run_bridge(
            "block_main_edits.py",
            {
                "hookEventName": "PreToolUse",
                "cwd": str(tree),
                "toolCall": {"name": "edit_file", "args": {"Path": str(repo / "a.txt")}},
            },
        )
        check("edit_file on main denied", res.get("decision", "allow"), "deny")

        res = run_bridge(
            "block_main_edits.py",
            {
                "hookEventName": "PreToolUse",
                "cwd": str(repo),
                "toolCall": {"name": "write_file", "args": {"Path": str(tree / "a.txt")}},
            },
        )
        check("write_file on worktree allowed", "allow" if res == {} else str(res), "allow")

        res = run_bridge(
            "block_main_edits.py",
            {
                "hookEventName": "PreToolUse",
                "cwd": str(tree),
                "toolCall": {
                    "name": "replace_file_content",
                    "args": {"TargetFile": str(repo / "a.txt")},
                },
            },
        )
        check("replace_file_content TargetFile on main denied", res.get("decision", "allow"), "deny")

        res = run_bridge(
            "block_main_edits.py",
            {
                "hookEventName": "PreToolUse",
                "cwd": str(repo),
                "toolCall": {
                    "name": "replace_file_content",
                    "args": {"Path": "", "TargetFile": str(tree / "a.txt")},
                },
            },
        )
        check("empty Path falls back to TargetFile", "allow" if res == {} else str(res), "allow")

        res = run_bridge(
            "block_main_edits.py",
            {
                "hookEventName": "PreToolUse",
                "cwd": str(repo),
                "toolCall": {"name": "edit_file", "args": {}},
            },
        )
        check("edit_file missing Path falls back to payload cwd", res.get("decision", "allow"), "deny")

        res = run_bridge(
            "block_main_edits.py",
            {
                "hookEventName": "PreToolUse",
                "workspacePaths": [str(repo)],
                "toolCall": {"name": "edit_file", "args": {}},
            },
        )
        check("missing cwd falls back to workspacePaths", res.get("decision", "allow"), "deny")

        check(
            "missing cwd and workspacePaths falls back to REPO_ROOT",
            agy_bridge._resolve_cwd({}),
            str(agy_bridge.REPO_ROOT),
        )

        bin_dir = root / "bin"
        bin_dir.mkdir()
        tool = FAKE_TOOL.format(python=sys.executable)
        (bin_dir / "uv").write_text(tool)
        (bin_dir / "uv").chmod(0o755)
        log = root / "stop.log"
        log.write_text("")
        (tree / "backend").mkdir(exist_ok=True)
        (tree / "backend" / "main.py").write_text("x = 1\n")
        stop_env = {
            **os.environ,
            "PATH": f"{bin_dir}{os.pathsep}{os.environ['PATH']}",
            "LOG": str(log),
            "FAIL": "ty check",
        }

        res = run_bridge(
            "stop_checks.py",
            {
                "hookEventName": "Stop",
                "cwd": str(tree),
                "terminationReason": "NO_TOOL_CALL",
                "continuationActive": False,
            },
            env=stop_env,
        )
        check("stop_checks ty failure returns continue", res.get("decision", ""), "continue")
        check("stop_checks continue includes reason", "ok" if "ty check" in res.get("reason", "") else "missing", "ok")

        other_tree = root / "other-wt"
        run_git("worktree", "add", "-q", "-b", "feat/other", str(other_tree), cwd=repo)
        (other_tree / "backend").mkdir(exist_ok=True)
        (other_tree / "backend" / "other.py").write_text("y = 2\n")
        artifacts = root / "artifacts"

        run_bridge(
            "block_main_edits.py",
            {
                "hookEventName": "PreToolUse",
                "conversationId": "conv-1",
                "artifactDirectoryPath": str(artifacts),
                "cwd": str(repo),
                "toolCall": {"name": "write_file", "args": {"Path": str(tree / "backend" / "main.py")}},
            },
        )

        res = run_bridge(
            "stop_checks.py",
            {
                "hookEventName": "Stop",
                "conversationId": "conv-1",
                "artifactDirectoryPath": str(artifacts),
                "cwd": str(repo),
                "terminationReason": "NO_TOOL_CALL",
                "continuationActive": False,
            },
            env=stop_env,
        )
        check("stop_checks from main checkout catches edited worktree failure", res.get("decision", ""), "continue")
        check(
            "stop_checks edited worktree reason names only edited worktree",
            "ok"
            if "[wt]" in res.get("reason", "")
            and "ty check" in res.get("reason", "")
            and "[other-wt]" not in res.get("reason", "")
            else res.get("reason", "missing"),
            "ok",
        )

        res = run_bridge(
            "stop_checks.py",
            {
                "hookEventName": "Stop",
                "conversationId": "conv-2",
                "artifactDirectoryPath": str(artifacts),
                "cwd": str(repo),
                "terminationReason": "NO_TOOL_CALL",
                "continuationActive": False,
            },
            env=stop_env,
        )
        check("stop_checks skips unrelated dirty worktrees", res.get("decision", ""), "allow")

        res = run_bridge(
            "block_main_edits.py",
            {
                "hookEventName": "PreToolUse",
                "conversationId": "conv-denied",
                "artifactDirectoryPath": str(artifacts),
                "cwd": str(repo),
                "toolCall": {"name": "write_file", "args": {"Path": str(repo / "a.txt")}},
            },
        )
        check("denied edit on main returns deny", res.get("decision", "allow"), "deny")
        state_data = json.loads((artifacts / "scratch" / ".agy_bridge_worktrees.json").read_text())
        check(
            "denied edit records nothing",
            "ok" if "conv-denied" not in state_data else str(state_data["conv-denied"]),
            "ok",
        )

        res = run_bridge(
            "stop_checks.py",
            {
                "hookEventName": "Stop",
                "artifactDirectoryPath": str(artifacts),
                "cwd": str(repo),
                "terminationReason": "NO_TOOL_CALL",
                "continuationActive": False,
            },
            env=stop_env,
        )
        check("stop_checks without conversationId checks cwd only", res.get("decision", ""), "allow")

        tmp_conv = f"conv-tmp-{os.getpid()}-{root.name}"
        tmp_state = agy_bridge._state_file({"conversationId": tmp_conv})
        try:
            run_bridge(
                "block_main_edits.py",
                {
                    "hookEventName": "PreToolUse",
                    "conversationId": tmp_conv,
                    "cwd": str(repo),
                    "toolCall": {"name": "write_file", "args": {"Path": str(tree / "backend" / "main.py")}},
                },
            )
            res = run_bridge(
                "stop_checks.py",
                {
                    "hookEventName": "Stop",
                    "conversationId": tmp_conv,
                    "cwd": str(repo),
                    "terminationReason": "NO_TOOL_CALL",
                    "continuationActive": False,
                },
                env=stop_env,
            )
            check("stop_checks tempfile fallback catches edited worktree", res.get("decision", ""), "continue")
        finally:
            if tmp_state is not None:
                tmp_state.unlink(missing_ok=True)

        run_git("worktree", "remove", "--force", str(other_tree), cwd=repo)

        res = run_bridge(
            "stop_checks.py",
            {
                "hookEventName": "Stop",
                "cwd": str(tree),
                "continuationActive": False,
            },
            env=stop_env,
        )
        check("stop_checks missing terminationReason runs checks", res.get("decision", ""), "continue")

        res = run_bridge(
            "stop_checks.py",
            {
                "hookEventName": "Stop",
                "cwd": str(tree),
                "terminationReason": "NO_TOOL_CALL",
                "continuationActive": True,
            },
            env=stop_env,
        )
        check("stop_checks continuationActive allows stop", res.get("decision", ""), "allow")

        log.write_text("")
        res = run_bridge(
            "stop_checks.py",
            {
                "hookEventName": "Stop",
                "cwd": str(tree),
                "terminationReason": "USER_CANCELED",
                "continuationActive": False,
            },
            env=stop_env,
        )
        check("stop_checks USER_CANCELED skips checks", res.get("decision", ""), "allow")
        check("stop_checks USER_CANCELED ran nothing", "ok" if log.read_text() == "" else "ran", "ok")

        run_git("worktree", "remove", "--force", str(tree), cwd=repo)

    res = run_bridge("block_no_verify.py", "not json")
    check("malformed JSON PreToolUse fails open", "allow" if res == {} else str(res), "allow")
    res = run_bridge("stop_checks.py", "not json")
    check("malformed JSON Stop fails open", res.get("decision", ""), "allow")
    res = run_bridge("does_not_exist.py", {"hookEventName": "PreToolUse"})
    check("unknown hook script fails open", "allow" if res == {} else str(res), "allow")
    res = run_bridge("block_no_verify.py", {"hookEventName": "PreToolUse"})
    check("missing toolCall fails open", "allow" if res == {} else str(res), "allow")


def test_codex_bridge() -> None:
    print("\ncodex hooks")
    root = HOOKS.parent.parent
    config = json.loads((root / ".codex/hooks.json").read_text())
    scripts = {
        "block_no_verify.py",
        "block_host_e2e.py",
        "enforce_worktrunk.py",
        "stop_checks.py",
    }
    handlers = [
        handler
        for groups in config["hooks"].values()
        for group in groups
        for handler in group["hooks"]
    ]
    direct_names = {
        handler["command"].rsplit("/", 1)[-1].split('"', 1)[0]
        for handler in handlers
        if ".claude/hooks/" in handler["command"]
    }
    check(
        "direct hook scripts match the shared checks",
        str(sorted(direct_names)),
        str(sorted(scripts)),
    )
    groups = config["hooks"]["PreToolUse"]
    edit_group = next(
        group
        for group in groups
        if any(".codex/hooks/bridge.py" in hook["command"] for hook in group["hooks"])
    )
    bash_group = next(group for group in groups if group is not edit_group)
    check(
        "Codex edit bridge matcher",
        edit_group["matcher"],
        "^(apply_patch|Edit|Write)$",
    )
    check(
        "Codex Bash hooks matcher",
        bash_group["matcher"],
        "^Bash$",
    )
    for handler in handlers:
        command = handler["command"]
        if ".codex/hooks/bridge.py" in command:
            target = root / ".codex/hooks/bridge.py"
        else:
            name = command.rsplit("/", 1)[-1].split('"', 1)[0]
            target = root / ".claude/hooks" / name
        check(
            f"Codex hook target exists: {target.name}",
            "ok" if target.is_file() else "missing",
            "ok",
        )
    bridge = root / ".codex/hooks/bridge.py"

    def run(payload: dict) -> dict:
        proc = subprocess.run(
            [sys.executable, str(bridge)],
            input=json.dumps(payload),
            capture_output=True,
            text=True,
            cwd=root,
        )
        try:
            output = json.loads(proc.stdout)
        except json.JSONDecodeError:
            failures.append(f"codex bridge returned invalid JSON: {proc.stderr or proc.stdout}")
            return {}
        if proc.returncode != 0:
            failures.append(f"codex bridge exited {proc.returncode}: {proc.stderr}")
        return output

    with tempfile.TemporaryDirectory() as tmp:
        repo = pathlib.Path(tmp) / "repo"
        repo.mkdir()
        subprocess.run(["git", "init", "-q", "-b", "develop", str(repo)], check=True)
        (repo / "seed").write_text("x")
        subprocess.run(["git", "-C", str(repo), "add", "seed"], check=True)
        subprocess.run(
            [
                "git",
                "-C",
                str(repo),
                "-c",
                "user.name=t",
                "-c",
                "user.email=t@t",
                "commit",
                "-qm",
                "init",
            ],
            check=True,
        )
        subprocess.run(["git", "-C", str(repo), "checkout", "-q", "-b", "feat/x"], check=True)
        result = run(
            {
                "cwd": str(repo),
                "tool_name": "apply_patch",
                "tool_input": {"command": "*** Update File: a.py"},
            }
        )
        check("relative edit on a feature branch is allowed", str(result), "{}")
        subprocess.run(["git", "-C", str(repo), "checkout", "-q", "develop"], check=True)
        result = run(
            {
                "cwd": str(repo),
                "tool_name": "apply_patch",
                "tool_input": {"command": "unrecognized patch format"},
            }
        )
        check(
            "unparseable patch path falls back to branch guard",
            result.get("decision", "allow"),
            "block",
        )
        result = run(
            {
                "cwd": str(repo),
                "tool_name": "apply_patch",
                "tool_input": {
                    "command": f"*** Update File: {tmp}/safe.py\n*** Update File: {repo}/protected.py"
                },
            }
        )
        check(
            "second protected file in a multi-file patch blocks",
            result.get("decision", "allow"),
            "block",
        )
        result = run(
            {
                "cwd": str(repo),
                "tool_name": "apply_patch",
                "tool_input": {
                    "command": f"*** Update File: {tmp}/safe.py\n  *** Update File: {repo}/protected.py"
                },
            }
        )
        check(
            "indented protected file header blocks",
            result.get("decision", "allow"),
            "block",
        )
        result = run(
            {
                "cwd": str(repo),
                "tool_name": "apply_patch",
                "tool_input": {
                    "command": f"*** Update File: {tmp}/safe.py\n*** Move to: {repo}/protected.py"
                },
            }
        )
        check(
            "move destination on a protected branch blocks",
            result.get("decision", "allow"),
            "block",
        )


if __name__ == "__main__":
    test_block_no_verify()
    test_block_host_e2e()
    test_enforce_worktrunk()
    test_block_main_edits()
    test_stop_checks()
    test_agy_bridge()
    test_codex_bridge()
    print()
    if failures:
        print(f"{len(failures)} FAILURE(S):")
        for f in failures:
            print("  -", f)
        sys.exit(1)
    print("all passed")
