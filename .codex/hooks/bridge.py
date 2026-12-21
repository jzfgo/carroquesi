#!/usr/bin/env python3

from __future__ import annotations

import json
import pathlib
import re
import subprocess
import sys

REPO_ROOT = pathlib.Path(__file__).resolve().parents[2]
CLAUDE_HOOKS = REPO_ROOT / ".claude" / "hooks"
PATCH_PATH = re.compile(
    r"^\*\*\* (?:Update|Add|Delete) File: (.+)$|^\*\*\* Move to: (.+)$", re.MULTILINE
)


def run_hook(hook_name: str, data: dict) -> dict:
    hook_path = CLAUDE_HOOKS / hook_name
    result = subprocess.run(
        [sys.executable, str(hook_path)],
        input=json.dumps(data),
        capture_output=True,
        text=True,
        cwd=data.get("cwd") if isinstance(data.get("cwd"), str) else REPO_ROOT,
        check=False,
    )
    try:
        output = json.loads(result.stdout)
    except json.JSONDecodeError:
        output = {}
    return output if isinstance(output, dict) else {}


def deny_reason(output: dict) -> str | None:
    specific = output.get("hookSpecificOutput")
    if not isinstance(specific, dict) or specific.get("permissionDecision") != "deny":
        return None
    reason = specific.get("permissionDecisionReason")
    return reason if isinstance(reason, str) else "Blocked by repository hook."


def changed_paths(data: dict) -> list[str]:
    tool_input = data.get("tool_input")
    if not isinstance(tool_input, dict):
        return []
    for key in ("file_path", "path", "target_file"):
        value = tool_input.get(key)
        if isinstance(value, str) and value:
            return [value]
    command = tool_input.get("command")
    if not isinstance(command, str):
        return []
    return [path for match in PATCH_PATH.findall(command) for path in match if path]


def main() -> None:
    if len(sys.argv) != 2:
        print("{}")
        return
    try:
        data = json.loads(sys.stdin.read())
    except json.JSONDecodeError:
        print("{}")
        return
    if not isinstance(data, dict):
        print("{}")
        return

    hook_name = sys.argv[1]
    if hook_name == "stop_checks.py":
        hook_path = CLAUDE_HOOKS / hook_name
        result = subprocess.run(
            [sys.executable, str(hook_path)],
            input=json.dumps({"stop_hook_active": bool(data.get("stop_hook_active"))}),
            capture_output=True,
            text=True,
            cwd=data.get("cwd") if isinstance(data.get("cwd"), str) else REPO_ROOT,
            check=False,
        )
        if result.returncode == 2:
            print(json.dumps({"decision": "block", "reason": result.stderr.strip()}))
        else:
            print("{}")
        return

    tool_name = data.get("tool_name")
    tool_input = data.get("tool_input")
    if not isinstance(tool_input, dict):
        tool_input = {}

    if hook_name == "block_main_edits.py":
        paths = changed_paths(data)
        if not paths:
            paths = [None]
        for path in paths:
            result = run_hook(
                hook_name,
                {
                    "cwd": data.get("cwd"),
                    "tool_name": "Edit",
                    "tool_input": {"file_path": path},
                },
            )
            reason = deny_reason(result)
            if reason:
                print(json.dumps({"decision": "block", "reason": reason}))
                return
        print("{}")
        return

    result = run_hook(
        hook_name,
        {"cwd": data.get("cwd"), "tool_name": tool_name, "tool_input": tool_input},
    )
    reason = deny_reason(result)
    print(json.dumps({"decision": "block", "reason": reason}) if reason else "{}")


if __name__ == "__main__":
    main()
