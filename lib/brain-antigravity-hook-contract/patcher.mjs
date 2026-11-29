// Brain #563: compose only the existing native parser and hook dispatcher.
import fs from 'node:fs';
import path from 'node:path';
import { discover as discoverBrain, fullSurface } from '../brain-managed-memory-boundary/discovery.mjs';
import { HOME_BASE } from '../cwd/paths.mjs';
import { existingPathRelative } from '../path-containment.mjs';
import { isAntigravityEvent, normalizeAntigravityEvent, antigravityHookContext, antigravityHookOutput } from './runtime.mjs';

export const NAME = 'brain-antigravity-hook-contract';
export const PATCH_MARKER = 'ruflo-source-patch (stuinfla/ruvnet-brain#563)';
export const SPECS = [
  { relative: 'scripts/hook-input.mjs', edits: [
    ['antigravity-parser', 'export function isGrokEvent(ev) {',
      `// ${PATCH_MARKER}: native Antigravity fields, without invented lifecycle events.\n${isAntigravityEvent.toString()}\n\n${normalizeAntigravityEvent.toString()}\n\nexport function isGrokEvent(ev) {\n  if (isAntigravityEvent(ev)) return false;`],
    ['antigravity-normalization', '  if (!isGrokEvent(ev)) return ev;',
      '  if (isAntigravityEvent(ev)) return normalizeAntigravityEvent(ev);\n  if (!isGrokEvent(ev)) return ev;'],
    ['antigravity-text', "  const ev = (() => { try { const j = JSON.parse(raw); return j && typeof j === 'object' ? j : null; } catch { return null; } })();",
      "  const ev = (() => { try { const j = JSON.parse(raw); return j && typeof j === 'object' ? j : null; } catch { return null; } })();\n  if (isAntigravityEvent(ev)) return JSON.stringify(normalizeAntigravityEvent(ev));"],
  ] },
  { relative: 'scripts/hook-shim.mjs', edits: [
    ['antigravity-missing-body', '  if (!fs.existsSync(file)) return 0; // nothing to run — never invent a failure',
      "  if (!fs.existsSync(file)) {\n    if (antigravityContext) {\n      recordFailure({ error: 'missing-antigravity-hook-body' });\n      process.stderr.write('[hook-shim] Qualified Antigravity hook body is missing\\n');\n      return 1;\n    }\n    return 0;\n  }"],
    ['antigravity-shim-boundary', 'let hookInput = null;',
      `// ${PATCH_MARKER}: qualify only documented startup and write-gate boundaries.\n${antigravityHookContext.toString().replace('export ', '')}\n\n${antigravityHookOutput.toString().replace('export ', '')}\n\nlet antigravityContext = null;\nlet hookInput = null;`],
    ['antigravity-dispatch', 'function dispatchHook() {',
      `function dispatchHook() {\n  if (process.env.RUVNET_HOOK_HOST === 'antigravity') {\n    try {\n      antigravityContext = antigravityHookContext(hookInput, hookId, process.argv.slice(3));\n      if (!fs.statSync(antigravityContext.cwd).isDirectory()) throw new Error('Agent cwd is not a directory');\n    } catch (error) {\n      recordFailure({ error: 'antigravity-hook-contract', detail: error.message });\n      process.stderr.write('[hook-shim] Antigravity hook contract unqualified: ' + error.message + '\\n');\n      return 1;\n    }\n  }`],
    ['antigravity-input', 'if (entry.stdinBytes) {\n  readHookInput(entry.stdinBytes)',
      "if (entry.stdinBytes || process.env.RUVNET_HOOK_HOST === 'antigravity') {\n  readHookInput(entry.stdinBytes || 65536)"],
    ['antigravity-project', '    RUVNET_NODE_BIN: process.execPath,',
      '    RUVNET_NODE_BIN: process.execPath,\n    ...(antigravityContext ? { CLAUDE_PROJECT_DIR: antigravityContext.cwd } : {}),'],
    ['antigravity-gate-stderr', "? { stdio: ['pipe', 'pipe', 'inherit'], input: hookInput }",
      "? { stdio: ['pipe', 'pipe', antigravityContext ? 'pipe' : 'inherit'], input: hookInput }"],
    ['antigravity-body-cwd', '{ ...io, env, maxBuffer: 16 * 1024 * 1024,',
      '{ ...io, env, ...(antigravityContext ? { cwd: antigravityContext.cwd } : {}), maxBuffer: 16 * 1024 * 1024,'],
    ['antigravity-json-output', "  const timedOut = r.error?.code === 'ETIMEDOUT' || (r.signal === 'SIGKILL' && Number.isFinite(limit));",
      "  const timedOut = r.error?.code === 'ETIMEDOUT' || (r.signal === 'SIGKILL' && Number.isFinite(limit));\n  let antigravityExit;\n  if (antigravityContext) {\n    if (r.stderr?.length) fs.writeSync(2, r.stderr);\n    const output = antigravityHookOutput(r, hookId);\n    r.stdout = output.stdout;\n    antigravityExit = output.code;\n  }"],
    ['antigravity-no-false-timeout', '    return 0; // nothing partial reaches the host; a killed body never refuses',
      '    return antigravityContext ? 1 : 0; // no partial output or invented guard decision'],
    ['antigravity-no-false-spawn', "    return entry.mode === 'blocking' ? 1 : 0;",
      "    return antigravityContext ? 1 : entry.mode === 'blocking' ? 1 : 0;"],
    ['antigravity-no-false-deadline', "      process.stderr.write(`[RuvNet Brain — PROJECT CONTINUITY UNKNOWN] ${error.message}; restoration was not attempted.\\n`);\n      return 0;",
      "      process.stderr.write(`[RuvNet Brain — PROJECT CONTINUITY UNKNOWN] ${error.message}; restoration was not attempted.\\n`);\n      return antigravityContext ? 1 : 0;"],
    ['antigravity-native-decision', "  return entry.mode === 'blocking' ? (r.status ?? 0) : 0;",
      "  return antigravityContext ? antigravityExit : entry.mode === 'blocking' ? (r.status ?? 0) : 0;"],
  ] },
];
const count = (source, text) => source.split(text).length - 1;
const matching = (source, patched) => SPECS.filter(s => s.edits.every(([, from, next]) => count(source, patched ? next : from) === 1));
export const hasPatch = source => source.includes(PATCH_MARKER);
export const isPatched = source => count(source, PATCH_MARKER) === 1 && matching(source, true).length === 1;
export function patchSource(source) {
  if (isPatched(source)) return { next: source, applied: [], missing: [] };
  const specs = matching(source, false);
  if (hasPatch(source) || specs.length !== 1) return { next: source, applied: [], missing: ['unique native Antigravity hook boundary'] };
  return { next: specs[0].edits.reduce((text, [, from, next]) => text.replace(from, () => next), source),
    applied: specs[0].edits.map(([id]) => id), missing: [] };
}
export const reverseSource = source => isPatched(source)
  ? matching(source, true)[0].edits.reduceRight((text, [, from, next]) => text.replace(next, () => from), source) : source;
