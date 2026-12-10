// Brain #563: compose existing native parser, dispatcher, capture and checkpoint owners.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { discover as discoverBrain, fullSurface } from '../brain-managed-memory-boundary/discovery.mjs';
import { HOME_BASE } from '../cwd/paths.mjs';
import { existingPathRelative } from '../path-containment.mjs';
import { isAntigravityEvent, normalizeAntigravityEvent, antigravityHookContext, antigravityHookOutput } from './runtime.mjs';
import { antigravityTurnLines, antigravityTranscriptLines, antigravityTranscriptIdentity, verifyAntigravityTranscript } from './lifecycle.mjs';
import { LEGACY_SPECS, LEGACY_TRANSCRIPT_IDENTITY, LEGACY_216_NORMALIZE, LEGACY_216_CONTEXT, LEGACY_219_CONTEXT, LEGACY_220_CONTEXT, LEGACY_217_LIFECYCLE_SPECS, LEGACY_224_TURN_LINES, LEGACY_ORDERED_TURN_LINES, LEGACY_224_CAPTURE_SPECS } from './legacy.mjs';
import { LEARNING_SPECS } from './distillation.mjs';
import { hasPatch as hasGemini, reverseSource as reverseGemini, patchSource as patchGemini } from '../brain-gemini-transcript/patcher.mjs';

