#!/usr/bin/env node
// Ryder Control Center: a local control center for Claude Code terminal sessions.
// The page is a React app in src/, built into dist/ by `npm run build` (or `npm run watch`).
// This server has no dependencies of its own: it serves dist/ and the API.
//   node server.js              start it (http://localhost:4517)
//   node --watch server.js      same, and restart whenever this file is edited
//   node server.js --open       start it and open the browser
//   node server.js --app        start it and open it as its own window (Chrome or Edge)
//   node server.js install      add the status line that feeds usage data
//   node server.js uninstall    remove it again
'use strict';
const http = require('http');
const fs = require('fs');
const fsp = fs.promises;
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { execFile, spawn } = require('child_process');
const { setMaxListeners } = require('events');
const wsl = require('./wsl.js');

const HOME = os.homedir();
const CLAUDE_DIR = process.env.CLAUDE_CONFIG_DIR || path.join(HOME, '.claude');
const CLAUDE_BIN = process.env.CLAUDE_BIN || 'claude';
const SETTINGS = path.join(CLAUDE_DIR, 'settings.json');
const APP = 'ryder-control-center';
const NAME = 'Ryder Control Center';
const CACHE_DIR = path.join(HOME, '.cache', APP);
const STATUS_DIR = path.join(CACHE_DIR, 'status');
const CONFIG_DIR = path.join(process.env.XDG_CONFIG_HOME || path.join(HOME, '.config'), APP);
const GROUPS_FILE = path.join(CONFIG_DIR, 'groups.json');
const UI_FILE = path.join(CONFIG_DIR, 'ui.json');
const DIST = path.join(__dirname, 'dist');
// Per-model limits are looked up by running Claude here for a moment (see modelLimits below).
// The page never lists sessions in this folder.
const PROBE_DIR = path.join(CACHE_DIR, 'usage-probe');
const STATUSLINE = path.join(__dirname, 'statusline.js');
const PORT = Number(process.env.PORT) || 4517;
const TOKEN = crypto.randomBytes(16).toString('hex');
const ENDED = new Set(['done', 'exited', 'stopped', 'completed', 'failed', 'ended', 'killed']);
const PTY_BRIDGE = path.join(__dirname, 'ptybridge.py');
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

// When the server itself was started from inside a Claude session, keep that session's
// private variables out of the terminals and sessions we start.
const ENV = { ...process.env };
if (ENV.CLAUDECODE) {
  for (const k of Object.keys(ENV)) {
    if (/^(CLAUDECODE|CLAUDE_PID|CLAUDE_EFFORT|CLAUDE_AGENT_SDK_VERSION)$|^CLAUDE_CODE_/.test(k)) delete ENV[k];
  }
}

function which(bin) {
  if (bin.includes('/')) return bin;
  for (const dir of (process.env.PATH || '').split(':')) {
    const file = path.join(dir, bin);
    try { fs.accessSync(file, fs.constants.X_OK); return file; } catch { /* keep looking */ }
  }
  return null;
}
const CLAUDE_PATH = which(CLAUDE_BIN) || CLAUDE_BIN;
// Windows Terminal, when running under WSL. Looked for until found, not just once: while the
// Windows drive is down it cannot be seen.
let wtPath = null;
const windowsTerminal = () => wtPath || (wtPath = wsl.DISTRO && wsl.lastHealth().ok ? which('wt.exe') : null);

// For Claude commands this server runs for itself, every few seconds: no Windows folders on the
// PATH. Claude searches the whole PATH each time, and every look-up on a Windows drive adds to
// the traffic that can kill its connection (see wsl.js). Sessions get the full PATH.
const QUIET_ENV = { ...ENV, PATH: (ENV.PATH || '').split(':').filter((dir) => !wsl.onWindows(dir)).join(':') };

// Before starting Claude: say what is wrong now, instead of opening a terminal that dies.
async function requireClaude() {
  const drive = await wsl.health();
  if (!drive.ok) throw fail(503, `WSL has lost its connection to ${drive.drive} (${drive.problem}), and Claude Code cannot start without it. Use Repair at the top of the window.`);
  if (wsl.DISTRO && wsl.onWindows(CLAUDE_PATH)) throw fail(500, `The Claude Code found is the Windows one (${CLAUDE_PATH}). Install it inside ${wsl.DISTRO}.`);
}

// ---------- small helpers ----------

function run(cmd, args, opts = {}) {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { timeout: 20000, maxBuffer: 8 << 20, env: ENV, ...opts }, (err, stdout, stderr) => {
      if (err) reject(new Error((stderr || err.message).trim().slice(0, 600)));
      else resolve(stdout);
    });
  });
}

async function readJson(file) {
  try { return JSON.parse(await fsp.readFile(file, 'utf8')); } catch { return null; }
}

function cached(ttl, fn) {
  let at = 0, value, pending;
  return () => {
    if (pending) return pending;
    if (Date.now() - at < ttl) return Promise.resolve(value);
    pending = fn().then(
      (v) => { value = v; at = Date.now(); pending = null; return v; },
      (e) => { pending = null; throw e; });
    return pending;
  };
}

const stripAnsi = (s) => s.replace(/\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(\x07|\x1b\\)|\x1b[0-9=>@-_]/g, '');

