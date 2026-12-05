# Claude Dash

A local dashboard for Claude Code sessions: session list, plan and context usage,
conversation and file views, and launching sessions. The owner changes it by prompting,
often while it is running, so the priority is that it stays small and easy to change.

## Layout

- `server.js`: the Node server, built-in modules only. Session list, usage, file API,
  dashboard terminals, Windows Terminal launcher, status line install.
- `index.html`: the whole page (CSS, markup, plain JavaScript).
- `statusline.js`: Claude Code status line command. Saves each session's usage data to
  `~/.cache/claude-dash/status/` and prints a one-line summary in the terminal.
- `ptybridge.py`: runs one program in a pseudo-terminal for a dashboard terminal.
- `vendor/`: xterm.js files copied from npm. Do not edit them.
- `bench.sh`: terminal throughput test, run inside the terminal being measured.
- `app.sh`: desktop app launcher. Starts the server if needed and opens the page in a
  Chrome or Edge app window. `app.sh install` adds Start Menu and Desktop shortcuts.
- `icon.svg`: the app icon. `icon.png` and `icon.ico` are rendered from it; after changing
  the SVG, re-render both (headless Chrome screenshot at 256x256 with
  `--default-background-color=00000000`, then wrap the PNG in an ICO header) and run
  `./app.sh install` again.

## Rules

- No npm packages, no build step, no framework. If a change seems to need one, say so
  before adding it.
- Sessions are meant to run in Windows Terminal, which measured about three times faster
  on large output than the dashboard terminal. The dashboard terminal is a convenience,
  so do not make features depend on it.
- Page edits are live: `index.html` is read on every request and open pages reload
  themselves when it changes. The first `<script>` block is the reload watcher. Keep it
  separate from the main script and keep it working, since it is what recovers the page
  after a broken edit.
- Server edits restart the server when it runs as `node --watch server.js`. A restart
  closes dashboard terminals (sessions in Windows Terminal are unaffected), so prefer a
  page-only change when either would work.
- Build page elements with the `h()` helper. Never put transcript or file text into
  `innerHTML`.
- Data comes from `claude agents --json --all`, the status line snapshots, and transcripts
  under `~/.claude/projects`. The transcript and `~/.claude/sessions` formats are internal
  to Claude Code and can change, so missing or odd data must not break the page.

## Security rules that must keep holding

- The server listens on 127.0.0.1 only.
- Every `/api` call checks the token, and the Host header check stays.
- The terminal WebSocket checks Origin and token.
- File reads stay inside known session folders (`resolveInRoot`).
- Free text (folder names, session names, prompts) never goes on the Windows Terminal
  command line. `externalArgs` writes it into a one-shot script instead.

## Checking a change

```bash
node --check server.js
node -e 'const h=require("fs").readFileSync("index.html","utf8");[...h.matchAll(/<script>([\s\S]*?)<\/script>/g)].forEach(m=>new Function(m[1]))'
python3 -m py_compile ptybridge.py && rm -rf __pycache__
```

Then look at the page at http://localhost:4517. A screenshot from WSL, without opening a
window (`#<session id>/<tab>` deep links work, tabs are `term`, `chat`, `files`, `logs`):

```bash
"/mnt/c/Program Files/Google/Chrome/Application/chrome.exe" --headless=new \
  --user-data-dir='C:\Users\Public\dash-shot' --window-size=1440,900 \
  --virtual-time-budget=6000 --screenshot='C:\Users\Public\dash.png' http://localhost:4517/
```
