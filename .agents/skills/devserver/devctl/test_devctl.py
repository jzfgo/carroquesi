#!/usr/bin/env python3
from __future__ import annotations

import json
import os
import pathlib
import signal
import socket
import subprocess
import sys
import tempfile
import textwrap
import threading
import time
from collections.abc import Callable
from typing import Any

DEVCTL = pathlib.Path(__file__).with_name("devctl.py")

FAKE_SERVER = textwrap.dedent(
    """\
    #!/usr/bin/env python3
    import http.server, subprocess, sys
    args = sys.argv[1:]
    port = int(args[args.index("--port") + 1])
    subprocess.Popen(["sleep", "300"])
    class Ok(http.server.BaseHTTPRequestHandler):
        def do_GET(self):
            self.send_response(200)
            self.end_headers()
            self.wfile.write(b"ok")
        def log_message(self, *args):
            pass
    http.server.ThreadingHTTPServer(("0.0.0.0", port), Ok).serve_forever()
    """
)

failures: list[str] = []


def free_pair() -> tuple[int, int]:
    holders = [socket.socket(), socket.socket()]
    for holder in holders:
        holder.bind(("127.0.0.1", 0))
    ports = tuple(h.getsockname()[1] for h in holders)
    for holder in holders:
        holder.close()
    return ports[0], ports[1]


class Sandbox:
    def __init__(self) -> None:
        self.root = pathlib.Path(tempfile.mkdtemp())
        self.home = self.root / "registry"
        self.bin = self.root / "bin"
        self.bin.mkdir()
        self.owners: list[subprocess.Popen[bytes]] = []
        fake = self.bin / "uv"
        fake.write_text(FAKE_SERVER)
        fake.chmod(0o755)
        self.worktrees = [self.worktree("one"), self.worktree("two")]

    def worktree(self, name: str) -> pathlib.Path:
        tree = self.root / name
        (tree / "backend").mkdir(parents=True)
        vite = tree / "frontend" / "node_modules" / ".bin" / "vite"
        vite.parent.mkdir(parents=True)
        vite.write_text(FAKE_SERVER)
        vite.chmod(0o755)
        return tree

    def owner(self) -> int:
        child = subprocess.Popen(["sleep", "300"])
        self.owners.append(child)
        return child.pid

    def run(self, *args: str) -> dict[str, Any]:
        env = {
            **os.environ,
            "DEVCTL_HOME": str(self.home),
            "PATH": f"{self.bin}{os.pathsep}{os.environ['PATH']}",
        }
        env.pop("CLAUDE_CODE_SESSION_ID", None)
        env.pop("CLAUDE_PID", None)
        result = subprocess.run(
            [sys.executable, str(DEVCTL), *args],
            capture_output=True,
            text=True,
            env=env,
            timeout=60,
        )
        if result.returncode not in (0, 1):
            raise AssertionError(f"devctl {args} crashed: {result.stderr}")
        return json.loads(result.stdout)

    def up(
        self, owner: str, owner_pid: int, worktree: pathlib.Path, prefer: tuple[int, int]
    ) -> dict[str, Any]:
        return self.run(
            "up",
            "--worktree",
            str(worktree),
            "--owner",
            owner,
            "--owner-pid",
            str(owner_pid),
            "--prefer",
            f"{prefer[0]},{prefer[1]}",
            "--wait",
            "15",
        )

    def cleanup(self) -> None:
        for entry in self.run("status")["servers"]:
            self.run("down", "--id", entry["id"])
        for child in self.owners:
            child.kill()
            child.wait()


def group_alive(pgid: int) -> bool:
    try:
        os.killpg(pgid, 0)
    except ProcessLookupError:
        return False
    output = subprocess.run(
        ["ps", "-A", "-o", "pgid=,stat="], capture_output=True, text=True
    ).stdout
    return any(
        line.split()[0] == str(pgid) and not line.split()[1].startswith("Z")
        for line in output.splitlines()
    )


def check(name: str, condition: bool, detail: Any = "") -> None:
    if not condition:
        failures.append(f"{name}: {detail}")


