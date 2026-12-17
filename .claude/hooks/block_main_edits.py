#!/usr/bin/env python3

from __future__ import annotations

import json
import os
import subprocess
import sys


def _git_dir_for(path: str) -> str | None:
    candidate = os.path.dirname(os.path.abspath(path))
    while True:
        if os.path.isdir(candidate):
            return candidate
        parent = os.path.dirname(candidate)
        if parent == candidate:
            return None
        candidate = parent


def main() -> None:
    try:
        data = json.loads(sys.stdin.read())
    except json.JSONDecodeError:
        sys.exit(0)

    if not isinstance(data, dict):
        sys.exit(0)

    tool_input = data.get("tool_input")
    if not isinstance(tool_input, dict):
        tool_input = {}
    file_path = tool_input.get("file_path")

    git_dir = None
    if isinstance(file_path, str) and file_path:
        git_dir = _git_dir_for(file_path)

    cmd = ["git", "branch", "--show-current"]
    if git_dir is not None:
        cmd[1:1] = ["-C", git_dir]

    try:
        branch = subprocess.run(
            cmd,
            capture_output=True,
            text=True,
            check=True,
        ).stdout.strip()
    except (subprocess.CalledProcessError, OSError):
        sys.exit(0)

    if branch not in ("main", "develop"):
        sys.exit(0)

    print(
        json.dumps(
            {
                "hookSpecificOutput": {
                    "hookEventName": "PreToolUse",
                    "permissionDecision": "deny",
                    "permissionDecisionReason": (
                        "That path is on a protected branch (main/develop). Per AGENTS.md: run /worktrunk before "
                        "touching any file — no exceptions for quick fixes, docs, or "
                        "config. Run `git fetch origin develop`, then create one with "
                        "`wt switch --create <branch> --base origin/develop --no-cd "
                        "--yes --format=json`, then write to the path it reports."
                    ),
                }
            }
        )
    )
    sys.exit(0)


if __name__ == "__main__":
    main()
