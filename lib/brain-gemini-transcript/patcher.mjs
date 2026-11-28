// Brain #554: native Gemini transcript support; no host, memory or permission substitution.
import fs from 'node:fs';
import path from 'node:path';
import { discover as discoverBrain } from '../brain-managed-memory-boundary/discovery.mjs';
import { existingPathRelative } from '../path-containment.mjs';
import { geminiTurnLines } from './runtime.mjs';
export const NAME = 'brain-gemini-transcript';
export const PATCH_MARKER = 'ruflo-source-patch (stuinfla/ruvnet-brain#554)';
export const SPECS = [
  { relative: 'scripts/native-turn-transcript.mjs', edits: [
    ['gemini-native-turn', 'export function nativeTurnLines(lines, host) {',
      `// ${PATCH_MARKER}: preserve native IDs, updates, rewinds and incomplete tool state.\n${geminiTurnLines.toString()}\n\nexport function nativeTurnLines(lines, host) {\n  if (host === 'gemini') return geminiTurnLines(lines);`],
  ] },
  { relative: 'scripts/grounding-turn-gate.mjs', edits: [
    ['gemini-reader-import', "import fs from 'node:fs';", `import fs from 'node:fs';\n// ${PATCH_MARKER}\nimport { nativeTurnLines } from './native-turn-transcript.mjs';`],
    ['gemini-host', "const host = env.RUVNET_HOOK_HOST === 'codex' ? 'codex' : 'claude';", "const host = ['codex', 'gemini'].includes(env.RUVNET_HOOK_HOST) ? env.RUVNET_HOOK_HOST : 'claude';"],
    ['gemini-turn', "host === 'claude' && typeof tp === 'string'", "['claude', 'gemini'].includes(host) && typeof tp === 'string'"],
    ['normalized-turn', 'turn = turnSources(read(tp, { maxMs: 0 }))', 'turn = turnSources(nativeTurnLines(read(tp, { maxMs: 0 }), host))'],
  ] },
  { relative: 'scripts/continuation-gate.mjs', edits: [
    ['gemini-host-identity', "const HOST = process.env.RUVNET_HOOK_HOST === 'codex' ? 'codex' : 'claude';",
      `// ${PATCH_MARKER}: Gemini is not an Anthropic interactive host.\nconst HOST = ['codex', 'gemini'].includes(process.env.RUVNET_HOOK_HOST) ? process.env.RUVNET_HOOK_HOST : 'claude';`],
  ] },
  { relative: 'scripts/turn-outcome-capture.mjs', edits: [
    ['native-gemini-final-message',
      '    if (message && (message.length >= MIN_OUTCOME_CHARS || message.length >= turn.finalText.length)) turn.finalText = message;',
      `    // ${PATCH_MARKER}: the native final transcript avoids duplicated streaming hook text.\n    if (message && (host !== 'gemini' || !turn.finalText) && (message.length >= MIN_OUTCOME_CHARS || message.length >= turn.finalText.length)) turn.finalText = message;`],
  ] },
];
const count = (source, text) => source.split(text).length - 1;
export const hasPatch = source => source.includes(PATCH_MARKER);
const matching = (source, patched) => SPECS.filter(s => s.edits.every(([, from, next]) => count(source, patched ? next : from) === 1));
export const isPatched = source => hasPatch(source) && matching(source, true).length === 1;
export function patchSource(source) {
  if (isPatched(source)) return { next: source, applied: [], missing: [] };
  const specs = matching(source, false);
  if (hasPatch(source) || specs.length !== 1) return { next: source, applied: [], missing: ['unique native Gemini transcript boundary'] };
  return { next: specs[0].edits.reduce((body, [, from, next]) => body.replace(from, () => next), source),
    applied: specs[0].edits.map(([id]) => id), missing: [] };
}
export const reverseSource = source => SPECS.flatMap(s => s.edits).reduceRight((body, [, from, next]) => body.replace(next, () => from), source);
export const discover = () => discoverBrain({ includeOwned: true, allowMissingActive: true,
  ownedMarkers: [PATCH_MARKER], ownedRelatives: SPECS.map(s => s.relative) })
  .filter(s => s.kind === 'full').flatMap(s => SPECS.map(spec => path.join(s.root, spec.relative)));
export function preflight() {
  const errors = [];
  for (const file of discover()) {
    try {
      const stat = fs.lstatSync(file);
      if (!stat.isFile() || stat.isSymbolicLink() || !stat.size || existingPathRelative(path.dirname(path.dirname(file)), file) === null)
        throw Error('unsafe native transcript member');
      if (patchSource(fs.readFileSync(file, 'utf8')).missing.length) throw Error('native transcript anchors do not match');
    } catch (error) { errors.push(file + ': ' + error.message); }
  }
  return { ok: errors.length === 0, errors };
}
export const descriptor = { name: NAME, atomic: true, missingIsIncomplete: true,
  discover, patchSource, hasPatch, isPatched, reverse: reverseSource, preflight };
