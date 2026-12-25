#!/usr/bin/env node
// SessionStart hook body (runs from the stable copy at
// ~/.ruflo-source-patch/lib/cwd/session-start.mjs).
//
// Ordinary starts reapply the installed target set. On shared-only hosts with
// scheduled composition, a structured start checks it without entering the writer.
//
// SILENT ON SUCCESS, LOUD ON TROUBLE. It used to be silent unconditionally, which meant a
// patch that had stopped applying — because upstream reworded an anchor, or replaced the
// file wholesale — produced NO signal anywhere a human actually looks. The monitor writes
// it to ~/.ruflo-source-patch/monitor.log, and nobody reads a log file. A patch that
// silently does nothing while `status` still reports "installed" is precisely the failure
// this project exists to prevent; it must not be how the project itself fails.
//
// Claude Code surfaces a SessionStart hook's stdout, so this is the one channel that
// reliably reaches you. It stays quiet in the steady state (which is nearly always) and
// speaks only when an edit could not be applied, a vendor file changed under us, or a file
// was skipped.

import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// Only a private read-only probe has a deadline. A hung filesystem walk,
// synchronous proof check or stale-writer probe must not occupy Orca's 60s
// initialize window. Never cancel or background an ordinary patch writer.
const self = fileURLToPath(import.meta.url);
const structured = process.env.ORCA_STRUCTURED_SESSION === '1' && !!process.env.ORCA_AGENT_SESSION_ID?.trim();
const note = message => console.log('[ruflo-source-patch] ' + message);
const ordinary = 'rsp:ordinary-startup';
const observing = structured && process.argv[2] === '--observe-structured';

if (structured && !observing) {
  const result = spawnSync(process.execPath, [self, '--observe-structured'], {
    stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8', timeout: 12000, killSignal: 'SIGKILL',
  });
  if (result.error || result.status !== 0) {
    const reason = result.error?.code === 'ETIMEDOUT' ? 'timed out after 12s' : 'failed';
    note('Read-only observation ' + reason + '. Patch health unverified. Check monitor.log. No repair attempted.');
    process.exit(0);
  }
  if (result.stdout !== ordinary) {
    if (result.stdout) process.stdout.write(result.stdout);
    process.exit(0);
  }
}

async function observeStartup() {
  const { STABLE_DIR, STABLE_LIB } = await import('./paths.mjs');
  const { packageMaintenanceConfig } = await import('./package-maintenance.mjs');
  let config;
  try {
    config = packageMaintenanceConfig();
    if (typeof config?.enabled !== 'boolean' || (config.enabled &&
        (!['shared-only', 'shared-and-normal'].includes(config.runtimeMode) ||
         (config.runtimeMode === 'shared-only' && typeof config.composeInstalled !== 'boolean')))) throw Error();
  } catch {
    note('Maintenance configuration unreadable. Patch health unverified. No repair attempted.');
    return;
  }
  if (!config?.enabled || config.runtimeMode !== 'shared-only' || !config.composeInstalled) {
    process.stdout.write(ordinary);
    return;
  }

  const { publishedLibRoot } = await import('./stable.mjs');
  const manifest = path.join(STABLE_DIR, 'lib-source.json');
  const before = fs.readFileSync(manifest);
  const root = publishedLibRoot();
  if (root === STABLE_LIB || path.join(root, 'cwd/session-start.mjs') !== self) throw Error();
  try {
    const { incrementalObservation } = await import('./incremental-reapply.mjs');
    const { readState } = await import('./state.mjs');
    const status = incrementalObservation(readState(), { monitor: true });
    if (!status.settled || !status.healthy) {
      const pending = status.proof?.pending;
      note(`Read-only startup. Settled=${status.settled}, healthy=${status.healthy}, changed inputs=${status.changed.length}, ` +
        `findings=${status.log.length}, pending files=${pending?.files.length ?? 0}, owner groups=${pending?.owners.length ?? 0}. ` +
        'See source-health.json and monitor.log. No repair attempted at startup.');
    }
  } catch { note('Read-only startup. Source health unavailable. No repair attempted.'); }
  try {
    const shared = JSON.parse(fs.readFileSync(path.join(STABLE_DIR, 'shared-runtime.json'), 'utf8'));
    if (!Number.isFinite(Date.parse(shared.at)) || !Array.isArray(shared.problems)) throw Error();
    if (shared.problems.length) note(`Shared monitor at ${new Date(shared.at).toISOString()} reports ${shared.problems.length} finding(s). See shared-runtime.json.`);
  } catch { note('Shared monitor result unavailable. Check monitor.log.'); }
  try {
    const { monitorHealthProblems } = await import('./health.mjs');
    for (const problem of monitorHealthProblems()) note(problem);
  } catch { note('Monitor liveness unverified. Check monitor.log.'); }
  await reportDetectors();
  if (publishedLibRoot() !== root || !fs.readFileSync(manifest).equals(before)) throw Error();
}