def test_up_reports_healthy_server_on_preferred_ports(box: Sandbox) -> None:
    pair = free_pair()
    shown = box.up("s1", box.owner(), box.worktrees[0], pair)["server"]
    check("state", shown["state"] == "up", shown.get("service_states"))
    check(
        "ports",
        (shown["services"]["frontend"]["port"], shown["services"]["backend"]["port"]) == pair,
        shown["services"],
    )


def test_up_is_idempotent_for_the_same_worktree(box: Sandbox) -> None:
    pid = box.owner()
    first = box.up("s1", pid, box.worktrees[0], free_pair())
    second = box.up("s1", pid, box.worktrees[0], free_pair())
    check("kept", second["action"] == "kept", second["action"])
    check("same id", first["server"]["id"] == second["server"]["id"])


def test_up_moves_the_server_and_keeps_its_ports(box: Sandbox) -> None:
    pid = box.owner()
    first = box.up("s1", pid, box.worktrees[0], free_pair())["server"]
    old_group = first["services"]["backend"]["pid"]
    moved = box.run(
        "up",
        "--worktree",
        str(box.worktrees[1]),
        "--owner",
        "s1",
        "--owner-pid",
        str(pid),
        "--wait",
        "15",
    )
    check("action", moved["action"] == "moved", moved["action"])
    check("worktree", moved["server"]["worktree"] == str(box.worktrees[1].resolve()))
    check(
        "ports kept",
        moved["server"]["services"]["frontend"]["port"] == first["services"]["frontend"]["port"],
    )
    check("old group gone", not group_alive(old_group))


def test_busy_preferred_port_falls_back(box: Sandbox) -> None:
    pair = free_pair()
    squatter = socket.socket()
    squatter.bind(("0.0.0.0", pair[0]))
    squatter.listen()
    try:
        shown = box.up("s1", box.owner(), box.worktrees[0], pair)["server"]
        check(
            "moved off squatter",
            shown["services"]["frontend"]["port"] != pair[0],
            shown["services"],
        )
    finally:
        squatter.close()


def test_concurrent_ups_never_share_ports(box: Sandbox) -> None:
    pair = free_pair()
    results: list[dict[str, Any]] = []
    threads = [
        threading.Thread(target=lambda o=o, w=w: results.append(box.up(o, box.owner(), w, pair)))
        for o, w in (("s1", box.worktrees[0]), ("s2", box.worktrees[1]))
    ]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join()
    ports = [r["server"]["services"]["frontend"]["port"] for r in results]
    check("distinct ports", len(set(ports)) == 2, ports)


def test_down_kills_the_whole_group(box: Sandbox) -> None:
    shown = box.up("s1", box.owner(), box.worktrees[0], free_pair())["server"]
    groups = [s["pid"] for s in shown["services"].values()]
    stopped = box.run("down", "--owner", "s1")["stopped"]
    check("stopped", stopped == [shown["id"]], stopped)
    check("groups gone", not any(group_alive(g) for g in groups), groups)
    check("registry empty", box.run("status")["servers"] == [])


def test_reap_stops_servers_of_a_dead_owner(box: Sandbox) -> None:
    pid = box.owner()
    shown = box.up("s1", pid, box.worktrees[0], free_pair())["server"]
    survivor = box.up("s2", box.owner(), box.worktrees[1], free_pair())["server"]
    os.kill(pid, signal.SIGKILL)
    os.waitpid(pid, 0)
    reaped = box.run("reap")["reaped"]
    check("reaped", reaped == [shown["id"]], reaped)
    check("group gone", not group_alive(shown["services"]["backend"]["pid"]))
    alive = [s["id"] for s in box.run("status")["servers"]]
    check("other owner untouched", alive == [survivor["id"]], alive)


def test_reused_pid_is_never_killed(box: Sandbox) -> None:
    shown = box.up("s1", box.owner(), box.worktrees[0], free_pair())["server"]
    bystander = subprocess.Popen(["sleep", "300"], start_new_session=True)
    entry_path = box.home / f"{shown['id']}.json"
    entry = json.loads(entry_path.read_text())
    real = dict(entry["services"]["backend"])
    entry["services"]["backend"].update(pid=bystander.pid, start="Thu Jan  1 00:00:00 1970")
    entry_path.write_text(json.dumps(entry))
    box.run("down", "--owner", "s1")
    check("bystander alive", bystander.poll() is None)
    bystander.kill()
    bystander.wait()
    os.killpg(real["pid"], signal.SIGKILL)


