#!/usr/bin/env node
// One-command launcher (run by start.command / start.cmd): detects this machine, installs and
// builds only what changed, then starts Offerglide exactly once.
//   node scripts/launch.js [--status | --stop | --foreground | --rebuild | --help]
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawn, spawnSync, execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const STATE_DIR = path.join(ROOT, '.launcher');
const LOG = path.join(STATE_DIR, 'launcher.log');
const APP_LOG = path.join(STATE_DIR, 'app.log');
const LOCK = path.join(STATE_DIR, 'launch.lock');
const BUILD_MARK = path.join(STATE_DIR, 'build.json');
// Lives inside node_modules so it travels with it, e.g. when the folder is synced between laptops.
const INSTALL_MARK = path.join(ROOT, 'node_modules', '.offerglide-install.json');
// Before the product rename the mark was .applypilot-install.json; carry it over so existing installs are not reinstalled.
const OLD_INSTALL_MARK = path.join(ROOT, 'node_modules', '.applypilot-install.json');
try { if (!fs.existsSync(INSTALL_MARK) && fs.existsSync(OLD_INSTALL_MARK)) fs.renameSync(OLD_INSTALL_MARK, INSTALL_MARK); } catch { /* read-only: fall back to reading the old mark below */ }
const MIN_NODE = 24;
const WIN = process.platform === 'win32';

const flags = new Set(process.argv.slice(2));
const say = (msg) => { console.log(msg); log(msg); };
const readJson = (p) => { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return null; } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function log(msg) {
  try { fs.appendFileSync(LOG, `[${new Date().toISOString()}] ${msg}\n`); } catch {}
}

function sh(cmd, args) {
  try { return execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 8000, windowsHide: true }).trim(); } catch { return ''; }
}

// ------------------------------------------------------------------ which laptop is this?
function machine() {
  let name = os.hostname();
  let model = (os.cpus()[0] || {}).model || '';
  let osName = `${os.type()} ${os.release()}`;
  let rosetta = false;
  if (process.platform === 'darwin') {
    // Absolute paths: a Finder or minimal shell may not have /usr/sbin on PATH.
    name = sh('/usr/sbin/scutil', ['--get', 'ComputerName']) || name;
    model = [sh('/usr/sbin/sysctl', ['-n', 'hw.model']), sh('/usr/sbin/sysctl', ['-n', 'machdep.cpu.brand_string'])].filter(Boolean).join(', ');
    osName = `macOS ${sh('/usr/bin/sw_vers', ['-productVersion'])}`;
    rosetta = process.arch === 'x64' && sh('/usr/sbin/sysctl', ['-n', 'hw.optional.arm64']) === '1';
  } else if (WIN) {
    osName = `Windows ${os.release()}`;
  } else {
    const pretty = /PRETTY_NAME="?([^"\n]+)/.exec(fs.existsSync('/etc/os-release') ? fs.readFileSync('/etc/os-release', 'utf8') : '');
    if (pretty) osName = pretty[1];
  }
  return { name, model: model.trim(), os: osName, platform: process.platform, arch: process.arch, rosetta };
}

// ------------------------------------------------------------------ one launcher at a time
function alive(pid) {
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; }
}

function acquireLock() {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      fs.writeFileSync(LOCK, String(process.pid), { flag: 'wx' });
      return true;
    } catch (e) {
      if (e.code !== 'EEXIST') throw e;
      const owner = Number(fs.readFileSync(LOCK, 'utf8')) || 0;
      if (owner && owner !== process.pid && alive(owner)) return false;
      fs.rmSync(LOCK, { force: true }); // left behind by a launcher that crashed or was killed
    }
  }
  return false;
}

function releaseLock() {
  try { if (fs.readFileSync(LOCK, 'utf8') === String(process.pid)) fs.unlinkSync(LOCK); } catch {}
}

// ------------------------------------------------------------------ is the app already running?
function electronBin() {
  const p = path.join(ROOT, 'node_modules', 'electron');
  try {
    delete require.cache[require.resolve(p)];
    const bin = require(p);
    return typeof bin === 'string' && fs.existsSync(bin) ? bin : null;
  } catch { return null; }
}

// Main Offerglide processes started from this folder. Electron helpers (--type=…) and the test
// suites' Playwright-driven copies (--remote-debugging-port) are not the user's app.
function runningApps() {
  const electronDir = path.join(ROOT, 'node_modules', 'electron').toLowerCase();
  let rows = [];
  if (WIN) {
    const json = sh('powershell', ['-NoProfile', '-Command', "Get-CimInstance Win32_Process -Filter \"Name='electron.exe'\" | Select-Object ProcessId,CommandLine | ConvertTo-Json -Compress"]);
    try { rows = [].concat(JSON.parse(json || '[]')).map((r) => ({ pid: r.ProcessId, cmd: r.CommandLine || '' })); } catch {}
  } else {
    rows = sh('ps', ['-A', '-o', 'pid=,command=']).split('\n').map((l) => {
      const m = /^\s*(\d+)\s+(.*)$/.exec(l);
      return m ? { pid: Number(m[1]), cmd: m[2] } : null;
    }).filter(Boolean);
  }
  return rows.filter((r) => r.pid !== process.pid
    && r.cmd.toLowerCase().includes(electronDir)
    && !/--type=/.test(r.cmd)
    && !/--remote-debugging-port/.test(r.cmd)).map((r) => r.pid);
}

