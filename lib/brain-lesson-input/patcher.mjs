// Brain #577: complete bounded lesson input, preserving native guards and sibling overlays.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { HOME_BASE } from '../cwd/paths.mjs';
import { discover as discoverBrain } from '../brain-managed-memory-boundary/discovery.mjs';
import { existingPathRelative } from '../path-containment.mjs';
import * as readDiagnostics from '../brain-lesson-read-diagnostics/patcher.mjs';
import * as gemini from '../brain-gemini-transcript/patcher.mjs';
import * as antigravity from '../brain-antigravity-hook-contract/patcher.mjs';
import * as input from './transforms.mjs';
export const NAME = 'brain-lesson-input';
export const PATCH_MARKER = input.PATCH_MARKER;
export const HELPER_RELATIVE = 'scripts/hook-input.mjs';
export const FAMILY_RELATIVES = ['scripts/lesson-hooks.sh', HELPER_RELATIVE, 'scripts/lesson-gate.mjs'];
export const RELATIVES = FAMILY_RELATIVES.filter(relative => relative !== HELPER_RELATIVE);
const sha = source => createHash('sha256').update(source).digest('hex');
// Exact observed native families, not independently interchangeable member hashes.
export const FAMILIES = [
  ['9594eae41e3f6970363092288d9b9b5a030cb8290201eec52906b98b20f75bbd', 'a0b4b9993fd9ce6689e0f6b58572351ec442f8241c46e64f1db731697db54c4d', '9707ff8ce1e8ef967c5b144083c044dee2897d7c6aa820d942db1416d99e5527'],
  ['9594eae41e3f6970363092288d9b9b5a030cb8290201eec52906b98b20f75bbd', 'a668709dff255ac3c7d147c337d7cd2debe03836b5e74d19ca9939547ba7de46', '9707ff8ce1e8ef967c5b144083c044dee2897d7c6aa820d942db1416d99e5527'],
  ['2edc271c85201e563bf73333cd17f69bd90485cd40f820254ed8b4b9513ae352', 'a668709dff255ac3c7d147c337d7cd2debe03836b5e74d19ca9939547ba7de46', '9707ff8ce1e8ef967c5b144083c044dee2897d7c6aa820d942db1416d99e5527'],
  ['2edc271c85201e563bf73333cd17f69bd90485cd40f820254ed8b4b9513ae352', '71cbfd3d39ac59ad0d1ee720c978f52534ba85111647aee983991b80c073490b', 'b659d7c067bf8f3ca3d3e454c3fbc9126ceb4ffd61e22dce0dfe3f1531701bcd'],
  ['2485dde523f5a098dc7dbcac2a5e97c4cb3154bef32eb351ac74e7c39f39d2c7', 'c37a902374c9a5318b0477c973781e2b08ef3e492f48d6f315b6302c9c2df39f', 'd712eadae4ba183776f75710952f23141aa58f8ac7febaa4db0fcb3150187bb0'],
];
export function nativeSource(source) {
  let before = input.exactPredecessor(source);
  if (before === null) return null;
  // Reverse only a whole exact sibling, then re-forward it to prove no byte was discarded.
  for (const sibling of [readDiagnostics, antigravity, gemini]) {
    if (!sibling.hasPatch(before)) continue;
    if (!sibling.isPatched(before)) return null;
    const pristine = sibling.reverseSource(before);
    const proof = sibling.patchSource(pristine);
    if (pristine === before || proof.missing.length || proof.next !== before) return null;
    before = pristine;
  }
  return before;
}
export const hasPatch = input.hasPatch;
export function isPatched(source) {
  const native = nativeSource(source);
  return native !== null && input.isPatched(source) && FAMILIES.some(family => family.includes(sha(native)));
}
export function patchSource(source) {
  const native = nativeSource(source);
  if (native === null || !FAMILIES.some(family => family.includes(sha(native))))
    return { next: source, applied: [], missing: ['exact native lesson input source/composition'] };
  return input.patchSource(source);
}
export const reverse = source => isPatched(source) ? input.reverse(source) : source;
export const surfaces = () => discoverBrain({ includeOwned: true, allowMissingActive: true,
  ownedMarkers: [PATCH_MARKER], ownedRelatives: RELATIVES, requiredRelatives: [],
}).filter(surface => surface.kind === 'full');
export const discover = () => surfaces().flatMap(surface => RELATIVES.map(relative => path.join(surface.root, relative)));
export function bundles(files = discover()) {
  if (!Array.isArray(files) || files.some(file => typeof file !== 'string' || !path.isAbsolute(file)
    || !RELATIVES.some(relative => file === path.join(path.dirname(path.dirname(file)), relative))))
    throw new TypeError('source is outside the native lesson input group');
  return [...new Set(files.map(file => path.dirname(path.dirname(file))))]
    .map(root => ({ root, files: RELATIVES.map(relative => path.join(root, relative)) }));
}
export function preflight(files = discover(), { selected } = {}) {
  const roots = new Set(surfaces().map(surface => surface.root)), groups = bundles(files);
  const owner = fs.statSync(HOME_BASE).uid, errors = [], blockedFiles = [];
  if (!groups.length) errors.push('no selected native lesson input owner');
  for (const group of groups) {
    const failures = [], hashes = [];
    // The native helper is a qualified read-only dependency, never a claimed
    // write member or a reason to activate unrelated parser overlays.
    for (const [index, relative] of FAMILY_RELATIVES.entries()) try {
      const file = path.join(group.root, relative);
      const root = fs.lstatSync(group.root), stat = fs.lstatSync(file);
      if (!roots.has(group.root) || !root.isDirectory() || root.isSymbolicLink() || root.uid !== owner
        || !stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1 || stat.uid !== owner
        || existingPathRelative(group.root, file) !== relative) throw Error('unsafe or unselected lesson input member');
      const source = fs.readFileSync(file, 'utf8'), native = nativeSource(source);
      if (native === null || !FAMILIES.some(family => family[index] === sha(native))
        || relative !== HELPER_RELATIVE && patchSource(source).missing.length) throw Error('unqualified lesson input member');
      hashes.push(sha(native));
    } catch (error) { failures.push(`${path.join(group.root, relative)}: ${error.message}`); }
    if (!failures.length && !FAMILIES.some(family => family.every((hash, index) => hash === hashes[index])))
      failures.push(`${group.root}: unqualified lesson input family`);
    if (failures.length) { errors.push(...failures); blockedFiles.push(...group.files); }
  }
  return { ok: errors.length === 0, errors, ...(errors.length ? { blockedFiles } : {}) };
}
// Retirement requires equivalent native complete-input/field transport and the same refusal,
// scope, frequency and mixed-publication behavior. A version or marker is not that proof.
export const descriptor = { name: NAME, atomic: true, missingIsIncomplete: true, preflightOnRemove: true,
  discover, preflight, patchSource, hasPatch, isPatched, reverse };
