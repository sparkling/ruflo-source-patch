// Brain #522: preserve native restore output and observable failure causes.
// No change to restore, deadlines, advisory exit codes, memory or the updater.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import * as scratch from '../brain-scratch-preservation/patcher.mjs';
import { STABLE_LIB } from '../cwd/paths.mjs';
import { discover as discoverBrain } from '../brain-managed-memory-boundary/discovery.mjs';
export const NAME = 'brain-restore-diagnostics';
export const MARKER = 'ruflo-source-patch (stuinfla/ruvnet-brain#522 restore-diagnostics)';
export const PREVIOUS_EDITS = [
  ["import fs from 'node:fs';", `import fs from 'node:fs';
// ${MARKER}: the existing private logger subscribes; no new worker or store.
import { channel as rspRestoreChannel } from 'node:diagnostics_channel';`],
  ["      || s.startsWith('[RuvNet Brain — PROJECT CONTINUITY UNKNOWN]')", `      || s.startsWith('[RuvNet Brain — PROJECT STATE · ')
      || s.startsWith('[RuvNet Brain — PROJECT CONTINUITY INCOMPLETE]')
      || s.startsWith('[RuvNet Brain — PROJECT CONTINUITY UNKNOWN]')`],
  ['  let restoreFailed = false;', '  let restoreFailed = false;\n  let restoreStatus, restoreRoute, restoreError;'],
  ['    if (continuity?.context) emit(continuity.context);', `    restoreStatus = continuity?.status;
    restoreRoute = continuity?.route;
    if (continuity?.context) emit(continuity.context);`],
  ["    emit('[RuvNet Brain — PROJECT CONTINUITY UNKNOWN]');\n    emit(/deadline/i.test(error?.message || '')", `    restoreError = error;
    restoreStatus = /deadline/i.test(error?.message || '') ? 'timed-out' : 'failed';
    emit('[RuvNet Brain — PROJECT CONTINUITY UNKNOWN] ' + (/deadline/i.test(error?.message || '')`],
  ["      : 'The SessionStart restore boundary failed unexpectedly. Do not claim project state was restored; verify the canonical store before relying on remembered state.');", "      : 'The SessionStart restore boundary failed unexpectedly. Do not claim project state was restored; verify the canonical store before relying on remembered state.'));"],
  ['  const restoreProof = { name: \'restore\', ms: Date.now() - restoreStart, failed: restoreFailed };', `  const restoreProof = { name: 'restore', ms: Date.now() - restoreStart, failed: restoreFailed,
    status: restoreStatus, route: restoreRoute, budgetMs: restoreDeadlineAt - restoreStart };
  try { rspRestoreChannel('ruflo-source-patch.brain-restore').publish({ ...restoreProof, error: restoreError }); }
  catch { /* observation cannot alter the native hook outcome */ }`],
];
export const LOGGER_PATH = path.join(STABLE_LIB, 'hook-failure-log', 'runtime.cjs');
const loggerMarker = '// rspRestoreLogger: the native shim does not inherit its parent preload.';
export const EDITS = [...PREVIOUS_EDITS, ['  const restoreStart = Date.now();',
  `  ${loggerMarker}
  try { (await import('node:module')).createRequire(import.meta.url)(${JSON.stringify(LOGGER_PATH)}); }
  catch { /* Optional diagnostics cannot change native restoration. */ }
  const restoreStart = Date.now();`]];
