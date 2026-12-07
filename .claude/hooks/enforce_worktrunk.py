#!/usr/bin/env python3

from __future__ import annotations

import json
import re
import sys

GIT_WORKTREE_MUTATION = re.compile(
    r"\bgit\b(?:\s+-\S+(?:\s+\S+)?)*\s+worktree\s+(?:add|remove|prune|move)\b"
)

HEREDOC = re.compile(
    r"<<[-~]?\s*(?P<q>['\"]?)(?P<delim>\w+)(?P=q)[^\n]*\n.*?\n[ \t]*(?P=delim)[ \t]*(?=\n|$)",
    re.DOTALL,
)
INLINE_MESSAGE = re.compile(
    r"""(?:-\w*m|--message|--body|--title)\s*=?\s*"""
    r"""(?:(?P<single>'(?:[^'\\]|\\.)*')|(?P<double>"(?:[^"\\]|\\.)*"))"""
)

SUBSTITUTION = re.compile(r"\$\(|`")


def _strip_prose(command: str) -> str:

    def drop_heredoc(match: re.Match[str]) -> str:
        inert = match.group("q") or not SUBSTITUTION.search(match.group(0))
        return "" if inert else match.group(0)

    def drop_message(match: re.Match[str]) -> str:
        inert = match.group("single") or not SUBSTITUTION.search(match.group(0))
        return "''" if inert else match.group(0)

    return INLINE_MESSAGE.sub(drop_message, HEREDOC.sub(drop_heredoc, command))


def _deny(reason: str) -> None:
    print(
        json.dumps(
            {
                "hookSpecificOutput": {
                    "hookEventName": "PreToolUse",
                    "permissionDecision": "deny",
                    "permissionDecisionReason": reason,
                }
            }
        )
    )
    sys.exit(0)


def main() -> None:
    try:
        data = json.loads(sys.stdin.read())
    except json.JSONDecodeError:
        sys.exit(0)

    if not isinstance(data, dict):
        sys.exit(0)

    tool_name = data.get("tool_name")
    tool_input = data.get("tool_input")
    if not isinstance(tool_input, dict):
        tool_input = {}

    if tool_name == "EnterWorktree":
        if not tool_input.get("path"):
            _deny(
                "Creating worktrees natively skips this project's wt hooks "
                "(direnv, deps, migrate, seed) and yields a worktree that "
                "breaks on first use. Run `wt switch --create <branch> "
                "--no-cd --format=json`, then EnterWorktree with the `path` "
                "it reports."
            )
        sys.exit(0)

    if tool_name == "ExitWorktree":
        if tool_input.get("action") == "remove":
            _deny(
                "Removing worktrees goes through worktrunk so branch cleanup "
                'stays consistent. Use ExitWorktree with action "keep" to '
                "leave the session, then `wt remove <branch>`."
            )
        sys.exit(0)

    if tool_name == "Bash":
        command = tool_input.get("command")
        if isinstance(command, str) and GIT_WORKTREE_MUTATION.search(
            _strip_prose(command)
        ):
            _deny(
                "Manage worktrees with the `wt` CLI, not raw git — `wt switch "
                "--create` runs the project's setup hooks and `wt remove` "
                "cleans up the branch. `git worktree list` is fine."
            )

    sys.exit(0)


if __name__ == "__main__":
    main()
