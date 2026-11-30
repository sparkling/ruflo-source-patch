// Monitor: short-lived scheduled reapplication between SessionStart hooks.
// Writes only changed bytes. Actions: install | uninstall | status | run | check.
// The read-only check fails on drift; absent optional packages remain watched.

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { apply, inspect, scanUncoveredBuilds } from './patch-library.mjs';
import { applyPlugins, inspectPlugins, pluginNotApplicable } from '../plugin-registry.mjs';
import { readState, isEmpty, acquirePatchMutationLock, missingAllTargets } from './state.mjs';
import { recordProblems, isProblem, isFailure } from './problems.mjs';
import { beat, monitorHealthProblems } from './health.mjs';
import { retireSuperseded, supersededAmong } from '../supersede.mjs';
import { stableLibDrift, stableLibSourceKind, healStableLib } from './stable.mjs';
import { installedStateHealthy } from '../plugin-compose.mjs';
import { MONITOR_META_PATH, HEARTBEAT_PATH } from './paths.mjs';
import { STABLE_DIR, STABLE_LIB, HOME_BASE } from './paths.mjs';
import { cronServiceState, CRON_TAG, readCrontab, writeCrontab, cronWithout } from './cron-health.mjs';
export { cronWithout } from './cron-health.mjs';
import { userManagerAvailable, usesUserMonitor, hasUserMonitorFiles, installUserMonitor, uninstallUserMonitor,
  userMonitorState, recordedUserCommand, USER_TIMER, USER_UNIT_DIR } from './user-monitor.mjs';

export const MONITOR_LABEL = 'com.sparkleideas.ruflo-source-patch.monitor';
export const MONITOR_LOG = path.join(STABLE_DIR, 'monitor.log');
// launchd/cron give a failing job NOWHERE to write its crash — a node that dies before
// monitor-run.mjs's try/catch (a bad interpreter, a module load error) vanishes without a trace,
// which is exactly how a dead watchdog stays invisible. The plist redirects the job's stderr+stdout
// here so a launch failure is CAPTURED, and the prompt hook surfaces it on recovery (ADR-021).
export const MONITOR_STDERR = path.join(STABLE_DIR, 'monitor-stderr.log');
// Mirrors the repo layout — see paths.mjs. Re-running `monitor install` rewrites the
// scheduler entry, so a move here self-heals on the next install.
const MONITOR_SCRIPT = path.join(STABLE_LIB, 'cwd', 'monitor-run.mjs');
// HOME_BASE, not os.homedir(): otherwise a sandboxed/test install would write a real
// LaunchAgent into the user's actual ~/Library/LaunchAgents.
const PLIST = path.join(HOME_BASE, 'Library', 'LaunchAgents', `${MONITOR_LABEL}.plist`);

const DEFAULT_INTERVAL = 300; // seconds
export const interval = () => {
  const n = parseInt(process.env.RSP_MONITOR_INTERVAL || '', 10);
  return Number.isFinite(n) && n >= 30 ? n : DEFAULT_INTERVAL;
};

// ─── the job body ────────────────────────────────────────────────────────────

export function appendLog(line) {
  try {
    fs.mkdirSync(STABLE_DIR, { recursive: true });
    // Keep it small — this runs on a timer forever.
    try {
      if (fs.statSync(MONITOR_LOG).size > 256 * 1024) {
        const tail = fs.readFileSync(MONITOR_LOG, 'utf8').split('\n').slice(-200).join('\n');
        fs.writeFileSync(MONITOR_LOG, tail);
      }
    } catch { /* no log yet */ }
    fs.appendFileSync(MONITOR_LOG, `${new Date().toISOString()} ${line}\n`);
  } catch { /* best-effort */ }
}