// `claude logs` prints a raw terminal capture. Turn it into readable plain text.
const screenText = (s) => stripAnsi(s
  .replace(/\x1b\[(\d*)C/g, (_, n) => ' '.repeat(Math.min(Number(n) || 1, 200))) // cursor right
  .replace(/\x1b\[\d*(;\d*)?[Hf]/g, '\n')) // cursor to a position
  .replace(/\r\n?/g, '\n').replace(/[ \t]+$/gm, '').replace(/\n{3,}/g, '\n\n').trim();

// ---------- transcripts ----------

const transcriptPaths = new Map(); // sessionId -> file
async function findTranscript(sessionId) {
  const hit = transcriptPaths.get(sessionId);
  if (hit) return hit;
  await recentTranscripts(); // fills the map
  return transcriptPaths.get(sessionId) || null;
}

// Every transcript on disk, newest first.
const recentTranscripts = cached(8000, async () => {
  const root = path.join(CLAUDE_DIR, 'projects');
  const out = [];
  for (const dir of await fsp.readdir(root).catch(() => [])) {
    const names = await fsp.readdir(path.join(root, dir)).catch(() => []);
    await Promise.all(names.filter((n) => n.endsWith('.jsonl')).map(async (n) => {
      const file = path.join(root, dir, n);
      const st = await fsp.stat(file).catch(() => null);
      if (!st) return;
      const id = n.slice(0, -6);
      transcriptPaths.set(id, file);
      out.push({ id, file, mtimeMs: st.mtimeMs });
    }));
  }
  return out.sort((a, b) => b.mtimeMs - a.mtimeMs);
});

async function readTail(file, bytes) {
  const fh = await fsp.open(file, 'r');
  try {
    const { size } = await fh.stat();
    const start = Math.max(0, size - bytes);
    const buf = Buffer.alloc(size - start);
    await fh.read(buf, 0, buf.length, start);
    const text = buf.toString('utf8');
    return start > 0 ? text.slice(text.indexOf('\n') + 1) : text;
  } finally {
    await fh.close();
  }
}

function toolHint(input) {
  if (!input || typeof input !== 'object') return '';
  const v = input.description || input.file_path || input.command || input.pattern || input.query || input.prompt || '';
  return String(v).replace(/\s+/g, ' ').slice(0, 140);
}

function partsOf(content) {
  if (typeof content === 'string') content = [{ type: 'text', text: content }];
  const out = [];
  for (const b of Array.isArray(content) ? content : []) {
    if (b.type === 'text') {
      const text = b.text.replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, '').trim();
      if (text) out.push({ t: 'text', text: text.slice(0, 6000) });
    } else if (b.type === 'tool_use') {
      out.push({ t: 'tool', name: b.name, hint: toolHint(b.input) });
    }
  }
  return out;
}

// Title, model, context size and the latest messages, read from the end of a transcript.
const infoCache = new Map(); // file -> { key, info }
async function transcriptInfo(file) {
  const st = await fsp.stat(file).catch(() => null);
  if (!st) return null;
  const key = st.mtimeMs + ':' + st.size;
  const hit = infoCache.get(file);
  if (hit && hit.key === key) return hit.info;

  const info = { title: null, lastPrompt: null, model: null, tokens: null, cwd: null, lastTs: st.mtimeMs, messages: [] };
  for (const line of (await readTail(file, 1 << 20)).split('\n')) {
    if (!line || line.startsWith('{"type":"api-request') || line.startsWith('{"type":"data-flow')) continue;
    let o;
    try { o = JSON.parse(line); } catch { continue; }
    if (o.type === 'ai-title' || o.type === 'custom-title') {
      info.title = o.aiTitle || o.customTitle || o.title || info.title;
    } else if (o.type === 'last-prompt') {
      info.lastPrompt = o.lastPrompt || info.lastPrompt;
    } else if ((o.type === 'user' || o.type === 'assistant') && !o.isSidechain && !o.isMeta && o.message) {
      if (o.cwd) info.cwd = o.cwd;
      const u = o.type === 'assistant' && o.message.usage;
      if (u) {
        info.tokens = (u.input_tokens || 0) + (u.cache_creation_input_tokens || 0) + (u.cache_read_input_tokens || 0);
        if (o.message.model && o.message.model !== '<synthetic>') info.model = o.message.model;
      }
      const parts = partsOf(o.message.content);
      const last = info.messages[info.messages.length - 1];
      if (!parts.length) continue;
      if (last && last.role === o.type) last.parts.push(...parts); // one block per turn
      else info.messages.push({ role: o.type, ts: o.timestamp, parts });
    }
  }
  info.messages = info.messages.slice(-60);
  infoCache.set(file, { key, info });
  if (infoCache.size > 300) infoCache.delete(infoCache.keys().next().value);
  return info;
}

// ---------- state ----------

const agentsList = cached(2000, async () => {
  try { return JSON.parse(await run(CLAUDE_PATH, ['agents', '--json', '--all'], { env: QUIET_ENV })); } catch { return []; }
});

const snapshots = cached(1500, async () => {
  const map = new Map();
  const names = await fsp.readdir(STATUS_DIR).catch(() => []);
  await Promise.all(names.filter((n) => n.endsWith('.json')).map(async (n) => {
    const j = await readJson(path.join(STATUS_DIR, n));
    if (j) map.set(n.slice(0, -5), j);
  }));
  return map;
});

function planUsage(snaps) {
  let newest = null;
  for (const s of snaps.values()) if (s.rate_limits && (!newest || s._ts > newest._ts)) newest = s;
  if (!newest) return null;
  const now = Date.now() / 1000;
  const out = { updatedAt: newest._ts };
  for (const k of ['five_hour', 'seven_day', 'spend_limit']) {
    const w = newest.rate_limits[k];
    if (w && !(w.resets_at && w.resets_at < now)) out[k] = w;
  }
  // Per-model weekly limits, in the same shape as the others (used_percentage, resets_at).
  if (modelLimits && Date.now() - modelLimits.updatedAt < 60 * 60 * 1000) {
    const models = modelLimits.list.filter((m) => !(m.resets_at && m.resets_at < now))
      .map((m) => ({ name: m.display_name, used_percentage: m.utilization, resets_at: m.resets_at }));
    if (models.length) out.models = models;
  }
  return out;
}

// Per-model weekly limits, such as the Fable limit. They are not in the status line data, so
// they come from Claude Code's own `get_usage` control request, asked every half hour in
// the background. Asking sends no prompt and uses none of the limits. The answer is kept in
// memory; state requests never wait for it.
let modelLimits = null; // { updatedAt, list: [{ display_name, utilization, resets_at }] }
let modelLimitsRunning = false;
function refreshModelLimits() {
  if (modelLimitsRunning || !wsl.lastHealth().ok) return;
  modelLimitsRunning = true;
  fs.mkdirSync(PROBE_DIR, { recursive: true });
  const child = spawn(CLAUDE_PATH, ['-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--no-session-persistence'],
    { cwd: PROBE_DIR, env: QUIET_ENV, stdio: ['pipe', 'pipe', 'ignore'] });
  let buf = '', finished = false;
  // It exits by itself after answering. Killing it is only for when it hangs: a program killed
  // while it reads a Windows drive is what can break the drive's connection (see wsl.js).
  let hardTimer = null;
  const finish = () => { if (finished) return; finished = true; modelLimitsRunning = false; clearTimeout(timer); clearTimeout(hardTimer); };
  // A probe that is slow is usually a slow Windows drive, which is when signalling it mid-read
  // is most likely to break the drive's connection. Two minutes before SIGTERM, and SIGKILL
  // only if that is ignored, so a genuinely hung child still goes away.
  const timer = setTimeout(() => {
    child.kill();
    hardTimer = setTimeout(() => { child.kill('SIGKILL'); finish(); }, 10 * 1000);
  }, 120 * 1000);
  child.on('error', finish);
  child.on('exit', finish);
  child.stdout.on('data', (chunk) => {
    buf += chunk;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i); buf = buf.slice(i + 1);
      let msg;
      try { msg = JSON.parse(line); } catch { continue; }
      if (msg.type !== 'control_response' || !msg.response || msg.response.request_id !== 'usage') continue;
      const rl = msg.response.response && msg.response.response.rate_limits;
      if (rl && Array.isArray(rl.model_scoped)) {
        modelLimits = {
          updatedAt: Date.now(),
          list: rl.model_scoped.filter((m) => m && typeof m.display_name === 'string' && typeof m.utilization === 'number')
            .map((m) => ({ display_name: m.display_name.slice(0, 30), utilization: m.utilization, resets_at: Date.parse(m.resets_at) / 1000 || null })),
        };
      }
    }
  });
  child.stdin.end(JSON.stringify({ type: 'control_request', request_id: 'usage', request: { subtype: 'get_usage' } }) + '\n');
}

