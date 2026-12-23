#!/usr/bin/env python3

from __future__ import annotations

import fcntl
import signal
import subprocess
import sys


def main() -> int:
    path, *command = sys.argv[1:]
    with open(path, "a") as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            print(f"Another run holds {path}: waiting for it to finish.", file=sys.stderr)
            try:
                fcntl.flock(lock, fcntl.LOCK_EX)
            except KeyboardInterrupt:
                return 130
            print("The other run finished: starting.", file=sys.stderr)
        process = None

        def forward(signum: int, _frame: object) -> None:
            if process:
                process.send_signal(signum)

        signal.signal(signal.SIGINT, lambda *_: None)
        signal.signal(signal.SIGTERM, forward)
        signal.signal(signal.SIGHUP, forward)
        process = subprocess.Popen(command)
        status = process.wait()
    return status if status >= 0 else 128 - status


if __name__ == "__main__":
    sys.exit(main())
