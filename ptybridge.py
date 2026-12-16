#!/usr/bin/env python3
"""Run a command inside a pseudo-terminal and relay it over plain pipes.

  ptybridge.py COLS ROWS COMMAND [ARGS...]

stdin  -> keystrokes for the terminal
stdout <- everything the terminal prints
fd 3   -> resize requests, one "COLS ROWS" line each

The server starts one of these per terminal, which avoids needing a
native Node module for pseudo-terminals.
"""
import fcntl
import os
import pty
import select
import struct
import sys
import termios
import time

CTRL = 3
TYPED_MAX = 1 << 20


def set_size(fd, cols, rows):
    fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack("HHHH", rows, cols, 0, 0))


def write_all(fd, data):
    while data:
        data = data[os.write(fd, data):]


def relay(master):
    """Pass on what the program printed. False once the terminal is closed."""
    try:
        data = os.read(master, 65536)
    except BlockingIOError:
        return True
    except OSError:  # the program exited
        return False
    write_all(1, data)
    return bool(data)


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

    os.set_blocking(master, False)
    ended = os.pidfd_open(pid)  # readable once the program has exited
    inputs = {0, master, CTRL, ended}
    typed = b""  # keystrokes the program has not taken yet
    pending = b""
    while True:
        # Never wait for the program to take input: it may itself be waiting for us to take its
        # output, and a large paste would then stop both for good.
        reading = inputs - {0} if len(typed) > TYPED_MAX else inputs
        ready, writable, _ = select.select(reading, [master] if typed else [], [])
        if master in ready and not relay(master):
            break
        if writable:
            try:
                typed = typed[os.write(master, typed):]
            except BlockingIOError:
                pass
            except OSError:  # the program exited
                typed = b""
        if 0 in ready:
            data = os.read(0, 65536)
            if not data:  # the server went away: hang up, and do not wait for the program
                return
            typed += data
        if CTRL in ready:
            data = os.read(CTRL, 4096)
            if not data:
                inputs.remove(CTRL)
            *lines, pending = (pending + data).split(b"\n")
            for line in lines:
                try:
                    c, r = (int(x) for x in line.split())
                    set_size(master, c, r)  # the kernel then signals the program to redraw
                except (ValueError, OSError):
                    pass
        if ended in ready:
            # Something it left running can hold the terminal open, so do not wait for that to
            # close: pass on what is already printed, and finish.
            until = time.monotonic() + 1
            while time.monotonic() < until and select.select([master], [], [], 0.05)[0] and relay(master):
                pass
            break

    os.close(master)
    _, status = os.waitpid(pid, 0)
    sys.exit(os.WEXITSTATUS(status) if os.WIFEXITED(status) else 1)


if __name__ == "__main__":
    main()