/** Re-apply the installed set. Returns what it had to fix (empty = steady state). */
function runOnceUnlocked() {
  // Proof of life FIRST, before any work that could throw. A tick that dies halfway still
  // proves the scheduler is firing — and conflating "the monitor is dead" with "the monitor
  // hit an error" would send you looking in the wrong place.
  beat();

  let state = readState();
  if (isEmpty(state)) {
    reportUncoveredBuilds();
    return { skipped: true, repaired: 0 };
  }

  // RETIRE BEFORE REPAIRING, or this same tick would faithfully re-apply the target it is about to
  // stand down. A target retires only when its replacement is proven PRESENT and RUNNABLE on this
  // machine (see supersede.mjs) — never because an issue was closed, which this week was wrong twice.
  const sup = retireSuperseded(state);
  if (sup.retired > 0 || sup.log.length) {
    for (const l of sup.log) appendLog(`RETIRED ${l}`);
    state = readState();                                   // the retired target is gone from state now
    if (isEmpty(state)) {
      reportUncoveredBuilds();
      return { skipped: true, repaired: 0, retired: sup.retired };
    }
  }

  // Are WE the code the user installed? The stable copy under ~/.ruflo-source-patch/lib is what
  // this process is running, and until now nothing ever refreshed it after the first install —
  // so a package upgrade changed nothing about what the hook and this monitor actually do, in
  // total silence. Heal from the packaged modules; it lands on the next tick. (See stable.mjs;
  // returns null under npx-only usage, where there is no durable package to compare against —
  // unknown, which we do not dress up as healthy.)
  const drifted = stableLibDrift();
  if (drifted && drifted.length) {
    const { healed } = healStableLib();
    appendLog(`SELF-UPDATE stable copy was ${drifted.length} module(s) behind the installed package (${drifted.slice(0, 4).join(', ')}${drifted.length > 4 ? ', …' : ''}) — refreshed ${healed}; effective next tick`);
  }

  const cli = apply(state.patchTargets);
  if (cli.patched > 0) {
    // Something overwrote a patched file (npx fetched a new copy, or ruflo updated).
    appendLog(`REPAIRED ${cli.patched} file(s) [${state.patchTargets.join(',')}] — ${cli.log.filter((l) => l.startsWith('patched')).join(' | ')}`);
  }
  // A re-baseline means the VENDOR file changed under us and we adopted it as the new
  // pristine. Never let that pass silently: it is the moment to check the anchors still
  // hold, and it would otherwise be invisible (the repair line above looks routine).
  for (const l of cli.log.filter((l) => l.startsWith('re-baselined'))) appendLog(`REBASELINE ${l}`);

  // The plugin half. A `/plugin update` replaces ruflo-adr wholesale and drops these
  // patches silently — and a reverted adr-index patch doesn't fail loudly, it just goes
  // back to reporting success while writing nothing.
  const plug = applyPlugins(state.pluginTargets);
  if (plug.patched > 0) {
    appendLog(`REPAIRED ${plug.patched} plugin file(s) [${state.pluginTargets.join(',')}] — ${plug.log.filter((l) => !l.includes('re-baselined')).join(' | ')}`);
  }
  for (const l of plug.log.filter((l) => l.includes('re-baselined'))) appendLog(`REBASELINE ${l}`);
  if (plug.incomplete > 0) {
    appendLog(`WARN ${plug.incomplete} plugin file(s) only PARTIALLY patched — upstream shape changed; run \`adr-index status\``);
  }

  // An anchor that no longer matches means the patch is doing NOTHING to that file, while
  // `status` still says the target is installed. Previously these lines were dropped —
  // runOnce only logged entries starting with 'patched' — so the one failure that most
  // needs a human went unrecorded even here.
  // isFailure() is the SHARED predicate (problems.mjs), not a local regex: the local copy
  // missed `error …` lines, which are the ones we can least afford to drop.
  for (const l of [...cli.log, ...plug.log].filter(isFailure)) appendLog(`WARN ${l}`);

  reportUncoveredBuilds([...cli.log, ...plug.log].filter(isProblem));

  const repaired = cli.patched + plug.patched;
  return {
    skipped: false,
    repaired,
    unchanged: cli.unchanged + plug.unchanged,
    incomplete: (cli.incomplete || 0) + (plug.incomplete || 0),
    errors: (cli.errors || 0) + (plug.errors || 0),
    result: { cli, plug },
  };
}

function reportUncoveredBuilds(problems = []) {
  const uncovered = scanUncoveredBuilds();
  for (const warning of uncovered) appendLog(`WARN ${warning}`);
  recordProblems([...problems, ...uncovered, ...allModeProblems(readState())]);
}

function allModeProblems(state) {
  const missing = missingAllTargets(state);
  return missing.length ? [`all-mode adoption incomplete: ${missing.join(', ')}`] : [];
}

