#!/usr/bin/env node
// Windows notifications for Claude Code sessions.
//
// Claude Code runs this as a hook: when Claude finishes a reply (the Stop event) and when it
// needs you (the Notification event, for example a permission prompt). It reads the event
// from stdin and shows a Windows notification with the session's name and the start of
// Claude's reply. It does not go through the app's server, so it works when the app window
// is hidden, minimised or closed, and for sessions in any terminal.
//
//   node notify.js install     add the hooks, and set up the Windows side
//   node notify.js uninstall   remove them again
//   node notify.js test        show a sample notification
//   (no argument)              hook mode: read one event from stdin
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn, execFileSync } = require('child_process');

const APP = 'ryder-control-center';
const HOME = os.homedir();
const CLAUDE_DIR = process.env.CLAUDE_CONFIG_DIR || path.join(HOME, '.claude');
const SETTINGS = path.join(CLAUDE_DIR, 'settings.json');
const CACHE = path.join(HOME, '.cache', APP);
const POWERSHELL = '/mnt/c/Windows/System32/WindowsPowerShell/v1.0/powershell.exe';
const WIN_DIR = 'RyderControlCenter'; // under %LOCALAPPDATA%
const HOOK = { type: 'command', command: `node "${__filename}"`, async: true, timeout: 30 };
const EVENTS = ['Stop', 'Notification'];

// ---------- the notification ----------

function show(note) {
  if (!fs.existsSync(POWERSHELL)) return;
  const data = Buffer.from(JSON.stringify(note), 'utf8').toString('base64'); // base64: letters, digits, + / =
  const script = `& (Join-Path $env:LOCALAPPDATA '${WIN_DIR}\\toast.ps1') '${data}'`;
  spawn(POWERSHELL, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', script],
    { cwd: '/mnt/c', detached: true, stdio: 'ignore' }).on('error', () => {}).unref();
}