let allowedRoots = new Set();

// ---------- session groups ----------
// Groups are the user's own way of organising sessions: a name, a collapsed flag and a list of
// session ids. A session is in at most one group. Stored as one small JSON file.

function cleanGroups(input) {
  const taken = new Set(), ids = new Set(), out = [];
  for (const g of Array.isArray(input) ? input.slice(0, 100) : []) {
    if (!g || typeof g !== 'object') continue;
    let id = /^[\w-]{1,64}$/.test(g.id || '') ? g.id : crypto.randomUUID();
    if (ids.has(id)) id = crypto.randomUUID();
    ids.add(id);
    const sessionIds = [];
    for (const sid of Array.isArray(g.sessionIds) ? g.sessionIds.slice(0, 1000) : []) {
      if (typeof sid === 'string' && UUID.test(sid) && !taken.has(sid)) { taken.add(sid); sessionIds.push(sid); }
    }
    const name = String(g.name || '').replace(/\s+/g, ' ').trim().slice(0, 60) || 'New group';
    out.push({ id, name, collapsed: !!g.collapsed, sessionIds });
  }
  return out;
}

let groups = [], groupsMtime = 0;
// Read the file again whenever something else changed it (an import, or an edit by hand).
function loadGroups() {
  try {
    const { mtimeMs } = fs.statSync(GROUPS_FILE);
    if (mtimeMs === groupsMtime) return;
    groups = cleanGroups(JSON.parse(fs.readFileSync(GROUPS_FILE, 'utf8')).groups);
    groupsMtime = mtimeMs;
  } catch { /* none saved yet, or caught mid-write: keep what we have */ }
}
loadGroups();

async function saveGroups(input) {
  groups = cleanGroups(input);
  await fsp.mkdir(path.dirname(GROUPS_FILE), { recursive: true });
  const tmp = GROUPS_FILE + '.' + process.pid + '.tmp';
  await fsp.writeFile(tmp, JSON.stringify({ groups }, null, 2) + '\n');
  await fsp.rename(tmp, GROUPS_FILE);
  groupsMtime = fs.statSync(GROUPS_FILE).mtimeMs;
  return groups;
}

const buildState = cached(1500, async () => {
  const [agents, snaps, transcripts, settings] = await Promise.all([
    agentsList(), snapshots(), recentTranscripts(), readJson(SETTINGS)]);

  const describe = async (base) => {
    const snap = snaps.get(base.sessionId);
    const file = transcriptPaths.get(base.sessionId);
    const info = file ? await transcriptInfo(file) : null;
    const cw = snap && snap.context_window;
    const s = {
      ...base,
      title: (snap && snap.session_name) || (info && info.title) || base.name || (info && info.lastPrompt) || 'Untitled session',
      cwd: base.cwd || (snap && snap.cwd) || (info && info.cwd) || null,
      model: (snap && snap.model && snap.model.display_name) || (info && info.model) || null,
      updatedAt: Math.max(base.updatedAt || 0, (info && info.lastTs) || 0) || null,
      hasTranscript: !!file,
      ctx: cw && cw.used_percentage != null
        ? { pct: cw.used_percentage, size: cw.context_window_size, exact: true }
        : info && info.tokens != null ? { tokens: info.tokens, exact: false } : null,
    };
    if (snap) {
      s.cost = snap.cost || null;
      s.pr = snap.pr || null;
      s.branch = (snap.worktree && snap.worktree.branch) || (snap.workspace && snap.workspace.git_worktree) || null;
      s.effort = (snap.effort && snap.effort.level) || null;
    }
    return s;
  };

  const sessions = await Promise.all(agents.map(async (a) => {
    const proc = a.pid ? await readJson(path.join(CLAUDE_DIR, 'sessions', a.pid + '.json')) : null;
    const same = proc && proc.sessionId === a.sessionId;
    return describe({
      ...a,
      live: !ENDED.has(a.status),
      entrypoint: same ? proc.entrypoint : null,
      updatedAt: same ? proc.updatedAt : null,
    });
  }));

  const known = new Set(agents.map((a) => a.sessionId));
  const recent = (await Promise.all(transcripts.filter((t) => !known.has(t.id)).slice(0, 30)
    .map((t) => describe({ sessionId: t.id, kind: 'past', status: 'ended', live: false, updatedAt: t.mtimeMs }))))
    .filter((s) => s.cwd);

  // Sessions in a group or open as a tab stay listed even after they drop out of the most recent ones.
  const listed = new Set([...sessions, ...recent].map((s) => s.sessionId));
  const kept = [...new Set([...groups.flatMap((g) => g.sessionIds), ...(ui.tabs || [])])];
  const grouped = kept.filter((id) => !listed.has(id) && transcriptPaths.has(id));
  recent.push(...(await Promise.all(grouped.map((id) =>
    describe({ sessionId: id, kind: 'past', status: 'ended', live: false, updatedAt: null })))).filter((s) => s.cwd));

  allowedRoots = new Set([...sessions, ...recent].map((s) => s.cwd).filter(Boolean));
  const cmd = (settings && settings.statusLine && settings.statusLine.command) || '';
  return {
    now: Date.now(),
    home: HOME,
    usage: planUsage(snaps),
    statusLine: cmd.includes(STATUSLINE) ? 'ours' : cmd ? 'other' : 'none',
    sessions,
    recent,
  };
});