export const NAME = 'brain-antigravity-hook-contract';
export const PATCH_MARKER = 'ruflo-source-patch (stuinfla/ruvnet-brain#563)';
export const SPECS = [
  { relative: 'scripts/hook-input.mjs', edits: [
    ['antigravity-parser', 'export function isGrokEvent(ev) {',
      `// ${PATCH_MARKER}: native Antigravity fields, without invented lifecycle events.\nimport { isAbsolute as antigravityIsAbsolute } from 'node:path';\n${isAntigravityEvent.toString()}\n\n${normalizeAntigravityEvent.toString()}\n\nexport ${antigravityHookContext.toString().replaceAll('path.isAbsolute', 'antigravityIsAbsolute')}\n\nexport function isGrokEvent(ev) {\n  if (isAntigravityEvent(ev)) return false;`],
    ['antigravity-normalization', '  if (!isGrokEvent(ev)) return ev;',
      '  if (isAntigravityEvent(ev)) return normalizeAntigravityEvent(ev);\n  if (!isGrokEvent(ev)) return ev;'],
    ['antigravity-text', "  const ev = (() => { try { const j = JSON.parse(raw); return j && typeof j === 'object' ? j : null; } catch { return null; } })();",
      "  const ev = (() => { try { const j = JSON.parse(raw); return j && typeof j === 'object' ? j : null; } catch { return null; } })();\n  if (isAntigravityEvent(ev)) return JSON.stringify(normalizeAntigravityEvent(ev));"],
  ] },
  { relative: 'scripts/hook-shim.mjs', edits: [
    ['antigravity-missing-body', '  if (!fs.existsSync(file)) return 0; // nothing to run — never invent a failure',
      "  if (!fs.existsSync(file)) {\n    if (antigravityContext) {\n      recordFailure({ error: 'missing-antigravity-hook-body' });\n      process.stderr.write('[hook-shim] Qualified Antigravity hook body is missing\\n');\n      return 1;\n    }\n    return 0;\n  }"],
    ['antigravity-shim-boundary', 'let hookInput = null;',
      `// ${PATCH_MARKER}: qualify documented startup, gate and bounded lifecycle boundaries.\n${antigravityHookContext.toString()}\n\n${antigravityHookOutput.toString()}\n\nlet antigravityContext = null;\nlet hookInput = null;`],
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
      "  const timedOut = r.error?.code === 'ETIMEDOUT' || (r.signal === 'SIGKILL' && Number.isFinite(limit));\n  let antigravityExit;\n  if (antigravityContext) {\n    if (r.stderr?.length) fs.writeSync(2, r.stderr);\n    const output = antigravityHookOutput(r, hookId, antigravityContext.event);\n    r.stdout = output.stdout;\n    antigravityExit = output.code;\n  }"],
    ['antigravity-no-false-timeout', '    return 0; // nothing partial reaches the host; a killed body never refuses',
      '    return antigravityContext ? 1 : 0; // no partial output or invented guard decision'],
    ['antigravity-no-false-spawn', "    return entry.mode === 'blocking' ? 1 : 0;",
      "    return antigravityContext ? 1 : entry.mode === 'blocking' ? 1 : 0;"],
    ['antigravity-no-false-deadline', "      process.stderr.write(`[RuvNet Brain — PROJECT CONTINUITY UNKNOWN] ${error.message}; restoration was not attempted.\\n`);\n      return 0;",
      "      process.stderr.write(`[RuvNet Brain — PROJECT CONTINUITY UNKNOWN] ${error.message}; restoration was not attempted.\\n`);\n      return antigravityContext ? 1 : 0;"],
    ['antigravity-native-decision', "  return entry.mode === 'blocking' ? (r.status ?? 0) : 0;",
      "  return antigravityContext ? antigravityExit : entry.mode === 'blocking' ? (r.status ?? 0) : 0;"],
  ] },
  { relative: 'scripts/native-turn-transcript.mjs', edits: [
    ['antigravity-transcript', 'const LIMIT = 2 * 1024 * 1024;',
      `// ${PATCH_MARKER}: public-only outcome and exact native transcript ownership.\nimport antigravityFs from 'node:fs';\nimport antigravityPath from 'node:path';\n${antigravityTurnLines.toString()}\n\nexport ${antigravityTranscriptLines.toString()}\n\nexport ${antigravityTranscriptIdentity.toString()}\n\nexport ${verifyAntigravityTranscript.toString()}\n\nconst LIMIT = 2 * 1024 * 1024;`],
    ['antigravity-turn-dispatch', "  if (host !== 'codex') return lines;",
      "  if (host === 'antigravity') return antigravityTurnLines(lines);\n  if (host !== 'codex') return lines;"],
  ] },
  { relative: 'scripts/turn-outcome-capture.mjs', edits: [
    ['antigravity-reader-import', "import { nativeTurnLines } from './native-turn-transcript.mjs';",
      `// ${PATCH_MARKER}: stream the owned transcript within the existing deadline, after native consent.\nimport { antigravityHookContext } from './hook-input.mjs';\nimport { antigravityTranscriptIdentity, verifyAntigravityTranscript, antigravityTranscriptLines } from './native-turn-transcript.mjs';\nimport { nativeTurnLines } from './native-turn-transcript.mjs';`],
    ['antigravity-distill-event', 'export function launchDetached(steps, { receipts, brainHome, projectDir, env = process.env }) {',
      'export function launchDetached(steps, { receipts, brainHome, projectDir, env = process.env, event } = {}) {'],
    ['antigravity-distill-job', 'JSON.stringify({ steps, receipts })',
      "JSON.stringify({ steps, receipts, ...(event === 'Stop' ? { event } : {}) })"],
    ['antigravity-distill-launch-error', '  child.unref();\n  return { launched: true, pid: child.pid };',
      "  if (event === 'Stop') child.on('error', error => recordHookFailure({ hook: 'turn-distill', event,\n    error: 'native distillation child error: ' + (error.code || 'spawn'),\n    ...failureScope({ project: projectDir }), ...validFailureScope(steps[0]?.failureScope) }, { brainHome }));\n  child.unref();\n  return { launched: true, pid: child.pid };"],
    ['antigravity-distill-after-receipt', "    const detached = steps.filter((item) => item.kind !== 'store');",
      `    if (host === 'antigravity' && event === 'Stop' && report.recorded === true
      && report.receipt?.verified === true && !report.pending && report.alreadyRecorded !== true
      && antigravityHookContext(JSON.stringify(payload), 'session-snapshot', [event]).eligible) {
      if (!fs.existsSync(db)) report.distill = { queued: false, skipped: 'no memory db to distill yet' };
      else {
        const step = { ...binding, kind: 'distill', ruflo, sessionHash,
          args: ['memory', 'distill', 'run', '--db', db, '--namespace', TURN_NAMESPACE, '--max-entries', '500'] };
        try {
          report.launch = launch([step], { receipts, brainHome, projectDir: binding.projectDir, env, event });
          report.distill = report.launch?.launched === true ? { queued: true, db }
            : { queued: false, skipped: 'native distillation launch not confirmed' };
        } catch (error) {
          report.distill = { queued: false, skipped: 'native distillation launch failed; no retry' };
          recordHookFailure({ hook: 'turn-distill', event, error: report.distill.skipped,
            ...failureScope({ project: projectRoot, store: db, session: payload.session_id }) }, { brainHome });
        }
      }
    }
    const detached = steps.filter((item) => item.kind !== 'store');`],
    ['antigravity-reader-descriptor', "function readTail(file, bytes = TRANSCRIPT_TAIL_BYTES) {\n  const handle = fs.openSync(file, 'r');",
      "function readTail(file, bytes = TRANSCRIPT_TAIL_BYTES, identity = null, deadlineAt, evidence) {\n  if (identity) return antigravityTranscriptLines(identity, deadlineAt, evidence);\n  const handle = fs.openSync(file, 'r');"],
    ['antigravity-settled-identity', 'export function readSettledTranscript(file, { stableMs = 400, maxMs = 2000, sleep } = {}) {',
      'export function readSettledTranscript(file, { stableMs = 400, maxMs = 2000, sleep, identity = null, deadlineAt, evidence } = {}) {'],
    ['antigravity-settled-read', '  return readTail(file);', '  return readTail(file, TRANSCRIPT_TAIL_BYTES, identity, deadlineAt, evidence);'],
    ['antigravity-no-fallback', "    const message = typeof payload.last_assistant_message === 'string' ? payload.last_assistant_message.trim() : '';",
      "    const message = host !== 'antigravity' && typeof payload.last_assistant_message === 'string' ? payload.last_assistant_message.trim() : '';"],
    ['antigravity-capture', "    if (typeof payload.transcript_path === 'string' && payload.transcript_path) {",
      `    if (host === 'antigravity') {
      const evidence = { bytesRead: 0, recordsRead: 0 };
      try {
        const identity = antigravityTranscriptIdentity(payload, home);
        turn = claudeTurn(nativeTurnLines(readTranscript(identity.file, { maxMs: 0, identity, deadlineAt, evidence }), host), host);
        if (!Number.isFinite(deadlineAt) || Date.now() >= deadlineAt) throw Object.assign(Error(), { code: 'deadline' });
      } catch (error) {
        const allowed = ['deadline', 'incomplete-read', 'malformed-record', 'missing-boundary', 'current-order', 'invalid-final'];
        const reason = allowed.includes(error.code) ? error.code : error.message === 'Antigravity transcript changed during capture' ? 'changed-file' : 'identity';
        return { ...report, refused: true, transcriptReason: reason,
          skipped: loud('Antigravity transcript capture refused: ' + reason, db, { ...corr, ...evidence }) };
      }
    }
    if (host !== 'antigravity' && typeof payload.transcript_path === 'string' && payload.transcript_path) {`],
    ['antigravity-persistence-deadline', '    if (target.optedIn) fs.mkdirSync(path.dirname(db), { recursive: true, mode: 0o700 });',
      `    if (host === 'antigravity' && (!Number.isFinite(deadlineAt) || Date.now() >= deadlineAt)) {
      return { ...report, queued: false, refused: true, transcriptReason: 'deadline',
        skipped: loud('Antigravity transcript capture refused: deadline', db, corr) };
    }
    if (target.optedIn) fs.mkdirSync(path.dirname(db), { recursive: true, mode: 0o700 });`],
  ] },
  { relative: 'scripts/session-snapshot-hook.mjs', edits: [
    ['antigravity-lifecycle-import', "import { resolveTurnDb, captureTurnOutcome } from './turn-outcome-capture.mjs';",
      `import { resolveTurnDb, captureTurnOutcome } from './turn-outcome-capture.mjs';\n// ${PATCH_MARKER}: actual Stop reuses native capture, distillation and checkpoint owners.\nimport { antigravityHookContext } from './hook-input.mjs';`],
    ['antigravity-lifecycle-eligibility', "  const host = env.RUVNET_HOOK_HOST || 'claude';",
      "  const host = env.RUVNET_HOOK_HOST || 'claude';\n  if (host === 'antigravity') {\n    const native = antigravityHookContext(JSON.stringify(payload), 'session-snapshot', [event]);\n    if (!native.eligible) return { skipped: 'Antigravity event does not certify a completed operation' };\n  }"],
    ['antigravity-stop-checkpoint', "  if (event === 'Stop') return { turn };",
      `  if (event === 'Stop') {
    if (host !== 'antigravity' || turn.recorded !== true || turn.receipt?.verified !== true
      || turn.pending || turn.alreadyRecorded === true) return { turn };
    const brainHome = env.RUVNET_BRAIN_HOME || path.join(os.homedir(), '.cache', 'ruvnet-brain');
    let learningDistill = { queued: false };
    try {
      const { learningContext } = await import('./runtime-preferences.mjs');
      const context = learningContext({ env, cwd: projectDir });
      if (context.enabled) {
        const { detachLearning } = await import('./learn-capture.mjs');
        const queued = detachLearning('--distill', { env, brainHome, cwd: projectDir, event,
          correlation: failureScope({ project: projectDir, session: payload.session_id }) }) === true;
        learningDistill = { queued, scope: context.scope };
      } else learningDistill.skipped = context.disabledReason;
    } catch {
      learningDistill.skipped = 'native observation distillation launch failed; no retry';
      recordHookFailure({ hook: 'learn-distill', event, error: learningDistill.skipped,
        ...failureScope({ project: projectDir, session: payload.session_id }) }, { brainHome });
    }
    if (deadlineAt - Date.now() < CHECKPOINT_NEED_MS) {
      recordHookFailure({ hook: 'checkpoint', event, error: 'Stop checkpoint not started: hook budget too small',
        ...failureScope({ project: projectDir, session: payload.session_id }) }, { brainHome });
      return { turn, learningDistill, checkpoint: { stored: false, skipped: 'hook budget too small; checkpoint not started' } };
    }
    return { turn, learningDistill, checkpoint: await checkpointNow({ projectDir, event, payload, env, deadlineAt, brainHome }) };
  }`],
    ['antigravity-visible-throw', '    process.stderr.write(`[session-snapshot] ${error?.message}\\n`);',
      "    if (process.env.RUVNET_HOOK_HOST === 'antigravity') process.exitCode = 1;\n    process.stderr.write(`[session-snapshot] ${error?.message}\\n`);"],
    ['antigravity-visible-refusal', '    runLifecycleBoundary(event, payload).catch(',
      `    runLifecycleBoundary(event, payload).then(result => {
      if (process.env.RUVNET_HOOK_HOST === 'antigravity' && result.turn?.refused) {
        process.stderr.write('[session-snapshot] Antigravity transcript capture refused (' + result.turn.transcriptReason + ')\\n');
        process.exitCode = 1;
      }
    }).catch(`],
  ] },
  { relative: 'scripts/ruflo-memory-hooks.mjs', edits: [
    ['antigravity-checkpoint-event', "      event: ['PreCompact', 'SessionEnd'].includes(event) ? event : 'unknown',",
      `      // ${PATCH_MARKER}: retain the actual native Stop checkpoint event.\n      event: ['Stop', 'PreCompact', 'SessionEnd'].includes(event) ? event : 'unknown',`],
  ] },
  ...LEARNING_SPECS,
];
// The released .215 reader differs only in the exact native identity function.
// Retain its complete forward/inverse profile, including the unchanged siblings.
const HISTORICAL_SPECS = [...LEGACY_SPECS, ...LEGACY_217_LIFECYCLE_SPECS,
  ...[LEGACY_219_CONTEXT, LEGACY_220_CONTEXT].flatMap(context => SPECS
    .filter(s => ['scripts/hook-input.mjs', 'scripts/hook-shim.mjs'].includes(s.relative)).map(s => ({
      relative: s.relative,
      edits: s.edits.map(([id, from, next]) => [id, from, next
        .replace(antigravityHookContext.toString(), () => context)
        .replace(antigravityHookContext.toString().replaceAll('path.isAbsolute', 'antigravityIsAbsolute'),
          () => context.replaceAll('path.isAbsolute', 'antigravityIsAbsolute'))]),
    }))), {
  relative: 'scripts/native-turn-transcript.mjs',
  edits: SPECS.find(s => s.relative === 'scripts/native-turn-transcript.mjs').edits.map(([id, from, next]) =>
    [id, from, next.replace(`export ${antigravityTranscriptLines.toString()}\n\n`, '')
      .replace(antigravityTranscriptIdentity.toString(), () => LEGACY_TRANSCRIPT_IDENTITY)
      .replace(antigravityTurnLines.toString(), () => LEGACY_224_TURN_LINES)]),
}, {
  relative: 'scripts/native-turn-transcript.mjs', requiresCurrent: true,
  edits: SPECS.find(s => s.relative === 'scripts/native-turn-transcript.mjs').edits.map(([id, from, next]) =>
    [id, from, next.replace(`export ${antigravityTranscriptLines.toString()}\n\n`, '')
      .replace(antigravityTurnLines.toString(), () => LEGACY_224_TURN_LINES)]),
}, ...SPECS.filter(s => ['scripts/hook-input.mjs', 'scripts/hook-shim.mjs'].includes(s.relative)).map(s => ({
  relative: s.relative,
  edits: s.edits.map(([id, from, next]) => [id, from, next
    .replace(normalizeAntigravityEvent.toString(), () => LEGACY_216_NORMALIZE)
    .replace(antigravityHookContext.toString(), () => LEGACY_216_CONTEXT)
    .replace(antigravityHookContext.toString().replaceAll('path.isAbsolute', 'antigravityIsAbsolute'),
      () => LEGACY_216_CONTEXT.replaceAll('path.isAbsolute', 'antigravityIsAbsolute'))]),
}))];
// Exact pre-stream reader/capture compositions remain reversible; no arbitrary old overlay qualifies.
HISTORICAL_SPECS.push({
  relative: 'scripts/native-turn-transcript.mjs', requiresCurrent: true,
  edits: SPECS.find(s => s.relative === 'scripts/native-turn-transcript.mjs').edits.map(([id, from, next]) =>
    [id, from, next.replace(`export ${antigravityTranscriptLines.toString()}\n\n`, '')
      .replace(antigravityTurnLines.toString(), () => LEGACY_ORDERED_TURN_LINES)]),
}, ...LEGACY_224_CAPTURE_SPECS);
const count = (source, text) => source.split(text).length - 1;
// Published 5.5.2 owns AGY classification/normalization. Retire only that overlap;
// the lifecycle bodies still require the shared qualification export below.
const NATIVE_INPUT_SPEC = { relative: 'scripts/hook-input.mjs', edits: [
  ['antigravity-native-context', 'export function isGrokEvent(ev) {',
    `// ${PATCH_MARKER}: reuse qualified native normalization; add missing shared context.\nimport { isAbsolute as antigravityIsAbsolute } from 'node:path';\nexport ${antigravityHookContext.toString().replaceAll('path.isAbsolute', 'antigravityIsAbsolute')}\n\nexport function isGrokEvent(ev) {`],
] };
// The released .220 native parser contributed only this exact context export.
HISTORICAL_SPECS.push({ ...NATIVE_INPUT_SPEC, nativeInput: true,
  edits: NATIVE_INPUT_SPEC.edits.map(([id, from, next]) => [id, from, next
    .replace(antigravityHookContext.toString().replaceAll('path.isAbsolute', 'antigravityIsAbsolute'),
      () => LEGACY_220_CONTEXT.replaceAll('path.isAbsolute', 'antigravityIsAbsolute'))]),
});
const nativeInputQualified = source => {
  if (hasGemini(source)) {
    const preceding = reverseGemini(source), replay = patchGemini(preceding);
    if (preceding === source || replay.missing.length || replay.next !== source) return false;
    source = preceding;
  }
  const start = source.indexOf('export const ANTIGRAVITY_TOOL_ALIASES');
  const end = source.indexOf('// ── GROK CLI PAYLOADS', start);
  return start >= 0 && end > start
    && createHash('sha256').update(source.slice(start, end)).digest('hex')
      === 'cbae06fb0d2ed8335239789206ec051562ade95dd98da85e4784c8307e2657e3'
    && count(source, 'export function isAntigravityEvent(ev) {') === 1
    && count(source, 'function normalizeAntigravityEvent(event) {') === 1
    && count(source, '  if (isAntigravityEvent(ev)) return normalizeAntigravityEvent(ev);') === 1
    && [
      ['  if (isAntigravityEvent(ev)) return false;',
        'return ev && (isAntigravityEvent(ev) || isGrokEvent(ev)) ? JSON.stringify(normalizeHostEvent(ev)) : raw;'],
      ['  if (isAntigravityEvent(ev) || isGeminiEvent(ev)) return false;',
        'return ev && (isAntigravityEvent(ev) || isGeminiEvent(ev) || isGrokEvent(ev)) ? JSON.stringify(normalizeHostEvent(ev)) : raw;'],
    ].some(([exclude, dispatch], family) => count(source, exclude) === 1 && count(source, dispatch) === 1
      && (family === 0 || patchGemini(source).missing.length === 0));
};