def test_external_server_is_left_alone(box: Sandbox) -> None:
    port = free_pair()[0]
    foreign = subprocess.Popen(
        [str(box.bin / "uv"), "--port", str(port)],
        start_new_session=True,
    )
    time.sleep(0.5)
    box.up("s1", box.owner(), box.worktrees[0], free_pair())
    box.run("down", "--owner", "s1")
    box.run("reap")
    check("foreign alive", foreign.poll() is None)
    os.killpg(foreign.pid, signal.SIGKILL)
    foreign.wait()


def bare_worktree(box: Sandbox) -> pathlib.Path:
    bare = box.root / "bare"
    (bare / "backend").mkdir(parents=True, exist_ok=True)
    (bare / "frontend").mkdir(exist_ok=True)
    return bare


def test_missing_install_is_reported(box: Sandbox) -> None:
    answer = box.run("up", "--worktree", str(bare_worktree(box)), "--owner", "s1")
    check("error", "just install" in answer.get("error", ""), answer)


def test_move_to_uninstalled_worktree_keeps_the_server(box: Sandbox) -> None:
    shown = box.up("s1", box.owner(), box.worktrees[0], free_pair())["server"]
    answer = box.run("up", "--worktree", str(bare_worktree(box)), "--owner", "s1")
    check("error", "just install" in answer.get("error", ""), answer)
    alive = [s["id"] for s in box.run("status")["servers"]]
    check("old server kept", alive == [shown["id"]], alive)
    check("group alive", group_alive(shown["services"]["backend"]["pid"]))


def test_cli_servers_are_per_worktree(box: Sandbox) -> None:
    first, second = (
        box.run("up", "--worktree", str(tree), "--wait", "15")["server"] for tree in box.worktrees
    )
    alive = sorted(s["id"] for s in box.run("status")["servers"])
    check("both kept", alive == sorted([first["id"], second["id"]]), alive)
    stopped = box.run("down", "--worktree", str(box.worktrees[0]))["stopped"]
    check("only its own", stopped == [first["id"]], stopped)


def test_malformed_prefer_is_refused(box: Sandbox) -> None:
    for value in ("5173", "99999,8000"):
        result = subprocess.run(
            [sys.executable, str(DEVCTL), "up", "--prefer", value],
            capture_output=True,
            text=True,
            env={**os.environ, "DEVCTL_HOME": str(box.home)},
        )
        check(value, result.returncode == 2 and "FRONTEND,BACKEND" in result.stderr, result)


def test_down_inside_claude_needs_no_checkout(box: Sandbox) -> None:
    result = subprocess.run(
        [sys.executable, str(DEVCTL), "down"],
        capture_output=True,
        text=True,
        cwd=box.root,
        env={**os.environ, "DEVCTL_HOME": str(box.home), "CLAUDE_PID": "1"},
    )
    check("no error", result.returncode == 0, result)


TESTS: list[Callable[[Sandbox], None]] = [
    test_up_reports_healthy_server_on_preferred_ports,
    test_up_is_idempotent_for_the_same_worktree,
    test_up_moves_the_server_and_keeps_its_ports,
    test_busy_preferred_port_falls_back,
    test_concurrent_ups_never_share_ports,
    test_down_kills_the_whole_group,
    test_reap_stops_servers_of_a_dead_owner,
    test_reused_pid_is_never_killed,
    test_external_server_is_left_alone,
    test_missing_install_is_reported,
    test_move_to_uninstalled_worktree_keeps_the_server,
    test_cli_servers_are_per_worktree,
    test_malformed_prefer_is_refused,
    test_down_inside_claude_needs_no_checkout,
]


def main() -> int:
    for test in TESTS:
        box = Sandbox()
        before = len(failures)
        try:
            test(box)
        except Exception as error:
            failures.append(f"{test.__name__}: raised {error!r}")
        finally:
            box.cleanup()
        print(("FAIL " if len(failures) > before else "ok   ") + test.__name__)
    for failure in failures:
        print(failure, file=sys.stderr)
    return 1 if failures else 0


if __name__ == "__main__":
    sys.exit(main())
