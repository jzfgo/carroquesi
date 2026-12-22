#!/usr/bin/env python3

from __future__ import annotations

import json
import os
import pathlib
import shutil
import signal
import subprocess
import sys
import tempfile
import time

SCRIPTS = pathlib.Path(__file__).resolve().parent
HEAD = "a" * 40
OTHER = "b" * 40
ZERO = "0" * 40
SUITE_ARGS = (
    "frontend test-e2e-container --forbid-only --retries=0 "
    "--trace=retain-on-failure --reporter=list,html"
)

FAKE_GIT = f"""#!{sys.executable}
import json, os, sys
state = json.loads(os.environ["FAKE_GIT"])
args = sys.argv[1:]
if args == ["rev-parse", "HEAD"]:
    print({HEAD!r})
elif args[:2] == ["merge-base", "origin/develop"]:
    if state["no_base"]:
        sys.exit("fatal: Not a valid object name origin/develop")
    print("base-of-" + args[2])
elif args[:4] == ["diff", "--name-only", "--no-renames", "-z"]:
    assert args[4] == "base-of-" + args[5], args
    sys.stdout.write("".join(name + "\\0" for name in state["changed"]))
elif args == ["status", "--porcelain", "--", "frontend"]:
    sys.stdout.write(state["dirty"])
else:
    sys.exit(f"unexpected git call: {{args}}")
"""

FAKE_JUST = """#!/bin/sh
echo "$*" >> "$JUST_LOG"
exit "$JUST_STATUS"
"""

failures: list[str] = []


def report(label: str, problems: list[str]) -> None:
    failures.extend(f"{label}: {problem}" for problem in problems)
    print(f"  {'FAIL' if problems else 'ok  '} {label}")


def executable(path: pathlib.Path, text: str) -> None:
    path.write_text(text)
    path.chmod(0o755)


def check(
    label: str,
    changed: list[str],
    *,
    runs: bool,
    status: int = 0,
    says: str = "",
    stdin: str | None = None,
    sha: str = HEAD,
    remote_ref: str = "refs/heads/feat/x",
    dirty: str = "",
    no_base: bool = False,
    broken_classifier: str | None = None,
    docker: bool = True,
    suite_status: int = 0,
) -> None:
    if stdin is None:
        stdin = f"refs/heads/feat/x {sha} {remote_ref} {ZERO}\n"
    with tempfile.TemporaryDirectory() as tmp:
        root = pathlib.Path(tmp)
        bin_dir = root / "bin"
        bin_dir.mkdir()
        shutil.copy(SCRIPTS / "pre_push_e2e.py", root)
        shutil.copy(SCRIPTS / "ci-changed-areas.sh", root)
        if broken_classifier is not None:
            executable(root / "ci-changed-areas.sh", broken_classifier)
        executable(bin_dir / "git", FAKE_GIT)
        executable(bin_dir / "just", FAKE_JUST)
        if docker:
            executable(bin_dir / "docker", "#!/bin/sh\nexit 99\n")
        for tool in ("bash", "sh", "cat", "tr", "grep"):
            (bin_dir / tool).symlink_to(shutil.which(tool) or tool)
        log = root / "just.log"
        proc = subprocess.run(
            [sys.executable, str(root / "pre_push_e2e.py")],
            input=stdin,
            capture_output=True,
            text=True,
            timeout=30,
            env={
                "PATH": str(bin_dir),
                "FAKE_GIT": json.dumps({"changed": changed, "dirty": dirty, "no_base": no_base}),
                "JUST_LOG": str(log),
                "JUST_STATUS": str(suite_status),
            },
        )
        calls = log.read_text().splitlines() if log.exists() else []
    problems = []
    if proc.returncode != status:
        problems.append(f"exited {proc.returncode}, want {status}\n{proc.stderr}")
    if calls != ([SUITE_ARGS] if runs else []):
        problems.append(f"suite calls {calls}, want runs={runs}\n{proc.stderr}")
    if says not in proc.stderr:
        problems.append(f"stderr lacks {says!r}:\n{proc.stderr}")
    report(label, problems)


APP = ["frontend/src/App.tsx"]

print("\npre_push_e2e.py\n")

check("frontend change", APP, runs=True)
check("shared tooling change", ["justfile"], runs=True)
check("non-ASCII frontend path", ["frontend/src/añadir.ts"], runs=True)
check("a .ts renamed to .md", ["frontend/src/notes.md", "frontend/src/notes.ts"], runs=True)
check("backend only", ["backend/app/main.py"], runs=False)
check("frontend Markdown only", ["frontend/AGENTS.md"], runs=False)
check("no change against develop", [], runs=False)

check("branch delete", APP, runs=False, stdin=f"(delete) {ZERO} refs/heads/feat/x {HEAD}\n")
check("tag", APP, runs=False, remote_ref="refs/tags/v1.0.0")
check(
    "tag pushed along with a branch",
    APP,
    runs=True,
    stdin=f"refs/tags/v1 {OTHER} refs/tags/v1 {ZERO}\nrefs/heads/x {HEAD} refs/heads/x {ZERO}\n",
)
check(
    "one commit pushed to two branches runs once",
    APP,
    runs=True,
    stdin=f"refs/heads/x {HEAD} refs/heads/x {ZERO}\nrefs/heads/x {HEAD} refs/heads/y {ZERO}\n",
)
check("empty stdin checks HEAD", APP, runs=True, stdin="")
check("empty stdin, backend only", ["backend/app/main.py"], runs=False, stdin="")