export const nativeCheckpointQualified = source => {
  if (source.includes('function checkpointDiagnostic(') || source.includes(PATCH_MARKER)) return false;
  const bodies = source.match(/export async function checkpoint\([\s\S]*?\n}\n/g) || [];
  return bodies.length === 1 && createHash('sha256').update(bodies[0]).digest('hex')
    === 'c151279e90e5fd1af2b2e9e707452c0ce7f083f12a07487ff4e4015a1739b4a9';
};
// Exact native 5.5.7 transcript function. Retain its dispatch and other hosts;
// replace only the function whose completion/privacy contract remains incomplete.
const NATIVE_TRANSCRIPT_FUNCTION = `function antigravityTurnLines(lines) {
  const records = [];
  let bytes = 0;
  for (let i = lines.length - 1; i >= 0; i--) {
    bytes += Buffer.byteLength(String(lines[i]));
    if (bytes > LIMIT) break;
    const record = parse(lines[i]);
    if (record && typeof record === 'object') records.push(record);
  }
  records.reverse();
  if (!records.length) return [];

  // Scope to the latest USER_EXPLICIT boundary if one exists inside the window.
  let startIdx = 0;
  for (let i = records.length - 1; i >= 0; i--) {
    const r = records[i];
    if (r.source === 'USER_EXPLICIT' || r.type === 'USER_INPUT') {
      startIdx = i;
      break;
    }
  }
  const scoped = records.slice(startIdx);
  // Filter to strictly increasing step_index within the current turn when step_index is present.
  const ordered = [];
  let maxStep = -Infinity;
  for (const r of scoped) {
    if (Number.isSafeInteger(r.step_index)) {
      if (r.step_index < maxStep) continue;
      maxStep = r.step_index;
    }
    ordered.push(r);
  }

  const out = [];
  for (const r of ordered) {
    if (r.source === 'USER_EXPLICIT' || r.type === 'USER_INPUT') {
      const content = typeof r.content === 'string' ? r.content : text(r.content);
      if (content) out.push(message('user', content));
      continue;
    }
    if (r.type === 'PLANNER_RESPONSE' || (r.source === 'MODEL' && typeof r.content === 'string')) {
      const content = typeof r.content === 'string' ? r.content : text(r.content);
      if (content) out.push(message('assistant', content));
    }
  }
  return out.map((record) => JSON.stringify(record));
}`;
const NATIVE_TRANSCRIPT_SPEC = { relative: 'scripts/native-turn-transcript.mjs', edits: [
  ['antigravity-native-transcript-residual', NATIVE_TRANSCRIPT_FUNCTION, antigravityTurnLines.toString()],
  ...SPECS.find(s => s.relative === 'scripts/native-turn-transcript.mjs').edits
    .filter(([id]) => id === 'antigravity-transcript')
    .map(([id, from, next]) => [id, from, next.replace(antigravityTurnLines.toString() + '\n\n', '')]),
] };
const matching = (source, patched, specs = SPECS) => {
  if (specs === SPECS && source.includes('Issue #563: Antigravity JSONL normalization'))
    specs = count(source, "  if (host === 'antigravity') return antigravityTurnLines(lines);") === 1
      && count(source, 'export function nativeTurnLines(lines, host) {') === 1 ? [NATIVE_TRANSCRIPT_SPEC] : [];
  else if (specs === SPECS && source.includes('function antigravityTurnLines(') && !hasPatch(source)) specs = [];
  if (specs === SPECS && source.includes('export function isAntigravityEvent('))
    specs = nativeInputQualified(source) ? [NATIVE_INPUT_SPEC] : [];
  return specs.filter(s => (!s.nativeInput || nativeInputQualified(source))
    && s.edits.every(([, from, next]) => count(source, patched ? next : from) === 1));
};
const legacy = source => count(source, PATCH_MARKER) === 1 && matching(source, true, HISTORICAL_SPECS).length === 1;
const reverse = (source, specs) => matching(source, true, specs)[0].edits.reduceRight((text, [, from, next]) => text.replace(next, () => from), source);
export const hasPatch = source => source.includes(PATCH_MARKER);
export const isPatched = source => nativeCheckpointQualified(source)
  || count(source, PATCH_MARKER) === 1 && matching(source, true).length === 1;
