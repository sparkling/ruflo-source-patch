// Brain #570: compare Claude's registered payload against the canonical native cache owner.
import fs from 'node:fs';
import { discover as discoverInstallers } from '../brain-console-lifecycle/discovery.mjs';
import { reviewedBoundary } from '../brain-native/reviewed-source.mjs';

export const NAME = 'brain-plugin-path';
export const PATCH_MARKER = 'ruflo-source-patch (stuinfla/ruvnet-brain#570)';
const START = 'export function claudePluginStatus(';
const ENDS = [
  '// #420 item 4: Claude Code also records per-project installs (scope "local"/"project", keyed by projectPath), and --update',
  '// A plugin version can change without changing anything a running host freezes at boot. Compare',
];
// One identical native function; public 4.7.14 has the earlier next-section label.
// Public 5.0.0, 5.4.1 and 5.5.2 retain the same complete executable boundary.
const NATIVE_HASH = '9ca814bd730fe376318ba681e51c7ac3ff159bdd04063b53e38d94c320592254';
export const ANCHOR = "    const cacheRoot = path.join(realHome, '.claude', 'plugins', 'cache', 'ruvnet-brain', 'ruvnet-brain');";
export const REPLACEMENT = '    // ' + PATCH_MARKER + ': compare both sides in the same canonical namespace.\n'
  + "    const cacheRoot = fs.realpathSync(path.join(realHome, '.claude', 'plugins', 'cache', 'ruvnet-brain', 'ruvnet-brain'));";
const count = (source, text) => source.split(text).length - 1;
const nativeBoundary = source => ['fs', 'os', 'path'].every(name =>
  count(source, "import " + name + " from 'node:" + name + "';") === 1)
  && ENDS.some(end => reviewedBoundary(source, START, end, NATIVE_HASH)) && count(source, ANCHOR) === 1;
export const hasPatch = source => source.includes(PATCH_MARKER);
export const isPatched = source => count(source, PATCH_MARKER) === 1
  && count(source, REPLACEMENT) === 1 && nativeBoundary(source.replace(REPLACEMENT, ANCHOR));
export function patchSource(source) {
  if (isPatched(source)) return { next: source, applied: [], missing: [] };
  if (hasPatch(source) || !nativeBoundary(source))
    return { next: source, applied: [], missing: ['reviewed-native-claude-plugin-path'] };
  return { next: source.replace(ANCHOR, REPLACEMENT), applied: ['canonical-claude-cache-root'], missing: [] };
}
export const reverseSource = source => isPatched(source) ? source.replace(REPLACEMENT, ANCHOR) : source;
export const discover = () => discoverInstallers({ ownedMarker: PATCH_MARKER, allInstallerVersions: true })
  .filter(file => file.endsWith('/bin/install.mjs'));
export function preflight(files = discover()) {
  const errors = [];
  for (const file of files) try {
    const stat = fs.lstatSync(file);
    if (!stat.isFile() || stat.isSymbolicLink() || !stat.size) throw new Error('unsafe Brain installer');
    if (patchSource(fs.readFileSync(file, 'utf8')).missing.length) throw new Error('unreviewed native Claude plugin path contract');
  } catch (error) { errors.push(file + ': ' + error.message); }
  return { ok: errors.length === 0, errors };
}
// Retire only on reviewed upstream source passing the same alias/escape/payload matrix.
// Codex namespace guards, updater selection and all installed data remain native.
export const descriptor = { name: NAME, atomic: true, missingIsIncomplete: true,
  discover, patchSource, hasPatch, isPatched, reverse: reverseSource, preflight };
