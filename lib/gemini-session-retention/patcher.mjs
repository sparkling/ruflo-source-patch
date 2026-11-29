// google-gemini/gemini-cli#27270 / #28643: retention needs a classified exact file.
import fs from 'node:fs';
import { withdrawDescriptor } from '../ruflo-memory-entries-only/transform.mjs';
import path from 'node:path';
import { GLOBAL_ROOTS } from '../cwd/paths.mjs';
export const NAME = 'gemini-session-retention';
export const MARKER = 'ruflo-source-patch (google-gemini/gemini-cli#27270/#28643)';
export const UNCLASSIFIED = `  sessionsToDelete.push(
    ...allFiles.filter((entry) => entry.sessionInfo === null)
  );`;
export const PRESERVED = `  // ${MARKER}: null also means unfinished, unreadable or non-resumable.
  // Automatic retention has no verified identity/age for these files; preserve them.`;
export const SWEEP = '          const matchingFiles = allFiles.map((f) => f.fileName).filter(';
export const SELECTED = '          const matchingFiles = sessionsToDelete.map((f) => f.fileName).filter(';
const count = (source, text) => source.split(text).length - 1;
export const hasPatch = source => source.includes(MARKER);
export const historicalIsPatched = source => count(source, PRESERVED) === 1 && count(source, SELECTED) === 1
  && !source.includes(UNCLASSIFIED) && !source.includes(SWEEP);
export function historicalPatchSource(source) {
  if (historicalIsPatched(source)) return { next: source, applied: [], missing: [] };
  if (hasPatch(source) || count(source, 'async function cleanupExpiredSessions(config, settings) {') !== 1
    || count(source, 'async function identifySessionsToDelete(allFiles, retentionConfig) {') !== 1
    || count(source, UNCLASSIFIED) !== 1 || count(source, SWEEP) !== 1)
    return { next: source, applied: [], missing: ['reviewed native retention selection boundaries'] };
  return { next: source.replace(UNCLASSIFIED, PRESERVED).replace(SWEEP, SELECTED), applied: [NAME], missing: [] };
}
export const reverse = source => source.replace(PRESERVED, UNCLASSIFIED).replace(SELECTED, SWEEP);
export function discover() {
  const files = new Set();
  for (const root of GLOBAL_ROOTS) {
    const pkg = path.join(root, '@google/gemini-cli');
    try {
      if (JSON.parse(fs.readFileSync(path.join(pkg, 'package.json'), 'utf8')).name !== '@google/gemini-cli') continue;
      const bundle = fs.realpathSync(path.join(pkg, 'bundle'));
      for (const name of fs.readdirSync(bundle)) {
        if (!/^chunk-[A-Z0-9]+\.js$/.test(name)) continue;
        const file = path.join(bundle, name), stat = fs.lstatSync(file);
        if (stat.isFile() && !stat.isSymbolicLink()
          && fs.readFileSync(file, 'utf8').includes('async function cleanupExpiredSessions(config, settings) {')) files.add(file);
      }
    } catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
  return [...files];
}
// Owner withdrawal: keep the exact historical transform only for provenance and removal.
// A new install must preserve native client behavior, never reintroduce this overlay.
export const isPatched = source => !hasPatch(source) && historicalPatchSource(source).missing.length === 0;
export const patchSource = source => descriptor.patchSource(source);
export const descriptor = { ...withdrawDescriptor({ name: NAME, atomic: true, missingIsIncomplete: true,
  discover, patchSource: historicalPatchSource, hasPatch, isPatched: historicalIsPatched, reverse }, isPatched),
  restorationOnly: true };