export function discover() {
  const relatives = SPECS.map(s => s.relative);
  const roots = discoverBrain({ includeOwned: true, allowMissingActive: true,
    ownedMarkers: [PATCH_MARKER], ownedRelatives: relatives, requiredRelatives: relatives })
    .filter(s => s.kind === 'full').map(s => s.root);
  const registry = path.join(HOME_BASE, '.claude/plugins/installed_plugins.json');
  if (fs.existsSync(registry)) for (const row of JSON.parse(fs.readFileSync(registry, 'utf8')).plugins?.['ruvnet-brain@ruvnet-brain'] || []) {
    // Inventory also runs for unselected targets. Missing members belong to selected-target
    // preflight, not an exception that disables another target's legacy-shell observation.
    if (typeof row.installPath !== 'string' || !fullSurface(row.installPath, row.version, 'registered Brain hooks', []))
      throw Error('Registered Brain hook identity is invalid');
    roots.push(row.installPath);
  }
  return [...new Set(roots.flatMap(root => relatives.map(relative => path.join(root, relative))))];
}
export function preflight(files = discover()) {
  const errors = [];
  for (const file of files) try {
    const stat = fs.lstatSync(file);
    if (!stat.isFile() || stat.isSymbolicLink() || !stat.size || existingPathRelative(path.dirname(path.dirname(file)), file) === null)
      throw Error('unsafe native hook member');
    if (patchSource(fs.readFileSync(file, 'utf8')).missing.length) throw Error('native hook anchors do not match');
  } catch (error) { errors.push(file + ': ' + error.message); }
  return { ok: errors.length === 0, errors };
}
// Retire when upstream supports these native schemas and the same behavior/composition matrix.
export const descriptor = { name: NAME, atomic: true, missingIsIncomplete: true,
  discover, patchSource, hasPatch, isPatched, reverse: reverseSource, preflight };
