// Health of the Windows drive that Claude Code depends on under WSL.
//
// Claude Code looks for a managed policy at POLICY each time it starts, and refuses to start
// when that look-up fails with an I/O error. That is deliberate (a policy it cannot read might
// be one it must obey), so nothing here works around it. WSL serves Windows drives over a 9p
// connection that can die for good while the rest of WSL keeps working
// (https://github.com/microsoft/WSL/issues/41702). This notices, says so, and points at the
// repair (repair-drive.sh).
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const POLICY = '/mnt/c/Program Files/ClaudeCode/managed-settings.json'; // fixed by Claude Code
const REPAIR = path.join(__dirname, 'repair-drive.sh');
const DISTRO = /microsoft/i.test(os.release()) ? process.env.WSL_DISTRO_NAME || null : null;
const TIMEOUT = 3000, FRESH = 4000;

// The mount `file` is on, from the text of /proc/self/mounts. Reads nothing from the mount.
function mountOf(file, text) {
  let best = null;
  for (const line of text.split('\n')) {
    const [, raw, type] = line.split(' ');
    if (!type) continue;
    const dir = raw.replace(/\\(\d{3})/g, (_, oct) => String.fromCharCode(parseInt(oct, 8)));
    const inside = file === dir || file.startsWith(dir === '/' ? '/' : dir + '/');
    if (inside && (!best || dir.length >= best.dir.length)) best = { dir, windows: /^(9p|virtiofs|drvfs)$/.test(type) };
  }
  return best;
}
const mounts = () => { try { return fs.readFileSync('/proc/self/mounts', 'utf8'); } catch { return ''; } };
const onWindows = (file, text = mounts()) => !!(mountOf(file, text) || {}).windows;

// What the look-up says about the drive. Only a failure of the drive itself counts: no policy
// (the normal case) and no permission are answers, and Claude Code decides what they mean.
function classify(code, stderr) {
  if (code === 0 || /No such file or directory|Not a directory|Permission denied/.test(stderr)) return null;
  return stderr.trim() || 'stat failed with code ' + code;
}

// Asked in a separate process, since a look-up on a hung drive would block a thread of ours.
let stuck = null; // a look-up that has not ended even after being killed
function probe(file) {
  if (stuck) return Promise.resolve('no answer');
  return new Promise((resolve) => {
    const child = spawn('stat', ['--', file], { stdio: ['ignore', 'ignore', 'pipe'], env: { ...process.env, LC_ALL: 'C' } });
    let stderr = '';
    child.stderr.on('data', (d) => { stderr += d; });
    const timer = setTimeout(() => { stuck = child; child.kill('SIGKILL'); resolve('no answer after ' + TIMEOUT / 1000 + ' seconds'); }, TIMEOUT);
    const end = (problem) => { clearTimeout(timer); if (stuck === child) stuck = null; resolve(problem); };
    child.on('error', () => end(null)); // no `stat` here: say nothing rather than block launches
    child.on('close', (code) => end(classify(code, stderr)));
  });
}

let state = { ok: true }, checkedAt = 0, pending = null, seen = null; // seen: the drive's mount point, once found
async function check() {
  const mount = mountOf(POLICY, mounts());
  let problem = null;
  if (mount && mount.windows) { seen = mount.dir; problem = await probe(POLICY); }
  // Without its mount the policy would look absent instead of unreadable. Do not start sessions on that.
  else if (seen) problem = 'not mounted any more';
  const was = state;
  state = problem ? {
    ok: false, drive: seen, problem,
    command: DISTRO && `wsl.exe -d ${DISTRO} -u root --cd / -- /bin/bash "${REPAIR}" ${seen}`,
  } : { ok: true };
  checkedAt = Date.now();
  if (was.ok !== state.ok) console.error(new Date().toISOString(), state.ok ? `${was.drive} is readable again` : `${seen} cannot be read: ${problem}`);
  return state;
}

// Look now (requests that arrive together share one look-up).
const health = () => pending || (pending = check().finally(() => { pending = null; }));
// The last answer, without waiting. Starts a new look-up when it is getting old.
function lastHealth() {
  if (Date.now() - checkedAt > FRESH) health().catch(() => {});
  return state;
}

module.exports = { POLICY, REPAIR, DISTRO, mountOf, onWindows, classify, health, lastHealth };
