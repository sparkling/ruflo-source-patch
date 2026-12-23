import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

function possibleReader(line) {
  const row = /^([A-Z?][A-Za-z0-9<>+-]*)\s+(.+)$/.exec(line.trim());
  if (!row) return true; // Empty or truncated inventory cannot establish idle.
  // A zombie has exited. Sleeping and stopped clients can still resume.
  if (/^Z[<NLsl+]*$/.test(row[1])) return false;
  return /(?:^|\/)codex(?:-app-serve[r]?|-exec|-[a-z0-9_]+-.*)?$/i.test(row[2]);
}

export function requireIdle(processes = execFileSync('/bin/ps',
  ['-ww','-U',String(process.getuid()),'-o','stat=,comm='],{encoding:'utf8'})) {
  if (processes.trim().split('\n').some(possibleReader))
    throw Object.assign(Error('Codex still running. Keep plugin changes pending until workflows have drained'),
      { code: 'RSP_CODEX_BUSY' });
}

// Both the source and any sibling backup or additive file affect loaded hooks.
// Test before creating even the temporary file. Do not cache permission to write.
export function guardBundleWrite(file) {
  const target = path.resolve(file);
  if (!target.includes('/plugins/cache/ruflo/')) return;
  // Resolve at the writer, without initializing discovery when pristine.mjs loads.
  const home = process.env.RUFLO_SOURCE_PATCH_HOME || os.userInfo().homedir;
  if (target.startsWith(path.join(home,'.claude/plugins/cache/ruflo/'))) {
    let parent = path.dirname(target);
    while (!fs.existsSync(parent) && parent !== path.dirname(parent)) parent = path.dirname(parent);
    if (fs.realpathSync(parent) === parent) return;
  }
  const settings = path.join(home,'.ruflo-source-patch/package-maintenance.json');
  let config;
  try { config = JSON.parse(fs.readFileSync(settings,'utf8')); }
  catch (e) { if (e.code === 'ENOENT') return; throw e; }
  if (config.enabled && config.codexMarketplace) requireIdle();
}
