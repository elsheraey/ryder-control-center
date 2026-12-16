# Ryder Control Center

A local control center for Claude Code sessions: session list with groups, plan and context
usage, conversation and file views, and launching sessions. The owner changes it by
prompting, often while it is running, so the priority is that it stays small and easy to
change.

## Lessons

`LESSONS.md` is the owner's log of product lessons learned while building and using this
app. Building it is also how they practise product thinking, so that file matters as much
as the code. When the owner states a lesson, add it there in the file's format, in their
voice. Do not add lessons of your own, but do point out when a change looks like it
carries one.

## Layout

- `server.js`: the Node server, built-in modules only. Per-model weekly limits (the Fable
  limit) are not in the status line data, so it asks Claude Code's `get_usage` control
  request every three minutes, running Claude briefly in
  `~/.cache/ryder-control-center/usage-probe`, a folder the page never lists as a session. Session list, usage, groups, file
  API, text search (`git grep` per repository, see "search"), built-in terminals, Windows Terminal launcher, status line install. Serves the built
  page from `dist/`.
- `src/`: the page, in React and TypeScript.
  - `App.tsx`: state, polling, selection, and the actions (open, stop, save groups).
  - `components/`: `Usage` (plan usage and the panel at the bottom of the left bar), `ActivityBar` (the icon strip at the far left),
    `SessionList` (the Agents panel: rows and groups), `SidePanels` (the Explorer and Search panels),
    `SessionTabs` (the open tabs), `SessionHead` (title, cards, pane tabs), `Panes` (terminal, conversation, background output),
    `FilesPane`, `LaunchDialog`, `NameDialog`, `Menu`, `Bears`.
  - `sessions.ts`, `groups.ts`, `tabs.ts`, `files.ts`, `format.ts`: pure helpers. `types.ts`: what the server returns.
  - `terminal.ts`: the xterm.js terminals, kept outside React on purpose.
  - `styles.css`: all the styling, plain CSS with variables at the top. The palette is
    inspired by Paw Patrol (blue and yellow on navy, with red kept for danger only). Colors only: no logos, characters
    or artwork from the show.
- `index.html`: the page shell. Holds the reload watcher, a plain script outside the bundle.
- `statusline.js`: Claude Code status line command. Saves each session's usage data to
  `~/.cache/ryder-control-center/status/` and prints a one-line summary in the terminal.
- `ptybridge.py`: runs one program in a pseudo-terminal for a built-in terminal.
- `wsl.js`: health of the Windows drive (`/mnt/c`). Claude Code looks for a managed policy
  there at every start and refuses to start if the drive gives an I/O error, which happens
  when WSL's 9p connection to it dies (microsoft/WSL#41702). The server makes the same
  look-up, refuses to launch sessions while it fails, and the page shows a bar with the repair.
- `repair-drive.sh`: reconnects a dead drive without restarting WSL. Needs root. It checks the
  new connection before it removes the old one, so a failed repair never makes a policy look absent.
- `test/`: `npm test`, Node's own test runner.
- `notify.js`: Windows notifications. Claude Code runs it as a hook when Claude finishes a
  reply (Stop) or needs you (Notification); it shows a Windows notification through
  `windows/toast.ps1`. It does not use the server, so it works with the app closed.
  `node notify.js install` adds the hooks to `~/.claude/settings.json` and sets up the
  Windows side (copies of the scripts in `%LOCALAPPDATA%\RyderControlCenter`, the name and
  icon notifications show under, and the `ryder-cc:` link that a clicked notification opens,
  handled by `windows/focus.ps1`). After changing either PowerShell script, run the install
  again. It stays quiet when the window in front already shows that session, which it
  tells from the window title, so keep the session title in `document.title`.
- `app.sh`: desktop app launcher. Starts the server and the build watcher, then opens the
  page in a Chrome or Edge app window. `app.sh install` adds Start Menu and Desktop
  shortcuts, `app.sh stop` stops everything. The shortcuts are made by
  `windows/shortcuts.ps1`, which also gives them the app id Chrome uses for the app window
  (`Chrome.localhost_/`), so that pinning the window to the taskbar pins this app with its
  own icon and not Chrome.
- `public/icon.svg`: the app icon. `icon.png` and `icon.ico` are rendered from it; after
  changing the SVG, re-render both (headless Chrome screenshot at 256x256 with
  `--default-background-color=00000000`, then wrap the PNG in an ICO header) and run
  `./app.sh install` again.