function stopApps(pids) {
  for (const pid of pids) {
    if (WIN) sh('taskkill', ['/PID', String(pid), '/T']);
    else try { process.kill(pid, 'SIGTERM'); } catch {}
  }
}

// ------------------------------------------------------------------ install + build only when needed
function npmCli() {
  const dir = path.dirname(process.execPath);
  return [path.join(dir, 'node_modules', 'npm', 'bin', 'npm-cli.js'), path.join(dir, '..', 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js')].find((p) => fs.existsSync(p)) || null;
}

function run(title, args, hint) {
  say(`  • ${title}…`);
  const out = fs.openSync(LOG, 'a');
  const env = { ...process.env, PATH: `${path.dirname(process.execPath)}${path.delimiter}${process.env.PATH || ''}` };
  const r = spawnSync(process.execPath, args, { cwd: ROOT, env, stdio: ['ignore', out, out], windowsHide: true });
  fs.closeSync(out);
  if (r.status !== 0) throw new Error(`${title} failed. ${hint || ''} Details: ${path.relative(ROOT, LOG)}`);
}

function hashOf(files) {
  const h = crypto.createHash('sha256');
  for (const f of files) {
    h.update(f);
    try { h.update(fs.readFileSync(path.join(ROOT, f))); } catch { h.update('missing'); }
  }
  return h.digest('hex');
}

function listFiles(dir) {
  const out = [];
  const walk = (d) => {
    for (const e of fs.readdirSync(path.join(ROOT, d), { withFileTypes: true })) {
      const rel = path.join(d, e.name);
      if (e.isDirectory()) walk(rel); else out.push(rel);
    }
  };
  walk(dir);
  return out.sort();
}

function ensureDependencies(m) {
  const lockHash = hashOf(['package.json', 'package-lock.json']);
  const mark = readJson(INSTALL_MARK) || readJson(OLD_INSTALL_MARK);
  const reasons = [];
  if (!fs.existsSync(path.join(ROOT, 'node_modules'))) reasons.push('first run on this checkout');
  else if (!mark) reasons.push('no record of a previous install');
  else {
    if (mark.lockHash !== lockHash) reasons.push('package-lock.json changed');
    if (mark.platform !== m.platform || mark.arch !== m.arch) reasons.push(`installed on ${mark.machine || 'another machine'} (${mark.platform}-${mark.arch})`);
  }
  if (flags.has('--rebuild')) reasons.push('--rebuild');
  if (reasons.length) {
    const cli = npmCli();
    if (!cli) throw new Error('npm was not found next to Node.js. Reinstall Node.js 24+ from nodejs.org.');
    run(`Installing dependencies (${reasons.join(', ')})`, [cli, 'ci', '--no-audit', '--no-fund'], 'Check your internet connection and try again.');
  }
  // npm 11 skips install scripts by default, so Electron's own download may not have run.
  if (!electronBin()) run('Downloading Electron', [path.join(ROOT, 'node_modules', 'electron', 'install.js')], 'Check your internet connection and try again.');
  if (!electronBin()) throw new Error('Electron is still missing after the download. Run with --rebuild.');
  if (reasons.length) fs.writeFileSync(INSTALL_MARK, JSON.stringify({ lockHash, platform: m.platform, arch: m.arch, machine: m.name, at: new Date().toISOString() }, null, 1));
  else say('  • Dependencies are up to date');
}

function ensureBuild() {
  const inputs = ['index.html', 'vite.config.js', 'package.json', 'package-lock.json', ...listFiles('src')];
  const hash = hashOf(inputs);
  const fresh = fs.existsSync(path.join(ROOT, 'dist', 'index.html')) && (readJson(BUILD_MARK) || {}).hash === hash;
  if (fresh && !flags.has('--rebuild')) return say('  • The interface is already built');
  run('Building the interface', [path.join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js'), 'build']);
  fs.writeFileSync(BUILD_MARK, JSON.stringify({ hash, at: new Date().toISOString() }, null, 1));
}

// ------------------------------------------------------------------ start
async function bringToFront(pids) {
  say(`Offerglide is already running (pid ${pids.join(', ')}). Bringing its window to the front.`);
  // A second Electron start hands over to the running app (second-instance) and exits at once.
  const bin = electronBin();
  if (bin) spawnSync(bin, [ROOT], { cwd: ROOT, env: appEnv(), stdio: 'ignore', timeout: 20000, windowsHide: true });
}

function appEnv() {
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE; // set by some editors' terminals; it would start Electron as plain Node
  return env;
}

async function launch() {
  if (fs.existsSync(APP_LOG) && fs.statSync(APP_LOG).size > 5 * 1024 * 1024) fs.renameSync(APP_LOG, `${APP_LOG}.1`);
  const bin = electronBin();
  if (flags.has('--foreground')) {
    say('Starting Offerglide in this window (Ctrl+C quits it)…');
    releaseLock();
    const child = spawn(bin, [ROOT], { cwd: ROOT, env: appEnv(), stdio: 'inherit' });
    child.on('exit', (code) => process.exit(code || 0));
    return new Promise(() => {});
  }
  const out = fs.openSync(APP_LOG, 'a');
  const child = spawn(bin, [ROOT], { cwd: ROOT, env: appEnv(), detached: true, stdio: ['ignore', out, out], windowsHide: false });
  let exit = null;
  child.on('exit', (code) => { exit = code; });
  child.unref();
  for (let i = 0; i < 16 && exit === null; i++) await sleep(250); // watch the first 4 seconds
  if (exit === 0) return say('Offerglide was already open, so its window was brought to the front.');
  if (exit !== null) {
    const tail = fs.readFileSync(APP_LOG, 'utf8').trim().split('\n').slice(-12).join('\n');
    throw new Error(`Offerglide closed right after starting (exit code ${exit}). Last lines of ${path.relative(ROOT, APP_LOG)}:\n${tail}`);
  }
  say(`Offerglide is running (pid ${child.pid}). You can close this window; app output goes to ${path.relative(ROOT, APP_LOG)}.`);
}

// ------------------------------------------------------------------ main
async function main() {
  if (flags.has('--help') || flags.has('-h')) {
    console.log('Usage: start.command | start.cmd [--status | --stop | --foreground | --rebuild]\n'
      + '  (no flag)     install/build what changed, then start Offerglide (or focus it if it is open)\n'
      + '  --status      show this machine, the install state and whether Offerglide is running\n'
      + '  --stop        quit Offerglide instances started from this folder\n'
      + '  --foreground  run attached to this window and show the app output\n'
      + '  --rebuild     reinstall dependencies and rebuild the interface');
    return;
  }
  fs.mkdirSync(STATE_DIR, { recursive: true });
  const m = machine();
  say(`Offerglide launcher · ${m.name} · ${m.os} · ${m.model || m.arch} · Node ${process.versions.node}`);
  log(`machine ${JSON.stringify(m)} root ${ROOT}`);
  if (Number(process.versions.node.split('.')[0]) < MIN_NODE) throw new Error(`Node.js ${MIN_NODE}+ is required (this is ${process.versions.node}). Use start.command / start.cmd, which installs it.`);
  if (m.rosetta) say('  ! Node.js is running under Rosetta (Intel build on Apple silicon). It works, but the app is slower; start.command installs the native build.');

  const pids = runningApps();
  if (flags.has('--status')) {
    const mark = readJson(INSTALL_MARK) || readJson(OLD_INSTALL_MARK);
    const deps = mark ? `installed ${mark.at} on ${mark.machine} (${mark.platform}-${mark.arch})`
      : fs.existsSync(path.join(ROOT, 'node_modules')) ? 'present, not yet checked by the launcher (the next start verifies them)' : 'not installed';
    console.log(`  Dependencies: ${deps}`);
    console.log(`  Interface:    ${fs.existsSync(path.join(ROOT, 'dist', 'index.html')) ? 'built' : 'not built'}`);
    console.log(`  Offerglide:   ${pids.length ? `running (pid ${pids.join(', ')})` : 'not running'}`);
    return;
  }
  if (flags.has('--stop')) {
    if (!pids.length) return say('Offerglide is not running.');
    stopApps(pids);
    for (let i = 0; i < 20 && runningApps().length; i++) await sleep(250);
    return say(runningApps().length ? 'Offerglide is still closing; run --status in a moment.' : `Stopped Offerglide (pid ${pids.join(', ')}).`);
  }
  if (pids.length && !flags.has('--rebuild')) return bringToFront(pids);

  if (!acquireLock()) return say('Another launch is already in progress (double-click?). It will open Offerglide when it is done.');
  process.on('exit', releaseLock);
  for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sig, () => process.exit(130));

  if (pids.length) {
    say('  • Closing the running Offerglide before rebuilding');
    stopApps(pids);
    for (let i = 0; i < 40 && runningApps().length; i++) await sleep(250);
  }
  ensureDependencies(m);
  ensureBuild();
  await launch();
}

main().then(() => process.exit(0), (e) => {
  console.error(`\n✗ ${e.message}`);
  log(`ERROR ${e.stack || e.message}`);
  process.exit(1);
});