export function runOnce() {
  const release = acquirePatchMutationLock({ observe: () => installedStateHealthy(state => {
    const drifted = stableLibDrift();
    // Null is the existing manual/unknown-source policy: no automatic heal,
    // not proof of current stable modules. Exact vendor qualification still runs.
    return (drifted === null || (Array.isArray(drifted) && drifted.length === 0))
      && supersededAmong([...state.patchTargets, ...state.pluginTargets]).length === 0;
  }) });
  if (release === null) {
    beat();
    reportUncoveredBuilds();
    return { skipped: false, observed: true, repaired: 0, incomplete: 0, errors: 0 };
  }
  try { return runOnceUnlocked(); } finally { release(); }
}

// ─── drift check (no writes) ─────────────────────────────────────────────────

export function checkDrift() {
  const state = readState();
  const found = inspect();
  // Inspect only desired plugin targets. Some plugin status checks query the Codex
  // registry; doing that for every uninstalled target turns a cheap monitor check into
  // needless subprocess work and lets unrelated host availability affect drift.
  const plug = inspectPlugins(state.pluginTargets);
  const drifting = allModeProblems(state);
  const notApplicable = [];
  for (const t of state.patchTargets) {
    const f = found[t];
    if (f.files === 0) drifting.push(`${t}: no installed target files discovered`);
    else if (f.satisfied < f.files) {
      drifting.push(`${t}: ${f.files - f.satisfied}/${f.files} file(s) UNSATISFIED (${f.patched} patched, ${f.native} native)`);
    }
  }
  for (const t of state.pluginTargets) {
    const f = plug[t];
    if (f.applicability?.state === 'error') drifting.push(`${t}: ${f.applicability.reason}`);
    else if (pluginNotApplicable(f)) notApplicable.push({ target: t, reason: f.applicability.reason });
    else if (f.files === 0) drifting.push(`${t}: no installed plugin files discovered`);
    else if (f.patched < f.files) drifting.push(`${t}: ${f.files - f.patched}/${f.files} plugin file(s) UNPATCHED`);
  }
  // Stale stable copy = the hook and the monitor are running code the user no longer has
  // installed. It is not a patch drifting; it is the PATCHER drifting, so it is reported
  // separately rather than folded into `drifting`. null means automatic comparison is unavailable;
  // stableLibSourceKind distinguishes a deliberate mutable-checkout boundary from missing provenance.
  const staleLib = stableLibDrift();

  return {
    installed: [...state.patchTargets, ...state.pluginTargets],
    drifting,
    notApplicable,
    staleLib,
    stableLibSource: stableLibSourceKind(),
    uncovered: scanUncoveredBuilds(),
  };
}

// ─── scheduling ──────────────────────────────────────────────────────────────

// Prefer a verified version-manager shim so interpreter upgrades do not orphan
// the scheduled job (ADR-021); otherwise retain process.execPath and its healer.
function defaultVerifyNode(node) {
  try { execFileSync(node, ['--version'], { stdio: 'ignore', timeout: 5000 }); return true; } catch { return false; }
}
export function resolveStableNode(exec = process.execPath, verify = defaultVerifyNode) {
  const parts = exec.split(path.sep);
  const base = path.basename(exec);
  const candidates = [];
  for (const marker of ['installs', 'versions']) {            // mise, asdf, nvm layouts
    const i = parts.indexOf(marker);
    if (i > 0) candidates.push(path.join(parts.slice(0, i).join(path.sep), 'shims', base));
  }
  const v = parts.indexOf('.volta');                          // volta: <home>/.volta/bin/node
  if (v > 0) candidates.push(path.join(parts.slice(0, v + 1).join(path.sep), 'bin', base));
  for (const shim of candidates) {
    try { if (shim !== exec && fs.existsSync(shim) && verify(shim)) return { node: shim, stable: true, from: exec }; } catch { /* try next */ }
  }
  return { node: exec, stable: false, from: exec };
}

