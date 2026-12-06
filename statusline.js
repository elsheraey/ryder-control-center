#!/usr/bin/env node
// Claude Code status line command. Does two things with the JSON Claude Code
// sends on stdin: saves it as a snapshot for Ryder Control Center, and prints a
// one-line summary (model, context, plan usage) for the terminal.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');

const DIR = path.join(os.homedir(), '.cache', 'ryder-control-center', 'status');

let raw = '';
process.stdin.on('data', (c) => (raw += c)).on('end', () => {
  let j;
  try { j = JSON.parse(raw); } catch { return; }

  if (/^[\w-]+$/.test(j.session_id || '')) {
    try {
      fs.mkdirSync(DIR, { recursive: true });
      const file = path.join(DIR, j.session_id + '.json');
      const tmp = file + '.' + process.pid + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify({ ...j, _ts: Date.now() }));
      fs.renameSync(tmp, file);
    } catch { /* the terminal line still renders */ }
  }

  const color = (pct) => (pct >= 85 ? 31 : pct >= 60 ? 33 : 32);
  const meter = (label, pct) =>
    pct == null ? null : `\x1b[2m${label}\x1b[0m \x1b[${color(pct)}m${Math.round(pct)}%\x1b[0m`;
  const rl = j.rate_limits || {};
  const parts = [
    j.model && j.model.display_name,
    meter('ctx', j.context_window && j.context_window.used_percentage),
    meter('5h', rl.five_hour && rl.five_hour.used_percentage),
    meter('7d', rl.seven_day && rl.seven_day.used_percentage),
  ].filter(Boolean);
  process.stdout.write(parts.join('  \x1b[2m·\x1b[0m  '));
});
