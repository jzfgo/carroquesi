#!/usr/bin/env python3
from __future__ import annotations

import argparse
import contextlib
import errno
import fcntl
import json
import os
import pathlib
import shutil
import signal
import socket
import subprocess
import sys
import time
import urllib.error
import urllib.request
import uuid
from collections.abc import Iterator
from typing import Any

FRONTEND_BASE = 5173
BACKEND_BASE = 8000
PAIR_RANGE = 20
STOP_GRACE_SECONDS = 5.0
STARTUP_GRACE_SECONDS = 90.0
SERVICES = ("backend", "frontend")
TAILSCALE_MAC = "/Applications/Tailscale.app/Contents/MacOS/Tailscale"
TOOL_DIRS = ("~/.local/bin", "~/.cargo/bin", "/opt/homebrew/bin", "/usr/local/bin", "~/.volta/bin")


class DevctlError(Exception):
    pass


def registry_dir() -> pathlib.Path:
    explicit = os.environ.get("DEVCTL_HOME")
    if explicit:
        base = pathlib.Path(explicit)
    elif os.environ.get("XDG_RUNTIME_DIR"):
        base = pathlib.Path(os.environ["XDG_RUNTIME_DIR"]) / "carroquesi-dev"
    else:
        base = pathlib.Path(os.environ.get("TMPDIR", "/tmp")) / f"carroquesi-dev-{os.getuid()}"
    base.mkdir(parents=True, exist_ok=True, mode=0o700)
    return base


@contextlib.contextmanager
def locked() -> Iterator[pathlib.Path]:
    home = registry_dir()
    with open(home / "lock", "a") as handle:
        fcntl.flock(handle, fcntl.LOCK_EX)
        try:
            yield home
        finally:
            fcntl.flock(handle, fcntl.LOCK_UN)


def process_table() -> dict[int, tuple[int, str]]:
    output = subprocess.run(
        ["ps", "-A", "-o", "pid=,pgid=,stat=,lstart="],
        capture_output=True,
        text=True,
        env={**os.environ, "LC_ALL": "C"},
        check=True,
    ).stdout
    table: dict[int, tuple[int, str]] = {}
    for line in output.splitlines():
        parts = line.split()
        if len(parts) < 8 or parts[2].startswith("Z"):
            continue
        table[int(parts[0])] = (int(parts[1]), " ".join(parts[3:8]))
    return table


def start_of(pid: int, table: dict[int, tuple[int, str]] | None = None) -> str | None:
    row = (table if table is not None else process_table()).get(pid)
    return row[1] if row else None


def is_same_process(pid: int | None, start: str | None, table: dict[int, tuple[int, str]]) -> bool:
    if not pid or not start:
        return False
    return start_of(pid, table) == start


def group_members(pgid: int, table: dict[int, tuple[int, str]]) -> list[int]:
    return [pid for pid, (group, _) in table.items() if group == pgid]


def group_is_ours(service: dict[str, Any], table: dict[int, tuple[int, str]]) -> bool:
    pid = service.get("pid")
    if not pid:
        return False
    if pid in table:
        return table[pid][1] == service.get("start")
    return True


def stop_service(service: dict[str, Any]) -> None:
    table = process_table()
    pgid = service.get("pid")
    if not pgid or not group_is_ours(service, table) or not group_members(pgid, table):
        return
    with contextlib.suppress(ProcessLookupError, PermissionError):
        os.killpg(pgid, signal.SIGTERM)
    deadline = time.monotonic() + STOP_GRACE_SECONDS
    while time.monotonic() < deadline:
        if not group_members(pgid, process_table()):
            return
        time.sleep(0.1)
    with contextlib.suppress(ProcessLookupError, PermissionError):
        os.killpg(pgid, signal.SIGKILL)


def entries(home: pathlib.Path) -> list[dict[str, Any]]:
    found = []
    for path in sorted(home.glob("*.json")):
        with contextlib.suppress(OSError, json.JSONDecodeError):
            found.append(json.loads(path.read_text()))
    return found


