// Brain #610. The scheduler owns the channel. Bind one non-older resolution
// before npx can replace a host, stamp identity or invoke the older Spine.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const updateMarker = 'ruflo-source-patch (stuinfla/ruvnet-brain#610)';
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const pristine = '8544ceaa76e7c418ffd7e24b2f09e3aac12f240e4f1c0984b465af1e17882525';
const policy = 'd845b24d072d5c8c376cb33ba24196cea725b755714b08520b483edb0f957e30';
const anchor = '  return { executable: fs.existsSync(adjacent) ? adjacent : name,';
const comparator = "import { cmpVersion } from './developer-update-policy.mjs';\n";

function forwardTarget(home, adjacent) {
  const defer = reason => { throw Error('automatic update deferred: ' + reason); };
  const root = process.env.RUVNET_BRAIN_HOME || path.join(home, '.cache', 'ruvnet-brain');
  const active = path.join(root, 'active.json');
  const valid = v => typeof v === 'string' && v.length <= 128
    && /^(?:0|[1-9]\d{0,14})(?:\.(?:0|[1-9]\d{0,14})){2}(?:-[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)*)?$/.test(v)
    && v.split(/-(.*)/)[1]?.split('.').every(p => !/^\d+$/.test(p) || /^(?:0|[1-9]\d{0,14})$/.test(p)) !== false;
  if (!path.isAbsolute(adjacent) || !fs.existsSync(adjacent)) defer('native npx unavailable');
  const probe = spawnSync(path.join(path.dirname(adjacent), 'npm'),
    ['view', 'ruvnet-brain@latest', 'version', '--json', '--prefer-online'],
    { encoding: 'utf8', maxBuffer: 65536, stdio: ['ignore', 'pipe', 'pipe'] });
  if (probe.error || probe.status !== 0) defer('npm latest lookup failed');
  let target, current;
  try {
    target = JSON.parse(probe.stdout);
    if (Array.isArray(target) && target.length === 1) [target] = target;
    current = JSON.parse(fs.readFileSync(active, 'utf8')).version;
  } catch { defer('npm latest or active identity unavailable'); }
  if (!valid(current) || !valid(target)) defer('unverified npm latest or active version');
  if (cmpVersion(target, current) < 0) defer('npm latest ' + target + ' is older than active ' + current);
  return 'ruvnet-brain@' + target;
}

const replacement = `  // ${updateMarker}
  if (packageTarget === 'ruvnet-brain@latest' && args.includes('--update')) {
    packageTarget = (${forwardTarget.toString()})(home, adjacent);
  }
${anchor}`;
export const automaticSource = source => source.includes('export function automaticInvocation(') || source.includes(updateMarker);
export const reverseAutomatic = source => source.replace(comparator, '').replace(replacement, anchor);
export const automaticPatched = source => source.includes(updateMarker) && source.startsWith(comparator)
  && source.includes(replacement) && sha(reverseAutomatic(source)) === pristine;

export function patchAutomatic(source) {
  if (automaticPatched(source)) return { next: source, applied: [], missing: [] };
  if (sha(source) !== pristine || source.split(anchor).length !== 2)
    return { next: source, applied: [], missing: ['reviewed-automatic-update'] };
  return { next: comparator + source.replace(anchor, () => replacement), applied: ['brain-host-recovery'], missing: [] };
}

export function verifyAutomatic(file, source) {
  const helper = path.join(path.dirname(file), 'developer-update-policy.mjs');
  if (fs.realpathSync(file) !== file || fs.realpathSync(helper) !== helper ||
      sha(fs.readFileSync(helper)) !== policy || patchAutomatic(source).missing.length)
    throw Error('Unverified Brain automatic update source or comparator');
}
