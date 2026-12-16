// Starting terminals and Claude Code under WSL, with the Windows drive up and down.
// Run with `npm test`. Nothing here touches the real drive connection: failures are faked.
// Tests that need WSL, strace or user namespaces are skipped where those are missing.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');
const { spawn, spawnSync } = require('child_process');
const wsl = require('../wsl.js');

const ROOT = path.join(__dirname, '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rcc-test-'));
const cleanup = [() => fs.rmSync(tmp, { recursive: true, force: true })];
test.after(() => cleanup.reverse().forEach((f) => f()));
const has = (cmd, ...args) => spawnSync(cmd, args, { stdio: 'ignore' }).status === 0;
const onWsl = !!wsl.DISTRO && wsl.onWindows(wsl.POLICY);
const script = (file, body) => { fs.writeFileSync(file, '#!/bin/bash\n' + body, { mode: 0o755 }); return file; };
const until = async (what, f) => {
  for (let i = 0; i < 100; i++) { const v = await f(); if (v) return v; await new Promise((r) => setTimeout(r, 100)); }
  assert.fail('timed out waiting for ' + what);
};

test('finds the mount a file is on, and whether Windows serves it', () => {
  const text = ['/dev/sdd / ext4 rw 0 0', 'C:\\134 /mnt/c 9p rw,aname=drvfs;path=C:\\134 0 0', 'tag /mnt/my\\040disk virtiofs rw 0 0'].join('\n');
  assert.deepEqual(wsl.mountOf('/mnt/c/Program Files/x', text), { dir: '/mnt/c', windows: true });
  assert.deepEqual(wsl.mountOf('/mnt/my disk/x', text), { dir: '/mnt/my disk', windows: true });
  assert.deepEqual(wsl.mountOf('/mnt/cc/x', text), { dir: '/', windows: false });
  assert.equal(wsl.mountOf('/x', ''), null);
});

test('only a failure of the drive itself counts as a lost drive', () => {
  assert.equal(wsl.classify(0, ''), null);
  assert.equal(wsl.classify(1, 'stat: cannot statx: No such file or directory'), null);
  assert.equal(wsl.classify(1, 'stat: cannot statx: Permission denied'), null);
  assert.match(wsl.classify(1, 'stat: cannot statx: Input/output error'), /Input\/output/);
  assert.match(wsl.classify(1, 'stat: cannot statx: Transport endpoint is not connected'), /Transport/);
});

// ---------- the pseudo-terminal bridge ----------

function bridge(body) {
  const p = spawn('python3', [path.join(ROOT, 'ptybridge.py'), '100', '30', 'bash', '-c', body], { stdio: ['pipe', 'pipe', 'inherit', 'pipe'] });
  cleanup.push(() => p.kill('SIGKILL')); // so that a frozen one fails its test, not the whole run
  p.text = ''; p.bytes = 0;
  p.stdout.on('data', (d) => { p.bytes += d.length; if (p.text.length < 65536) p.text += d; });
  p.ended = new Promise((resolve) => p.on('close', resolve));
  return p;
}
const within = (ms, promise) => Promise.race([promise, new Promise((_, no) => setTimeout(() => no(new Error('still waiting after ' + ms + ' ms')), ms).unref())]);

test('a program gets a real terminal of the right size, and its exit code comes back', async () => {
  const p = bridge('tty; stty size; exit 7');
  assert.equal(await within(5000, p.ended), 7);
  assert.match(p.text, /^\/dev\/pts\/\d+\r\n30 100\r\n$/);
});

test('a terminal ends with its program, even if something it started lives on', async () => {
  const p = bridge('trap "" HUP; sleep 6 & echo done');
  assert.equal(await within(3000, p.ended), 0);
  assert.match(p.text, /done/);
});

test('a large paste does not freeze the terminal', async () => {
  const p = bridge('stty raw -echo; echo ready; cat');
  await until('the program', () => p.text.includes('ready'));
  const before = p.bytes;
  p.stdin.write(Buffer.alloc(1 << 20, 'x'));
  await until('the paste to come back', () => p.bytes - before >= 1 << 20);
  p.kill();
});

// ---------- the server ----------

