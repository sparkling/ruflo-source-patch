// Brain #572: expose the outcome of the same native lesson read in diagnostic JSON.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { HOME_BASE } from '../cwd/paths.mjs';
import { discover as discoverBrain } from '../brain-managed-memory-boundary/discovery.mjs';
import { existingPathRelative } from '../path-containment.mjs';
import { exactPredecessor as beforeLessonInput, patchSource as applyLessonInput } from '../brain-lesson-input/transforms.mjs';
export const NAME = 'brain-lesson-read-diagnostics';
export const PATCH_MARKER = 'ruflo-source-patch (stuinfla/ruvnet-brain#572)';
const sha = source => createHash('sha256').update(source).digest('hex');
export const SPECS = [
  {
    relative: 'scripts/lesson-store.mjs',
    pristine: ['c731e5f2b319d62bbda1c23c1bbb24257d0b2685d82856742098ad5198b4cea4',
      '66b63581e1714e5a1d654f2d19a8e48664709c48ff0ae94d916ec3f1dac179f8'],
    edits: [
      ['single-read-completeness',
        '  return { lessons: out, dropped };\n}',
        '  return { lessons: out, dropped, shapeValid: Array.isArray(raw.lessons) };\n}'],
      ['preserve-read-disposition',
        'export function loadLessons(file = STORE_PATH) {\n  try { return readStore(file).lessons; } catch { return []; }\n}',
        `// ${PATCH_MARKER}: report the same native read without changing the array result.
export function loadLessons(file = STORE_PATH, onRead) {
  let lessons = [], snapshot, failure;
  try { snapshot = readStore(file); lessons = snapshot.lessons; } catch (error) { failure = error; }
  // Diagnostics cannot change a legacy reader's lessons or error policy.
  if (typeof onRead === 'function') { try {
    let read;
    if (snapshot) {
      const { dropped, shapeValid } = snapshot;
      read = {
        status: !shapeValid ? 'invalid-shape' : dropped.length ? 'partial' : 'complete',
        complete: shapeValid && dropped.length === 0,
        loadedCount: shapeValid ? lessons.length : null, rejectedCount: shapeValid ? dropped.length : null,
      };
    } else {
      const allowedCodes = ['ENOENT', 'EACCES', 'EPERM', 'EISDIR', 'ELOOP', 'EMFILE', 'ENFILE', 'EIO'];
      const errorCode = failure instanceof SyntaxError ? 'INVALID_JSON'
        : allowedCodes.includes(failure?.code) ? failure.code : 'READ_FAILED';
      read = {
        status: errorCode === 'ENOENT' ? 'missing' : errorCode === 'INVALID_JSON' ? 'invalid-json' : 'read-error',
        complete: false, loadedCount: null, rejectedCount: null, errorCode,
      };
    }
    onRead(read);
  } catch {} }
  return lessons;
}`],
    ],
  },
  {
    relative: 'scripts/lesson-gate.mjs',
    pristine: ['9707ff8ce1e8ef967c5b144083c044dee2897d7c6aa820d942db1416d99e5527',
      'b659d7c067bf8f3ca3d3e454c3fbc9126ceb4ffd61e22dce0dfe3f1531701bcd'],
    edits: [
      ['observe-reader-once',
        'let lessons = [];\ntry { lessons = loadLessons(); } catch { process.exit(EXIT_ALLOW); }   // never break the caller',
        `// ${PATCH_MARKER}: only --json exposes the read disposition; hook policy is unchanged.
let lessons = [];
let storeRead = { status: 'unavailable', complete: false, loadedCount: null, rejectedCount: null };
try {
  lessons = loadLessons(undefined, json ? read => { storeRead = read; } : undefined);
} catch { process.exit(EXIT_ALLOW); }   // never break the caller`],
      ['json-read-disposition',
        '    triggers, event: event ?? null, inForce,',
        '    triggers, event: event ?? null, inForce, storeRead,'],
    ],
  },
];
// 5.5.7 owns the single-read status and gate projection. Keep those native fields;
// only error text needs the existing diagnostic privacy boundary.
export const NATIVE_FAMILY = [
  'fefc1a99b6c9d9e0ad94b332aec3c73d72a9ed124f662fb6dcdfffcf4a6498c6',
  'd712eadae4ba183776f75710952f23141aa58f8ac7febaa4db0fcb3150187bb0',
];
export const NATIVE_STORE_SPEC = { relative: SPECS[0].relative, pristine: [NATIVE_FAMILY[0]], edits: [
  ['private-native-read-error',
    "    return { lessons: [], dropped: [], status: 'io_error', complete: false, errorCode: err?.code || 'EIO', error: err?.message || 'unable to read lesson store' };",
    `    // ${PATCH_MARKER}: native disposition, without private error paths or payloads.
    const allowed = ['EACCES', 'EPERM', 'EISDIR', 'ELOOP', 'EMFILE', 'ENFILE', 'EIO'];
    return { lessons: [], dropped: [], status: 'io_error', complete: false, errorCode: allowed.includes(err?.code) ? err.code : 'EIO', error: 'unable to read lesson store' };`],
  ['private-native-parse-error',
    "    return { lessons: [], dropped: [], status: 'parse_error', complete: false, errorCode: 'SYNTAX_ERROR', error: err?.message || 'malformed JSON in lesson store' };",
    "    return { lessons: [], dropped: [], status: 'parse_error', complete: false, errorCode: 'SYNTAX_ERROR', error: 'malformed JSON in lesson store' };"],
] };
const allSpecs = [...SPECS, NATIVE_STORE_SPEC];
export const nativeGateSatisfied = source => sha(source) === NATIVE_FAMILY[1];
const count = (source, part) => source.split(part).length - 1;
export const hasPatch = source => source.includes(PATCH_MARKER);
export function reverseSource(source) {
  return allSpecs.flatMap(spec => spec.edits).reduceRight((body, [, before, after]) => body.replace(after, () => before), source);
}
export function isPatched(source) {
  source = beforeLessonInput(source);
  if (source === null) return false;
  if (nativeGateSatisfied(source)) return true;
  if (!hasPatch(source)) return false;
  return allSpecs.some(spec => spec.edits.every(([, , after]) => count(source, after) === 1)
    && spec.pristine.includes(sha(reverseSource(source))));
}
export function patchSource(source) {
  if (isPatched(source)) return { next: source, applied: [], missing: [] };
  const predecessor = beforeLessonInput(source);
  if (predecessor !== null && predecessor !== source) {
    const result = patchSource(predecessor);
    if (result.missing.length) return { ...result, next: source };
    const composed = applyLessonInput(result.next);
    return composed.missing.length ? { next: source, applied: [], missing: composed.missing }
      : { ...result, next: composed.next };
  }
  const spec = allSpecs.find(candidate => candidate.pristine.includes(sha(source)));
  if (!spec || hasPatch(source) || spec.edits.some(([, before]) => count(source, before) !== 1)) {
    return { next: source, applied: [], missing: ['exact-reviewed-lesson-read-source'] };
  }
  return { next: spec.edits.reduce((body, [, before, after]) => body.replace(before, () => after), source),
    applied: spec.edits.map(([name]) => name), missing: [] };
}
const relatives = SPECS.map(spec => spec.relative);
// Global composition also discovers unselected targets for provenance. Qualify
// the native owner here; selected preflight owns completeness of the two files.
export const surfaces = () => discoverBrain({ includeOwned: true, allowMissingActive: true,
  ownedMarkers: [PATCH_MARKER], ownedRelatives: relatives, requiredRelatives: [] })
  .filter(surface => surface.kind === 'full');