def save(home: pathlib.Path, entry: dict[str, Any]) -> None:
    target = home / f"{entry['id']}.json"
    scratch = target.with_suffix(".tmp")
    scratch.write_text(json.dumps(entry, indent=2))
    scratch.replace(target)


def forget(home: pathlib.Path, entry: dict[str, Any]) -> None:
    for path in [
        home / f"{entry['id']}.json",
        *(pathlib.Path(s["log"]) for s in entry["services"].values()),
    ]:
        with contextlib.suppress(FileNotFoundError):
            path.unlink()


def stop_entry(home: pathlib.Path, entry: dict[str, Any]) -> None:
    for name in reversed(SERVICES):
        stop_service(entry["services"][name])
    forget(home, entry)


def owner_alive(entry: dict[str, Any], table: dict[int, tuple[int, str]]) -> bool:
    owner = entry["owner"]
    if not owner.get("pid"):
        return True
    return is_same_process(owner["pid"], owner.get("start"), table)


def service_alive(service: dict[str, Any], table: dict[int, tuple[int, str]]) -> bool:
    return is_same_process(service.get("pid"), service.get("start"), table)


def reap_locked(home: pathlib.Path) -> list[str]:
    table = process_table()
    reaped = []
    for entry in entries(home):
        anything_alive = any(service_alive(s, table) for s in entry["services"].values())
        if not owner_alive(entry, table) or (not entry["owner"].get("pid") and not anything_alive):
            stop_entry(home, entry)
            reaped.append(entry["id"])
    return reaped


def port_is_free(port: int) -> bool:
    for host in ("127.0.0.1", "::1"):
        family = socket.AF_INET6 if ":" in host else socket.AF_INET
        with contextlib.suppress(OSError), socket.socket(family, socket.SOCK_STREAM) as probe:
            probe.settimeout(0.2)
            if probe.connect_ex((host, port)) == 0:
                return False
    for host, family in (("0.0.0.0", socket.AF_INET), ("::", socket.AF_INET6)):
        try:
            with socket.socket(family, socket.SOCK_STREAM) as probe:
                probe.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
                if family == socket.AF_INET6:
                    probe.setsockopt(socket.IPPROTO_IPV6, socket.IPV6_V6ONLY, 1)
                probe.bind((host, port))
        except OSError as error:
            if family == socket.AF_INET6 and error.errno in (
                errno.EAFNOSUPPORT,
                errno.EADDRNOTAVAIL,
            ):
                continue
            return False
    return True


def pick_ports(home: pathlib.Path, preferred: tuple[int, int] | None) -> tuple[int, int]:
    reserved = {s["port"] for e in entries(home) for s in e["services"].values()}
    candidates = [preferred] if preferred else []
    candidates += [(FRONTEND_BASE + k, BACKEND_BASE + k) for k in range(PAIR_RANGE)]
    for frontend, backend in candidates:
        if frontend in reserved or backend in reserved:
            continue
        if port_is_free(frontend) and port_is_free(backend):
            return frontend, backend
    raise DevctlError("no free port pair in range")


def tailscale_ip() -> str | None:
    for binary in (shutil.which("tailscale"), TAILSCALE_MAC):
        if not binary or not os.path.exists(binary):
            continue
        with contextlib.suppress(OSError, subprocess.SubprocessError):
            result = subprocess.run([binary, "ip", "-4"], capture_output=True, text=True, timeout=2)
            address = (
                result.stdout.strip().splitlines()[0]
                if result.returncode == 0 and result.stdout.strip()
                else ""
            )
            if address:
                return address
    return None


def branch_of(worktree: pathlib.Path) -> str:
    with contextlib.suppress(OSError, subprocess.SubprocessError):
        result = subprocess.run(
            ["git", "-C", str(worktree), "rev-parse", "--abbrev-ref", "HEAD"],
            capture_output=True,
            text=True,
            timeout=5,
        )
        if result.returncode == 0:
            return result.stdout.strip()
    return worktree.name