// ---------- window state ----------
// What the window needs to come back as it was: the open tabs and their order, the session
// or file in front, what the left bar shows, where new sessions open. It is kept here, in one small file, and not in the
// browser, so it does not depend on which browser or profile shows the app.

const TAB_ID = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|term:[0-9a-f]{1,32})$/;
const idList = (v, max) => [...new Set((Array.isArray(v) ? v : []).filter((id) => typeof id === 'string' && TAB_ID.test(id)))].slice(0, max);

// Only a reference: whether the file may be read is decided by resolveInRoot when it is opened.
const cleanFile = (f) => (f && typeof f.root === 'string' && typeof f.path === 'string' && f.path && path.isAbsolute(f.root)
  && f.root.length + f.path.length < 4096 ? { root: f.root, path: f.path } : null);

function cleanUi(input) {
  const v = input && typeof input === 'object' ? input : {};
  return {
    tabs: Array.isArray(v.tabs) ? idList(v.tabs, 200) : null, // null until the window has set them up once
    closedWhileRunning: idList(v.closedWhileRunning, 200),
    selected: typeof v.selected === 'string' && TAB_ID.test(v.selected) ? v.selected : null,
    openIn: v.openIn === 'wt' || v.openIn === 'here' ? v.openIn : null,
    files: (Array.isArray(v.files) ? v.files : []).map(cleanFile).filter(Boolean).slice(0, 50), // open file tabs
    file: cleanFile(v.file), // the file in front, when one is
    side: ['explorer', 'search', 'agents', 'none'].includes(v.side) ? v.side : null, // what the left bar shows
  };
}

let ui = cleanUi(null);
try { ui = cleanUi(JSON.parse(fs.readFileSync(UI_FILE, 'utf8'))); } catch { /* none saved yet */ }

// Merge the fields that were sent into the saved state. Writes go one at a time: two changes
// sent together (closing the file in front sends two) would otherwise share a temporary file.
let uiWriting = Promise.resolve();
async function saveUi(patch) {
  const next = { ...ui };
  for (const k of ['tabs', 'closedWhileRunning', 'selected', 'openIn', 'files', 'file', 'side']) if (patch && k in patch) next[k] = patch[k];
  ui = cleanUi(next);
  const write = async () => {
    await fsp.mkdir(CONFIG_DIR, { recursive: true });
    const tmp = UI_FILE + '.' + process.pid + '.tmp';
    await fsp.writeFile(tmp, JSON.stringify(ui, null, 2) + '\n');
    await fsp.rename(tmp, UI_FILE);
  };
  uiWriting = uiWriting.then(write, write); // a failed write does not hold up the next one
  await uiWriting;
  return ui;
}

// ---------- files ----------

async function resolveInRoot(root, rel) {
  if (!allowedRoots.has(root) && ![...terms.values()].some((t) => t.cwd === root)) {
    throw Object.assign(new Error('Unknown project folder'), { code: 403 });
  }
  const rootReal = await fsp.realpath(root);
  const real = await fsp.realpath(path.join(rootReal, rel || '.'));
  if (real !== rootReal && !real.startsWith(rootReal + path.sep)) {
    throw Object.assign(new Error('Path is outside the project folder'), { code: 403 });
  }
  return real;
}

async function listDir(root, rel) {
  const dir = await resolveInRoot(root, rel);
  const entries = [];
  for (const d of (await fsp.readdir(dir, { withFileTypes: true })).slice(0, 3000)) {
    if (d.name === '.git') continue;
    let isDir = d.isDirectory();
    if (d.isSymbolicLink()) isDir = await fsp.stat(path.join(dir, d.name)).then((s) => s.isDirectory(), () => false);
    entries.push({ name: d.name, dir: isDir });
  }
  entries.sort((a, b) => (b.dir - a.dir) || a.name.localeCompare(b.name));
  return { entries };
}

async function readFileView(root, rel) {
  const file = await resolveInRoot(root, rel);
  const st = await fsp.stat(file);
  if (!st.isFile()) throw Object.assign(new Error('Not a file'), { code: 400 });
  const LIMIT = 400 * 1024;
  const fh = await fsp.open(file, 'r');
  try {
    const buf = Buffer.alloc(Math.min(st.size, LIMIT));
    await fh.read(buf, 0, buf.length, 0);
    if (buf.subarray(0, 8192).includes(0)) return { size: st.size, binary: true };
    return { size: st.size, text: buf.toString('utf8'), truncated: st.size > LIMIT };
  } finally {
    await fh.close();
  }
}

// ---------- search ----------
// Text search in a project folder. Inside a git repository `git grep` does it: fast, and it
// leaves out what .gitignore leaves out. A folder that only holds repositories is searched one
// repository at a time, and anything else in it with plain grep. There, hidden folders (old
// worktrees, mostly, which would repeat every result) and big data files are left out.

const MAX_HITS = 2000;
const GREP_SKIP = ['node_modules', 'dist', 'build', 'target', 'venv', '__pycache__', 'site-packages'];