export const discover = () => surfaces().flatMap(surface => relatives.map(relative => path.join(surface.root, relative)));
export function bundles(files = discover()) {
  if (!Array.isArray(files) || files.some(file => typeof file !== 'string' || !path.isAbsolute(file)
    || !relatives.some(relative => file === path.join(path.dirname(path.dirname(file)), relative)))) {
    throw new TypeError('source is outside the native lesson diagnostic pair');
  }
  return [...new Set(files.map(file => path.dirname(path.dirname(file))))]
    .map(root => ({ root, files: relatives.map(relative => path.join(root, relative)) }));
}
export function preflight(files = discover()) {
  const selectedRoots = new Set(surfaces().map(surface => surface.root));
  const selected = bundles(files);
  if (!selected.length) return { ok: false, errors: ['no selected native lesson owner'] };
  const owner = fs.statSync(HOME_BASE).uid, errors = [], blockedFiles = [];
  for (const bundle of selected) {
    const failures = [], nativeHashes = [];
    for (const [index, file] of bundle.files.entries()) {
      try {
        if (!selectedRoots.has(bundle.root)) throw Error('unselected native lesson owner');
        const root = fs.lstatSync(bundle.root), stat = fs.lstatSync(file);
        if (!root.isDirectory() || root.isSymbolicLink() || root.uid !== owner
          || !stat.isFile() || stat.isSymbolicLink() || stat.uid !== owner || stat.nlink !== 1
          || existingPathRelative(bundle.root, file) !== relatives[index]) throw Error('unsafe native lesson member');
        const source = fs.readFileSync(file, 'utf8');
        if (patchSource(source).missing.length) throw Error('unreviewed native lesson source');
        const native = beforeLessonInput(source);
        nativeHashes[index] = sha(isPatched(native) ? reverseSource(native) : native);
      } catch (error) { failures.push(`${file}: ${error.message}`); }
    }
    // The approved families differ in native project-scope ownership. Do not
    // turn independently recognized members into an unreviewed mixed family.
    if (!failures.length && ![...SPECS[0].pristine.map((_, family) =>
      SPECS.map(spec => spec.pristine[family])), NATIVE_FAMILY]
      .some(family => family.every((hash, index) => hash === nativeHashes[index]))) {
      failures.push(`${bundle.root}: unreviewed native lesson pair family`);
    }
    if (failures.length) { errors.push(...failures); blockedFiles.push(...bundle.files); }
  }
  return { ok: errors.length === 0, errors, ...(errors.length ? { blockedFiles } : {}) };
}
// Retire only after an independently reviewed native same-read diagnostic passes
// this target's behavior matrix; version strings and tokens are not that proof.
export const descriptor = { name: NAME, atomic: true, missingIsIncomplete: true,
  discover, preflight, patchSource, hasPatch, isPatched, reverse: reverseSource };