// Serialized only at restore's existing session seam; no child/process lifecycle changes.
export function observeRestoreSession(session) {
  if (!session) return;
  let observed = 0;
  const emit = row => { try { rspRestoreOperationChannel('ruflo-source-patch.brain-restore-operation').publish(row); } catch {} };
  for (const operation of ['list', 'get']) {
    const native = session[operation];
    if (typeof native !== 'function') continue;
    session[operation] = function (...args) {
      if (observed++ >= 32) return Reflect.apply(native, this, args);
      const token = {}, started = Date.now();
      try {
        emit({ event: 'start', token, operation,
          namespaceHash: typeof args[0] === 'string' ? crypto.createHash('sha256').update(args[0]).digest('hex') : null,
          limit: operation === 'list' ? args[1] : null, deadlineAt: args[2] });
      } catch { /* Metadata observation cannot prevent a read. */ }
      const finish = (event, result, error) => {
        try { emit({ event, token, elapsedMs: Date.now() - started,
          state: result?.state, count: operation === 'list' && Array.isArray(result?.rows) ? result.rows.length : null,
          errorName: error?.name, errorCode: error?.code }); } catch {}
      };
      let result;
      try { result = Reflect.apply(native, this, args); }
      catch (error) { finish('error', undefined, error); throw error; }
      try {
        if (result instanceof Promise) Promise.prototype.then.call(result,
          value => { finish('end', value); }, error => { finish('error', undefined, error); });
        else finish('end', result);
      } catch { /* Return the exact native result even if observation is unavailable. */ }
      return result;
    };
  }
}
export const PREVIOUS_OPERATION_EDITS = [
  ["import crypto from 'node:crypto';", `import crypto from 'node:crypto';
// ${MARKER}: bounded metadata-only timings in the existing restore logger.
import { channel as rspRestoreOperationChannel } from 'node:diagnostics_channel';
${observeRestoreSession.toString()}`],
  ['  options.session = session;', `  options.session = session;
  try { observeRestoreSession(session); } catch { /* Preserve native restoration if diagnostics are unavailable. */ }`],
];
export const FAILURE_EDITS = [
  ['async function listKeys(namespace, options, limit = 1000) {', `// ${MARKER}: retain safe failure categories without changing list/null semantics.
function restoreListFailure(namespace, options, state, cli = false) {
  const category = options.signal?.aborted ? 'cancelled'
    : ['timed out', 'deadline exceeded before launch'].includes(state)
      && Date.now() >= options.deadlineAt ? 'timed-out'
    : cli && state !== 'global Ruflo unavailable' ? 'terminal-failure' : 'unavailable';
  options.restoreListFailures?.set(namespace, category);
  return null;
}
async function listKeys(namespace, options, limit = 1000) {`],
  ["    if (r.state !== 'fallback') return null;\n  }\n  const r = await rufloMemory(['list'", "    if (r.state !== 'fallback') return restoreListFailure(namespace, options, r.state);\n  }\n  const r = await rufloMemory(['list'"],
  ["  return r.ok ? entriesOf(parseJson(r.stdout)).filter((e) => typeof e?.key === 'string') : null;", "  return r.ok ? entriesOf(parseJson(r.stdout)).filter((e) => typeof e?.key === 'string')\n    : restoreListFailure(namespace, options, r.error, true);"],
  ['async function restoreFrom(store, options, deadlineAt) {', 'async function restoreFrom(store, options, deadlineAt) {\n  options.restoreListFailures = new Map();'],
  ["    return { status: 'unknown', context: '[RuvNet Brain — PROJECT CONTINUITY UNKNOWN] ruflo memory list did not answer in time; nothing restored.' };", `    const failureCategories = [...new Set(namespaces.map(n => options.restoreListFailures.get(n) || 'unavailable'))].sort();
    const reason = failureCategories.every(c => c === 'timed-out')
      ? 'did not answer in time' : 'failed (' + failureCategories.join(', ') + ')';
    return { status: 'unknown', failureCategories,
      context: '[RuvNet Brain — PROJECT CONTINUITY UNKNOWN] ruflo memory list ' + reason + '; nothing restored.' };`],
];
export const OPERATION_EDITS = [...PREVIOUS_OPERATION_EDITS, ...FAILURE_EDITS];
// 5.4.1 owns quiet output and failure classification. Keep only the existing
// private observer; never replace native categories or redo a native read.
export const NATIVE_EDITS = [PREVIOUS_EDITS[0], EDITS.at(-1), [
  `    errorDigest: restoreErrorDigest,
  };
  // Cross-host AgentDB project lifecycle handoff`,
  `    errorDigest: restoreErrorDigest,
  };
  try { rspRestoreChannel('ruflo-source-patch.brain-restore').publish({
    ...restoreProof, budgetMs: restoreDeadlineAt - restoreStart }); }
  catch { /* observation cannot alter the native hook outcome */ }
  // Cross-host AgentDB project lifecycle handoff`,
]];
const count = (s, text) => s.split(text).length - 1;
// Public 4.7.14 predates the shared restore-session observer. Admit that exact
// companion unchanged so the existing core output repair can install; this does
// not claim the newer list-cause/operation diagnostics on the old implementation.
const nativeLegacyCompanion = source => crypto.createHash('sha256').update(source).digest('hex')
  === '9c9263fc9443ab427f76c3877c7f0fbbaa8bb858de68c80c5bd09325d0d6cc77';