export function plistBody(secs, node = resolveStableNode().node) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>${MONITOR_LABEL}</string>
  <key>ProgramArguments</key>
  <array>
    <string>${node}</string>
    <string>${MONITOR_SCRIPT}</string>
  </array>
  <key>StartInterval</key><integer>${secs}</integer>
  <key>RunAtLoad</key><true/>
  <!-- ProcessType=Standard, NOT Background (ADR-021). Background opts the job into macOS's most
       aggressive power management — App Nap, timer coalescing, deferral — which for a watchdog that must
       fire on schedule is exactly wrong, and is the configurable factor the drop evidence pointed at. The
       tick is a few stats every interval, so normal scheduling costs nothing. LowPriorityIO is dropped
       for the same reason: do not advertise this job as deferrable. -->
  <key>ProcessType</key><string>Standard</string>
  <key>StandardOutPath</key><string>${MONITOR_STDERR}</string>
  <key>StandardErrorPath</key><string>${MONITOR_STDERR}</string>
</dict>
</plist>
`;
}

// Scheduler names are not sandboxed by HOME. Fixtures disable OS mutations
// explicitly (ADR-021); real failures retain their diagnostic text.
const launchctlDisabled = () => process.env.RSP_NO_LAUNCHCTL === '1';

function launchctl(...args) {
  if (launchctlDisabled()) return { ok: true, err: '' };
  try {
    execFileSync('launchctl', args, { stdio: ['ignore', 'ignore', 'pipe'] });
    return { ok: true, err: '' };
  } catch (e) {
    const err = (e.stderr ? e.stderr.toString() : '').trim() || e.message || 'unknown error';
    return { ok: false, err };
  }
}

// Verify registration instead of inferring it from bootstrap exit status.
function isLaunchdLoaded() {
  if (launchctlDisabled()) return true; // tests do not touch real launchd; treat install as registered
  try {
    if (execFileSync('launchctl', ['list'], { encoding: 'utf8' }).includes(MONITOR_LABEL)) return true;
  } catch { /* fall through to print */ }
  return launchctl('print', `gui/${process.getuid()}/${MONITOR_LABEL}`).ok;
}

// Write down exactly what we scheduled, so the prompt hook can verify it later with plain
// fs checks — no launchctl, no crontab, nothing that costs a subprocess on the prompt path.
function writeMonitorMeta(secs, node = process.execPath, scheduler = process.platform === 'darwin' ? 'launchd' : 'cron') {
  const temporary = `${MONITOR_META_PATH}.${process.pid}.tmp`;
  try {
    fs.mkdirSync(STABLE_DIR, { recursive: true });
    fs.writeFileSync(temporary, `${JSON.stringify({
      node,
      script: MONITOR_SCRIPT,
      intervalSec: secs,
      scheduler,
      // The launchd label, so the liveness check can authoritatively ask the scheduler "are you loaded?"
      // WITHOUT importing this module (which would cycle through health.mjs). ADR-021.
      label: MONITOR_LABEL,
      scheduledAt: new Date().toISOString(),
    }, null, 2)}\n`);
    fs.renameSync(temporary, MONITOR_META_PATH);
  } finally { fs.rmSync(temporary, { force: true }); }
}

export function installMonitor() {
  const secs = interval();
  if (!fs.existsSync(MONITOR_SCRIPT)) {
    return { ok: false, how: 'none', why: `runtime not installed — run a patch target's \`install\` first (missing ${MONITOR_SCRIPT})` };
  }
  // Resolve the interpreter ONCE and use the same value for the plist/cron entry AND the recorded
  // meta, so the liveness check verifies the same node the scheduler runs (ADR-021).
  const { node } = resolveStableNode();

  if (process.platform === 'darwin') {
    writeMonitorMeta(secs, node);
    fs.mkdirSync(path.dirname(PLIST), { recursive: true });
    fs.writeFileSync(PLIST, plistBody(secs, node));

    // Use bootstrap, then verify actual registration; a successful command alone
    // did not prove registration with the older load/unload interface.
    const domain = `gui/${process.getuid()}`;
    launchctl('bootout', `${domain}/${MONITOR_LABEL}`); // drop any previous definition (best-effort)
    launchctl('unload', PLIST);                          // legacy fallback for very old macOS (best-effort)
    let r = launchctl('bootstrap', domain, PLIST);
    // Pre-bootstrap macOS (< 10.11) has no `bootstrap` — fall back to `load` only there.
    if (!r.ok && /unrecognized|unknown|usage:/i.test(r.err)) {
      r = launchctl('load', PLIST);
    }
    if (!isLaunchdLoaded()) {
      return {
        ok: false,
        how: 'launchd',
        secs,
        where: PLIST,
        why: `agent did not register with launchd${r.ok ? '' : `: ${r.err}`}\n    the monitor is NOT scheduled — the patches will not be re-applied between sessions.\n    retry:  launchctl bootstrap ${domain} ${PLIST}`,
      };
    }
    return { ok: true, how: 'launchd', secs, where: PLIST };
  }

  if (process.platform === 'linux') {
    if (usesUserMonitor() || hasUserMonitorFiles() || userManagerAvailable()) {
      const result = installUserMonitor({ node, script: MONITOR_SCRIPT, stderr: MONITOR_STDERR, secs });
      if (!result.ok) return result;
      try { writeMonitorMeta(secs, node, 'systemd-user'); }
      catch (error) { return { ...result, ok: false, why: `user timer active, ownership metadata failed: ${error.message}; cron preserved` }; }
      // Remove only our old cron entry after the native timer has been verified.
      // Other jobs and the system cron service remain untouched.
      try {
        const current = readCrontab();
        if (current.includes(CRON_TAG)) writeCrontab(cronWithout(current));
      } catch (error) { return { ...result, ok: false, why: `user timer active, but old monitor cron removal failed: ${error.message}` }; }
      return result;
    }
    // cron granularity is 1 minute; anything finer is pointless here.
    const mins = Math.max(1, Math.round(secs / 60));
    writeMonitorMeta(mins * 60, node, 'cron');
    const spec = mins === 1 ? '* * * * *' : `*/${mins} * * * *`;
    const line = `${spec} "${node}" "${MONITOR_SCRIPT}" >>"${MONITOR_STDERR}" 2>&1 ${CRON_TAG}`;
    const next = `${cronWithout(readCrontab())}\n${line}`.replace(/^\n/, '');
    try { writeCrontab(next); } catch (e) { return { ok: false, how: 'cron', why: e.message }; }
    const cron = launchctlDisabled() ? { state: 'running' } : cronServiceState();
    if (cron.state !== 'running') return { ok: false, how: 'cron', secs: mins * 60, where: 'crontab',
      why: `entry registered but ${cron.reason}; automatic execution is not verified. Existing service masks were preserved.` };
    return { ok: true, how: 'cron', secs: mins * 60, where: 'crontab' };
  }

  return {
    ok: false,
    how: 'manual',
    why: `unsupported platform (${process.platform}) — schedule this yourself every ${secs}s:\n    ${process.execPath} ${MONITOR_SCRIPT}`,
  };
}

