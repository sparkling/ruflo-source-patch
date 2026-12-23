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

// Discovery also selects the marketplace copy. A held cache write must
// not leave that copy free to advance under the same running clients.
function marketplaceMember(target, home) {
  const custom = process.env.RSP_RUFLO_CODEX_MARKETPLACE;
  if (custom && target.startsWith(path.resolve(custom, 'plugins') + path.sep)) return true;
  if (!target.includes('/marketplaces/ruflo/plugins/')) return false;
  for (const root of [path.join(home, '.codex'), process.env.RSP_CODEX_HOME, process.env.CODEX_HOME]) {
    if (!root) continue;
    for (const parent of ['.tmp', 'plugins']) {
      if (target.startsWith(path.resolve(root, parent, 'marketplaces/ruflo/plugins') + path.sep)) return true;
    }
  }
  return false;
}

// Both the source and any sibling backup or additive file affect loaded hooks.
// Test before creating even the temporary file. Do not cache permission to write.
export function guardBundleWrite(file) {
  const target = path.resolve(file);
  const cache = target.includes('/plugins/cache/ruflo/');
  if (!cache && !target.includes('/marketplaces/ruflo/plugins/') && !process.env.RSP_RUFLO_CODEX_MARKETPLACE) return;
  // Resolve at the writer, without initializing discovery when pristine.mjs loads.
  const home = process.env.RUFLO_SOURCE_PATCH_HOME || os.userInfo().homedir;
  if (!cache && !marketplaceMember(target, home)) return;
  if (cache && target.startsWith(path.join(home,'.claude/plugins/cache/ruflo/'))) {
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