if (observing) {
  try { await observeStartup(); }
  catch { note('Publication unverified or changing. Patch health unverified. No repair attempted.'); }
  process.exit(0);
}

// Only ordinary starts import the writer and update the shared problem record.
try { process.stdin.resume(); process.stdin.on('data', () => {}); } catch { /* ignore */ }
const { reapply, problemsIn } = await import('./commands.mjs');
const { recordProblems, rebaselineGuidance, isRetirement } = await import('./problems.mjs');

function applyOnStart() {
  const r = reapply({ observe: true });
  const problems = r ? problemsIn(r) : [];

  // A RETIREMENT gets its own, calm channel — announced ONCE and never again, because retirement is
  // terminal: the target is out of state.json, so the next session re-applies nothing and says nothing.
  // That is the entire point. The old behaviour was a `skip:upstream-owns-it` warning that fired every
  // single session and could never resolve itself, and a banner that always cries wolf is a banner
  // people stop reading.
  const retirements = (r?.log ?? []).filter(isRetirement);
  if (retirements.length) {
    console.log([
      '[ruflo-source-patch] a patch RETIRED itself — upstream now does this, and the replacement was verified HERE:',
      ...retirements.map((l) => `  ${l}`),
    ].join('\n'));
  }

  // Keep the shared record in step with what we just found — including CLEARING it when a
  // problem is gone, so the prompt notifier doesn't keep warning about something fixed.
  recordProblems(problems);

  if (problems.length) {
    const lines = [
      '[ruflo-source-patch] ATTENTION — a patch may no longer be doing anything:',
      ...problems.slice(0, 8).map((p) => `  ${p}`),
    ];
    if (problems.length > 8) lines.push(`  … and ${problems.length - 8} more`);
    lines.push('  Check:  npx github:sparkling/ruflo-source-patch monitor check');
    lines.push('  Detail: npx github:sparkling/ruflo-source-patch <target> status');
    // A re-baseline is the one failure mode with no automated guard, so it gets INSTRUCTIONS rather
    // than a warning — and the reader of this text is usually an agent, which can act on them.
    lines.push(...rebaselineGuidance(problems));
    // stdout, not stderr: Claude Code surfaces a hook's stdout back to the user.
    console.log(lines.join('\n'));
  }
}

try {
  applyOnStart();
} catch (err) {
  // The hook must not block session startup, but a fail-closed mutation lock (or unreadable desired
  // state) must not look like a successful re-apply. Persist and surface the same actionable signal
  // the ordinary incomplete-patch path produces.
  const problem = `error SessionStart re-apply failed: ${err?.message || err}`;
  try { recordProblems([problem]); } catch { /* stdout below is still the primary channel */ }
  console.log([
    '[ruflo-source-patch] ATTENTION — installed patches were not re-applied:',
    `  ${problem}`,
    '  Check:  npx github:sparkling/ruflo-source-patch monitor check',
  ].join('\n'));
}

// NO update check here, deliberately. It belongs on the MONITOR TICK (see update-check.mjs): this hook
// fires only when a session STARTS, and sessions run for days — so an update gated on it would leave a
// patch that upstream has since invalidated re-applying itself, every 5 minutes, for a week. That is the
// exact gap the monitor exists to close, and putting the update here would reopen it.

// Both paths report stray state and stale writers. Cleanup and repair belong
// to their respective owners. Detector failure never triggers a write.
async function reportDetectors() {
  try {
    const { strayStateDirs } = await import('./cleanup.mjs');
    const strays = strayStateDirs(process.cwd());
    if (strays.length) {
      const rel = strays.map((d) => d.replace(`${process.cwd()}/`, ''));
      console.log([
        `[ruflo-source-patch] ${strays.length} STRAY state dir(s) — an unpatched cwd anchor is still leaking:`,
        ...rel.slice(0, 5).map((d) => `  ${d}`),
        ...(rel.length > 5 ? [`  … and ${rel.length - 5} more`] : []),
        '  These hold state written from a drifted cwd, which nothing will ever read again (ruvnet/ruflo#2633).',
        '  Inspect them before removing: they may hold the only copy of a neural checkpoint or a split memory.db.',
        '  Then: npx github:sparkling/ruflo-source-patch cleanup',
      ].join('\n'));
    }
  } catch { if (observing) note('Stray state check unavailable.'); }
  try {
    const { staleWriters, describeStaleWriters } = await import('./stale-writer.mjs');
    const stale = staleWriters();
    if (stale.length) console.log(describeStaleWriters(stale).join('\n'));
  } catch { if (observing) note('Stale writer check unavailable.'); }
}

await reportDetectors();
process.exit(0);