export function uninstallMonitor() {
  let result = { removed: false, how: 'manual' };
  try {
    if (process.platform === 'darwin') {
      const existed = fs.existsSync(PLIST);
      launchctl('bootout', `gui/${process.getuid()}/${MONITOR_LABEL}`);
      launchctl('unload', PLIST);
      if (existed) fs.rmSync(PLIST, { force: true });
      result = { removed: existed, how: 'launchd', where: PLIST };
    } else if (process.platform === 'linux') {
      const cur = readCrontab(); // preserve unknown jobs and ownership metadata on failure
      if (usesUserMonitor() || hasUserMonitorFiles()) {
        result = uninstallUserMonitor();
        if (result.why) return result;
      } else result = { removed: false, how: 'cron' };
      if (cur.includes(CRON_TAG)) {
        writeCrontab(cronWithout(cur));
        result = { removed: true, how: result.how };
      }
    }
    fs.rmSync(MONITOR_META_PATH, { force: true });
    fs.rmSync(HEARTBEAT_PATH, { force: true });
    return result;
  } catch (error) { return { ...result, removed: false, why: error.message }; }
}

// Inspect actual scheduler commands so a vanished interpreter is detectable.
export function recordedNode() {
  try {
    if (process.platform === 'darwin') {
      const m = fs.readFileSync(PLIST, 'utf8').match(/<string>([^<]*node)<\/string>/);
      return m ? m[1] : null;
    }
    if (usesUserMonitor()) return recordedUserCommand().node || null;
    const m = readCrontab().split('\n').find((l) => l.includes(CRON_TAG))?.match(/"([^"]+)"/);
    return m ? m[1] : null;
  } catch { return null; }
}

