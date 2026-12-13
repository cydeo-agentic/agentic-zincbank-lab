#!/usr/bin/env python3
"""Run a command in a pseudo-terminal and drive it like a person at a keyboard (lab script tests only).

Usage: pty_run.py '<steps json>' -- <cmd> [args...]
  steps: [{"wait": "<regex>", "timeout": <s>} | {"send": "<text>"} | {"sleep": <s>}]
  PTY_TIMEOUT (env, seconds, default 30) caps the whole run; the command is killed after it.
Prints one JSON line: {"exit": <code or null>, "timedOut": <bool>, "output": "<base64 of all terminal output>"}.
Never deletes anything.
"""
import base64
import json
import os
import pty
import re
import select
import signal
import sys
import time


def main():
    sep = sys.argv.index("--")
    steps = json.loads(sys.argv[1])
    cmd = sys.argv[sep + 1:]
    deadline = time.time() + float(os.environ.get("PTY_TIMEOUT", "30"))

    pid, fd = pty.fork()
    if pid == 0:
        os.execvp(cmd[0], cmd)

    out = bytearray()
    state = {"alive": True}

    def pump(wait):
        if not state["alive"]:
            return
        ready, _, _ = select.select([fd], [], [], wait)
        if not ready:
            return
        try:
            data = os.read(fd, 65536)
        except OSError:
            data = b""
        if data:
            out.extend(data)
        else:
            state["alive"] = False

    mark = 0
    for step in steps:
        if "wait" in step:
            pattern = re.compile(step["wait"].encode())
            until = min(deadline, time.time() + float(step.get("timeout", 30)))
            while state["alive"] and time.time() < until and not pattern.search(bytes(out), mark):
                pump(0.05)
            found = pattern.search(bytes(out), mark)
            if found:
                mark = found.end()
        elif "send" in step:
            if state["alive"]:
                try:
                    os.write(fd, step["send"].encode())
                except OSError:
                    state["alive"] = False
        elif "sleep" in step:
            until = time.time() + float(step["sleep"])
            while state["alive"] and time.time() < until:
                pump(0.05)

    while state["alive"] and time.time() < deadline:
        pump(0.05)

    timed_out = False
    exit_code = None
    done, status = os.waitpid(pid, os.WNOHANG)
    if done == 0:
        end = time.time() + 2
        while done == 0 and time.time() < end:
            pump(0.05)
            done, status = os.waitpid(pid, os.WNOHANG)
    if done == 0:
        timed_out = True
        os.kill(pid, signal.SIGKILL)
        _, status = os.waitpid(pid, 0)
    if os.WIFEXITED(status):
        exit_code = os.WEXITSTATUS(status)

    print(json.dumps({"exit": exit_code, "timedOut": timed_out, "output": base64.b64encode(bytes(out)).decode()}))


if __name__ == "__main__":
    main()
