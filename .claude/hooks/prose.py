from __future__ import annotations

import re

HEREDOC = re.compile(
    r"<<[-~]?\s*(?P<q>['\"]?)(?P<delim>\w+)(?P=q)[^\n]*\n.*?\n[ \t]*(?P=delim)[ \t]*(?=\n|$)",
    re.DOTALL,
)
INLINE_MESSAGE = re.compile(
    r"""(?:-\w*m|--message|--body|--title)\s*=?\s*"""
    r"""(?:(?P<single>'(?:[^'\\]|\\.)*')|(?P<double>"(?:[^"\\]|\\.)*"))"""
)

SUBSTITUTION = re.compile(r"\$\(|`")


def strip_prose(command: str) -> str:
    def drop_heredoc(match: re.Match[str]) -> str:
        inert = match.group("q") or not SUBSTITUTION.search(match.group(0))
        return "" if inert else match.group(0)

    def drop_message(match: re.Match[str]) -> str:
        inert = match.group("single") or not SUBSTITUTION.search(match.group(0))
        return "''" if inert else match.group(0)

    return INLINE_MESSAGE.sub(drop_message, HEREDOC.sub(drop_heredoc, command))
