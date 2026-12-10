// Brain #570/#420: compare installed host paths in their verified canonical namespace.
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
// Brain5.5.7 supplies the Claude alias fix natively; only Codex namespace edits remain.
const MODERN_HASH = 'e0ef6bab744888772dcd5a828a87739858e02dbad6946a0d2bf070fb80dc5954';
const WRAPPER_START = 'function legacyBrainWrapperOwnership(';
const WRAPPER_END = "\n// The bridge's previous bytes";
// Public 4.7.14, 5.0.0 and 5.5.2: ownership, retained-generation and published-history helpers.
const WRAPPER_HASH = '1238eeeea446bd709153d9ded087de4959d12db6e28ef86e7c0dc83216ca216f';
export const ANCHOR = "    const cacheRoot = path.join(realHome, '.claude', 'plugins', 'cache', 'ruvnet-brain', 'ruvnet-brain');";
export const REPLACEMENT = '    // ' + PATCH_MARKER + ': compare both sides in the same canonical namespace.\n'
  + "    const cacheRoot = fs.realpathSync(path.join(realHome, '.claude', 'plugins', 'cache', 'ruvnet-brain', 'ruvnet-brain'));";
const NAMESPACE_ANCHOR = `  try {
    const canonicalHome = fs.realpathSync(home);
    if (path.resolve(wrapperPath) !== path.resolve(home, '.cache', 'ruvnet-brain', 'codex-hook.mjs')) {
      return { state: 'conflict', reason: 'bridge is outside the expected Brain namespace' };
    }
    for (const relative of ['.cache', path.join('.cache', 'ruvnet-brain')]) {
      const ancestor = path.join(home, relative);
      let parent;
      try { parent = fs.lstatSync(ancestor); } catch (error) {
        if (error.code === 'ENOENT') break;
        throw error;
      }
      if (!parent.isDirectory() || parent.isSymbolicLink()
        || fs.realpathSync(ancestor) !== path.join(canonicalHome, relative)
        || (typeof process.getuid === 'function' && parent.uid !== process.getuid())) {
        return { state: 'conflict', reason: 'bridge namespace is indirect or belongs to another owner' };
      }
    }
  } catch { return { state: 'conflict', reason: 'bridge namespace could not be verified' }; }`;
const NAMESPACE_REPLACEMENT = `  // ${PATCH_MARKER}: #420 same-owner namespace aliases; wrapper provenance remains native.
  let canonicalWrapper;
  try {
    let canonicalParent = fs.realpathSync(home);
    const ownerUid = typeof process.geteuid === 'function' ? process.geteuid()
      : typeof process.getuid === 'function' ? process.getuid() : null;
    // Native file/history checks use getuid: refuse a different effective authority.
    if (typeof process.getuid === 'function' && ownerUid !== process.getuid()) {
      return { state: 'conflict', reason: 'bridge owner identity is ambiguous' };
    }
    if (path.resolve(wrapperPath) !== path.resolve(home, '.cache', 'ruvnet-brain', 'codex-hook.mjs')) {
      return { state: 'conflict', reason: 'bridge is outside the expected Brain namespace' };
    }
    for (const relative of ['.cache', path.join('.cache', 'ruvnet-brain')]) {
      const ancestor = path.join(home, relative);
      let parent;
      try { parent = fs.lstatSync(ancestor); } catch (error) {
        if (error.code === 'ENOENT') break;
        throw error;
      }
      const canonical = fs.realpathSync(ancestor);
      const target = fs.lstatSync(canonical);
      const expected = parent.isSymbolicLink()
        ? path.resolve(canonicalParent, fs.readlinkSync(ancestor))
        : path.join(canonicalParent, path.basename(relative));
      if ((!parent.isDirectory() && !parent.isSymbolicLink()) || !target.isDirectory() || target.isSymbolicLink()
        || (parent.isSymbolicLink() && typeof process.geteuid !== 'function')
        || canonical !== expected || (ownerUid !== null && (parent.uid !== ownerUid || target.uid !== ownerUid))) {
        return { state: 'conflict', reason: 'bridge namespace is indirect or belongs to another owner' };
      }
      canonicalParent = canonical;
      if (relative !== '.cache') canonicalWrapper = path.join(canonical, 'codex-hook.mjs');
    }
  } catch { return { state: 'conflict', reason: 'bridge namespace could not be verified' }; }`;