test('sessions start, are refused while the drive is down, and start again after', { skip: !onWsl && 'needs WSL' }, async () => {
  const bin = path.join(tmp, 'bin'), home = path.join(tmp, 'home'), work = path.join(tmp, "it's a folder");
  for (const d of [bin, home, work]) fs.mkdirSync(d);
  const down = path.join(tmp, 'down'), ran = path.join(tmp, 'ran');
  // A `stat` that answers the way the real one does on a dead drive, while the file `down` exists.
  script(path.join(bin, 'stat'), `if [ -e '${down}' ]; then echo "stat: cannot statx '$2': Input/output error" >&2; exit 1; fi\nexec /usr/bin/stat "$@"\n`);
  const claude = script(path.join(bin, 'claude'),
    `if [ "$1" = --session-id ]; then { tty; id -un; pwd; echo "$WSL_DISTRO_NAME"; echo "\${CLAUDECODE:-unset}"; readlink /proc/self/ns/mnt; } >> '${ran}'; else echo '[]'; fi\n`);
  const port = await new Promise((resolve) => { const s = net.createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); }); });
  const server = spawn(process.execPath, [path.join(ROOT, 'server.js')], {
    env: { ...process.env, HOME: home, PORT: port, PATH: bin + ':' + process.env.PATH, CLAUDE_BIN: claude, CLAUDECODE: '1', XDG_CONFIG_HOME: '', CLAUDE_CONFIG_DIR: '' },
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  cleanup.push(() => server.kill());
  let log = ''; server.stderr.on('data', (d) => { log += d; });
  const base = `http://localhost:${port}`;
  const page = await until('the server', () => fetch(base).then((r) => r.text(), () => null));
  const token = (page.match(/[0-9a-f]{32}/) || [])[0];
  assert.ok(token, 'the page must be built first: npm run build');
  const call = async (url, body) => {
    const r = await fetch(base + url, { method: body ? 'POST' : 'GET', headers: { 'x-rcc-token': token }, body: body && JSON.stringify(body) });
    return { status: r.status, ...(await r.json()) };
  };
  const launches = () => { try { return fs.readFileSync(ran, 'utf8').trim().split('\n').length / 6; } catch { return 0; } };

  assert.equal((await call('/api/term', { kind: 'claude', cwd: work })).status, 200);
  await until('the session', () => launches() === 1);
  const [tty, user, cwd, distro, nested, ns] = fs.readFileSync(ran, 'utf8').split('\n');
  assert.match(tty, /^\/dev\/pts\//);
  assert.deepEqual([user, cwd, distro, nested, ns], [os.userInfo().username, work, wsl.DISTRO, 'unset', fs.readlinkSync('/proc/self/ns/mnt')]);

  fs.writeFileSync(down, '');
  for (const [url, body] of [['/api/term', { kind: 'claude', cwd: work }], ['/api/external', { kind: 'claude', cwd: work }], ['/api/bg', { cwd: work, prompt: 'x' }]]) {
    const r = await call(url, body);
    assert.equal(r.status, 503, url);
    assert.match(r.error, /lost its connection to \/mnt\/c .*Input\/output error/);
  }
  assert.equal(launches(), 1, 'no session may start while the policy cannot be read');
  const { drive } = await call('/api/state');
  assert.equal(drive.ok, false);
  assert.match(drive.command, /^wsl\.exe -d \S+ -u root --cd \/ -- \/bin\/bash ".*repair-drive\.sh" \/mnt\/c$/);
  assert.equal((await call('/api/term', { kind: 'shell', cwd: work })).status, 200, 'a plain shell still works');

  fs.rmSync(down);
  assert.equal((await call('/api/term', { kind: 'claude', cwd: work })).status, 200);
  await until('the session after recovery', () => launches() === 2);
  assert.match(log, /\/mnt\/c cannot be read[\s\S]*\/mnt\/c is readable again/);
});

test('the Windows Terminal route ends up as the same user, in the same distribution and mounts', { skip: (!onWsl || !has('wsl.exe', '--version')) && 'needs WSL' }, async () => {
  const { externalArgs } = require('../server.js');
  const work = path.join(tmp, 'a b$c'); fs.mkdirSync(work, { recursive: true });
  const out = path.join(tmp, 'out');
  const args = await externalArgs({ cwd: work, title: 't', argv: ['bash', '-c', `{ id -un; pwd; echo "$WSL_DISTRO_NAME"; readlink /proc/self/ns/mnt; } > '${out}'`] });
  const r = spawnSync('wsl.exe', args.slice(args.indexOf('wsl.exe') + 1), { encoding: 'utf8', timeout: 30000 });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(fs.readFileSync(out, 'utf8').trim().split('\n'), [os.userInfo().username, work, wsl.DISTRO, fs.readlinkSync('/proc/self/ns/mnt')]);
});

// ---------- the repair ----------

// In a private mount namespace, with a stand-in for Windows drives: one that is "dead" holds a file DEAD.
function repair(fails) {
  const dir = fs.mkdtempSync(path.join(tmp, 'repair-')), bin = path.join(dir, 'bin'), drive = path.join(dir, 'c');
  fs.mkdirSync(bin); fs.mkdirSync(drive);
  script(path.join(bin, 'awk'), `echo 'rw,noatime,aname=drvfs;path=C:\\134;uid=1000;gid=1000;metadata;symlinkroot=/mnt/,cache=0x5,trans=fd'\n`);
  script(path.join(bin, 'ls'), `for d; do :; done; [ ! -e "$d/DEAD" ]\n`);
  script(path.join(bin, 'mount'), `if [ "$1" = -t ]; then echo "$*" >> '${dir}/log'; ${fails ? 'exit 32' : `/usr/bin/mount -t tmpfs new "$4" && touch "$4/ALIVE"`}; else exec /usr/bin/mount "$@"; fi\n`);
  const r = spawnSync('unshare', ['-rm', 'bash', '-c',
    `/usr/bin/mount -t tmpfs old '${drive}' && touch '${drive}/DEAD' && bash '${wsl.REPAIR}' '${drive}'; echo "exit=$?"; /bin/ls '${drive}'`],
    { encoding: 'utf8', env: { ...process.env, PATH: bin + ':' + process.env.PATH } });
  return { out: r.stdout, log: fs.readFileSync(path.join(dir, 'log'), 'utf8') };
}
const noNamespaces = !has('unshare', '-rm', 'true') && 'needs user namespaces';

test('a repair swaps in a new connection with the old options', { skip: noNamespaces }, () => {
  const { out, log } = repair(false);
  assert.match(out, /exit=0\nALIVE\n$/);
  assert.match(log, /^-t drvfs C: \S+ -o noatime,uid=1000,gid=1000,metadata\n$/);
});

test('a failed repair leaves the dead drive in place, so a policy never seems absent', { skip: noNamespaces }, () => {
  assert.match(repair(true).out, /exit=1\nDEAD\n$/);
});

// ---------- the real Claude Code ----------

// Fails when a Claude Code update changes what it does about an unreadable policy, which is
// what the checks above are built on. Uses an empty home folder, so it is not signed in.
const claude = spawnSync('bash', ['-c', 'command -v claude'], { encoding: 'utf8' }).stdout.trim();
test('Claude Code is a Linux program, and refuses to start only when the drive is down', { skip: (!onWsl || !claude || !has('strace', '-V')) && 'needs WSL, claude and strace' }, () => {
  const fd = fs.openSync(claude, 'r'), magic = Buffer.alloc(4);
  fs.readSync(fd, magic); fs.closeSync(fd);
  assert.ok(!wsl.onWindows(fs.realpathSync(claude)));
  assert.ok(magic.equals(Buffer.from('\x7fELF', 'latin1')) || magic.toString('latin1', 0, 2) === '#!');
  const start = (...inject) => {
    const r = spawnSync('strace', ['-f', '-qq', '-o', '/dev/null', '-P', wsl.POLICY, '-e', 'trace=%file', ...inject, claude, '-p', 'hi'],
      { encoding: 'utf8', timeout: 60000, cwd: tmp, input: '', env: { HOME: fs.mkdtempSync(path.join(tmp, 'h-')), PATH: '/usr/bin:/bin', DISABLE_AUTOUPDATER: '1', WSL_DISTRO_NAME: wsl.DISTRO } });
    return r.stdout + r.stderr;
  };
  assert.doesNotMatch(start(), /managed policy/);
  assert.match(start('-e', 'inject=stat,statx,openat:error=EIO'), /Unable to read managed policy settings[\s\S]*EIO/);
});