export function patchSource(source) {
  if (isPatched(source)) return { next: source, applied: [], missing: [] };
  if (legacy(source)) return patchSource(reverse(source, HISTORICAL_SPECS));
  const specs = matching(source, false);
  if (hasPatch(source) || specs.length !== 1) return { next: source, applied: [], missing: ['unique native Antigravity hook boundary'] };
  return { next: specs[0].edits.reduce((text, [, from, next]) => text.replace(from, () => next), source),
    applied: specs[0].edits.map(([id]) => id), missing: [] };
}
export const reverseSource = source => hasPatch(source) && isPatched(source) ? reverse(source, SPECS)
  : legacy(source) ? reverse(source, HISTORICAL_SPECS) : source;
// Provenance only: the composer's existing historical path must also be able to
// regenerate released .212/.215/.216/.219/.220 bytes from the same pristine and sibling contributions.
export function historicalPatchSource(source, current) {
  const specs = matching(source, false, HISTORICAL_SPECS)
    .filter(spec => current === undefined ? !spec.requiresCurrent : matching(current, true, [spec]).length === 1);
  if (hasPatch(source) || specs.length !== 1) return { next: source, applied: [], missing: ['unique released .212/.215/.216/.219/.220 boundary'] };
  return { next: specs[0].edits.reduce((text, [, from, next]) => text.replace(from, () => next), source),
    applied: specs[0].edits.map(([id]) => id), missing: [] };
}
export function discover() {
  const relatives = SPECS.map(s => s.relative);
  const roots = discoverBrain({ includeOwned: true, allowMissingActive: true,
    ownedMarkers: [PATCH_MARKER], ownedRelatives: relatives, requiredRelatives: [] })
    .filter(s => s.kind === 'full').map(s => s.root);
  const registry = path.join(HOME_BASE, '.claude/plugins/installed_plugins.json');
  if (fs.existsSync(registry)) for (const row of JSON.parse(fs.readFileSync(registry, 'utf8')).plugins?.['ruvnet-brain@ruvnet-brain'] || []) {
    // Inventory also runs for unselected targets. Missing members belong to selected-target
    // preflight, not an exception that disables another target's legacy-shell observation.
    if (typeof row.installPath !== 'string') throw Error('Registered Brain hook identity is invalid');
    const shell = fullSurface(fs.realpathSync(row.installPath), row.version, 'registered Brain hooks', []);
    if (!shell)
      throw Error('Registered Brain hook identity is invalid');
    roots.push(shell.root);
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
  discover, patchSource, hasPatch, isPatched, reverse: reverseSource, historicalPatchSource, preflight };