// Run one grep and hand over its lines as they come. Resolves with what it complained about, if anything.
function grepLines(cmd, args, cwd, signal, onLine) {
  return new Promise((resolve) => {
    let rest = '', err = '';
    const child = spawn(cmd, args, { cwd, env: ENV, signal, stdio: ['ignore', 'pipe', 'pipe'] });
    child.stdout.setEncoding('utf8').on('data', (d) => {
      const lines = (rest + d).split('\n');
      rest = lines.pop();
      lines.forEach(onLine);
    });
    child.stderr.on('data', (d) => { if (err.length < 600) err += d; });
    child.on('error', (e) => resolve(e.name === 'AbortError' ? '' : e.message));
    // 1 only means no match. find also ends with 1 when the grep it runs refuses the expression.
    child.on('close', (code) => resolve(code > 1 ? err.trim() : (/^grep: .*/m.exec(err) || [''])[0]));
  });
}

async function search(root, { text, matchCase, word, regex }, res) {
  const top = await resolveInRoot(root, '');
  text = String(text || '').replace(/[\r\n]+/g, ' ').slice(0, 300);
  if (!text.trim()) return { files: [], total: 0, stopped: null };

  const stop = new AbortController();
  setMaxListeners(0, stop.signal); // one listener per repository searched
  let stopped = null; // why the results are not complete
  const halt = (why) => { if (!stopped) stopped = why; stop.abort(); };
  const timer = setTimeout(() => halt('time'), 15000);
  res.on('close', () => stop.abort()); // the page moved on to another search

  const files = new Map();
  let total = 0;
  const add = (prefix) => (line) => {
    const m = /^([^\0]+)\0(\d+)[\0:](.*)$/.exec(line);
    if (!m || stop.signal.aborted) return;
    const file = prefix + m[1].replace(/^\.\//, '');
    // Keep a window around the match, since a line of a minified file can be megabytes long.
    const at = regex ? 0 : Math.max(0, m[3].toLowerCase().indexOf(text.toLowerCase()) - 60);
    const shown = (at ? '…' : '') + m[3].slice(at, at + 300).trim();
    if (!files.has(file)) files.set(file, []);
    files.get(file).push([Number(m[2]), shown]);
    if (++total >= MAX_HITS) halt('count');
  };
  const flags = ['-n', '-I', regex ? '-E' : '-F', ...(matchCase ? [] : ['-i']), ...(word ? ['-w'] : []), '-e', text];
  const gitGrep = (dir, prefix) => grepLines('git', ['grep', '--untracked', '--no-color', '-z', ...flags], dir, stop.signal, add(prefix));

  try {
    let jobs;
    if (await run('git', ['rev-parse', '--is-inside-work-tree'], { cwd: top }).then((o) => o.trim() === 'true', () => false)) {
      jobs = [gitGrep(top, '')];
    } else {
      const repos = [], plain = [];
      for (const d of await fsp.readdir(top, { withFileTypes: true })) {
        if (d.isDirectory() && (d.name.startsWith('.') || GREP_SKIP.includes(d.name))) continue;
        if (d.isDirectory() && fs.existsSync(path.join(top, d.name, '.git'))) repos.push(d.name);
        else if (d.isDirectory() || d.isFile()) plain.push('./' + d.name);
      }
      jobs = repos.map((name) => gitGrep(path.join(top, name), name + '/'));
      if (plain.length) {
        const skip = ['.*', ...GREP_SKIP].flatMap((d, i) => [...(i ? ['-o'] : []), '-name', d]);
        jobs.push(grepLines('find', [...plain, '-type', 'd', '(', ...skip, ')', '-prune', '-o', '-type', 'f', '-size', '-2048k',
          '-exec', 'grep', '-H', '-s', '-Z', '--color=never', ...flags, '--', '{}', '+'], top, stop.signal, add('')));
      }
    }
    const problem = (await Promise.all(jobs)).find(Boolean);
    if (problem && !total) throw Object.assign(new Error(problem.replace(/^(fatal: -e option, '.*': |grep: )/, '').slice(0, 300)), { code: 400 });
  } finally {
    clearTimeout(timer);
  }
  return {
    files: [...files].map(([name, hits]) => ({ path: name, hits })).sort((a, b) => a.path.localeCompare(b.path)),
    total, stopped,
  };
}

// ---------- terminals ----------

const terms = new Map(); // id -> terminal
const termList = () => [...terms.values()].map(({ id, cwd, title, kind, sessionId, startedAt, exited }) =>
  ({ id, cwd, title, kind, sessionId, startedAt, exited }));

// What to run for a "new / resume / attach / shell" request. Shared by the built-in
// terminal and the Windows Terminal launcher.
async function launchSpec(body) {
  if (body.kind === 'self') { // a session that works on this app's own code
    const prompt = String(body.prompt || '').trim().slice(0, 8000);
    if (!prompt) throw fail(400, 'Describe the change first');
    const sessionId = crypto.randomUUID();
    return { cwd: __dirname, kind: 'self', sessionId, title: 'Control Center change',
      argv: [CLAUDE_PATH, '--session-id', sessionId, '-n', 'Control Center change', '--', prompt] };
  }
  if (body.kind === 'repair') { // reconnect the Windows drive; asks for the password in the terminal
    const drive = await wsl.health();
    if (drive.ok) throw fail(400, 'The Windows drive is working');
    return { cwd: HOME, kind: 'repair', sessionId: null, title: 'Repair ' + drive.drive, argv: ['/bin/bash', wsl.REPAIR, drive.drive] };
  }
  const cwd = String(body.cwd || '').trim().replace(/^~(?=\/|$)/, HOME);
  const st = path.isAbsolute(cwd) ? await fsp.stat(cwd).catch(() => null) : null;
  if (!st || !st.isDirectory()) throw fail(400, 'That folder does not exist');
  const name = String(body.name || '').trim().slice(0, 80);
  switch (body.kind) {
    case 'claude': {
      const sessionId = crypto.randomUUID();
      return { cwd, kind: 'claude', sessionId, title: name || 'New session',
        argv: [CLAUDE_PATH, '--session-id', sessionId, ...(name ? ['-n', name] : [])] };
    }
    case 'resume':
      if (!UUID.test(body.sessionId || '')) throw fail(400, 'Bad session id');
      return { cwd, kind: 'resume', sessionId: body.sessionId, title: name || 'Resumed session',
        argv: [CLAUDE_PATH, '--resume', body.sessionId] };
    case 'attach':
      if (!UUID.test(body.sessionId || '') || !/^[\w-]{1,64}$/.test(body.bgId || '')) throw fail(400, 'Bad session id');
      return { cwd, kind: 'attach', sessionId: body.sessionId, title: name || 'Background session',
        argv: [CLAUDE_PATH, 'attach', body.bgId] };
    case 'shell':
      return { cwd, kind: 'shell', sessionId: null, title: 'Shell · ' + path.basename(cwd),
        argv: [process.env.SHELL || '/bin/bash'] };
  }
  throw fail(400, 'Unknown terminal kind');
}

// Windows Terminal and wsl.exe each re-parse their command line, so free text (folder names,
// session names, prompts) never goes on it. It goes into a one-shot script, and the command
// line carries only that script's path.
const LAUNCH_DIR = path.join(CACHE_DIR, 'launch');
const shq = (s) => "'" + String(s).replace(/'/g, "'\\''") + "'";
async function externalArgs(spec) {
  await fsp.mkdir(LAUNCH_DIR, { recursive: true });
  const script = path.join(LAUNCH_DIR, crypto.randomBytes(8).toString('hex') + '.sh');
  const body = `#!/bin/bash\nrm -f -- "$0"\ncd -- ${shq(spec.cwd)} || exit 1\nexec ${spec.argv.map(shq).join(' ')}\n`;
  await fsp.writeFile(script, body, { mode: 0o700 });
  const title = spec.title.replace(/[^\w .-]/g, ' ').trim() || 'Claude';
  return ['-w', '0', 'nt', '--title', title, 'wsl.exe', '-d', wsl.DISTRO, '-u', os.userInfo().username, '--', '/bin/bash', script];
}

function createTerm(spec) {
  const id = crypto.randomBytes(6).toString('hex');
  const proc = spawn('python3', [PTY_BRIDGE, '120', '32', ...spec.argv], {
    cwd: spec.cwd,
    env: { ...ENV, TERM: 'xterm-256color', COLORTERM: 'truecolor' },
    stdio: ['pipe', 'pipe', 'ignore', 'pipe'],
  });
  const t = { id, proc, cwd: spec.cwd, title: spec.title, kind: spec.kind, sessionId: spec.sessionId,
    startedAt: Date.now(), exited: false, chunks: [], size: 0, clients: new Set() };
  const emit = (data) => {
    t.chunks.push(data);
    t.size += data.length;
    while (t.size > 512 * 1024 && t.chunks.length > 1) t.size -= t.chunks.shift().length; // replay buffer for reloads
    for (const c of t.clients) { c.write(wsFrame(data)); c.behind += data.length; }
    flow(t);
  };
  const finish = () => {
    if (t.exited) return;
    t.exited = true;
    emit(Buffer.from('\r\n\x1b[2m[process exited]\x1b[0m\r\n'));
    setTimeout(() => closeTerm(id), 10 * 60 * 1000).unref(); // keep the last screen readable for a while
  };
  proc.stdout.on('data', emit);
  proc.on('exit', finish);
  proc.on('error', finish);
  proc.stdin.on('error', () => {});
  proc.stdio[3].on('error', () => {});
  terms.set(id, t);
  return t;
}

// Flow control. Browsers acknowledge the bytes they have drawn; when the slowest one falls
// too far behind we stop reading from the program, which makes it wait instead of flooding
// memory. With no browser attached the program runs at full speed.
const FLOW_HIGH = 1 << 20, FLOW_LOW = 1 << 18;
function flow(t) {
  let behind = 0;
  for (const c of t.clients) behind = Math.max(behind, c.behind);
  if (!t.paused && behind > FLOW_HIGH) {
    t.paused = true;
    t.proc.stdout.pause();
    t.stall = setTimeout(() => { // a browser tab that stopped responding must not freeze the program
      for (const c of t.clients) if (c.behind > FLOW_LOW) c.destroy();
    }, 15000);
  } else if (t.paused && behind < FLOW_LOW) {
    t.paused = false;
    clearTimeout(t.stall);
    t.proc.stdout.resume();
  }
}

function closeTerm(id) {
  const t = terms.get(id);
  if (!t) return;
  terms.delete(id);
  if (!t.exited) t.proc.kill('SIGTERM');
  for (const c of t.clients) c.end(wsFrame(Buffer.from([0x03, 0xe8]), 8));
}

// A minimal WebSocket server: enough for one binary stream per terminal.
function wsFrame(data, opcode = 2) {
  const n = data.length;
  let head;
  if (n < 126) head = Buffer.from([0x80 | opcode, n]);
  else if (n < 65536) head = Buffer.from([0x80 | opcode, 126, n >> 8, n & 255]);
  else { head = Buffer.alloc(10); head[0] = 0x80 | opcode; head[1] = 127; head.writeBigUInt64BE(BigInt(n), 2); }
  return Buffer.concat([head, data]);
}

function wsReader(onMessage, onClose, onPing) {
  let buf = Buffer.alloc(0), parts = [];
  return (chunk) => {
    buf = Buffer.concat([buf, chunk]);
    for (;;) {
      if (buf.length < 2) return;
      const fin = buf[0] & 0x80, op = buf[0] & 0x0f, masked = buf[1] & 0x80;
      let len = buf[1] & 0x7f, off = 2;
      if (len === 126) { if (buf.length < 4) return; len = buf.readUInt16BE(2); off = 4; }
      else if (len === 127) { if (buf.length < 10) return; len = Number(buf.readBigUInt64BE(2)); off = 10; }
      if (len > 4 << 20) return onClose();
      const start = off + (masked ? 4 : 0), end = start + len;
      if (buf.length < end) return;
      const payload = Buffer.from(buf.subarray(start, end));
      if (masked) for (let i = 0; i < len; i++) payload[i] ^= buf[off + (i & 3)];
      buf = buf.subarray(end);
      if (op === 8) return onClose();
      if (op === 9) { onPing(payload); continue; }
      if (op === 10) continue;
      parts.push(payload);
      if (fin) { onMessage(Buffer.concat(parts)); parts = []; }
    }
  };
}

function upgrade(req, socket) {
  const url = new URL(req.url, 'http://localhost');
  const host = req.headers.host || '';
  const t = terms.get(url.searchParams.get('id'));
  const key = req.headers['sec-websocket-key'];
  // Browsers do not apply the same-origin rule to WebSockets, so check the origin and token here.
  if (!/^(localhost|127\.0\.0\.1):\d+$/.test(host) || req.headers.origin !== 'http://' + host ||
      url.pathname !== '/ws/term' || url.searchParams.get('token') !== TOKEN || !t || !key) {
    return socket.destroy();
  }
  const accept = crypto.createHash('sha1').update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
  socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n' +
    'Sec-WebSocket-Accept: ' + accept + '\r\n\r\n');
  socket.setNoDelay(true);
  for (const c of t.chunks) socket.write(wsFrame(c));
  socket.behind = t.size;
  t.clients.add(socket);
  const drop = () => { t.clients.delete(socket); flow(t); };
  socket.on('close', drop);
  socket.on('error', drop);
  socket.on('data', wsReader((msg) => {
    if (t.exited) return;
    const text = msg.toString('utf8'), kind = text[0], rest = text.slice(1);
    if (kind === 'i') t.proc.stdin.write(rest);                              // typed or pasted text
    else if (kind === 'b') t.proc.stdin.write(Buffer.from(rest, 'latin1'));  // raw bytes (mouse reports)
    else if (kind === 'r' && /^\d{1,4},\d{1,4}$/.test(rest)) t.proc.stdio[3].write(rest.replace(',', ' ') + '\n');
    else if (kind === 'a' && /^\d{1,9}$/.test(rest)) { socket.behind = Math.max(0, socket.behind - Number(rest)); flow(t); }
  }, () => socket.end(), (ping) => socket.write(wsFrame(ping, 10))));
}

// ---------- http ----------

function send(res, code, body, type = 'application/json') {
  const data = type === 'application/json' ? JSON.stringify(body) : body;
  res.writeHead(code, { 'content-type': type + '; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
  res.end(data);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (c) => { data += c; if (data.length > 1 << 16) req.destroy(); });
    req.on('end', () => { try { resolve(JSON.parse(data || '{}')); } catch { reject(Object.assign(new Error('Bad JSON'), { code: 400 })); } });
    req.on('error', reject);
  });
}

