#!/usr/bin/env python3

import json
import os
import subprocess
import sys


def changed_files(prefix: str, exts: tuple[str, ...]) -> list[str]:
    files: set[str] = set()

    try:
        diff = subprocess.run(
            ["git", "diff", "--name-only", "HEAD", "--", prefix],
            capture_output=True,
            text=True,
            check=True,
        ).stdout.splitlines()
        files.update(diff)
    except (subprocess.CalledProcessError, OSError):
        pass

    try:
        untracked = subprocess.run(
            ["git", "ls-files", "--others", "--exclude-standard", prefix],
            capture_output=True,
            text=True,
            check=True,
        ).stdout.splitlines()
        files.update(untracked)
    except (subprocess.CalledProcessError, OSError):
        pass

    return sorted(f for f in files if f.endswith(exts) and os.path.exists(f))


def run(label: str, cmd: list[str], cwd: str, failures: list[str]) -> None:
    try:
        result = subprocess.run(cmd, cwd=cwd, capture_output=True, text=True)
    except OSError:
        return
    if result.returncode != 0:
        failures.append(f"{label} failed:\n" + result.stdout + result.stderr)


def main() -> None:
    try:
        data = json.loads(sys.stdin.read())
    except json.JSONDecodeError:
        sys.exit(0)

    if not isinstance(data, dict):
        sys.exit(0)

    already_looping = bool(data.get("stop_hook_active"))
    failures: list[str] = []

    py_files = changed_files("backend/", (".py",))
    if py_files:
        rel = [f[len("backend/") :] for f in py_files]
        run("ruff check", ["uv", "run", "ruff", "check", *rel], "backend", failures)
        run("ty check", ["uv", "run", "ty", "check"], "backend", failures)

    ts_files = changed_files("frontend/", (".ts", ".tsx"))
    if ts_files and os.path.exists("frontend/node_modules"):
        rel = [f[len("frontend/") :] for f in ts_files]
        run("eslint", ["node_modules/.bin/eslint", *rel], "frontend", failures)
        run("typecheck", ["npm", "run", "--silent", "typecheck"], "frontend", failures)

    if not failures:
        sys.exit(0)

    if already_looping:
        sys.exit(0)

    print("\n\n".join(failures), file=sys.stderr)
    sys.exit(2)


if __name__ == "__main__":
    main()