// Detect moved scripts even when scheduler registration survives.
export function recordedScript() {
  try {
    if (process.platform === 'darwin') {
      const m = fs.readFileSync(PLIST, 'utf8').match(/<string>([^<]*\.mjs)<\/string>/);
      return m ? m[1] : null;
    }
    if (usesUserMonitor()) return recordedUserCommand().script || null;
    const m = readCrontab().split('\n').find((l) => l.includes(CRON_TAG))?.match(/"([^"]+\.mjs)"/);
    return m ? m[1] : null;
  } catch { return null; }
}

// SessionStart/install repair missing registration, interpreter or moved script.
// A deliberate uninstall is never resurrected.
export function healMonitor() {
  // Never installed → nothing to heal (don't resurrect a monitor the user deliberately removed).
  let meta;
  try { meta = JSON.parse(fs.readFileSync(MONITOR_META_PATH, 'utf8')); } catch { return { healed: false }; }
  if (!meta?.script) return { healed: false };

  const sched = monitorScheduled();
  const node = recordedNode();
  const nodeGone = node ? !fs.existsSync(node) : false;
  const script = recordedScript();
  const scriptMoved = !!script && script !== MONITOR_SCRIPT;

  if (sched.scheduled && !nodeGone && !scriptMoved) return { healed: false };

  const reason = !sched.scheduled ? 'not-loaded' : nodeGone ? 'node-interpreter-gone' : 'script-moved';
  const r = installMonitor();
  return { healed: !!r.ok, reason, from: script, to: MONITOR_SCRIPT, why: r.ok ? undefined : r.why };
}

// Prompts call this only for a diagnosed recoverable registration/path fault.
// Scheduler uncertainty stays report-only; a later tick proves execution.
export function recoverMonitor() {
  let meta;
  try { meta = JSON.parse(fs.readFileSync(MONITOR_META_PATH, 'utf8')); } catch { return { attempted: false, recovered: false, reason: 'not-installed' }; }
  if (!meta?.script) return { attempted: false, recovered: false, reason: 'not-installed' };
  const r = installMonitor();
  return { attempted: true, recovered: !!r.ok, why: r.ok ? undefined : r.why };
}

/** The crash launchd/cron captured for a job that died before it could log — for instrumentation. */
export function readMonitorStderr(max = 800) {
  try {
    const s = fs.readFileSync(MONITOR_STDERR, 'utf8').trim();
    return s ? s.slice(-max) : '';
  } catch { return ''; }
}

/** Drop the captured-crash file once we have surfaced it, so an old crash is not re-announced forever. */
export function clearMonitorStderr() {
  try { fs.rmSync(MONITOR_STDERR, { force: true }); } catch { /* best-effort */ }
}

export function monitorScheduled() {
  const node = recordedNode();
  const nodeOk = node ? fs.existsSync(node) : true;
  const script = recordedScript();
  const stale = node && !nodeOk
    ? `scheduled node interpreter is GONE (${node}) — every run fails silently; re-run \`monitor install\``
    : (script && script !== MONITOR_SCRIPT
      ? `scheduled job points at a STALE script (${script}) — it is not the current one; re-run \`monitor install\``
      : null);

  if (process.platform === 'darwin') {
    if (!fs.existsSync(PLIST)) return { scheduled: false, how: 'launchd' };
    let loaded = false;
    try { loaded = execFileSync('launchctl', ['list'], { encoding: 'utf8' }).includes(MONITOR_LABEL); } catch { /* ignore */ }
    return { scheduled: loaded, how: 'launchd', where: PLIST, node, stale };
  }
  if (process.platform === 'linux') {
    if (usesUserMonitor()) {
      const state = userMonitorState();
      return { scheduled: state.loaded === true, how: 'systemd-user',
        where: path.join(USER_UNIT_DIR, USER_TIMER), node, stale: stale || state.reason };
    }
    return { scheduled: readCrontab().includes(CRON_TAG), how: 'cron', where: 'crontab', node, stale };
  }
  return { scheduled: false, how: 'manual' };
}

export function lastRun() {
  try {
    const lines = fs.readFileSync(MONITOR_LOG, 'utf8').trim().split('\n').filter(Boolean);
    return lines.length ? lines[lines.length - 1] : null;
  } catch { return null; }
}
