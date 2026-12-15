#!/usr/bin/env python3

from __future__ import annotations

import os
import pathlib
import shutil
import subprocess
import sys
import tempfile
from typing import Literal

SCRIPT = pathlib.Path(__file__).parent / "ci-changed-areas.sh"

failures: list[str] = []

LAST_STDERR = ""


def classify(
    files: list[str],
    *,
    shell: list[str] | None = None,
    broken_grep: Literal["at_shared", "per_area", "e2e_match"] | None = None,
) -> dict[str, str]:
    cmd = [*shell, str(SCRIPT)] if shell else [str(SCRIPT)]
    env = None
    stub_dir = None
    if broken_grep:
        stub_dir = tempfile.mkdtemp()
        stub = pathlib.Path(stub_dir) / "grep"
        if broken_grep == "e2e_match":
            real_grep = shutil.which("grep")
            stub.write_text(
                f'#!/bin/sh\ncase "$*" in\n  -vE*) exec {real_grep} "$@" ;;\n'
                "  *github/workflows*) exit 1 ;;\n  *) exit 2 ;;\nesac\n"
            )
        elif broken_grep == "per_area":
            stub.write_text(
                '#!/bin/sh\ncase "$*" in\n  *github/workflows*) exit 1 ;;\n  *) exit 2 ;;\nesac\n'
            )
        else:
            stub.write_text("#!/bin/sh\nexit 2\n")
        stub.chmod(0o755)
        env = {**os.environ, "PATH": f"{stub_dir}:{os.environ['PATH']}"}
    proc = subprocess.run(
        cmd,
        input="\n".join(files),
        capture_output=True,
        text=True,
        env=env,
    )
    if stub_dir:
        shutil.rmtree(stub_dir, ignore_errors=True)
    global LAST_STDERR
    LAST_STDERR = proc.stderr
    if proc.returncode != 0:
        failures.append(f"{files!r}: exited {proc.returncode}\n{proc.stderr}")
    out = {}
    for line in proc.stdout.splitlines():
        if "=" in line:
            k, v = line.split("=", 1)
            out[k] = v
    return out


def check(
    label: str,
    files: list[str],
    want: tuple[bool, bool, bool],
    *,
    e2e: bool | None = None,
) -> None:
    got = classify(files)
    want_d = {
        "frontend": str(want[0]).lower(),
        "backend": str(want[1]).lower(),
        "tooling": str(want[2]).lower(),
        "e2e": str(want[0] if e2e is None else e2e).lower(),
    }
    ok = got == want_d
    if not ok:
        failures.append(f"{label}: got {got}, want {want_d}")
    print(f"  {'ok  ' if ok else 'FAIL'} {label}")


print("\nci-changed-areas.sh\n")

check("docs only", ["docs/decisions/011-foo.md", "README.md"], (False, False, False))
check("changelog only", ["CHANGELOG.md"], (False, False, False))
check("agents doc only", ["AGENTS.md"], (False, False, False))
check("nested agents doc", ["frontend/AGENTS.md"], (True, False, False), e2e=False)
check("nested agents doc (backend)", ["backend/AGENTS.md"], (False, True, False))
check("nested readme", ["frontend/README.md"], (True, False, False), e2e=False)
check(
    "deeply nested readme",
    ["frontend/tests/README.md"],
    (True, False, False),
    e2e=False,
)
check(
    "frontend docs with frontend code",
    ["frontend/AGENTS.md", "frontend/src/App.tsx"],
    (True, False, False),
)
check(
    "frontend docs with backend code",
    ["frontend/AGENTS.md", "backend/app/main.py"],
    (True, True, False),
    e2e=False,
)
check("a markdown-looking frontend file", ["frontend/src/mdLinks.ts"], (True, False, False))
check("a .md. infix in a frontend file", ["frontend/src/notes.md.ts"], (True, False, False))
check(
    "a frontend file renamed to markdown",
    ["frontend/src/notes.md", "frontend/src/notes.ts"],
    (True, False, False),
)
check("fixtures JSON", ["frontend/tests/fixtures.json"], (True, True, False))
check("store key vectors", ["frontend/src/lib/storeKeyVectors.json"], (True, True, False))
check("quantity vectors", ["frontend/src/lib/quantityVectors.json"], (True, True, False))
check("openapi snapshot", ["backend/openapi.json"], (True, True, False))
check("generated api types", ["frontend/src/apiSchema.generated.ts"], (True, False, False))
check("frontend source", ["frontend/src/App.tsx"], (True, False, False))
check("frontend lockfile", ["frontend/pnpm-lock.yaml"], (True, False, False))
check("backend source", ["backend/app/main.py"], (False, True, False))
check("backend migration", ["backend/alembic/versions/abc.py"], (False, True, False))
check("backend Dockerfile", ["backend/Dockerfile"], (False, True, False))
check("backend python version", ["backend/.python-version"], (False, True, False))
check("both apps", ["frontend/src/App.tsx", "backend/app/main.py"], (True, True, False))
check("guardrail hooks", [".claude/hooks/block_main_edits.py"], (False, False, True))
check("devserver mod", [".agents/skills/devserver/devctl/devctl.py"], (False, False, True))
check("another skill", [".agents/skills/release/SKILL.md"], (False, False, False))