- `bench.sh`: terminal throughput test, run inside the terminal being measured.
- `import-vscode-groups.py`: one-time, one-way copy of session groups from the Claude Code
  VS Code extension (read from VS Code's `state.vscdb`). Safe to run again; it skips groups
  it already copied.

Data outside this folder: groups and window state in `~/.config/ryder-control-center/`
(`groups.json`, `ui.json`), usage
snapshots and logs in `~/.cache/ryder-control-center/`.

## How changes reach the open app

- `app.sh` runs `vite build --watch`, so saving anything in `src/` rebuilds `dist/` in about
  a second, and open windows reload themselves a moment later.
- A change that does not compile leaves the last good build in place. The error is in
  `~/.cache/ryder-control-center/build.log`.
- If the app throws while running, `main.tsx` shows the error in the window, and the next
  good build reloads it.
- Editing `server.js` restarts the server (`node --watch`). A restart closes built-in
  terminals (sessions in Windows Terminal are unaffected), so prefer a page-only change
  when either would work.

## Rules

- The server stays free of npm packages. The page uses React, xterm.js and Vite only; say
  so before adding another package.
- Sessions are meant to run in Windows Terminal, which measured about three times faster
  on large output than the built-in terminal. The built-in terminal is a convenience, so do
  not make features depend on it.
- Keep the reload watcher in `index.html` separate from the React bundle and keep it
  working, since it is what recovers the page after a broken change.
- Never use `dangerouslySetInnerHTML` for transcript or file text. Render it as text.
- Data comes from `claude agents --json --all`, the status line snapshots, and transcripts
  under `~/.claude/projects`. The transcript and `~/.claude/sessions` formats are internal
  to Claude Code and can change, so missing or odd data must not break the page.
- Session tabs across the top of the main area are the sessions kept in front of you,
  running or not. The left bar lists everything that is not open as a tab. A single click
  in the left bar previews a session (an italic tab that the next click replaces), a
  double-click keeps it as a tab, and a session that starts running gets a tab by itself.
  Closing a tab never stops a session.
- The left bar shows one of three panels, picked in the icon strip: Explorer, Search or
  Agents (the session list). Clicking the active icon hides the bar, and Ctrl+Shift+E, F and
  A open each one, also from inside a terminal. Explorer and Search look in the folder of
  the session in front unless another folder is picked.
- Files open as tabs after the session tabs, with the same preview and double-click rules.
  While a file is in front the selected session stays selected behind it, and the window
  title names the file, so notifications about that session still show.
- Nothing is kept in the browser. The open tabs and their order, the session or file in
  front, the panel the left bar shows and the "open in" choice are window state, saved by the server in
  `~/.config/ryder-control-center/ui.json` ("window state" in `server.js`, `POST /api/ui`).
  The page keeps a working copy and sends each change; do not add `localStorage` or
  `sessionStorage` for anything. `takeBrowserState` in `src/tabs.ts` only moves data out of
  the browser that earlier versions left there.
- Session groups follow the VS Code extension's model: a group has a name, a collapsed
  flag and a list of session ids, and a session is in at most one group. The page sends the
  whole list to `POST /api/groups`; `cleanGroups` in `server.js` enforces the rules.
  Sessions move between groups by drag and drop or the ⋯ menu; a group is renamed by
  double-clicking its name or from its ⋯ menu. The server re-reads `groups.json` when
  something else changes it, so the file can be edited by hand or by a script.

- Claude commands the server runs for itself use `QUIET_ENV` (no Windows folders on the PATH)
  and are left to exit by themselves. Traffic to a Windows drive, and killing programs in the
  middle of it, is what breaks the drive's connection.

## Security rules that must keep holding

- The server listens on 127.0.0.1 only.
- An unreadable managed policy is never worked around: no placeholder policy files, no
  launching anyway.
- Every `/api` call checks the token, and the Host header check stays.
- The terminal WebSocket checks Origin and token.
- File reads stay inside known session folders (`resolveInRoot`), and static files are
  served from `dist/` only.
- Free text (folder names, session names, prompts) never goes on the Windows Terminal
  command line. `externalArgs` writes it into a one-shot script instead.

## Checking a change

```bash
node --check server.js
npm test               # needs a built page; skips what the machine cannot run
npm run check          # TypeScript
npm run build          # only needed when the build watcher is not running
python3 -m py_compile ptybridge.py && rm -rf __pycache__
```

Then look at the app at http://localhost:4517. A screenshot from WSL, without opening a
window (`#<session id>/<tab>` deep links work, tabs are `term`, `chat`, `files`, `logs`):

```bash
"/mnt/c/Program Files/Google/Chrome/Application/chrome.exe" --headless=new \
  --user-data-dir='C:\Users\Public\rcc-shot' --window-size=1440,900 \
  --virtual-time-budget=6000 --screenshot='C:\Users\Public\rcc.png' http://localhost:4517/
```
