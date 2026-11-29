// Brain #153: native Linux leases identify a process by /proc start ticks, not ps dates.
import fs from 'node:fs';
import { discover as discoverInstallers } from '../brain-console-lifecycle/discovery.mjs';
import { reviewedBoundary } from '../brain-native/reviewed-source.mjs';

export const NAME = 'brain-plugin-lease-identity';
export const PATCH_MARKER = 'ruflo-source-patch (stuinfla/ruvnet-brain#153 native-lease-identity)';
const PRUNER_START = 'export function prunePluginGenerations(';
const READER_COMMENT = '/** Verify the exact PID incarnation';
const READER_START = 'function pluginProcessIdentity(';
const READER_END = '/** Size of a directory tree';
const PRUNER_HASHES = [
  '8928f2a5e2317455c746dd2ed6bbc8983839c1023cf5ead3333d5812c72a1d54',
  'd47139c13a1347adba86ab1f46d72e19bbd8e320b447d82a8e52d0046b72c4bf', // retained 4.3.8-dev cleanup policy
];
const READER_HASH = 'b893606d77bea9b4d442b10904ed3a18f7f055ee7ee809f50ed016dfb0fe95ad';
export const ANCHOR = `function pluginProcessIdentity({ pid, procStart }) {
  try { process.kill(pid, 0); } catch (error) {
    return error?.code === 'ESRCH' ? 'dead' : 'unknown';
  }
`;
export const REPLACEMENT = ANCHOR + String.raw`  // ${PATCH_MARKER}: compare the native producer's identity representation.
  if (/^\d+$/.test(procStart.trim())) {
    if (process.platform !== 'linux') return 'unknown';
    try {
      const stat = fs.readFileSync('/proc/' + pid + '/stat', 'utf8');
      const end = stat.lastIndexOf(')');
      if (!stat.startsWith(pid + ' (') || end < 0) return 'unknown';
      const started = stat.slice(end + 1).trim().split(/\s+/)[19];
      if (!/^\d+$/.test(started || '')) return 'unknown';
      return started === procStart.trim() ? 'live' : 'dead';
    } catch { return 'unknown'; }
  }
`;
const count = (source, text) => source.split(text).length - 1;
const nativeBoundary = source => count(source, "import fs from 'node:fs';") === 1
  && reviewedBoundary(source, PRUNER_START, READER_COMMENT, PRUNER_HASHES)
  && reviewedBoundary(source, READER_START, READER_END, READER_HASH)
  && count(source, ANCHOR) === 1;
export const hasPatch = source => source.includes(PATCH_MARKER);
export const isPatched = source => count(source, PATCH_MARKER) === 1
  && count(source, REPLACEMENT) === 1 && nativeBoundary(source.replace(REPLACEMENT, ANCHOR));
export function patchSource(source) {
  if (isPatched(source)) return { next: source, applied: [], missing: [] };
  if (hasPatch(source) || !nativeBoundary(source))
    return { next: source, applied: [], missing: ['reviewed-native-plugin-lease-identity'] };
  return { next: source.replace(ANCHOR, REPLACEMENT), applied: ['native-linux-start-ticks'], missing: [] };
}
export const reverseSource = source => isPatched(source) ? source.replace(REPLACEMENT, ANCHOR) : source;
export const discover = () => discoverInstallers({ ownedMarker: PATCH_MARKER, allInstallerVersions: true })
  .filter(file => file.endsWith('/bin/install.mjs'));
export function preflight(files = discover()) {
  const errors = [];
  for (const file of files) try {
    const stat = fs.lstatSync(file);
    if (!stat.isFile() || stat.isSymbolicLink() || !stat.size) throw new Error('unsafe Brain installer');
    if (patchSource(fs.readFileSync(file, 'utf8')).missing.length) throw new Error('unreviewed native lease contract');
  } catch (error) { errors.push(file + ': ' + error.message); }
  return { ok: errors.length === 0, errors };
}
// Retire only after reviewed upstream bytes pass the same identity/cleanup matrix.
// Empty-directory reclamation, the native lease writer and update ownership are unchanged.
export const descriptor = { name: NAME, atomic: true, missingIsIncomplete: true,
  discover, patchSource, hasPatch, isPatched, reverse: reverseSource, preflight };
