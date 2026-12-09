#!/usr/bin/env python3

from __future__ import annotations

import importlib.util
import os
import pathlib
import subprocess
import sys
import tempfile

for name in (
    "GIT_DIR",
    "GIT_WORK_TREE",
    "GIT_INDEX_FILE",
    "GIT_OBJECT_DIRECTORY",
    "GIT_COMMON_DIR",
):
    os.environ.pop(name, None)

HERE = pathlib.Path(__file__).parent
spec = importlib.util.spec_from_file_location("ratchet", HERE / "comment_ratchet.py")
assert spec and spec.loader
ratchet = importlib.util.module_from_spec(spec)
spec.loader.exec_module(ratchet)

failures: list[str] = []


def expect(name: str, got: object, want: object) -> None:
    if got != want:
        failures.append(f"{name}\n    got:  {got!r}\n    want: {want!r}")


def test_css_comments() -> None:
    expect(
        "a comment marker inside a string is not a comment",
        ratchet.css_comments('a { content: "/* no */"; }\n/* yes */\n'),
        [(2, "/* yes */")],
    )
    expect(
        "an escaped quote does not end the string",
        ratchet.css_comments('a { content: "\\" /* no */"; }\n/* yes */'),
        [(2, "/* yes */")],
    )
    expect(
        "lines are counted across strings and comments",
        ratchet.css_comments('/* a\nb */\na { content: "x\\\ny"; }\n/* c */'),
        [(1, "/* a\nb */"), (5, "/* c */")],
    )
    expect(
        "a stylelint directive is not a comment",
        ratchet.css_comments("/* stylelint-disable */\n"),
        [],
    )
    expect(
        "an unclosed comment runs to the end",
        ratchet.css_comments("a {}\n/* open"),
        [(2, "/* open")],
    )


def test_strip_python() -> None:
    cases = [
        (
            "a trailing comment goes, the code stays",
            "x = 1  # one\n",
            "x = 1\n",
        ),
        (
            "a comment's text inside a string on the same line stays",
            'x = "# a"  # a\n',
            'x = "# a"\n',
        ),
        (
            "a comment-only line goes",
            "# note\nx = 1\n",
            "x = 1\n",
        ),
        (
            "a directive stays",
            "x = 1  # noqa: E501\n",
            "x = 1  # noqa: E501\n",
        ),
        (
            "a one-line def keeps its def",
            'def f(): """doc"""\n',
            "def f(): ...\n",
        ),
        (
            "a one-line def with a non-ASCII name keeps its def",
            'def ñ(): """doc"""\n',
            "def ñ(): ...\n",
        ),
        (
            "a one-line def drops the semicolon after its docstring",
            'def f(): """doc"""; return 1\n',
            "def f(): return 1\n",
        ),
        (
            "a docstring alone in a body becomes ...",
            'def f():\n    """doc\n    more"""\n',
            "def f():\n    ...\n",
        ),
        (
            "a docstring before code goes",
            'def f():\n    """doc"""\n    return 1\n',
            "def f():\n    return 1\n",
        ),
        (
            "a module docstring goes",
            '"""mod"""\nx = 1\n',
            "x = 1\n",
        ),
    ]
    for name, source, want in cases:
        expect(name, ratchet.strip_python(source), want)


def test_moved() -> None:
    with tempfile.TemporaryDirectory() as tmp:
        root = pathlib.Path(tmp)
        (root / "kept.py").write_text("")
        ratchet.ROOT = root
        sources = {"new.py": "old.py", "copy.py": "kept.py"}
        baseline = {"old.py": 2, "kept.py": 2}
        expect(
            "a renamed file may carry its count",
            ratchet.moved(["new.py"], {"new.py": 2}, baseline, sources),
            True,
        )
        expect(
            "a renamed file may not grow",
            ratchet.moved(["new.py"], {"new.py": 3}, baseline, sources),
            False,
        )
        expect(
            "a file whose source still exists is a copy, not a move",
            ratchet.moved(["copy.py"], {"copy.py": 1}, baseline, sources),
            False,
        )
        expect(
            "a new file is not a move",
            ratchet.moved(["fresh.py"], {"fresh.py": 1}, baseline, sources),
            False,
        )


