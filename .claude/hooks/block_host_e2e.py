#!/usr/bin/env python3

import json
import os
import re
import sys

from prose import strip_prose

BASELINE_OS = {"ID": "ubuntu", "VERSION_ID": "24.04"}

COMMAND_START = r"(?:^|[;&|({\n]|\$\(|`|\b(?:ba)?sh\s+-c\s+['\"])\s*"
RUNNERS = r"(?:(?:\w+=\S*|env|time|timeout\s+\S+|nice|xvfb-run|npx|bunx|pnpm|corepack|npm|yarn|just|exec|run|frontend|-\S+|\S*/\S*)\s+)*"
HOST_E2E = re.compile(
    COMMAND_START + RUNNERS + r"(?:(?:\S*/)?playwright(?:@\S+)?\s+test|test:e2e|test-e2e)(?![\w:-])"
)


def os_release() -> dict[str, str]:
    path = os.environ.get("CLAUDE_HOOK_OS_RELEASE", "/etc/os-release")
    try:
        with open(path) as f:
            lines = f.read().splitlines()
    except OSError:
        return {}
    fields = {}
    for line in lines:
        key, sep, value = line.partition("=")
        if sep:
            fields[key.strip()] = value.strip().strip("\"'")
    return fields


def runs_on_host(command: str) -> bool:
    command = strip_prose(command)
    return HOST_E2E.search(command) is not None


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

    if not runs_on_host(command):
        sys.exit(0)

    release = os_release()
    if all(release.get(k) == v for k, v in BASELINE_OS.items()):
        sys.exit(0)

    print(
        json.dumps(
            {
                "hookSpecificOutput": {
                    "hookEventName": "PreToolUse",
                    "permissionDecision": "deny",
                    "permissionDecisionReason": (
                        "This host is not Ubuntu 24.04, so the e2e suite cannot run "
                        "on it: WebKit does not start and host fonts fail the "
                        "screenshots. Run `just frontend test-e2e-container <args>` "
                        "instead; it takes the same arguments as `playwright test` "
                        "(e.g. `just frontend test-e2e-container tests/smoke.spec.ts "
                        "-g 'name'`)."
                    ),
                }
            }
        )
    )
    sys.exit(0)


if __name__ == "__main__":
    main()