check("justfile", ["justfile"], (True, True, True))
check("lefthook config", ["lefthook.yml"], (True, True, True))
check("scripts/", ["scripts/strip-unreleased.py"], (True, True, True))
check("this classifier", ["scripts/ci-changed-areas.sh"], (True, True, True))
check("a workflow", [".github/workflows/claude.yml"], (True, True, True))
check("worktree config", [".config/wt.toml"], (True, True, True))
check("envrc", [".envrc"], (True, True, True))
check("shared alongside docs", ["justfile", "README.md"], (True, True, True))

check("docs about the frontend", ["docs/frontend-guide.md"], (False, False, False))
check("docs about the backend", ["docs/backend/notes.md"], (False, False, False))
check("a nested justfile", ["frontend/justfile"], (True, False, False))

check("empty input", [], (True, True, True))
check("blank lines only", ["", "  ", ""], (True, True, True))

for mode in ("at_shared", "per_area"):
    for label, shell in [("via shebang", None), ("under sh", ["sh"])]:
        got = classify(["frontend/src/App.tsx"], shell=shell, broken_grep=mode)
        ok = got == {"frontend": "true", "backend": "true", "tooling": "true", "e2e": "true"}
        if not ok:
            failures.append(f"broken grep [{mode}] {label}: got {got}, want all true")
        print(f"  {'ok  ' if ok else 'FAIL'} fail-open when grep fails [{mode}] ({label})")

classify(["frontend/src/App.tsx"], broken_grep="per_area")
hits = LAST_STDERR.count("grep failed")
shorted = "Shared tooling touched" in LAST_STDERR
ok = hits == 4 and not shorted
if not ok:
    failures.append(
        f"per_area did not reach the per-area branch: "
        f"{hits} grep-failure lines (want 4), short-circuited={shorted}"
    )
print(f"  {'ok  ' if ok else 'FAIL'} per_area exercises the per-area branch, not SHARED")

for label, shell in [("via shebang", None), ("under sh", ["sh"])]:
    got = classify(["frontend/src/App.tsx"], shell=shell, broken_grep="e2e_match")
    ok = got.get("e2e") == "true" and "filtering out" not in LAST_STDERR
    if not ok:
        failures.append(f"broken grep [e2e_match] {label}: got {got}, want e2e=true")
    print(f"  {'ok  ' if ok else 'FAIL'} fail-open when the e2e match fails ({label})")

shells = [("bash -e", ["bash", "-e"]), ("sh", ["sh"])]
if shutil.which("dash"):
    shells.append(("dash", ["dash"]))
else:
    print("  note dash not installed — `brew install dash` to catch bashisms locally")

for label, shell in shells:
    got = classify([], shell=shell)
    ok = got == {"frontend": "true", "backend": "true", "tooling": "true", "e2e": "true"}
    if not ok:
        failures.append(f"fail-open under {label}: got {got}")
    print(f"  {'ok  ' if ok else 'FAIL'} fail-open under {label}")

print()
if failures:
    print(f"{len(failures)} failure(s):\n")
    for f in failures:
        print(f"  - {f}")
    sys.exit(1)
print("all passed")
