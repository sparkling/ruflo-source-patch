#!/usr/bin/env node
// The scheduled job body (launchd / cron invoke THIS).
//
// Short-lived on purpose: re-apply the installed target set, log only if it actually
// had to repair something, exit. Steady state is a few stats and no writes.

import fs from 'node:fs';
import { scheduledComposition, appendLog, monitorScratch, monitorEnvironment } from './monitor.mjs';
import { recordProblems, addProblems } from './problems.mjs';
import { recoverStaleWriters } from './stale-writer.mjs';
import { beat } from './health.mjs';

try {
  beat();
  const { packageMaintenanceStatus, runPackageMaintenance } = await import('./package-maintenance.mjs');
  const { config } = packageMaintenanceStatus();
  let shared;
  if (config?.enabled && config.runtimeMode) {
    if (!['shared-only', 'shared-and-normal'].includes(config.runtimeMode)) throw Error('Invalid runtime mode');
    const scratch = monitorScratch();
    monitorEnvironment(scratch);
    process.once('exit', () => {
      try { fs.rmdirSync(scratch); }
      catch { appendLog(`Retained monitor scratch for inspection: ${scratch}`); }
    });
    const { checkSharedRuntime } = await import('./shared-runtime.mjs');
    shared = checkSharedRuntime({ npm: config.npm, manageClaude: config.manageClaudeRoutes === true,
      codexMarketplace: config.codexMarketplace });
    appendLog(`SHARED-RUNTIME Ruflo ${shared.ruflo} Brain ${shared.brain} repaired ${shared.repaired} removed ${shared.removed.length} findings ${shared.problems.length}`);
  }
  const status = scheduledComposition(config, shared);
  if (shared && config.runtimeMode === 'shared-only') process.exit(status);
  // Full mode must still run recovery, maintenance and release discovery.
  if (status) process.exitCode = status;

  // AUTO-RESTART STALE MEMORY WRITERS (ADR-023). A ruflo MCP client / daemon still running
  // pre-patch memory code can flush a stale image back over a healthy .swarm/memory.db —
  // the exact tear that hit semantic-product-mock, and one the in-file lock cannot stop
  // because the stale process never loaded it. SIGTERM only a stale daemon so it reloads patched.
  // MCP clients are detected but never killed: this detached process cannot reconnect their host
  // stdio transport. RSP_NO_STALE_WRITER_KILL turns daemon recovery off too (detection remains).
  //
  // A deferred stale MCP is pushed into the shared problem feed so the user can perform the
  // controlled reconnect inside the exact owning session without losing the transport first.
  try {
    const rec = recoverStaleWriters();
    for (const line of rec.log) appendLog(line);
    const deferredMcp = rec.detected.filter((w) => w.kind !== 'daemon' && w.severity === 'pre-patch');
    if (deferredMcp.length) {
      addProblems([
        `ruflo-source-patch deferred ${deferredMcp.length} stale MCP client(s): pid ${deferredMcp.map((w) => w.pid).join(', ')}`,
        'The monitor did NOT kill them because it cannot reconnect their host stdio transport.',
        'Reconnect Ruflo in each affected host session before relying on newly patched memory bytes.',
      ]);
    }
  } catch (e) { try { appendLog(`WARN stale-writer recovery failed: ${e && e.message ? e.message : e}`); } catch { /* log is best-effort */ } }

  // Owner-opted-in npm/npx hygiene; no new daemon or learning job.
  try {
    const maintenance = runPackageMaintenance();
    if (maintenance.status === 'failed') {
      appendLog(`WARN package maintenance failed: ${maintenance.error}`);
      addProblems([`npm/npx maintenance failed: ${maintenance.error}`]);
    } else if (maintenance.status === 'passed') {
      appendLog(`PACKAGE-MAINTENANCE npm ${maintenance.npmVersion}; removed ${maintenance.removed.length} expired/obsolete caches`);
    }
  } catch (error) {
    appendLog(`WARN package maintenance failed: ${error.message}`);
    addProblems([`npm/npx maintenance failed: ${error.message}`]);
  }

  // SELF-UPDATE, at the END of the tick and never before it.
  //
  // This is the ONLY thing that carries a new supersession predicate (or a fix to the patcher itself) to
  // a machine, and it has to be here rather than on the SessionStart hook: sessions run for days, and a
  // patch that upstream's restructuring has turned from redundant into actively WRONG would keep being
  // re-applied every 5 minutes until someone restarted Claude Code.
  //
  // Immutable TAGS only, forward only. The child rewrites ~/.ruflo-source-patch/lib while this process
  // already holds its modules in memory, so the new code takes effect on the NEXT tick, not this one.
  const { selfUpdate } = await import('./update-check.mjs');
  const u = await selfUpdate();
  if (u.updated) {
    appendLog(`SELF-UPDATE ${u.from} -> ${u.to} (immutable tag) — effective next tick`);
    // A package update does not settle unrelated stale-MCP/maintenance findings.
    // The next ordinary inspection replaces the feed with fresh evidence.
  } else if (u.reconciled) {
    appendLog(`SELF-UPDATE reconciled incomplete all-mode adoption at ${u.to} (immutable tag)`);
  } else if (u.error) {
    const problem = `self-update${u.to ? ` to ${u.to}` : ''} failed (${u.error}); installed state requires verification`;
    appendLog(`WARN ${problem}`);
    addProblems([problem]);
  }
} catch (err) {
  // A heartbeat proves the job started. Signal a failed tick to its scheduler too.
  process.exitCode = 1;
  try { appendLog(`ERROR monitor tick failed: ${err && err.stack ? err.stack.split('\n')[0] : err}`); } catch { /* log is best-effort */ }
  try { recordProblems([`monitor tick failed: ${err && err.message ? err.message : err}`]); } catch { /* so is the note */ }
}

process.exit(process.exitCode ?? 0);
