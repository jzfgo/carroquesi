#!/usr/bin/env python3
from __future__ import annotations

import argparse
import ast
import io
import json
import re
import subprocess
import sys
import tokenize
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
BASELINE = ROOT / "scripts" / "comment-baseline.json"
EXCLUDED = re.compile(r"(^|/)(alembic/versions|docs/)|\.generated\.")
PY_DIRECTIVE = re.compile(
    r"#!|#\s*(-\*-|noqa|type:|ty:|pragma|fmt:|ruff:|pyright:|mypy:)"
)
CSS_DIRECTIVE = re.compile(r"/\*\s*stylelint-")

Comment = tuple[int, str]


def python_comments(source: str) -> list[Comment]:
    found: list[Comment] = []
    for tok in tokenize.generate_tokens(io.StringIO(source).readline):
        if tok.type == tokenize.COMMENT and not PY_DIRECTIVE.match(tok.string):
            found.append((tok.start[0], tok.string))
    for node in ast.walk(ast.parse(source)):
        if not isinstance(
            node, (ast.Module, ast.ClassDef, ast.FunctionDef, ast.AsyncFunctionDef)
        ):
            continue
        if node.body and (doc := _docstring(node.body[0])):
            found.append(doc)
    return sorted(found)


def _docstring(stmt: ast.stmt) -> Comment | None:
    if isinstance(stmt, ast.Expr) and isinstance(stmt.value, ast.Constant):
        if isinstance(stmt.value.value, str):
            return (stmt.lineno, stmt.value.value)
    return None


def css_comments(source: str) -> list[Comment]:
    found: list[Comment] = []
    i, line = 0, 1
    while i < len(source):
        ch = source[i]
        if ch in "'\"":
            end = i + 1
            while end < len(source) and source[end] != ch:
                end += 2 if source[end] == "\\" else 1
            line += source.count("\n", i, end + 1)
            i = end + 1
        elif source.startswith("/*", i):
            end = source.find("*/", i + 2)
            end = len(source) if end < 0 else end + 2
            text = source[i:end]
            if not CSS_DIRECTIVE.match(text):
                found.append((line, text))
            line += text.count("\n")
            i = end
        else:
            line += ch == "\n"
            i += 1
    return found


READERS = {".py": python_comments, ".css": css_comments}


def strip_python(source: str) -> str:
    lines = source.splitlines(keepends=True)
    drop: set[int] = set()
    for line, text in python_comments(source):
        if text.startswith("#"):
            row = lines[line - 1]
            code = row[: row.index(text)].rstrip()
            if code:
                lines[line - 1] = code + "\n"
            else:
                drop.add(line)
    for node in ast.walk(ast.parse(source)):
        body = getattr(node, "body", None)
        if isinstance(body, list) and body and _docstring(body[0]):
            first = body[0]
            if len(body) == 1:
                indent = " " * first.col_offset
                lines[first.lineno - 1] = f"{indent}...\n"
                drop.update(range(first.lineno + 1, (first.end_lineno or 0) + 1))
            else:
                drop.update(range(first.lineno, (first.end_lineno or 0) + 1))
    kept = [row for i, row in enumerate(lines, 1) if i not in drop]
    result = "".join(kept)
    ast.parse(result)
    return result


def tracked_files() -> list[str]:
    out = subprocess.run(
        ["git", "ls-files", "--", "*.py", "*.css"],
        cwd=ROOT,
        capture_output=True,
        text=True,
        check=True,
    ).stdout
    return [f for f in out.splitlines() if not EXCLUDED.search(f)]


def comments_in(path: str) -> list[Comment]:
    return READERS[Path(path).suffix]((ROOT / path).read_text())


def counts() -> dict[str, int]:
    found = {f: len(comments_in(f)) for f in tracked_files() if (ROOT / f).exists()}
    return {f: n for f, n in sorted(found.items()) if n}


def check(current: dict[str, int], baseline: dict[str, int]) -> list[str]:
    errors = []
    for path, n in current.items():
        allowed = baseline.get(path, 0)
        if n > allowed:
            errors.append(f"{path}: {n} comments, baseline allows {allowed}")
    for path, allowed in baseline.items():
        if current.get(path, 0) < allowed:
            errors.append(
                f"{path}: baseline allows {allowed} but the file has"
                f" {current.get(path, 0)}. Run with --update to lock in the drop."
            )
    return errors


def renames() -> dict[str, str]:
    out = subprocess.run(
        ["git", "diff", "-M", "--name-status", "--diff-filter=R", "origin/develop"],
        cwd=ROOT,
        capture_output=True,
        text=True,
    ).stdout
    rows = [line.split("\t") for line in out.splitlines()]
    return {new: old for _, old, new in rows}


def moved(grown: list[str], current: dict[str, int], baseline: dict[str, int]) -> bool:
    sources = renames()
    return all(
        p in sources
        and not (ROOT / sources[p]).exists()
        and current[p] <= baseline.get(sources[p], 0)
        for p in grown
    )


def main() -> int:
    if sys.version_info < (3, 14):
        print(
            "comment_ratchet.py needs Python 3.14+ to parse the backend;"
            f" this is {sys.version.split()[0]}."
        )
        return 1
    parser = argparse.ArgumentParser(
        description="Ban comments in Python and CSS, ratcheted per file by"
        " scripts/comment-baseline.json. A file's count may only go down."
    )
    parser.add_argument("--update", action="store_true")
    parser.add_argument("--list", nargs="+", metavar="FILE")
    parser.add_argument("--strip", nargs="+", metavar="FILE.py")
    args = parser.parse_args()

    if args.strip:
        for path in args.strip:
            target = ROOT / path
            target.write_text(strip_python(target.read_text()))
        return 0

    if args.list:
        for path in args.list:
            for line, text in comments_in(path):
                print(f"{path}:{line}: {text.strip().splitlines()[0]}")
        return 0

    current = counts()
    baseline = json.loads(BASELINE.read_text()) if BASELINE.exists() else {}

    if args.update:
        grown = [p for p, n in current.items() if n > baseline.get(p, 0)]
        if baseline and grown and not moved(grown, current, baseline):
            print("New comments cannot enter the baseline:", *grown, sep="\n  ")
            return 1
        BASELINE.write_text(json.dumps(current, indent=2) + "\n")
        print(f"Baseline: {sum(current.values())} comments in {len(current)} files")
        return 0

    errors = check(current, baseline)
    if errors:
        print("Comments are banned. Put the why in an ADR (see /delete-comment).")
        print("After a git mv, `just comments-baseline` carries the count over.")
        print(*errors, sep="\n")
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
