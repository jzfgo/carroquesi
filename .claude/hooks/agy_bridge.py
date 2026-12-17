#!/usr/bin/env python3

from __future__ import annotations

import hashlib
import json
import os
import pathlib
import subprocess
import sys
import tempfile

HOOKS_DIR = pathlib.Path(__file__).resolve().parent
REPO_ROOT = HOOKS_DIR.parent.parent

EDIT_TOOLS = frozenset(
    {
        "edit_file",
        "write_file",
        "write_to_file",
        "replace_file_content",
        "multi_replace_file_content",
    }
)


def _resolve_cwd(data: dict) -> str:
    cwd = data.get("cwd")
    if isinstance(cwd, str) and cwd and os.path.isdir(cwd):
        return cwd
    workspaces = data.get("workspacePaths")
    if isinstance(workspaces, list):
        for path in workspaces:
            if isinstance(path, str) and path and os.path.isdir(path):
                return path
    return str(REPO_ROOT)


def _translate_pre_tool_use(data: dict) -> dict:
    tool_call = data.get("toolCall")
    if not isinstance(tool_call, dict):
        return {}
    name = tool_call.get("name")
    args = tool_call.get("args")
    if not isinstance(args, dict):
        args = {}

    if name == "run_command":
        return {"tool_name": "Bash", "tool_input": {"command": args.get("CommandLine")}}

    if name in EDIT_TOOLS:
        file_path = args.get("Path") or args.get("TargetFile")
        return {"tool_name": "Edit", "tool_input": {"file_path": file_path}}

    return {"tool_name": name, "tool_input": args}


def _state_file(data: dict) -> pathlib.Path | None:
    conv_id = data.get("conversationId")
    if not isinstance(conv_id, str) or not conv_id:
        return None
    artifact_dir = data.get("artifactDirectoryPath")
    if isinstance(artifact_dir, str) and artifact_dir:
        return pathlib.Path(artifact_dir) / "scratch" / ".agy_bridge_worktrees.json"
    digest = hashlib.sha256(conv_id.encode()).hexdigest()[:16]
    return pathlib.Path(tempfile.gettempdir()) / f"agy-bridge-worktrees-{digest}.json"


def _worktree_root_for(file_path: str, cwd: str) -> str | None:
    path = file_path if os.path.isabs(file_path) else os.path.join(cwd, file_path)
    probe = os.path.dirname(os.path.abspath(path))
    while probe and not os.path.isdir(probe):
        parent = os.path.dirname(probe)
        if parent == probe:
            return None
        probe = parent
    if not probe:
        return None
    try:
        top = subprocess.run(
            ["git", "rev-parse", "--show-toplevel"],
            capture_output=True,
            text=True,
            check=True,
            cwd=probe,
        ).stdout.strip()
    except (subprocess.CalledProcessError, OSError):
        return None
    return top if top and os.path.isdir(top) else None


def _record_edited_worktree(data: dict, file_path: str, cwd: str) -> None:
    state_path = _state_file(data)
    if state_path is None:
        return
    root = _worktree_root_for(file_path, cwd)
    if not root:
        return
    conv_id = data["conversationId"]
    try:
        state = json.loads(state_path.read_text()) if state_path.is_file() else {}
        if not isinstance(state, dict):
            state = {}
    except (OSError, json.JSONDecodeError):
        state = {}
    paths = state.get(conv_id)
    if not isinstance(paths, list):
        paths = []
    real_root = os.path.realpath(root)
    if all(os.path.realpath(p) != real_root for p in paths if isinstance(p, str)):
        paths.append(root)
        state[conv_id] = paths
        try:
            state_path.parent.mkdir(parents=True, exist_ok=True)
            fd, tmp_name = tempfile.mkstemp(dir=state_path.parent, prefix=".agy_bridge_")
            try:
                with os.fdopen(fd, "w") as handle:
                    json.dump(state, handle)
                os.replace(tmp_name, state_path)
            except OSError:
                try:
                    os.unlink(tmp_name)
                except OSError:
                    pass
        except OSError:
            pass