def test_parse_renames() -> None:
    expect(
        "renames are read from -z output, non-ASCII paths unquoted",
        ratchet.parse_renames("R100\0a.py\0b.py\0R090\0x.css\0ñ.css\0"),
        {"b.py": "a.py", "ñ.css": "x.css"},
    )
    expect("no renames", ratchet.parse_renames(""), {})


def run(root: pathlib.Path, *args: str) -> None:
    subprocess.run(["git", *args], cwd=root, check=True, capture_output=True)


def repo(tmp: str) -> pathlib.Path:
    root = pathlib.Path(tmp)
    run(root, "init", "-q", "-b", "main")
    run(root, "config", "user.email", "t@example.com")
    run(root, "config", "user.name", "t")
    run(root, "config", "commit.gpgsign", "false")
    return root


def test_renames() -> None:
    body = "".join(f"x{i} = {i}\n" for i in range(20))
    with tempfile.TemporaryDirectory() as tmp:
        root = repo(tmp)
        ratchet.ROOT = root
        (root / "a.py").write_text(body)
        run(root, "add", ".")
        run(root, "commit", "-q", "-m", "a")

        try:
            ratchet.renames()
            failures.append("a missing origin/develop should raise")
        except ratchet.GitError as e:
            expect(
                "the git failure names its cause",
                "origin/develop" in str(e),
                True,
            )

        run(root, "update-ref", "refs/remotes/origin/develop", "HEAD")
        run(root, "switch", "-q", "-c", "branch")
        run(root, "mv", "a.py", "b.py")
        run(root, "commit", "-q", "-m", "mv")
        run(root, "switch", "-q", "main")
        (root / "a.py").write_text("y = 0\n" * 40)
        run(root, "commit", "-q", "-am", "rewrite")
        run(root, "update-ref", "refs/remotes/origin/develop", "HEAD")
        run(root, "switch", "-q", "branch")
        expect(
            "a rename is found against the merge base, not develop's tip",
            ratchet.renames(),
            {"b.py": "a.py"},
        )


def test_staged_counts() -> None:
    with tempfile.TemporaryDirectory() as tmp:
        root = repo(tmp)
        ratchet.ROOT = root
        (root / "a.py").write_text("x = 1  # one\n")
        (root / "b.css").write_text("a {}\n")
        (root / "ñ.py").write_text("# ñ\n")
        (root / "scripts").mkdir()
        (root / ratchet.BASELINE).write_text('{"a.py": 1}\n')
        run(root, "add", ".")
        (root / "a.py").write_text("x = 1\n")
        (root / "b.css").write_text("/* new */\n")
        (root / ratchet.BASELINE).write_text("{}\n")
        expect(
            "the index is read, non-ASCII paths unquoted",
            ratchet.counts(staged=True),
            {"a.py": 1, "ñ.py": 1},
        )
        expect(
            "the working tree is read, non-ASCII paths unquoted",
            ratchet.counts(),
            {"b.css": 1, "ñ.py": 1},
        )
        expect(
            "the staged baseline is read from the index",
            ratchet.read_baseline(staged=True),
            {"a.py": 1},
        )
        expect(
            "the baseline is read from the working tree",
            ratchet.read_baseline(),
            {},
        )
        run(root, "rm", "-qf", "--cached", ratchet.BASELINE)
        expect(
            "an unstaged baseline is empty",
            ratchet.read_baseline(staged=True),
            {},
        )
        try:
            ratchet.staged_sources(["gone.py"])
            failures.append("a path missing from the index should raise")
        except ratchet.GitError as e:
            expect("the missing path is named", "gone.py" in str(e), True)

    with tempfile.TemporaryDirectory() as tmp:
        ratchet.ROOT = pathlib.Path(tmp)
        os.environ["GIT_CEILING_DIRECTORIES"] = str(pathlib.Path(tmp).parent)
        try:
            ratchet.tracked_files()
            failures.append("listing files outside a repo should raise")
        except ratchet.GitError as e:
            expect("the git failure names ls-files", "ls-files" in str(e), True)
        finally:
            del os.environ["GIT_CEILING_DIRECTORIES"]


test_css_comments()
test_strip_python()
test_moved()
test_parse_renames()
test_renames()
test_staged_counts()

if failures:
    print(f"{len(failures)} failure(s):")
    for f in failures:
        print(f"  - {f}")
    sys.exit(1)
print("comment ratchet: all tests passed")