def service_env(frontend: int, backend: int, remote_host: str | None) -> dict[str, str]:
    api_host = remote_host or "localhost"
    origins = [f"http://localhost:{frontend}", f"http://127.0.0.1:{frontend}"]
    if remote_host:
        origins.append(f"http://{remote_host}:{frontend}")
    env = {k: v for k, v in os.environ.items() if k != "VIRTUAL_ENV"}
    path = env.get("PATH", "").split(os.pathsep)
    extra = [str(pathlib.Path(p).expanduser()) for p in TOOL_DIRS]
    env["PATH"] = os.pathsep.join(path + [p for p in extra if p not in path and os.path.isdir(p)])
    env.update(
        FRONTEND_PORT=str(frontend),
        BACKEND_PORT=str(backend),
        FRONTEND_URL=f"http://localhost:{frontend}",
        BACKEND_URL=f"http://localhost:{backend}",
        VITE_BACKEND_URL=f"http://{api_host}:{backend}",
        ALLOWED_ORIGINS=json.dumps(origins),
    )
    return env


def vite_of(worktree: pathlib.Path) -> pathlib.Path:
    vite = worktree / "frontend" / "node_modules" / ".bin" / "vite"
    if not vite.exists():
        raise DevctlError(f"{vite} is missing: run `just install` in {worktree}")
    return vite


def commands(
    worktree: pathlib.Path, frontend: int, backend: int, bind: str
) -> dict[str, tuple[list[str], pathlib.Path]]:
    return {
        "backend": (
            ["uv", "run", "fastapi", "dev", "--host", bind, "--port", str(backend)],
            worktree / "backend",
        ),
        "frontend": (
            [str(vite_of(worktree)), "--host", bind, "--port", str(frontend), "--strictPort"],
            worktree / "frontend",
        ),
    }


def launch(
    argv: list[str], cwd: pathlib.Path, env: dict[str, str], log: pathlib.Path
) -> dict[str, Any]:
    with open(log, "ab") as sink:
        child = subprocess.Popen(
            argv,
            cwd=cwd,
            env=env,
            stdin=subprocess.DEVNULL,
            stdout=sink,
            stderr=subprocess.STDOUT,
            start_new_session=True,
        )
    start = None
    for _ in range(20):
        start = start_of(child.pid)
        if start:
            break
        time.sleep(0.05)
    return {"pid": child.pid, "start": start}


def resolve_worktree(raw: str) -> pathlib.Path:
    worktree = pathlib.Path(raw).expanduser().resolve()
    with contextlib.suppress(OSError, subprocess.SubprocessError):
        top = subprocess.run(
            ["git", "-C", str(worktree), "rev-parse", "--show-toplevel"],
            capture_output=True,
            text=True,
            timeout=5,
        )
        if top.returncode == 0 and top.stdout.strip():
            worktree = pathlib.Path(top.stdout.strip()).resolve()
    for part in ("backend", "frontend"):
        if not (worktree / part).is_dir():
            raise DevctlError(f"{worktree} has no {part}/: not a CarroQueSí checkout")
    return worktree


def default_owner(worktree: pathlib.Path) -> str:
    claude = os.environ.get("CLAUDE_PID") or os.environ.get("CLAUDE_CODE_SESSION_ID")
    return f"claude-{claude}" if claude else f"cli:{worktree}"


def owner_from(args: argparse.Namespace, worktree: pathlib.Path) -> dict[str, Any]:
    session = args.owner or default_owner(worktree)
    raw_pid = args.owner_pid or os.environ.get("CLAUDE_PID")
    pid = int(raw_pid) if raw_pid else None
    return {"session": session, "pid": pid, "start": start_of(pid) if pid else None}