check("sha other than HEAD", APP, runs=False, status=1, says="this worktree is at", sha=OTHER)
check("sha other than HEAD, backend only", ["backend/app/main.py"], runs=False, sha=OTHER)
DIRTY = " M frontend/src/App.tsx\n"
check("dirty frontend", APP, runs=False, status=1, says="uncommitted changes", dirty=DIRTY)
check("dirty frontend, backend only", ["backend/app/main.py"], runs=False, dirty=DIRTY)
check("no docker", APP, runs=False, status=1, says="docker is not on PATH", docker=False)
check("no docker, backend only", ["backend/app/main.py"], runs=False, docker=False)
check("failing suite", APP, runs=True, status=7, says="the e2e suite failed", suite_status=7)

BACKEND = ["backend/app/main.py"]
check("no merge base", BACKEND, runs=True, says="running e2e", no_base=True)
check("classifier crashes", BACKEND, runs=True, broken_classifier="#!/bin/sh\nexit 3\n")
check("classifier prints nothing", BACKEND, runs=True, broken_classifier="#!/bin/sh\ncat >&2\n")

with tempfile.TemporaryDirectory() as tmp:
    primary, terminal = os.openpty()
    env = {**os.environ, "PATH": f"{tmp}:{os.environ['PATH']}"}
    env["FAKE_GIT"] = json.dumps({"changed": BACKEND, "dirty": "", "no_base": False})
    executable(pathlib.Path(tmp) / "git", FAKE_GIT)
    try:
        status = subprocess.run(
            [sys.executable, str(SCRIPTS / "pre_push_e2e.py")], stdin=terminal, env=env, timeout=10
        ).returncode
        report("a terminal on stdin does not hang", [] if status == 0 else [f"exited {status}"])
    except subprocess.TimeoutExpired:
        report("a terminal on stdin does not hang", ["timed out"])
    os.close(primary)

    env["FAKE_GIT"] = json.dumps({"changed": APP, "dirty": "", "no_base": False})
    executable(pathlib.Path(tmp) / "docker", "#!/bin/sh\n")
    executable(pathlib.Path(tmp) / "just", "#!/bin/sh\necho started\nexec sleep 30\n")
    hook = subprocess.Popen(
        [sys.executable, str(SCRIPTS / "pre_push_e2e.py")],
        stdin=subprocess.DEVNULL,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
        env=env,
        start_new_session=True,
    )
    assert hook.stdout
    while hook.stdout.readline() not in ("started\n", ""):
        pass
    os.killpg(hook.pid, signal.SIGINT)
    _, stderr = hook.communicate(timeout=10)
    ok = hook.returncode == 130 and "Traceback" not in stderr
    report("Ctrl-C blocks the push quietly", [] if ok else [f"{hook.returncode} {stderr}"])
    os.close(terminal)

print("\nrun_locked.py\n")


def locked(lock: pathlib.Path, *command: str) -> list[str]:
    return [sys.executable, str(SCRIPTS / "run_locked.py"), str(lock), *command]


def hold(lock: pathlib.Path, seconds: str) -> subprocess.Popen[str]:
    return subprocess.Popen(
        locked(lock, "sh", "-c", f"echo $$; exec sleep {seconds}"),
        stdout=subprocess.PIPE,
        text=True,
        start_new_session=True,
    )


with tempfile.TemporaryDirectory() as tmp:
    lock = pathlib.Path(tmp) / "lock"

    proc = subprocess.run(locked(lock, "sh", "-c", "exit 5"), capture_output=True, text=True)
    report(
        "a free lock runs at once and keeps the exit status",
        [] if (proc.returncode, proc.stderr) == (5, "") else [f"{proc.returncode} {proc.stderr}"],
    )

    holder = hold(lock, "1")
    assert holder.stdout
    holder.stdout.readline()
    proc = subprocess.run(locked(lock, "true"), capture_output=True, text=True, timeout=20)
    problems = [] if holder.poll() == 0 else ["did not wait for the first run"]
    if "waiting for it to finish" not in proc.stderr:
        problems.append(f"no waiting notice: {proc.stderr!r}")
    report("a second run waits and says so", problems)

    holder = hold(lock, "30")
    assert holder.stdout
    child = int(holder.stdout.readline())
    holder.kill()
    holder.wait()
    started = time.monotonic()
    subprocess.run(locked(lock, "true"), timeout=20, check=True)
    os.kill(child, signal.SIGKILL)
    waited = time.monotonic() - started
    report("a killed holder frees the lock", [] if waited < 10 else [f"waited {waited:.0f}s"])

    holder = hold(lock, "30")
    assert holder.stdout
    holder.stdout.readline()
    holder.terminate()
    status = holder.wait(timeout=10)
    report("SIGTERM reaches the command", [] if status == 143 else [f"exited {status}"])

    holder = hold(lock, "30")
    assert holder.stdout
    holder.stdout.readline()
    os.killpg(holder.pid, signal.SIGINT)
    status = holder.wait(timeout=10)
    report("Ctrl-C ends the run", [] if status == 130 else [f"exited {status}"])

print()
if failures:
    print(f"{len(failures)} failure(s):\n")
    for failure in failures:
        print(f"  - {failure}")
    sys.exit(1)
print("all passed")
