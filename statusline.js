#!/usr/bin/env node
// Claude Code status line command. Does two things with the JSON Claude Code
// sends on stdin: saves it as a snapshot for Ryder Control Center, and prints a
// one-line summary (model, context, plan usage) for the terminal.
//
// Per-model weekly limits (such as the Fable limit) are not in the JSON Claude Code sends
// here. They come from Claude Code's own `get_usage` request instead, which this script
// asks for in the background (`node statusline.js --refresh-model-limits`) and caches for
// a few minutes, so the status line itself never waits on it. Asking does not send a
// prompt or use any of the limit.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const CACHE = path.join(os.homedir(), '.cache', 'ryder-control-center');
const DIR = path.join(CACHE, 'status');
const MODEL_LIMITS = path.join(CACHE, 'model-limits.json');
const REFRESH_LOCK = MODEL_LIMITS + '.lock';
// The lookup runs here. While it runs, Claude Code lists it as a session for a second or
// two; the app ignores sessions in this folder (see PROBE_DIR in src/sessions.ts).
const PROBE_DIR = path.join(CACHE, 'usage-probe');
const REFRESH_EVERY = 3 * 60 * 1000; // ask again when the cached answer is older than this
const SHOW_FOR = 60 * 60 * 1000;     // stop showing a cached answer older than this

// ---------- per-model limits ----------

function readJson(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; }
}

function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.' + process.pid + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(value));
  fs.renameSync(tmp, file);
}

// Start a background refresh when the cache is old and no refresh is already running.
function refreshSoon(cached) {
  if (cached && Date.now() - cached._ts < REFRESH_EVERY) return;
  try {
    const lock = fs.statSync(REFRESH_LOCK);
    if (Date.now() - lock.mtimeMs < 60 * 1000) return; // one is running
  } catch { /* no lock */ }
  try {
    fs.mkdirSync(CACHE, { recursive: true });
    fs.writeFileSync(REFRESH_LOCK, String(process.pid));
    spawn(process.execPath, [__filename, '--refresh-model-limits'], { detached: true, stdio: 'ignore' }).unref();
  } catch { /* try again next time */ }
}

// Ask Claude Code for usage through its stream-json control protocol and cache the
// per-model weekly windows. Runs in the background, never in the status line itself.
function refreshModelLimits() {
  const env = { ...process.env };
  for (const k of Object.keys(env)) { // do not look like a child of the session that started us
    if (/^(CLAUDECODE|CLAUDE_PID|CLAUDE_EFFORT|CLAUDE_AGENT_SDK_VERSION)$|^CLAUDE_CODE_/.test(k)) delete env[k];
  }
  env.PATH = path.join(os.homedir(), '.local', 'bin') + ':' + (env.PATH || '');
  try { fs.mkdirSync(PROBE_DIR, { recursive: true }); } catch { /* spawn reports it */ }
  const done = () => { try { fs.unlinkSync(REFRESH_LOCK); } catch { /* already gone */ } process.exit(0); };
  const child = spawn('claude', ['-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--no-session-persistence'],
    { cwd: PROBE_DIR, env, stdio: ['pipe', 'pipe', 'ignore'] });
  const timer = setTimeout(() => { child.kill(); done(); }, 30 * 1000);
  child.on('error', () => { clearTimeout(timer); done(); });
  let buf = '';
  child.stdout.on('data', (chunk) => {
    buf += chunk;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i); buf = buf.slice(i + 1);
      let msg;
      try { msg = JSON.parse(line); } catch { continue; }
      if (msg.type !== 'control_response' || (msg.response && msg.response.request_id) !== 'usage') continue;
      const rl = msg.response.response && msg.response.response.rate_limits;
      if (rl && Array.isArray(rl.model_scoped)) {
        try { writeJson(MODEL_LIMITS, { _ts: Date.now(), model_scoped: rl.model_scoped }); } catch { /* next time */ }
      }
      clearTimeout(timer);
      child.kill();
      done();
    }
  });
  child.stdin.end(JSON.stringify({ type: 'control_request', request_id: 'usage', request: { subtype: 'get_usage' } }) + '\n');
}

// ---------- status line ----------

function statusLine() {
  let raw = '';
  process.stdin.on('data', (c) => (raw += c)).on('end', () => {
    let j;
    try { j = JSON.parse(raw); } catch { return; }

    if (/^[\w-]+$/.test(j.session_id || '')) {
      try { writeJson(path.join(DIR, j.session_id + '.json'), { ...j, _ts: Date.now() }); } catch { /* the terminal line still renders */ }
    }

    const modelLimits = readJson(MODEL_LIMITS);
    refreshSoon(modelLimits);
    const now = Date.now();
    const perModel = modelLimits && now - modelLimits._ts < SHOW_FOR
      ? (modelLimits.model_scoped || []).filter((m) => m && m.display_name && m.utilization != null && !(m.resets_at && Date.parse(m.resets_at) < now))
      : [];

    const color = (pct) => (pct >= 85 ? 31 : pct >= 60 ? 33 : 32);
    const meter = (label, pct) =>
      pct == null ? null : `\x1b[2m${label}\x1b[0m \x1b[${color(pct)}m${Math.round(pct)}%\x1b[0m`;
    const rl = j.rate_limits || {};
    const parts = [
      j.model && j.model.display_name,
      meter('ctx', j.context_window && j.context_window.used_percentage),
      meter('5h', rl.five_hour && rl.five_hour.used_percentage),
      meter('7d', rl.seven_day && rl.seven_day.used_percentage),
      ...perModel.map((m) => meter(String(m.display_name).slice(0, 12), m.utilization)),
    ].filter(Boolean);
    process.stdout.write(parts.join('  \x1b[2m·\x1b[0m  '));
  });
}

if (process.argv.includes('--refresh-model-limits')) refreshModelLimits();
else statusLine();