const fail = (code, msg) => Object.assign(new Error(msg), { code });

// The built page. Only files inside dist/ with a known type are served.
const TYPES = { '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.woff2': 'font/woff2' };
async function servePage(res, pathname) {
  if (pathname === '/') {
    const html = await fsp.readFile(path.join(DIST, 'index.html'), 'utf8').catch(() => null);
    if (html == null) return send(res, 503, 'The page has not been built yet. Run: npm install && npm run build', 'text/plain');
    return send(res, 200, html.replace('__TOKEN__', TOKEN), 'text/html');
  }
  const file = path.join(DIST, pathname);
  const type = TYPES[path.extname(file)];
  const data = type && file.startsWith(DIST + path.sep) ? await fsp.readFile(file).catch(() => null) : null;
  if (!data) return send(res, 404, { error: 'Not found' });
  return send(res, 200, data, type);
}

// Changes whenever a build writes new files, so open pages can reload themselves.
async function buildStamp() {
  const names = (await fsp.readdir(path.join(DIST, 'assets')).catch(() => [])).map((n) => 'assets/' + n);
  let newest = 0;
  for (const name of ['index.html', ...names]) {
    const st = await fsp.stat(path.join(DIST, name)).catch(() => null);
    if (st) newest = Math.max(newest, st.mtimeMs);
  }
  return newest;
}

