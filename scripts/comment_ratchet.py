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
BASELINE = "scripts/comment-baseline.json"
EXCLUDED = re.compile(r"(^|/)(alembic/versions|docs/)|\.generated\.")
PY_DIRECTIVE = re.compile(
    r"#!|#\s*(-\*-|noqa|type:|ty:|pragma|fmt:|ruff:|pyright:|mypy:)"
)
CSS_DIRECTIVE = re.compile(r"/\*\s*stylelint-")

Comment = tuple[int, str]


def _python_comment_tokens(source: str) -> list[tokenize.TokenInfo]:
    return [
        tok
        for tok in tokenize.generate_tokens(io.StringIO(source).readline)
        if tok.type == tokenize.COMMENT and not PY_DIRECTIVE.match(tok.string)
    ]


def python_comments(source: str) -> list[Comment]:
    found: list[Comment] = [
        (tok.start[0], tok.string) for tok in _python_comment_tokens(source)
    ]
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
    for tok in _python_comment_tokens(source):
        line, col = tok.start
        code = lines[line - 1][:col].rstrip()
        if code:
            lines[line - 1] = code + "\n"
        else:
            drop.add(line)
    for node in ast.walk(ast.parse(source)):
        body = getattr(node, "body", None)
        if isinstance(body, list) and body and _docstring(body[0]):
            first = body[0]
            start, end = first.lineno, first.end_lineno or first.lineno
            before = lines[start - 1].encode()[: first.col_offset].decode()
            after = lines[end - 1].encode()[first.end_col_offset or 0 :].decode()
            stub = "..." if len(body) == 1 else ""
            if not stub:
                after = re.sub(r"^\s*;\s*", "", after)
            row = before + stub + after
            drop.update(range(start + 1, end + 1))
            if row.strip():
                lines[start - 1] = row
            else:
                drop.add(start)
    kept = [row for i, row in enumerate(lines, 1) if i not in drop]
    result = "".join(kept)
    ast.parse(result)
    return result


class GitError(Exception):
    pass


def git(*args: str) -> str:
    done = subprocess.run(
        ["git", *args], cwd=ROOT, capture_output=True, text=True
    )
    if done.returncode:
        raise GitError(f"git {' '.join(args)} failed: {done.stderr.strip()}")
    return done.stdout


def tracked_files() -> list[str]:
    out = subprocess.run(
        ["git", "ls-files", "-z", "--", "*.py", "*.css"],
        cwd=ROOT,
        capture_output=True,
        text=True,
        check=True,
    ).stdout
    return [f for f in out.split("\0") if f and not EXCLUDED.search(f)]


def comments_in(path: str, source: str | None = None) -> list[Comment]:
    if source is None:
        source = (ROOT / path).read_text()
    return READERS[Path(path).suffix](source)


def staged_sources(paths: list[str]) -> dict[str, str]:
    batch = subprocess.run(
        ["git", "cat-file", "--batch"],
        cwd=ROOT,
        input="".join(f":{p}\n" for p in paths).encode(),
        capture_output=True,
        check=True,
    ).stdout
    sources: dict[str, str] = {}
    at = 0
    for path in paths:
        header_end = batch.index(b"\n", at)
        header = batch[at:header_end].split()
        if header[-1] == b"missing":
            raise GitError(f"{path} is not in the index")
        size = int(header[2])
        sources[path] = batch[header_end + 1 : header_end + 1 + size].decode()
        at = header_end + 1 + size + 1
    return sources


def counts(staged: bool = False) -> dict[str, int]:
    files = tracked_files()
    if staged:
        sources = staged_sources(files)
        found = {f: len(comments_in(f, sources[f])) for f in files}
    else:
        found = {f: len(comments_in(f)) for f in files if (ROOT / f).exists()}
    return {f: n for f, n in sorted(found.items()) if n}


def read_baseline(staged: bool = False) -> dict[str, int]:
    if staged:
        if not git("ls-files", "--", BASELINE).strip():
            return {}
        return json.loads(git("show", f":{BASELINE}"))
    path = ROOT / BASELINE
    return json.loads(path.read_text()) if path.exists() else {}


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


def parse_renames(out: str) -> dict[str, str]:
    fields = out.split("\0")
    found: dict[str, str] = {}
    for i in range(0, len(fields) - 2, 3):
        found[fields[i + 2]] = fields[i + 1]
    return found


def renames() -> dict[str, str]:
    base = git("merge-base", "HEAD", "origin/develop").strip()
    return parse_renames(
        git("diff", "-M", "-z", "--name-status", "--diff-filter=R", base)
    )


def moved(
    grown: list[str],
    current: dict[str, int],
    baseline: dict[str, int],
    sources: dict[str, str],
) -> bool:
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
    parser.add_argument(
        "--staged", action="store_true", help="read files from the git index"
    )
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

    try:
        current = counts(staged=args.staged)
        baseline = read_baseline(staged=args.staged)
    except GitError as e:
        print(f"Cannot read the git index: {e}")
        return 1

    if args.update:
        grown = [p for p, n in current.items() if n > baseline.get(p, 0)]
        if baseline and grown:
            try:
                sources = renames()
            except GitError as e:
                print(f"Cannot look for renamed files: {e}")
                return 1
            if not moved(grown, current, baseline, sources):
                print("New comments cannot enter the baseline:", *grown, sep="\n  ")
                return 1
        (ROOT / BASELINE).write_text(json.dumps(current, indent=2) + "\n")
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
