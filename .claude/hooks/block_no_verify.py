#!/usr/bin/env python3

import json
import re
import sys

from prose import strip_prose

START = r"(?:^|[\s;&|(`])"
END = r"(?=[\s;&|)`]|$)"

BLOCKED_PATTERNS = [
    START + r"--no-verify" + END,
    r"\bgit\b.*\bcommit\b.*\s-n" + END,
    START + r"LEFTHOOK=0" + END,
    START + r"LEFTHOOK_EXCLUDE=",
]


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
    command = tool_input.get("command")
    if not isinstance(command, str):
        command = ""

    command = strip_prose(command)

    if not any(re.search(p, command) for p in BLOCKED_PATTERNS):
        sys.exit(0)

    print(
        json.dumps(
            {
                "hookSpecificOutput": {
                    "hookEventName": "PreToolUse",
                    "permissionDecision": "deny",
                    "permissionDecisionReason": (
                        "Never bypass git hooks with --no-verify, LEFTHOOK=0, or "
                        "LEFTHOOK_EXCLUDE. Fix the failing lefthook command instead "
                        "of skipping it."
                    ),
                }
            }
        )
    )
    sys.exit(0)


if __name__ == "__main__":
    main()
