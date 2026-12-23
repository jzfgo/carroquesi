#!/usr/bin/env python3

from __future__ import annotations

import pathlib
import shutil
import subprocess
import sys

CLASSIFIER = pathlib.Path(__file__).resolve().parent / "ci-changed-areas.sh"
BASE = "origin/develop"
SUITE = [
    "just",
    "frontend",
    "test-e2e-container",
    "--forbid-only",
    "--retries=0",
    "--trace=retain-on-failure",
    "--reporter=list,html",
]


def git(*args: str) -> str:
    return subprocess.run(["git", *args], check=True, stdout=subprocess.PIPE, text=True).stdout


def pushed_shas() -> list[str]:
    lines = [] if sys.stdin.isatty() else [line for line in sys.stdin if line.strip()]
    if not lines:
        return [git("rev-parse", "HEAD").strip()]
    shas = []
    for line in lines:
        _, local_sha, remote_ref, _ = line.rsplit(maxsplit=3)
        deleted = not local_sha.strip("0")
        if not deleted and not remote_ref.startswith("refs/tags/"):
            shas.append(local_sha)
    return list(dict.fromkeys(shas))


def touches_e2e(sha: str) -> bool:
    try:
        base = git("merge-base", BASE, sha).strip()
        changed = git("diff", "--name-only", "--no-renames", "-z", base, sha)
        if not changed:
            return False
        areas = subprocess.run(
            [str(CLASSIFIER)],
            check=True,
            input=changed.replace("\0", "\n"),
            stdout=subprocess.PIPE,
            stderr=subprocess.DEVNULL,
            text=True,
        ).stdout.splitlines()
    except (OSError, subprocess.CalledProcessError) as error:
        print(f"Could not tell what {sha[:9]} changes ({error}): running e2e.", file=sys.stderr)
        return True
    return "e2e=false" not in areas


def problem(shas: list[str]) -> str | None:
    head = git("rev-parse", "HEAD").strip()
    for sha in shas:
        if sha != head:
            return (
                f"You are pushing {sha[:9]}, but this worktree is at {head[:9]}. The suite "
                "tests the files on disk, so it would test other code.\n"
                "Push from the worktree that has that commit checked out, one branch at a time."
            )
    dirty = git("status", "--porcelain", "--", "frontend").rstrip()
    if dirty:
        return (
            "frontend/ has uncommitted changes. The suite tests the files on disk, so it "
            f"would not test what you push:\n{dirty}\n"
            "Commit, move or delete them, then push again."
        )
    if shutil.which("docker") is None:
        return (
            "docker is not on PATH, and the e2e suite runs only in its container. CI does "
            "not run it, so nothing else would catch a failure.\n"
            "Install Docker, or Podman with its docker shim, then push again."
        )
    return None


def main() -> int:
    shas = [sha for sha in pushed_shas() if touches_e2e(sha)]
    if not shas:
        return 0
    reason = problem(shas)
    if reason:
        print(f"Push blocked: {reason}", file=sys.stderr)
        return 1
    print("This push can change e2e results: running the suite.", flush=True)
    try:
        status = subprocess.run(SUITE, stdin=subprocess.DEVNULL).returncode
    except KeyboardInterrupt:
        return 130
    if status:
        print(
            "Push blocked: the e2e suite failed. Report: frontend/playwright-report/index.html. "
            "Traces: frontend/test-results/.",
            file=sys.stderr,
        )
    return status


if __name__ == "__main__":
    sys.exit(main())