def _stop_targets(data: dict, cwd: str) -> list[str]:
    targets = [cwd]
    seen = {os.path.realpath(cwd)}
    state_path = _state_file(data)
    if state_path is None:
        return targets
    try:
        state = json.loads(state_path.read_text()) if state_path.is_file() else {}
    except (OSError, json.JSONDecodeError):
        return targets
    if not isinstance(state, dict):
        return targets
    paths = state.get(data["conversationId"])
    if not isinstance(paths, list):
        return targets
    for path in paths:
        if not isinstance(path, str) or not path or not os.path.isdir(path):
            continue
        real = os.path.realpath(path)
        if real not in seen:
            seen.add(real)
            targets.append(path)
    return targets


def _run_stop(hook_path: pathlib.Path, data: dict, cwd: str) -> None:
    reason_code = data.get("terminationReason")
    if isinstance(reason_code, str) and reason_code and reason_code != "NO_TOOL_CALL":
        print(json.dumps({"decision": "allow"}))
        return

    payload = json.dumps({"stop_hook_active": bool(data.get("continuationActive"))})
    targets = _stop_targets(data, cwd)
    reasons: list[str] = []
    for target in targets:
        try:
            proc = subprocess.run(
                [sys.executable, str(hook_path)],
                input=payload,
                capture_output=True,
                text=True,
                cwd=target,
            )
        except OSError:
            continue
        if proc.returncode == 2:
            reason = (proc.stderr or proc.stdout).strip()
            if reason:
                if target != cwd:
                    reasons.append(f"[{os.path.basename(target)}]\n{reason}")
                else:
                    reasons.append(reason)

    if reasons:
        print(json.dumps({"decision": "continue", "reason": "\n\n".join(reasons)}))
    else:
        print(json.dumps({"decision": "allow"}))


def _run_pre_tool_use(hook_path: pathlib.Path, data: dict, cwd: str) -> None:
    payload = _translate_pre_tool_use(data)
    try:
        proc = subprocess.run(
            [sys.executable, str(hook_path)],
            input=json.dumps(payload),
            capture_output=True,
            text=True,
            cwd=cwd,
        )
    except OSError:
        print("{}")
        return
    raw = proc.stdout.strip()
    if raw:
        try:
            out = json.loads(raw)
        except json.JSONDecodeError:
            out = {}
        specific = out.get("hookSpecificOutput") if isinstance(out, dict) else None
        if isinstance(specific, dict) and specific.get("permissionDecision") == "deny":
            reason = specific.get("permissionDecisionReason", "")
            print(json.dumps({"decision": "deny", "reason": reason}))
            return
    if payload.get("tool_name") == "Edit":
        file_path = payload.get("tool_input", {}).get("file_path")
        if isinstance(file_path, str) and file_path:
            _record_edited_worktree(data, file_path, cwd)
    print("{}")


def main() -> None:
    if len(sys.argv) != 2:
        print("{}")
        sys.exit(0)

    hook_name = sys.argv[1]
    hook_path = HOOKS_DIR / hook_name
    is_stop = hook_name == "stop_checks.py"

    try:
        data = json.loads(sys.stdin.read())
    except json.JSONDecodeError:
        print(json.dumps({"decision": "allow"}) if is_stop else "{}")
        sys.exit(0)

    if not isinstance(data, dict) or not hook_path.is_file():
        print(json.dumps({"decision": "allow"}) if is_stop else "{}")
        sys.exit(0)

    cwd = _resolve_cwd(data)
    if data.get("hookEventName") == "Stop" or is_stop:
        _run_stop(hook_path, data, cwd)
    else:
        _run_pre_tool_use(hook_path, data, cwd)


if __name__ == "__main__":
    main()