def start_entry(
    home: pathlib.Path,
    worktree: pathlib.Path,
    owner: dict[str, Any],
    preferred: tuple[int, int] | None,
) -> dict[str, Any]:
    frontend, backend = pick_ports(home, preferred)
    remote_host = tailscale_ip()
    plan = commands(worktree, frontend, backend, "0.0.0.0" if remote_host else "127.0.0.1")
    env = service_env(frontend, backend, remote_host)
    entry_id = uuid.uuid4().hex[:8]
    services: dict[str, Any] = {}
    for name in SERVICES:
        argv, cwd = plan[name]
        log = home / f"{entry_id}.{name}.log"
        port = frontend if name == "frontend" else backend
        services[name] = {"port": port, "log": str(log), "pid": None, "start": None}
    entry = {
        "id": entry_id,
        "worktree": str(worktree),
        "branch": branch_of(worktree),
        "owner": owner,
        "remote_host": remote_host,
        "started_at": time.time(),
        "services": services,
    }
    save(home, entry)
    for name in SERVICES:
        argv, cwd = plan[name]
        try:
            launched = launch(argv, cwd, env, pathlib.Path(services[name]["log"]))
        except OSError as error:
            stop_entry(home, entry)
            raise DevctlError(f"could not start {name}: {error}") from error
        services[name].update(launched)
        save(home, entry)
    return entry


def http_ok(url: str) -> bool:
    try:
        with urllib.request.urlopen(url, timeout=0.7) as response:
            return 200 <= response.status < 500
    except urllib.error.HTTPError as error:
        return error.code < 500
    except (OSError, ValueError):
        return False


def describe(
    entry: dict[str, Any], table: dict[int, tuple[int, str]], probe: bool
) -> dict[str, Any]:
    age = time.time() - entry["started_at"]
    health_paths = {"backend": "/health", "frontend": "/"}
    states = {}
    for name in SERVICES:
        service = entry["services"][name]
        if not service_alive(service, table):
            states[name] = "down"
        elif not probe:
            states[name] = "running"
        elif http_ok(f"http://127.0.0.1:{service['port']}{health_paths[name]}"):
            states[name] = "up"
        else:
            states[name] = "starting" if age < STARTUP_GRACE_SECONDS else "unhealthy"
    values = set(states.values())
    if values <= {"up", "running"}:
        overall = "up"
    elif values == {"down"}:
        overall = "down"
    elif "down" in values or "unhealthy" in values:
        overall = "degraded"
    else:
        overall = "starting"
    frontend = entry["services"]["frontend"]["port"]
    urls = {"local": f"http://localhost:{frontend}"}
    if entry.get("remote_host"):
        urls["remote"] = f"http://{entry['remote_host']}:{frontend}"
    return {
        **entry,
        "state": overall,
        "service_states": states,
        "urls": urls,
        "owner_alive": owner_alive(entry, table),
    }


def external_ports(home: pathlib.Path) -> list[int]:
    reserved = {s["port"] for e in entries(home) for s in e["services"].values()}
    ports = [FRONTEND_BASE + k for k in range(PAIR_RANGE)] + [
        BACKEND_BASE + k for k in range(PAIR_RANGE)
    ]
    return [port for port in ports if port not in reserved and not port_is_free(port)]


def wait_until_up(entry_id: str, seconds: float) -> dict[str, Any] | None:
    deadline = time.monotonic() + seconds
    while True:
        home = registry_dir()
        found = next((e for e in entries(home) if e["id"] == entry_id), None)
        if found is None:
            return None
        shown = describe(found, process_table(), probe=True)
        if shown["state"] != "starting" or time.monotonic() >= deadline:
            return shown
        time.sleep(0.5)


def tail(path: str, lines: int) -> list[str]:
    try:
        content = pathlib.Path(path).read_bytes()[-64_000:].decode("utf-8", "replace")
    except FileNotFoundError:
        return []
    return content.splitlines()[-lines:]


