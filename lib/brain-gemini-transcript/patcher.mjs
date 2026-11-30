// Brain #554: native Gemini transcript support; no host, memory or permission substitution.
import fs from 'node:fs';
import path from 'node:path';
import { discover as discoverBrain, fullSurface } from '../brain-managed-memory-boundary/discovery.mjs';
import { HOME_BASE } from '../cwd/paths.mjs';
import { existingPathRelative } from '../path-containment.mjs';
import { geminiTurnLines, isGeminiEvent, normalizeGeminiEvent, geminiContextOutput } from './runtime.mjs';
export const NAME = 'brain-gemini-transcript';
export const PATCH_MARKER = 'ruflo-source-patch (stuinfla/ruvnet-brain#554)';
export const SPECS = [
  { relative: 'scripts/hook-shim.mjs', edits: [
    ['gemini-native-context-output', '  if (r.stdout?.length) {',
      `  // ${PATCH_MARKER}: use the native Gemini context envelope, preserving failure output.\n  ${geminiContextOutput.toString()}\n  if (env.RUVNET_HOOK_HOST === 'gemini' && r.status === 0) r.stdout = geminiContextOutput(r.stdout, hookId);\n  if (r.stdout?.length) {`],
  ] },
  { relative: 'scripts/hook-input.mjs', edits: [
    ['gemini-path-import', "import fs from 'node:fs';", "import fs from 'node:fs';\nimport path from 'node:path';"],
    ['gemini-event-parser', 'export function normalizeHostEvent(ev) {',
      `// ${PATCH_MARKER}: native Gemini events use the existing parser and policy owners.\n${isGeminiEvent.toString()}\n\n${normalizeGeminiEvent.toString()}\n\nexport function normalizeHostEvent(ev) {\n  if (isGeminiEvent(ev)) return normalizeGeminiEvent(ev);`],
    ['gemini-raw-parser', 'return ev && isGrokEvent(ev) ? JSON.stringify(normalizeHostEvent(ev)) : raw;',
      'return ev && (isGrokEvent(ev) || isGeminiEvent(ev)) ? JSON.stringify(normalizeHostEvent(ev)) : raw;'],
  ] },
  { relative: 'scripts/session-snapshot-hook.mjs', edits: [
    ['native-host-input-import', "import { projectDirectory } from './project-identity.mjs';",
      `import { projectDirectory } from './project-identity.mjs';\n// ${PATCH_MARKER}\nimport { normalizeHostEvent } from './hook-input.mjs';`],
    ['native-host-input', "  const projectDir = typeof payload?.cwd === 'string' && path.isAbsolute(payload.cwd) ? payload.cwd : projectDirectory();",
      "  payload = normalizeHostEvent(payload);\n  const projectDir = typeof payload?.cwd === 'string' && path.isAbsolute(payload.cwd) ? payload.cwd : projectDirectory();"],
  ] },
  { relative: 'scripts/native-turn-transcript.mjs', edits: [
    ['gemini-native-turn', 'export function nativeTurnLines(lines, host) {',
      `// ${PATCH_MARKER}: preserve native IDs, updates, rewinds and incomplete tool state.\n${geminiTurnLines.toString()}\n\nexport function nativeTurnLines(lines, host) {\n  if (host === 'gemini') return geminiTurnLines(lines);`],
  ] },
  { relative: 'scripts/grounding-turn-gate.mjs', edits: [
    ['gemini-reader-import', "import fs from 'node:fs';", `import fs from 'node:fs';\n// ${PATCH_MARKER}\nimport { nativeTurnLines } from './native-turn-transcript.mjs';`],
    ['gemini-host', "const host = env.RUVNET_HOOK_HOST === 'codex' ? 'codex' : 'claude';", "const host = ['codex', 'gemini'].includes(env.RUVNET_HOOK_HOST) ? env.RUVNET_HOOK_HOST : 'claude';"],
    ['gemini-turn', "host === 'claude' && typeof tp === 'string'", "['claude', 'gemini'].includes(host) && typeof tp === 'string'"],
    ['normalized-turn', 'turn = turnSources(read(tp, { maxMs: 0 }))', 'turn = turnSources(nativeTurnLines(read(tp, { maxMs: 0 }), host))'],
    ['gemini-stop-refusal', '  process.stdout.write(JSON.stringify({\n    hookSpecificOutput: {\n      hookEventName: \'Stop\',',
      "  process.stdout.write(JSON.stringify({\n    ...(process.env.RUVNET_HOOK_HOST === 'gemini' ? { decision: 'deny', reason: text } : {}),\n    hookSpecificOutput: {\n      hookEventName: 'Stop',"],
  ] },
  { relative: 'scripts/grounding-turn-mark.mjs', edits: [
    ['gemini-grounding-host', "const host = ['claude', 'codex'].includes(env.RUVNET_HOOK_HOST) ? env.RUVNET_HOOK_HOST : null;",
      `// ${PATCH_MARKER}: retain Gemini session ownership; absent native turn IDs stay unknown.\n  const host = ['claude', 'codex', 'gemini'].includes(env.RUVNET_HOOK_HOST) ? env.RUVNET_HOOK_HOST : null;`],
  ] },
  { relative: 'scripts/continuation-gate.mjs', edits: [
    ['gemini-host-identity', "const HOST = process.env.RUVNET_HOOK_HOST === 'codex' ? 'codex' : 'claude';",
      `// ${PATCH_MARKER}: Gemini is not an Anthropic interactive host.\nconst HOST = ['codex', 'gemini'].includes(process.env.RUVNET_HOOK_HOST) ? process.env.RUVNET_HOOK_HOST : 'claude';`],
  ] },
  { relative: 'scripts/turn-outcome-capture.mjs', edits: [
    ['native-gemini-final-message',
      '    if (message && (message.length >= MIN_OUTCOME_CHARS || message.length >= turn.finalText.length)) turn.finalText = message;',
      `    // ${PATCH_MARKER}: the native final transcript avoids duplicated streaming hook text.\n    if (message && (host !== 'gemini' || !turn.finalText) && (message.length >= MIN_OUTCOME_CHARS || message.length >= turn.finalText.length)) turn.finalText = message;`],
    ['gemini-outcome-host', 'export function claudeTurn(lines) {', 'export function claudeTurn(lines, host = null) {'],
    ['gemini-completed-tools', '  const actions = [];\n  const resources = []; const resourceTexts = [];',
      `  const actions = [];\n  // ${PATCH_MARKER}: attempted Gemini writes are not observed file changes.\n  const completedTools = new Set(recs.flatMap(o => Array.isArray(o?.message?.content) ? o.message.content : [])\n    .filter(r => r?.type === 'tool_result' && r.status === 'completed' && r.is_error === false && !r.error)\n    .map(r => r.tool_use_id));\n  const resources = []; const resourceTexts = [];`],
    ['gemini-file-success', "      if (['Edit', 'Write', 'MultiEdit', 'NotebookEdit'].includes(u.name)) {",
      "      if (host === 'gemini' && !completedTools.has(u.id)) continue;\n      if (['Edit', 'Write', 'MultiEdit', 'NotebookEdit'].includes(u.name)) {"],
    ['gemini-capture-host', "try { turn = claudeTurn(nativeTurnLines(readTranscript(payload.transcript_path, { maxMs: message || event !== 'Stop' ? 0 : settleMs }), host)); }",
      "try { turn = claudeTurn(nativeTurnLines(readTranscript(payload.transcript_path, { maxMs: message || event !== 'Stop' ? 0 : settleMs }), host), host); }"],
  ] },
];
const count = (source, text) => source.split(text).length - 1;
export const hasPatch = source => source.includes(PATCH_MARKER);
// Published 5.5.2 adds native AGY dispatch to this same parser. Preserve both
// native branches and reuse the existing Gemini normalization without replacing either.
const NATIVE_552_INPUT_SPEC = { relative: 'scripts/hook-input.mjs', edits: SPECS
  .find(s => s.relative === 'scripts/hook-input.mjs').edits.map(([id, from, next]) => id !== 'gemini-raw-parser'
    ? [id, from, next] : [id,
      'return ev && (isAntigravityEvent(ev) || isGrokEvent(ev)) ? JSON.stringify(normalizeHostEvent(ev)) : raw;',
      'return ev && (isAntigravityEvent(ev) || isGrokEvent(ev) || isGeminiEvent(ev)) ? JSON.stringify(normalizeHostEvent(ev)) : raw;']) };