function legacyCompanion(source) {
  if (nativeLegacyCompanion(source)) return true;
  if (!scratch.hasPatch(source) || !scratch.isPatched(source)) return false;
  const native = scratch.reverseSource(source), replay = scratch.patchSource(native);
  return native !== source && nativeLegacyCompanion(native) && !replay.missing.length && replay.next === source;
}
const selectedEdits = source => legacyCompanion(source) ? [] : source.includes('async function listKeysDetailed(namespace, options, limit = 1000) {')
  ? PREVIOUS_OPERATION_EDITS : source.includes('async function restoreFrom(store, options, deadlineAt) {')
  ? OPERATION_EDITS : source.includes('  let restoreErrorCategory = null;') ? NATIVE_EDITS
  : source.includes('  const restoreStart = Date.now();') ? EDITS : null;
export const hasPatch = s => s.includes(MARKER);
export const isPatched = s => {
  const edits = selectedEdits(s);
  return edits?.length === 0 || hasPatch(s) && !!edits && edits.every(([, to]) => count(s, to) === 1);
};
export function patchSource(source) {
  const original = source, edits = selectedEdits(source);
  if (!edits) return { next: source, applied: [], missing: ['native-restore-surface'] };
  if (isPatched(source)) return { next: source, applied: [], missing: [] };
  if (edits === OPERATION_EDITS && !source.includes('function restoreListFailure(')
      && PREVIOUS_OPERATION_EDITS.every(([, to]) => count(source, to) === 1))
    source = PREVIOUS_OPERATION_EDITS.reduceRight((s, [from, to]) => s.replace(to, () => from), source);
  if (edits === EDITS && hasPatch(source) && !source.includes('rspRestoreLogger')
      && PREVIOUS_EDITS.every(([, to]) => count(source, to) === 1))
    source = PREVIOUS_EDITS.reduceRight((s, [from, to]) => s.replace(to, () => from), source);
  if (hasPatch(source) || edits.some(([from]) => count(source, from) !== 1))
    return { next: original, applied: [], missing: ['exact-native-restore-reporting-anchors'] };
  return { next: edits.reduce((s, [from, to]) => s.replace(from, () => to), source), applied: [NAME], missing: [] };
}
export function reverse(source) {
  const edits = selectedEdits(source);
  for (const version of edits === EDITS ? [EDITS, PREVIOUS_EDITS]
    : edits === OPERATION_EDITS ? [OPERATION_EDITS, PREVIOUS_OPERATION_EDITS] : [edits]) {
    if (!version || !version.every(([, to]) => count(source, to) === 1)) continue;
    const clean = version.reduceRight((s, [from, to]) => s.replace(to, () => from), source);
    if (!hasPatch(clean)) return clean;
  }
  return source;
}
// Authenticate released contributions against the saved pristine before composing
// the new revision. This is provenance only; installs always use patchSource.
export function historicalPatchSource(source, current = '') {
  const edits = selectedEdits(source) === OPERATION_EDITS ? PREVIOUS_OPERATION_EDITS : PREVIOUS_EDITS;
  if (hasPatch(source) || edits.some(([from]) => count(source, from) !== 1)
      || !edits.every(([, to]) => count(current, to) === 1)) return { next: source };
  return { next: edits.reduce((s, [from, to]) => s.replace(from, () => to), source) };
}
const relatives = ['scripts/session-start-core.mjs', 'scripts/ruflo-memory-hooks.mjs'];
export const discover = () => discoverBrain({ includeOwned: true, allowMissingActive: true,
  ownedMarkers: [MARKER], ownedRelatives: relatives }).filter(s => s.kind === 'full')
  .flatMap(s => relatives.map(relative => path.join(s.root, relative)));
export function preflight() {
  const errors = [];
  for (const file of discover()) try {
    const stat = fs.lstatSync(file);
    if (!stat.isFile() || stat.isSymbolicLink() || patchSource(fs.readFileSync(file, 'utf8')).missing.length)
      throw Error('unproved native restore reporting source');
  } catch (e) { errors.push(`${file}: ${e.message}`); }
  return { ok: !errors.length, errors };
}
// Retire on executable pristine proof of quiet restored/partial/failure output and bounded cause diagnostics.
export const descriptor = { name: NAME, atomic: true, missingIsIncomplete: true,
  discover, preflight, patchSource, hasPatch, isPatched, reverse, historicalPatchSource };
