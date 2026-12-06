#!/bin/bash
# Ryder Control Center as a desktop app.
#   app.sh            start it if it is not running, then open the app window
#   app.sh stop       stop the server and the build watcher
#   app.sh install    add Start Menu and Desktop shortcuts on Windows
#   app.sh uninstall  remove them
#
# Starting means two processes: the server (restarts when server.js is edited) and the
# build watcher (rebuilds the page when anything in src/ is edited). The shortcut runs this
# script through a hidden wsl.exe. When this script is the one that started them it stays
# in the foreground, which is what keeps WSL (and so the app) alive after the window closes.
set -u
DIR=$(dirname "$(readlink -f "$0")")
PORT=${PORT:-4517}
URL="http://localhost:$PORT"
NAME='Ryder Control Center'
CACHE="$HOME/.cache/ryder-control-center"
PIDFILE="$CACHE/app.pid"
POWERSHELL=/mnt/c/Windows/System32/WindowsPowerShell/v1.0/powershell.exe
# Shells started by wsl.exe do not read .bashrc, so add where claude usually lives.
export PATH="$HOME/.local/bin:$PATH"

up() { curl -s -o /dev/null --max-time 2 "http://127.0.0.1:$PORT/"; }

open_window() {
  local b
  for b in "/mnt/c/Program Files/Google/Chrome/Application/chrome.exe" \
           "/mnt/c/Program Files (x86)/Microsoft/Edge/Application/msedge.exe" \
           "$(command -v google-chrome)" "$(command -v chromium)" "$(command -v microsoft-edge)"; do
    if [ -n "$b" ] && [ -x "$b" ]; then
      "$b" --app="$URL" >> "$CACHE/window.log" 2>&1 &
      disown
      # Wait for the browser to take the request. A browser that is already running hands the
      # window over and exits within a second; one still here after 5 seconds is the browser
      # itself. Without this the script can exit first, and the hidden WSL session the shortcut
      # runs it in then ends before the browser has started, so no window opens.
      for _ in $(seq 20); do kill -0 $! 2>/dev/null || break; sleep 0.25; done
      return
    fi
  done
  # No Chromium browser: fall back to a normal browser tab.
  if command -v explorer.exe >/dev/null; then explorer.exe "$URL"; else xdg-open "$URL"; fi
}

case "${1:-}" in
  stop)
    if [ -f "$PIDFILE" ] && kill "$(cat "$PIDFILE")" 2>/dev/null; then
      echo "Stopped."
    elif pkill -xf "node --watch server.js"; then # started some other way
      echo "Stopped the server."
    else
      echo "It was not running."
    fi
    rm -f "$PIDFILE"
    exit 0
    ;;
  install)
    [ -x "$POWERSHELL" ] || { echo "Shortcuts are only supported on Windows with WSL." >&2; exit 1; }
    case "$DIR" in *\"*) echo "The folder path contains a double quote, which a shortcut cannot carry." >&2; exit 1;; esac
    "$POWERSHELL" -NoProfile -ExecutionPolicy Bypass -File "$(wslpath -w "$DIR/windows/shortcuts.ps1")" \
      -Action install -Distro "$WSL_DISTRO_NAME" -AppSh "$DIR/app.sh" -Icon "$(wslpath -w "$DIR/public/icon.ico")" < /dev/null | tr -d '\r'
    exit "${PIPESTATUS[0]}"
    ;;
  uninstall)
    [ -x "$POWERSHELL" ] || exit 0
    "$POWERSHELL" -NoProfile -ExecutionPolicy Bypass -File "$(wslpath -w "$DIR/windows/shortcuts.ps1")" -Action uninstall < /dev/null
    exit 0
    ;;
  '') ;;
  *) echo "Usage: app.sh [stop|install|uninstall]" >&2; exit 1 ;;
esac

mkdir -p "$CACHE"
# One launch at a time. A launch that arrives while another is still starting the app or
# opening the window leaves it to that one, so clicking the shortcut again during a slow
# start (WSL can take ten seconds to boot) does not start a second server and build watcher.
# The lock is released with `flock -u`, not by exiting: the programs started below inherit it.
exec 9> "$CACHE/app.lock"
flock -n 9 || exit 0

if up; then # already running: just open another window
  open_window
  flock -u 9
  exit 0
fi

cd "$DIR" || exit 1
LOG="$CACHE/server.log"
# First run, or after a fresh clone: fetch the packages and build the page once.
[ -d node_modules ] || npm install --no-audit --no-fund >> "$LOG" 2>&1 || { echo "npm install failed, see $LOG" >&2; exit 1; }
[ -f dist/index.html ] || npm run build >> "$LOG" 2>&1 || { echo "The build failed, see $LOG" >&2; exit 1; }

node --watch server.js >> "$LOG" 2>&1 &
server=$!
node node_modules/vite/bin/vite.js build --watch >> "$CACHE/build.log" 2>&1 &
builder=$!
echo $$ > "$PIDFILE"
trap 'kill "$server" "$builder" 2>/dev/null; rm -f "$PIDFILE"' EXIT
trap 'exit 143' TERM INT HUP

for _ in $(seq 40); do up && break; sleep 0.25; done
up || { echo "The server did not start, see $LOG" >&2; exit 1; }
open_window
flock -u 9
wait "$server"
