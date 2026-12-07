#!/usr/bin/env python3

import json
import re
import sys

BLOCKED_PATTERNS = [
    r"(^|\s)--no-verify(\s|$)",
    r"\bgit\b.*\bcommit\b.*\s-n(\s|$)",
    r"(^|\s)LEFTHOOK=0(\s|$)",
    r"(^|\s)LEFTHOOK_EXCLUDE=",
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

    command = re.sub(
        r"<<[-~]?['\"]?(\w+)['\"]?[^\n]*\n.*?\n[ \t]*\1[ \t]*(?=\n|$)",
        "",
        command,
        flags=re.DOTALL,
    )
    command = re.sub(
        r"""(?:-\w*m|--message)\s*=?\s*(?:"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')""",
        "-m ''",
        command,
    )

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