async function handle(req, res) {
  // Only answer requests addressed to localhost, so another site cannot reach us by DNS rebinding.
  if (!/^(localhost|127\.0\.0\.1):\d+$/.test(req.headers.host || '')) return send(res, 403, { error: 'Forbidden' });
  const url = new URL(req.url, 'http://localhost');
  const q = url.searchParams;

  if (!url.pathname.startsWith('/api/')) {
    return req.method === 'GET' ? servePage(res, url.pathname) : send(res, 404, { error: 'Not found' });
  }
  if (req.headers['x-rcc-token'] !== TOKEN) return send(res, 401, { error: 'Session expired, reload the page' });

  if (req.method === 'GET') {
    switch (url.pathname) {
      case '/api/state':
        loadGroups();
        return send(res, 200, { ...(await buildState()), groups, ui, terms: termList(), windowsTerminal: !!windowsTerminal(), drive: wsl.lastHealth() });
      case '/api/build':
        return send(res, 200, { build: await buildStamp() });
      case '/api/session': {
        const file = await findTranscript(q.get('id'));
        const info = file ? await transcriptInfo(file) : null;
        return send(res, 200, { messages: info ? info.messages : [] });
      }
      case '/api/logs': {
        const id = q.get('id');
        if (!/^[\w-]{1,64}$/.test(id || '')) throw fail(400, 'Bad id');
        return send(res, 200, { text: screenText(await run(CLAUDE_PATH, ['logs', id], { env: QUIET_ENV })) });
      }
      case '/api/tree':
        return send(res, 200, await listDir(q.get('root'), q.get('path')));
      case '/api/file':
        return send(res, 200, await readFileView(q.get('root'), q.get('path')));
      case '/api/search':
        return send(res, 200, await search(q.get('root'),
          { text: q.get('text'), matchCase: q.has('case'), word: q.has('word'), regex: q.has('regex') }, res));
    }
  }

  if (req.method === 'POST') {
    const body = await readBody(req);
    switch (url.pathname) {
      case '/api/bg': {
        await requireClaude();
        const prompt = String(body.prompt || '').trim();
        const name = String(body.name || '').trim();
        const cwd = String(body.cwd || '').trim().replace(/^~(?=\/|$)/, HOME);
        if (!prompt) throw fail(400, 'Write a prompt first');
        const st = path.isAbsolute(cwd) ? await fsp.stat(cwd).catch(() => null) : null;
        if (!st || !st.isDirectory()) throw fail(400, 'That folder does not exist');
        const args = ['--bg', ...(name ? ['-n', name] : []), '--', prompt];
        return send(res, 200, { output: stripAnsi(await run(CLAUDE_PATH, args, { cwd })).trim() });
      }
      case '/api/term': {
        if (body.kind !== 'shell' && body.kind !== 'repair') await requireClaude();
        const spec = await launchSpec(body);
        for (const t of terms.values()) {
          if (!spec.sessionId || t.sessionId !== spec.sessionId) continue;
          if (!t.exited) return send(res, 200, termList().find((x) => x.id === t.id)); // already open here
          closeTerm(t.id);
        }
        const t = createTerm(spec);
        return send(res, 200, termList().find((x) => x.id === t.id));
      }
      case '/api/term/close':
        closeTerm(String(body.id || ''));
        return send(res, 200, { ok: true });
      case '/api/external': {
        await requireClaude();
        if (!windowsTerminal()) throw fail(400, 'Windows Terminal was not found');
        const spec = await launchSpec(body);
        spawn(windowsTerminal(), await externalArgs(spec), { detached: true, stdio: 'ignore', env: ENV }).on('error', () => {}).unref();
        return send(res, 200, { ok: true, sessionId: spec.sessionId });
      }
      case '/api/groups':
        return send(res, 200, { groups: await saveGroups(body.groups) });
      case '/api/ui':
        return send(res, 200, { ui: await saveUi(body) });
      case '/api/stop': {
        if (!/^[\w-]{1,64}$/.test(body.id || '')) throw fail(400, 'Bad id');
        return send(res, 200, { output: stripAnsi(await run(CLAUDE_PATH, ['stop', body.id], { env: QUIET_ENV })).trim() });
      }
    }
  }
  send(res, 404, { error: 'Not found' });
}