const oneLine = (s, max) => {
  const t = String(s || '').replace(/```[\s\S]*?```/g, ' ').replace(/[*_`#>|]+/g, '').replace(/\s+/g, ' ').trim();
  return t.length > max ? t.slice(0, max - 1).trimEnd() + '…' : t;
};

// The end of a transcript: the session's title and Claude's last text.
function fromTranscript(file) {
  const out = { title: null, last: null };
  try {
    const fd = fs.openSync(file, 'r');
    const size = fs.fstatSync(fd).size, start = Math.max(0, size - 400 * 1024);
    const buf = Buffer.alloc(size - start);
    fs.readSync(fd, buf, 0, buf.length, start);
    fs.closeSync(fd);
    for (const line of buf.toString('utf8').split('\n')) {
      if (!line.startsWith('{')) continue;
      let o;
      try { o = JSON.parse(line); } catch { continue; }
      if (o.type === 'ai-title' || o.type === 'custom-title') out.title = o.aiTitle || o.customTitle || o.title || out.title;
      else if (o.type === 'assistant' && !o.isSidechain && o.message && Array.isArray(o.message.content)) {
        const text = o.message.content.filter((b) => b.type === 'text').map((b) => b.text).join(' ').trim();
        if (text) out.last = text;
      }
    }
  } catch { /* no transcript: the notification still shows */ }
  return out;
}

function handle(event) {
  // Scripts that run Claude without a person (claude -p, the SDK) do not need notifications.
  if (/^sdk/.test(process.env.CLAUDE_CODE_ENTRYPOINT || '')) return;
  const kind = event.hook_event_name;
  if (!EVENTS.includes(kind)) return;
  // "Claude is waiting for your input" arrives a minute after a reply that was already announced.
  if (kind === 'Notification' && (event.notification_type === 'idle_prompt' || /waiting for your input/i.test(event.message || ''))) return;

  const id = String(event.session_id || '');
  let snap = null;
  if (/^[\w-]+$/.test(id)) {
    try { snap = JSON.parse(fs.readFileSync(path.join(CACHE, 'status', id + '.json'), 'utf8')); } catch { /* no status line data */ }
  }
  const t = event.transcript_path ? fromTranscript(event.transcript_path) : { title: null, last: null };
  const cwd = event.cwd || (snap && snap.cwd) || '';
  const session = (snap && snap.session_name) || t.title || '';
  const body = kind === 'Stop'
    ? oneLine(event.last_assistant_message || t.last || 'Claude finished.', 200)
    : oneLine(event.message || 'Claude needs you.', 200);
  show({
    title: (kind === 'Stop' ? '' : 'Needs you: ') + (session || path.basename(cwd) || 'Claude'),
    body,
    folder: path.basename(cwd),
    tag: id.slice(0, 16),
    session, // used to stay quiet when this session is already in front of you
  });
}

// ---------- install ----------

function ps(script) {
  return execFileSync(POWERSHELL, ['-NoProfile', '-EncodedCommand', Buffer.from("$ProgressPreference='SilentlyContinue'; $ErrorActionPreference='Stop'; " + script, 'utf16le').toString('base64')],
    { cwd: '/mnt/c', encoding: 'utf8' }).replace(/\r/g, '').trim();
}
const winPath = (p) => execFileSync('wslpath', ['-w', p], { encoding: 'utf8' }).trim();
const psq = (s) => "'" + String(s).replace(/'/g, "''") + "'";

function readSettings() {
  const text = fs.existsSync(SETTINGS) ? fs.readFileSync(SETTINGS, 'utf8') : '';
  return { text, settings: text ? JSON.parse(text) : {} };
}
function writeSettings(text, settings) {
  const indent = (text.match(/^\{\r?\n([ \t]+)/) || [])[1] || 2; // keep the file's own indentation
  if (text) fs.writeFileSync(SETTINGS + '.' + APP + '.bak', text);
  fs.writeFileSync(SETTINGS, JSON.stringify(settings, null, indent) + '\n');
}
const isOurs = (h) => h && typeof h.command === 'string' && h.command.includes(__filename);

function install() {
  if (!fs.existsSync(POWERSHELL)) { console.error('Windows notifications need Windows with WSL.'); process.exit(1); }
  // The Windows side: the two scripts, the name and icon notifications appear under, and the
  // ryder-cc: link that a clicked notification opens.
  const src = (name) => psq(winPath(path.join(__dirname, name)));
  console.log(ps(`
    $dir = Join-Path $env:LOCALAPPDATA '${WIN_DIR}'
    New-Item -ItemType Directory -Force -Path $dir | Out-Null
    Copy-Item -LiteralPath ${src('windows/toast.ps1')} -Destination (Join-Path $dir 'toast.ps1') -Force
    Copy-Item -LiteralPath ${src('windows/focus.ps1')} -Destination (Join-Path $dir 'focus.ps1') -Force
    Copy-Item -LiteralPath ${src('public/icon.png')} -Destination (Join-Path $dir 'icon.png') -Force
    $app = 'HKCU:\\Software\\Classes\\AppUserModelId\\RyderControlCenter'
    New-Item -Path $app -Force | Out-Null
    Set-ItemProperty -Path $app -Name DisplayName -Value 'Ryder Control Center'
    Set-ItemProperty -Path $app -Name IconUri -Value (Join-Path $dir 'icon.png')
    $link = 'HKCU:\\Software\\Classes\\ryder-cc'
    New-Item -Path "$link\\shell\\open\\command" -Force | Out-Null
    Set-ItemProperty -Path $link -Name '(default)' -Value 'URL:Ryder Control Center'
    Set-ItemProperty -Path $link -Name 'URL Protocol' -Value ''
    $run = '"' + (Join-Path $env:SystemRoot 'System32\\conhost.exe') + '" --headless powershell.exe -NoProfile -ExecutionPolicy Bypass -File "' + (Join-Path $dir 'focus.ps1') + '"'
    Set-ItemProperty -Path "$link\\shell\\open\\command" -Name '(default)' -Value $run
    'Windows side ready in ' + $dir
  `));

  if (process.argv.includes('--windows-only')) return; // set up Windows without touching the settings file

  const { text, settings } = readSettings();
  settings.hooks = settings.hooks || {};
  let added = 0;
  for (const ev of EVENTS) {
    const groups = (settings.hooks[ev] = settings.hooks[ev] || []);
    if (groups.some((g) => (g.hooks || []).some(isOurs))) continue;
    groups.push({ hooks: [HOOK] });
    added++;
  }
  if (added) writeSettings(text, settings);
  console.log(added ? `Added ${added} hooks to ${SETTINGS}` : 'The hooks were already in ' + SETTINGS);
}

function uninstall() {
  const { text, settings } = readSettings();
  let removed = 0;
  for (const ev of EVENTS) {
    const groups = settings.hooks && settings.hooks[ev];
    if (!groups) continue;
    for (const g of groups) {
      const keep = (g.hooks || []).filter((h) => !isOurs(h));
      removed += (g.hooks || []).length - keep.length;
      g.hooks = keep;
    }
    settings.hooks[ev] = groups.filter((g) => (g.hooks || []).length);
    if (!settings.hooks[ev].length) delete settings.hooks[ev];
  }
  if (settings.hooks && !Object.keys(settings.hooks).length) delete settings.hooks;
  if (removed) writeSettings(text, settings);
  console.log(removed ? `Removed ${removed} hooks from ${SETTINGS}` : 'No hooks of ours were in ' + SETTINGS);
  if (fs.existsSync(POWERSHELL)) {
    ps(`
      $ErrorActionPreference = 'SilentlyContinue'
      $dir = Join-Path $env:LOCALAPPDATA '${WIN_DIR}'
      Remove-Item -LiteralPath (Join-Path $dir 'toast.ps1'), (Join-Path $dir 'focus.ps1'), (Join-Path $dir 'icon.png')
      Remove-Item -Path 'HKCU:\\Software\\Classes\\AppUserModelId\\RyderControlCenter' -Recurse
      Remove-Item -Path 'HKCU:\\Software\\Classes\\ryder-cc' -Recurse
    `);
    console.log('Removed the Windows side.');
  }
}

// ---------- main ----------

const command = process.argv[2];
if (command === 'install') install();
else if (command === 'uninstall') uninstall();
else if (command === 'test') {
  show({ title: 'Ryder Control Center', body: 'This is what a notification looks like when Claude finishes a reply.', folder: 'test', tag: 'test', session: '' });
  console.log('Sent a test notification.');
} else {
  let raw = '';
  process.stdin.on('data', (c) => (raw += c)).on('end', () => {
    let event;
    try { event = JSON.parse(raw); } catch { return; }
    try { // keep the shape of the last event (not its text), to help when the format changes
      fs.mkdirSync(CACHE, { recursive: true });
      const shape = Object.fromEntries(Object.entries(event).map(([k, v]) => [k, typeof v === 'string' && v.length > 60 ? `string(${v.length})` : v]));
      fs.writeFileSync(path.join(CACHE, 'notify-last-event.json'), JSON.stringify({ at: new Date().toISOString(), entrypoint: process.env.CLAUDE_CODE_ENTRYPOINT, event: shape }, null, 2));
    } catch { /* debugging aid only */ }
    handle(event);
  });
}