const matching = (source, patched) => [...SPECS, NATIVE_552_INPUT_SPEC]
  .filter(s => s.edits.every(([, from, next]) => count(source, patched ? next : from) === 1));
export const isPatched = source => hasPatch(source) && matching(source, true).length === 1;
// Exact release-4.46.201 reader upgrade; no alternate host implementation is retained.
const READER_UPGRADE = [
  ['      const name = names[call.name] || call.name;',
    "      const name = call.name === 'mcp_ruvnet-brain_search_ruvnet' ? 'mcp__ruvnet-brain__search_ruvnet' : names[call.name] || call.name;"],
  ["      const failed = call.status !== 'success' || result.some(v => v.error || v.isError === true);",
    "      const exit = call.name === 'run_shell_command' && typeof call.resultDisplay === 'string'\n        ? /^Command exited with code: (-?\\d+)$/.exec(call.resultDisplay) : null;\n      const failed = call.status !== 'success' || result.some(v => v.error || v.isError === true)\n        || (exit !== null && Number(exit[1]) !== 0);"],
  ["        content: result.map(v => stringify(v.output ?? v)).join('\\n') }]));",
    "        ...(exit ? { exit_code: Number(exit[1]) } : {}),\n        content: result.map(v => stringify(v.output ?? v).replace(/^<untrusted_context>\\n([\\s\\S]*)\\n<\\/untrusted_context>$/, '$1')).join('\\n') }]));"],
];
export function patchSource(source) {
  if (isPatched(source)) return { next: source, applied: [], missing: [] };
  if (hasPatch(source)) {
    const reader = SPECS.find(s => s.relative === 'scripts/native-turn-transcript.mjs').edits[0][2];
    const legacy = READER_UPGRADE.reduce((s, [from, next]) => s.replace(next, () => from), reader);
    if (count(source, legacy) === 1) return { next: source.replace(legacy, () => reader), applied: ['gemini-native-outcomes'], missing: [] };
    for (const [relative, oldIds] of [
      ['scripts/grounding-turn-gate.mjs', ['gemini-reader-import', 'gemini-host', 'gemini-turn', 'normalized-turn']],
      ['scripts/turn-outcome-capture.mjs', ['native-gemini-final-message']],
    ]) {
      const spec = SPECS.find(s => s.relative === relative);
      if (!spec.edits.every(([id, from, replacement]) => count(source, oldIds.includes(id) ? replacement : from) === 1)) continue;
      const edits = spec.edits.filter(([id]) => !oldIds.includes(id));
      const next = edits.reduce((s, [, from, replacement]) => s.replace(from, () => replacement), source);
      if (isPatched(next)) return { next, applied: edits.map(([id]) => id), missing: [] };
    }
  }
  const specs = matching(source, false);
  if (hasPatch(source) || specs.length !== 1) return { next: source, applied: [], missing: ['unique native Gemini transcript boundary'] };
  return { next: specs[0].edits.reduce((body, [, from, next]) => body.replace(from, () => next), source),
    applied: specs[0].edits.map(([id]) => id), missing: [] };
}
export function reverseSource(source) {
  if (!hasPatch(source)) return source;
  const upgraded = patchSource(source);
  if (upgraded.missing.length) return source;
  const specs = matching(upgraded.next, true);
  if (specs.length !== 1) return source;
  return specs[0].edits.reduceRight((body, [, from, next]) => body.replace(next, () => from), upgraded.next);
}
export function discover() {
  const files = new Set(discoverBrain({ includeOwned: true, allowMissingActive: true,
    ownedMarkers: [PATCH_MARKER], ownedRelatives: SPECS.map(s => s.relative) })
    .filter(s => s.kind === 'full').flatMap(s => SPECS.map(spec => path.join(s.root, spec.relative))));
  // The registered shell can be newer than the active generation it dispatches to.
  // Gemini executes that shell's shim, so patch its output boundary as well.
  const registry = path.join(HOME_BASE, '.claude/plugins/installed_plugins.json');
  if (fs.existsSync(registry)) {
    const rows = JSON.parse(fs.readFileSync(registry, 'utf8')).plugins?.['ruvnet-brain@ruvnet-brain'] || [];
    for (const row of rows) {
      if (typeof row.installPath !== 'string') throw Error('Brain registration has no installation path');
      // Inventory validates identity; selected preflight owns member readiness.
      // A partial unselected shell must not block another owner's provenance.
      const shell = fullSurface(fs.realpathSync(row.installPath), null, 'registered Brain hook shell', []);
      if (!shell) throw Error('Registered Brain hook shell is incomplete: ' + row.installPath);
      files.add(path.join(shell.root, 'scripts/hook-shim.mjs'));
    }
  }
  return [...files];
}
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
