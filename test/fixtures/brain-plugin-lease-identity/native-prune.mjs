// Exact Brain 5.5.0 native pruning and PID reader, upstream b0dc9497c75df8c4d0a869fad6a222dbd1e7b9e4.
// Only directory-size accounting is stubbed; no installer entrypoint or real cache access.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
const dirBytes = () => 0;

export function prunePluginGenerations({
  registryPath = path.join(os.homedir(), '.claude', 'plugins', 'installed_plugins.json'),
  apply = false,
  now = () => Date.now(),
  graceMs = 14 * 24 * 60 * 60 * 1000,
  processIdentity = pluginProcessIdentity,
} = {}) {
  const nothing = (why) => ({ active: [], stale: [], marked: [], removed: [], bytes: 0, staleBytes: 0, cleanupBlocked: [], why });
  let registryRaw;
  let registry;
  try {
    registryRaw = fs.readFileSync(registryPath, 'utf8');
    registry = JSON.parse(registryRaw);
  } catch (e) {
    return nothing(`plugin registry unreadable (${e.code || e.message}) — refusing to remove anything`);
  }
  const active = Object.entries(registry?.plugins || {})
    .filter(([name]) => /^ruvnet-brain@/.test(name))
    .flatMap(([, v]) => (Array.isArray(v) ? v : []))
    .map((e) => e?.installPath)
    .filter((p) => typeof p === 'string' && p);
  if (!active.length) return nothing('no ruvnet-brain install is registered — refusing to remove anything');

  const keep = new Set(active.map((p) => path.resolve(p)));
  const stale = [];
  for (const parent of new Set(active.map((p) => path.dirname(path.resolve(p))))) {
    let names = [];
    try { names = fs.readdirSync(parent); } catch { continue; }
    for (const name of names) {
      const full = path.resolve(parent, name);
      if (keep.has(full)) continue;
      let st;
      try { st = fs.lstatSync(full); } catch { continue; }
      if (st.isSymbolicLink() || !st.isDirectory()) continue;
      if (!fs.existsSync(path.join(full, '.claude-plugin', 'plugin.json'))) continue;
      stale.push({ path: full, version: name, bytes: dirBytes(full) });
    }
  }
  const staleBytes = stale.reduce((n, s) => n + s.bytes, 0);
  if (!apply) return { active, stale, marked: [], removed: [], bytes: 0, staleBytes, cleanupBlocked: [], why: null };

  const marked = [];
  const removed = [];
  const cleanupBlocked = [];
  let freed = 0;
  for (const candidate of stale) {
    const marker = path.join(candidate.path, '.orphaned_at');
    if (!fs.existsSync(marker)) {
      const temporary = `${marker}.tmp.${process.pid}.${crypto.randomBytes(4).toString('hex')}`;
      try {
        fs.writeFileSync(temporary, String(now()), { flag: 'wx', mode: 0o600 });
        fs.renameSync(temporary, marker);
        marked.push(candidate.version);
      } catch {
        try { fs.rmSync(temporary, { force: true }); } catch { /* retain on ambiguity */ }
      }
    }

    let orphanedAt;
    try {
      const markerStat = fs.lstatSync(marker);
      if (!markerStat.isFile() || markerStat.isSymbolicLink()) {
        cleanupBlocked.push({ version: candidate.version, reason: '.orphaned_at is not a trusted file' });
        continue;
      }
      orphanedAt = Number(fs.readFileSync(marker, 'utf8').trim());
      if (!Number.isFinite(orphanedAt) || orphanedAt <= 0) {
        cleanupBlocked.push({ version: candidate.version, reason: '.orphaned_at is malformed' });
        continue;
      }
    } catch {
      cleanupBlocked.push({ version: candidate.version, reason: '.orphaned_at could not be inspected' });
      continue;
    }

    const leaseDir = path.join(candidate.path, '.in_use');
    let leaseCapable = false;
    let leaseNames = [];
    try {
      if (fs.existsSync(leaseDir)) {
        const leaseDirStat = fs.lstatSync(leaseDir);
        if (leaseDirStat.isSymbolicLink() || !leaseDirStat.isDirectory()) {
          cleanupBlocked.push({ version: candidate.version, reason: '.in_use is not a trusted directory' });
          continue;
        }
        leaseCapable = true;
        leaseNames = fs.readdirSync(leaseDir);
      }
    } catch {
      cleanupBlocked.push({ version: candidate.version, reason: '.in_use could not be inspected' });
      continue;
    }

    if (!leaseCapable) {
      if (now() - orphanedAt < graceMs) continue;
      cleanupBlocked.push({ version: candidate.version, reason: 'legacy generation has no liveness lease; refusing destructive cleanup' });
      continue;
    }
    let safeToReap = true;
    for (const leaseName of leaseNames) {
      const leasePath = path.join(leaseDir, leaseName);
      let lease;
      try {
        const leaseStat = fs.lstatSync(leasePath);
        if (!leaseStat.isFile() || leaseStat.isSymbolicLink()) throw new Error('not a trusted file');
        lease = JSON.parse(fs.readFileSync(leasePath, 'utf8'));
        if (!Number.isSafeInteger(lease?.pid) || lease.pid <= 0 || typeof lease?.procStart !== 'string' || !lease.procStart.trim()) {
          throw new Error('malformed');
        }
      } catch {
        cleanupBlocked.push({ version: candidate.version, reason: `lease ${leaseName} is malformed or unreadable` });
        safeToReap = false;
        break;
      }
      const state = processIdentity(lease);
      if (state !== 'dead') {
        cleanupBlocked.push({ version: candidate.version, reason: `lease ${leaseName} is ${state === 'live' ? 'live' : 'ambiguous'}` });
        safeToReap = false;
        break;
      }
      try { fs.rmSync(leasePath); } catch {
        cleanupBlocked.push({ version: candidate.version, reason: `dead lease ${leaseName} could not be removed` });
        safeToReap = false;
        break;
      }
    }
    if (!safeToReap) continue;

    // The host registry can advance while the collector scans. Any byte change invalidates the
    // original authority snapshot; retain every candidate rather than deleting on stale evidence.
    let currentRaw;
    try { currentRaw = fs.readFileSync(registryPath, 'utf8'); } catch { continue; }
    if (currentRaw !== registryRaw) continue;
    try {
      fs.rmSync(candidate.path, { recursive: true });
      removed.push(candidate.version);
      freed += candidate.bytes;
    } catch { /* retained for a later pass */ }
  }
  return {
    active, stale, marked, removed, bytes: freed, staleBytes, cleanupBlocked,
    why: stale.length
      ? 'lease-proven orphan reconciliation; legacy generations receive a 14-day grace and live or ambiguous generations are retained'
      : null,
  };
}

/** Verify the exact PID incarnation recorded by a plugin generation lease. */
function pluginProcessIdentity({ pid, procStart }) {
  try { process.kill(pid, 0); } catch (error) {
    return error?.code === 'ESRCH' ? 'dead' : 'unknown';
  }
  const result = process.platform === 'win32'
    ? spawnSync('powershell.exe', [
      '-NoProfile', '-NonInteractive', '-Command',
      `$p=Get-Process -Id ${pid} -ErrorAction Stop; $p.StartTime.ToUniversalTime().ToString('ddd MMM dd HH:mm:ss yyyy',[Globalization.CultureInfo]::InvariantCulture)`,
    ], { encoding: 'utf8' })
    : spawnSync('ps', ['-p', String(pid), '-o', 'lstart='], {
      encoding: 'utf8', env: { ...process.env, TZ: 'UTC', LC_ALL: 'C', LANG: 'C' },
    });
  if (result.status !== 0 || !String(result.stdout || '').trim()) return 'unknown';
  return String(result.stdout).trim() === procStart.trim() ? 'live' : 'dead';
}

/** Size of a directory tree: irrelevant to the lifetime fixture. */
export { pluginProcessIdentity };