const READ_ANCHOR = '  let installed;\n  try {\n    installed = fs.readFileSync(wrapperPath);';
const READ_REPLACEMENT = `  let installed;
  try {
    if (!canonicalWrapper || fs.realpathSync(wrapperPath) !== canonicalWrapper) {
      return { state: 'conflict', reason: 'bridge escaped the verified Brain namespace' };
    }
    installed = fs.readFileSync(wrapperPath);`;
const edits = [[ANCHOR, REPLACEMENT], [NAMESPACE_ANCHOR, NAMESPACE_REPLACEMENT], [READ_ANCHOR, READ_REPLACEMENT]];
const count = (source, text) => source.split(text).length - 1;
const nativeBoundary = source => ['fs', 'os', 'path'].every(name =>
  count(source, "import " + name + " from 'node:" + name + "';") === 1)
  && ENDS.some(end => reviewedBoundary(source, START, end, NATIVE_HASH)) && count(source, ANCHOR) === 1;
const nativeModernBoundary = source => ['fs', 'os', 'path'].every(name =>
  count(source, "import " + name + " from 'node:" + name + "';") === 1)
  && reviewedBoundary(source, START, ENDS[0], MODERN_HASH);
const nativeWrapper = source => reviewedBoundary(source, WRAPPER_START, WRAPPER_END, WRAPPER_HASH)
  && count(source, NAMESPACE_ANCHOR) === 1 && count(source, READ_ANCHOR) === 1;
const nativeProfile = source => (nativeBoundary(source) || nativeModernBoundary(source)) && nativeWrapper(source);
const currentEdits = source => nativeModernBoundary(source) ? edits.slice(1) : edits;
const forward = source => currentEdits(source).reduce((text, [from, to]) => text.replace(from, () => to), source);
const oldForward = source => source.replace(ANCHOR, REPLACEMENT);
export const hasPatch = source => source.includes(PATCH_MARKER);
// Exact ff09188 reconstruction remains available for composition/backup recovery.
const historical = source => count(source, PATCH_MARKER) === 1 && count(source, REPLACEMENT) === 1
  && nativeProfile(source.replace(REPLACEMENT, ANCHOR));
export function verifiedPredecessor(source) {
  if (historical(source)) {
    const prior = source.replace(REPLACEMENT, ANCHOR);
    return oldForward(prior) === source ? prior : null;
  }
  for (const family of [edits, edits.slice(1)]) {
    if (count(source, PATCH_MARKER) !== family.length - 1
      || family.some(([, to]) => count(source, to) !== 1)) continue;
    const prior = [...family].reverse().reduce((text, [from, to]) => text.replace(to, () => from), source);
    if (nativeProfile(prior) && forward(prior) === source) return prior;
  }
  return null;
}
export const isPatched = source => !historical(source) && verifiedPredecessor(source) !== null;
export function patchSource(source) {
  if (isPatched(source)) return { next: source, applied: [], missing: [] };
  const prior = hasPatch(source) ? verifiedPredecessor(source) : source;
  if (prior === null || !nativeProfile(prior))
    return { next: source, applied: [], missing: ['reviewed-native-host-plugin-paths'] };
  return { next: forward(prior), applied: nativeModernBoundary(prior) ? ['canonical-codex-namespace']
    : ['canonical-claude-cache-root', 'canonical-codex-namespace'], missing: [] };
}
export const reverseSource = source => verifiedPredecessor(source) ?? source;
export const recover = source => {
  const candidate = verifiedPredecessor(source);
  return candidate === null ? null : { candidate, verify: historical(source) ? oldForward : forward };
};
export const historicalPatchSource = (source, current) => ({
  next: historical(current) && verifiedPredecessor(current) === source ? oldForward(source) : source,
  applied: [], missing: [],
});
export const discover = () => discoverInstallers({ ownedMarker: PATCH_MARKER, allInstallerVersions: true })
  .filter(file => file.endsWith('/bin/install.mjs'));
export function preflight(files = discover()) {
  const errors = [];
  for (const file of files) try {
    const stat = fs.lstatSync(file);
    if (!stat.isFile() || stat.isSymbolicLink() || !stat.size) throw new Error('unsafe Brain installer');
    if (patchSource(fs.readFileSync(file, 'utf8')).missing.length) throw new Error('unreviewed native host plugin path contract');
  } catch (error) { errors.push(file + ': ' + error.message); }
  return { ok: errors.length === 0, errors };
}
// Retire only on reviewed upstream source passing the same alias/escape/payload matrix.
// Exact wrapper byte/history authority, updater selection and all installed data remain native.
export const descriptor = { name: NAME, atomic: true, missingIsIncomplete: true,
  discover, patchSource, hasPatch, isPatched, reverse: reverseSource, recover, historicalPatchSource, preflight };
