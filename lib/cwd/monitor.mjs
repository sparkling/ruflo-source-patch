// Monitor: short-lived scheduled reapplication between SessionStart hooks.
// Writes only changed bytes. Actions: install | uninstall | status | run | check.
// The read-only check fails on drift; absent optional packages remain watched.

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { inspect, scanUncoveredBuilds } from './patch-library.mjs';
import { inspectPlugins, pluginNotApplicable } from '../plugin-registry.mjs';
import { readState, acquirePatchMutationLock, missingAllTargets } from './state.mjs';
import { recordProblems, isProblem, addProblems } from './problems.mjs';
import { beat, monitorHealthProblems } from './health.mjs';
import { retirementProblems } from '../retirement-regression.mjs';
import { stableLibDrift, stableLibSourceKind } from './stable.mjs';
import { incrementalObservation, incrementalReapply, unchangedResult } from './incremental-reapply.mjs';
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
// EX_TEMPFAIL is accepted by the Linux user service for an expected Codex-busy
// deferral. The direct monitor command remains nonzero and the log keeps the
// held files visible, while systemd does not misclassify safe deferral as a
// crashed monitor.
export const MONITOR_DEFERRED_EXIT = 75;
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

function allModeProblems(state) {
  const missing = missingAllTargets(state);
  return [...(missing.length ? [`all-mode adoption incomplete: ${missing.join(', ')}`] : []), ...retirementProblems(state)];
}

export function runOnce() {
  let observation;
  const release = acquirePatchMutationLock({ observe: () => {
    observation = incrementalObservation(readState(), { monitor: true }); return observation.settled;
  } });
  if (release === null) {
    beat();
    recordProblems(observation.log);
    return { ...unchangedResult(observation), skipped: false };
  }
  try {
    beat();
    const result = incrementalReapply({ monitor: true });
    for (const line of result.log) appendLog(line);
    recordProblems(result.log.filter(isProblem));
    return { ...result, skipped: false };
  } finally { release(); }
}

// npm otherwise seeds a new compile cache in each tick's private scratch.
export function monitorEnvironment(scratch, env = process.env) {
  Object.assign(env, { TMPDIR: scratch, TMP: scratch, TEMP: scratch });
  if (!env.NODE_COMPILE_CACHE) env.NODE_DISABLE_COMPILE_CACHE ??= '1';
}

// The service manager may provide a RAM-backed default. Use a short private
// path for the temporary sockets created by qualification probes.
export function monitorScratch(home = HOME_BASE) {
  const root = path.join(home, '.rsp');
  fs.mkdirSync(root, { recursive: true, mode: 0o700 });
  const stat = fs.lstatSync(root);
  if (!stat.isDirectory() || stat.uid !== process.getuid() || stat.mode & 0o077 ||
      fs.realpathSync(root) !== root || /^\/(?:private\/)?tmp(?:\/|$)/.test(root) ||
      !/^\/dev\//m.test(execFileSync('/bin/df', ['-P', root], { encoding: 'utf8' })))
    throw Error('Monitor requires private disk scratch at ~/.rsp');
  return fs.mkdtempSync(path.join(root, 'm'));
}

// Keep inventory and composition in one timer activation. Only full mode owns
// npm maintenance, daemon recovery and release discovery after this boundary.
export function scheduledComposition(config, shared, {
  compose = runOnce, report = recordProblems, append = addProblems, log = appendLog,
} = {}) {
  const limited = Boolean(shared) && config?.runtimeMode === 'shared-only';
  if (limited && config.composeInstalled !== undefined && typeof config.composeInstalled !== 'boolean')
    throw Error('Invalid composeInstalled setting');
  if (limited && !config.composeInstalled) {
    report(shared.problems);
    return shared.problems.length ? 1 : 0;
  }
  const result = compose();
  if (shared?.problems.length) append(shared.problems);
  log(`PATCH-COMPOSE patched=${result.patched} incomplete=${result.incomplete} errors=${result.errors} observed=${!!result.observed}`);
  let acceptedAdvisories = true;
  if (limited) {
    // An available release alone does not mean an installed patch failed.
    // Require the exact inventory evidence behind each advisory.
    const notices = new Set();
    if (/^[a-f0-9]{40}$/.test(shared.codexUpstream?.revision))
      notices.add('Codex Ruflo marketplace revision available for maintenance: ' + shared.codexUpstream.revision);
    if (shared.ownerBundle === 'verified' && shared.ruflo && shared.registry) {
      for (const name of ['ruflo', '@claude-flow/cli']) if (shared.registry[name])
        notices.add(name + ' latest ' + shared.registry[name] + ', installed ' + shared.ruflo);
    }
    if (shared.problems.some(line => !notices.has(line))) acceptedAdvisories = false;
  }
  if (result.deferred && acceptedAdvisories) {
    log('PATCH-COMPOSE deferred: active Codex readers keep the affected files unchanged; retry remains scheduled');
    return MONITOR_DEFERRED_EXIT;
  }
  if (result.incomplete || result.errors || result.skipped || !acceptedAdvisories) return 1;
  return 0;
}

// ─── drift check (no writes) ─────────────────────────────────────────────────
export function checkDrift() {
  const state = readState();
  const observation = incrementalObservation(state, { monitor: true });
  if (observation.settled) {
    const units = observation.units;
    return { installed: [...state.patchTargets, ...state.pluginTargets],
      drifting: observation.log, notApplicable: observation.notApplicable,
      staleLib: units['maintenance:stable'].value.drift,
      stableLibSource: stableLibSourceKind(),
      uncovered: units['maintenance:uncovered'].value.errors,
      observed: true, healthy: observation.healthy };
  }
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
