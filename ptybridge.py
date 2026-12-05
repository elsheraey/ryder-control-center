#!/usr/bin/env python3
"""Run a command inside a pseudo-terminal and relay it over plain pipes.

  ptybridge.py COLS ROWS COMMAND [ARGS...]

stdin  -> keystrokes for the terminal
stdout <- everything the terminal prints
fd 3   -> resize requests, one "COLS ROWS" line each

The dashboard server starts one of these per terminal, which avoids needing a
native Node module for pseudo-terminals.
"""
import fcntl
import os
import pty
import select
import struct
import sys
import termios

CTRL = 3


def set_size(fd, cols, rows):
    fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack("HHHH", rows, cols, 0, 0))


def write_all(fd, data):
    while data:
        data = data[os.write(fd, data):]


def main():
    cols, rows = int(sys.argv[1]), int(sys.argv[2])
    command = sys.argv[3:]

    # Size the terminal before the program exists, so it never draws at the wrong size
    # and a resize request that arrives early is not overwritten afterwards.
    master, slave = pty.openpty()
    set_size(master, cols, rows)
    pid = os.fork()
    if pid == 0:
        os.close(master)
        os.close(CTRL)
        os.setsid()
        fcntl.ioctl(slave, termios.TIOCSCTTY, 0)  # make it the program's controlling terminal
        for fd in (0, 1, 2):
            os.dup2(slave, fd)
        if slave > 2:
            os.close(slave)
        try:
            os.execvp(command[0], command)
        except OSError as err:
            print(f"Could not start {command[0]}: {err}")
            os._exit(127)
    os.close(slave)

    watched = [0, master, CTRL]
    pending = b""
    while True:
        try:
            ready, _, _ = select.select(watched, [], [])
        except InterruptedError:
            continue
        if master in ready:
            try:
                data = os.read(master, 65536)
            except OSError:  # the program exited
                data = b""
            if not data:
                break
            write_all(1, data)
        if 0 in ready:
            data = os.read(0, 65536)
            if not data:  # the server went away: hang up
                break
            write_all(master, data)
        if CTRL in ready:
            data = os.read(CTRL, 4096)
            if not data:
                watched.remove(CTRL)
                continue
            *lines, pending = (pending + data).split(b"\n")
            for line in lines:
                try:
                    c, r = (int(x) for x in line.split())
                    set_size(master, c, r)  # the kernel then signals the program to redraw
                except (ValueError, OSError):
                    pass

    os.close(master)
    _, status = os.waitpid(pid, 0)
    sys.exit(os.WEXITSTATUS(status) if os.WIFEXITED(status) else 1)


if __name__ == "__main__":
    main()