// ---------- status line install ----------

async function install(remove) {
  const settings = (await readJson(SETTINGS)) || {};
  const current = settings.statusLine && settings.statusLine.command;
  const ours = current && current.includes(STATUSLINE);
  if (remove) {
    if (!ours) return console.log(`The ${NAME} status line is not installed. Nothing changed.`);
    delete settings.statusLine;
  } else {
    if (ours) return console.log('Already installed.');
    if (current && !process.argv.includes('--force')) {
      console.log(`settings.json already has a status line:\n  ${current}\nRun again with --force to replace it.`);
      process.exitCode = 1;
      return;
    }
    settings.statusLine = { type: 'command', command: `node "${STATUSLINE}"` };
  }
  const before = await fsp.readFile(SETTINGS, 'utf8').catch(() => '');
  const indent = (before.match(/^\{\r?\n([ \t]+)/) || [])[1] || 2; // keep the file's own indentation
  if (before) await fsp.writeFile(SETTINGS + '.' + APP + '.bak', before);
  await fsp.writeFile(SETTINGS, JSON.stringify(settings, null, indent) + '\n');
  console.log(remove
    ? 'Removed the status line from ' + SETTINGS
    : 'Added the status line to ' + SETTINGS + '\nUsage shows up after the next reply in any terminal session.');
}

// ---------- main ----------

const command = require.main === module ? process.argv[2] : 'module';
if (command === 'module') {
  module.exports = { externalArgs, launchSpec, cleanGroups, cleanUi }; // for tests
} else if (command === 'install' || command === 'uninstall') {
  install(command === 'uninstall');
} else {
  const server = http.createServer((req, res) => {
    handle(req, res).catch((e) => send(res, e.code > 0 && e.code < 600 ? e.code : 500, { error: e.message }));
  });
  server.on('upgrade', (req, socket) => { try { upgrade(req, socket); } catch (e) { console.error('terminal connection failed:', e); socket.destroy(); } });
  server.on('error', (e) => {
    console.error(e.code === 'EADDRINUSE' ? `Port ${PORT} is in use. Set PORT=<number> to pick another.` : e.message);
    process.exit(1);
  });
  // Drop status snapshots of sessions that have been quiet for a week.
  fsp.readdir(STATUS_DIR).then((names) => names.forEach(async (n) => {
    const file = path.join(STATUS_DIR, n);
    const st = await fsp.stat(file).catch(() => null);
    if (st && Date.now() - st.mtimeMs > 7 * 864e5) fsp.unlink(file).catch(() => {});
  }), () => {});
  // Per-model limits: once now, then every half hour. The reader above treats the answer as
  // fresh for an hour, so refreshing twice per hour keeps it current with a twentieth of the
  // Claude starts: each start reads the managed-settings file on the Windows drive.
  refreshModelLimits();
  setInterval(refreshModelLimits, 30 * 60 * 1000).unref();
  server.listen(PORT, '127.0.0.1', () => {
    const address = `http://localhost:${PORT}`;
    console.log(`${NAME} is running at ${address}`);
    const wsl = /microsoft/i.test(os.release());
    let opener = null;
    if (process.argv.includes('--app')) {
      // Its own window with no tabs or address bar, using whichever Chromium browser is installed.
      const browser = [
        '/mnt/c/Program Files/Google/Chrome/Application/chrome.exe',
        '/mnt/c/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
        which('google-chrome'), which('chromium'), which('microsoft-edge'),
      ].find((f) => f && fs.existsSync(f));
      if (browser) opener = [browser, ['--app=' + address]];
      else console.log('No Chrome or Edge found for --app, opening the default browser instead.');
    }
    if (!opener && (process.argv.includes('--open') || process.argv.includes('--app'))) {
      opener = wsl ? ['explorer.exe', [address]] : ['xdg-open', [address]];
    }
    if (opener) spawn(opener[0], opener[1], { stdio: 'ignore', detached: true }).on('error', () => {}).unref();
  });
}