def cmd_up(args: argparse.Namespace) -> dict[str, Any]:
    worktree = resolve_worktree(args.worktree)
    vite_of(worktree)
    owner = owner_from(args, worktree)
    preferred = args.prefer
    with locked() as home:
        reap_locked(home)
        table = process_table()
        mine = [e for e in entries(home) if e["owner"]["session"] == owner["session"]]
        for entry in mine:
            same_place = entry["worktree"] == str(worktree)
            healthy = all(service_alive(s, table) for s in entry["services"].values())
            if same_place and healthy and not args.restart:
                return {"action": "kept", "server": describe(entry, table, probe=False)}
        for entry in mine:
            preferred = preferred or (
                entry["services"]["frontend"]["port"],
                entry["services"]["backend"]["port"],
            )
            stop_entry(home, entry)
        entry = start_entry(home, worktree, owner, preferred)
    action = "moved" if any(e["worktree"] != str(worktree) for e in mine) else "started"
    shown = (
        wait_until_up(entry["id"], args.wait)
        if args.wait
        else describe(entry, process_table(), probe=False)
    )
    return {"action": action, "server": shown}


def cmd_down(args: argparse.Namespace) -> dict[str, Any]:
    if not args.id and not args.owner:
        args.owner = default_owner(resolve_worktree(args.worktree))
    stopped = []
    with locked() as home:
        for entry in entries(home):
            if entry["id"] == args.id or (args.owner and entry["owner"]["session"] == args.owner):
                stop_entry(home, entry)
                stopped.append(entry["id"])
    return {"stopped": stopped}


def cmd_status(args: argparse.Namespace) -> dict[str, Any]:
    with locked() as home:
        current = entries(home)
        external = external_ports(home)
    table = process_table()
    return {
        "servers": [describe(e, table, probe=True) for e in current],
        "external": external,
    }


def cmd_reap(args: argparse.Namespace) -> dict[str, Any]:
    with locked() as home:
        return {"reaped": reap_locked(home)}


def cmd_logs(args: argparse.Namespace) -> dict[str, Any]:
    home = registry_dir()
    entry = next((e for e in entries(home) if e["id"] == args.id), None)
    if entry is None:
        raise DevctlError(f"no server with id {args.id}")
    return {name: tail(entry["services"][name]["log"], args.lines) for name in SERVICES}


def port_pair(raw: str) -> tuple[int, int]:
    parts = raw.split(",")
    if len(parts) != 2 or not all(p.strip().isdigit() for p in parts):
        raise argparse.ArgumentTypeError("expected FRONTEND,BACKEND, e.g. 5173,8000")
    return int(parts[0]), int(parts[1])


def parser() -> argparse.ArgumentParser:
    root = argparse.ArgumentParser(
        prog="devctl", description="Run CarroQueSí dev servers per worktree."
    )
    sub = root.add_subparsers(dest="command", required=True)
    up = sub.add_parser("up", help="start (or move) the owner's server in a worktree")
    up.add_argument("--worktree", default=".")
    up.add_argument("--owner")
    up.add_argument("--owner-pid")
    up.add_argument("--prefer", type=port_pair, help="FRONTEND,BACKEND ports to try first")
    up.add_argument("--restart", action="store_true")
    up.add_argument("--wait", type=float, default=0.0, help="seconds to wait for health")
    up.set_defaults(handler=cmd_up)
    down = sub.add_parser("down", help="stop the owner's servers, or one by id")
    down.add_argument("--owner")
    down.add_argument("--id")
    down.add_argument("--worktree", default=".")
    down.set_defaults(handler=cmd_down)
    sub.add_parser("status", help="list registered servers and foreign dev ports").set_defaults(
        handler=cmd_status
    )
    sub.add_parser("reap", help="stop servers whose owner is gone").set_defaults(handler=cmd_reap)
    logs = sub.add_parser("logs", help="tail a server's logs")
    logs.add_argument("--id", required=True)
    logs.add_argument("--lines", type=int, default=40)
    logs.set_defaults(handler=cmd_logs)
    return root


def main(argv: list[str] | None = None) -> int:
    args = parser().parse_args(argv)
    try:
        result = args.handler(args)
    except DevctlError as error:
        print(json.dumps({"error": str(error)}))
        return 1
    print(json.dumps(result, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
