import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import vm from 'node:vm';
import { spawnSync } from 'node:child_process';
import { patchSource, isPatched, reverseSource, nativeCheckpointQualified, historicalPatchSource } from '../lib/brain-antigravity-hook-contract/patcher.mjs';
import { LEGACY_SPECS, LEGACY_TRANSCRIPT_IDENTITY } from '../lib/brain-antigravity-hook-contract/legacy.mjs';
import { antigravityHookContext, antigravityHookOutput, normalizeAntigravityEvent } from '../lib/brain-antigravity-hook-contract/runtime.mjs';
import * as lifecycle from '../lib/brain-antigravity-hook-contract/lifecycle.mjs';
import * as diagnostics from '../lib/brain-capture-diagnostics/patcher.mjs';
import * as gemini from '../lib/brain-gemini-transcript/patcher.mjs';

const fixture = name => fs.readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8');
const originals = JSON.parse(fixture('brain-native-5.4.1.json')).sources;
const hash = s => crypto.createHash('sha256').update(s).digest('hex');
const extract = (source, name) => {
  const match = new RegExp(`(?:export )?(?:async )?function ${name}\\([\\s\\S]*?\\n}(?=\\n|$)`).exec(source);
  assert(match, name); return match[0].replace(/^export /, '');
};
const patched = {};
for (const name of ['turn-outcome-capture.mjs', 'session-snapshot-hook.mjs', 'ruflo-memory-hooks.mjs']) {
  const entry = originals['scripts/' + name]; assert.equal(hash(entry.source), entry.sha256);
  let before = diagnostics.patchSource(entry.source).next;
  if (gemini.SPECS.some(s => s.relative === 'scripts/' + name)) before = gemini.patchSource(before).next;
  const result = patchSource(before); assert.deepEqual(result.missing, [], name);
  assert(isPatched(result.next)); assert.equal(reverseSource(result.next), before);
  assert.equal(patchSource(result.next).next, result.next);
  assert.equal(spawnSync(process.execPath, ['--input-type=module', '--check'], { input: result.next }).status, 0);
  patched[name] = result.next;
}
const readerBefore = gemini.patchSource(fixture('brain-antigravity-transcript.mjs')).next;
const readerSource = patchSource(readerBefore).next;
assert(isPatched(readerSource) && gemini.isPatched(readerSource));
assert.equal(reverseSource(readerSource), readerBefore);
const reader = await import('data:text/javascript;base64,' + Buffer.from(readerSource).toString('base64'));
const releasedReader = historicalPatchSource(readerBefore).next;
assert(releasedReader.includes(LEGACY_TRANSCRIPT_IDENTITY));
assert.equal(reverseSource(releasedReader), readerBefore);
assert.equal(patchSource(releasedReader).next, readerSource, 'exact .215 plus Gemini upgrade');
assert(!isPatched(releasedReader), 'the old reader must require the narrow upgrade');
const foreignReader = releasedReader.replace('stat.uid !== process.getuid()', 'false');
assert(patchSource(foreignReader).missing.length); assert.equal(reverseSource(foreignReader), foreignReader);
const oldReader = await import('data:text/javascript;base64,' + Buffer.from(releasedReader).toString('base64'));

const nativeCheckpoint = fixture('brain-antigravity-checkpoint.mjs');
assert(nativeCheckpointQualified(nativeCheckpoint)); assert.equal(patchSource(nativeCheckpoint).next, nativeCheckpoint);
assert.equal(reverseSource(nativeCheckpoint), nativeCheckpoint, 'already-native event handling is never rewritten');
assert(!nativeCheckpointQualified(nativeCheckpoint.replace('readBack === value', 'true')), 'foreign native behavior cannot pass the hash profile');
const checkpointWrites = [];
const nativeCheckpointCtx = vm.createContext({ crypto, process, Date, AUTO_PREFIX: 'fixture-',
  projectStore: () => ({ adopted: true, db: '/inert', root: '/fixture', namespace: 'project' }),
  gitFacts: () => ({ branch: 'fixture', head: 'fixture' }),
  rufloMemory: async args => { checkpointWrites.push(args); return { ok: true }; },
  retrieve: async () => checkpointWrites.at(-1)[checkpointWrites.at(-1).indexOf('--value') + 1],
});
vm.runInContext(nativeCheckpoint.replace('export ', ''), nativeCheckpointCtx);
const nativeSaved = await nativeCheckpointCtx.checkpoint({ projectDir: '/fixture', event: 'Stop', payload: { session_id: 'fixture' } });
assert.equal(nativeSaved.verified, true);
assert.equal(JSON.parse(checkpointWrites[0][checkpointWrites[0].indexOf('--value') + 1]).event, 'Stop');
for (const spec of LEGACY_SPECS) {
  const source = fixture(spec.relative.endsWith('hook-input.mjs') ? 'brain-antigravity-input.mjs' : 'brain-antigravity-shim.mjs');
  const sibling = gemini.patchSource(source).next;
  const old = spec.edits.reduce((s, [, from, to]) => s.replace(from, () => to), sibling);
  const next = patchSource(old);
  assert.deepEqual(next.missing, []); assert(isPatched(next.next) && gemini.isPatched(next.next));
  assert.equal(reverseSource(old), sibling); assert.equal(reverseSource(next.next), sibling);
  assert.equal(next.next, patchSource(sibling).next, 'upgrade exactly released .212 plus Gemini');
  const foreign = old.replace('antigravityContext = null', 'antigravityContext = false');
  if (foreign !== old) { assert(patchSource(foreign).missing.length); assert.equal(reverseSource(foreign), foreign); }
}

const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'rsp-agy-lifecycle-')));
try {
  const project = path.join(dir, 'project'); fs.mkdirSync(project);
  const id = '11111111-1111-4111-8111-111111111111';
  const artifact = path.join(dir, '.gemini', 'antigravity-cli', 'brain', id);
  const file = path.join(artifact, '.system_generated', 'logs', 'transcript.jsonl');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const payload = { conversationId: id, cwd: project, artifactDirectoryPath: artifact, transcriptPath: file,
    fullyIdle: true, executionNum: 0, terminationReason: 'NO_TOOL_CALL', error: '' };
  const context = value => antigravityHookContext(JSON.stringify(value), 'session-snapshot', ['Stop']);
  assert(context(payload).eligible); assert(context({ ...payload, continuationActive: true }).eligible);
  for (const change of [{ fullyIdle: false }, { fullyIdle: undefined }, { fullyIdle: 'true' }, { error: 'failure' },
    { error: null }, { executionNum: -1 }, { executionNum: undefined }, { terminationReason: 'model_stop' },
    ...['ERROR', 'USER_CANCELED', 'MAX_INVOCATIONS', 'TERMINAL_CUSTOM_HOOK'].map(terminationReason => ({ terminationReason }))])
    assert.equal(context({ ...payload, ...change }).eligible, false);
  for (const event of ['SessionEnd', 'PreCompact', 'UserPromptSubmit', 'PostInvocation'])
    assert.throws(() => antigravityHookContext(JSON.stringify(payload), 'session-snapshot', [event]), /Unqualified/);
  assert.throws(() => context({ ...payload, cwd: undefined, workspacePaths: [project] }), /cwd/);
  assert.deepEqual(JSON.parse(antigravityHookOutput({ status: 0 }, 'session-snapshot', 'Stop').stdout), { decision: 'stop' });
  assert.deepEqual(JSON.parse(antigravityHookOutput({ status: 0 }, 'session-snapshot', 'PostToolUse').stdout), {});
  for (const status of [1, 2, 7]) assert.equal(antigravityHookOutput({ status }, 'session-snapshot', 'Stop').code, status);
  assert.equal(antigravityHookOutput({ status: 0, signal: 'SIGTERM' }, 'session-snapshot', 'Stop').code, 1);

  const outcome = 'The public result identifies a narrow implementation boundary and its observed validation. '.repeat(4);
  const rows = text => [
    { step_index: 0, source: 'USER_EXPLICIT', type: 'USER_INPUT', status: 'DONE', content: 'PRIVATE_USER_NONCE' },
    { step_index: 1, source: 'SYSTEM_SDK', type: 'SYSTEM_MESSAGE', status: 'DONE', content: 'PRIVATE_SYSTEM_NONCE' },
    { step_index: 2, source: 'MODEL', type: 'PLANNER_RESPONSE', status: 'DONE', content: text, thinking: 'PRIVATE_THINKING_NONCE' },
  ];
  const lines = rows(outcome).map(JSON.stringify);
  const projection = reader.nativeTurnLines(lines, 'antigravity');
  assert.equal(JSON.parse(projection[0]).message.content, outcome); assert(!JSON.stringify(projection).includes('PRIVATE_'));
  for (const input of [lines.slice(1), [...lines, lines[2]], [lines[1], lines[0], lines[2]], [...lines, '{torn'],
    [...lines.slice(0, 2), JSON.stringify({ ...rows(outcome)[2], status: 'RUNNING' })],
    [...lines.slice(0, 2), JSON.stringify({ ...rows(outcome)[2], content: { text: 'private nested' } })]])
    assert.throws(() => reader.nativeTurnLines(input, 'antigravity'), /Antigravity/);
  const writeTranscript = text => fs.writeFileSync(file, rows(text).map(JSON.stringify).join('\n') + '\n');
  writeTranscript(outcome);
  const state = { exclusions: [], consent: null, writes: [], failures: [], row: { status: 0, verified: true } };
  const captureSource = patched['turn-outcome-capture.mjs'];
  const privacy = fixture('brain-native-4510/scripts/turn-capture-privacy.mjs');
  const scopedFs = Object.create(fs);
  const ctx = vm.createContext({ fs: scopedFs, antigravityFs: scopedFs, os, path, crypto, Buffer, process, Date, TextDecoder,
    ...lifecycle, nativeTurnLines: reader.nativeTurnLines, antigravityHookContext,
    redactText: s => s, normalizeHostEvent: normalizeAntigravityEvent,
    MIN_OUTCOME_CHARS: 200, TRANSCRIPT_TAIL_BYTES: 2 * 1024 * 1024, STEP_TIMEOUT_MS: 60_000, TURN_NAMESPACE: 'turns',
    RECEIPTS_READ_BYTES: 512 * 1024,
    resolveTurnDb: () => ({ projectRoot: project, db: path.join(project, 'inert-store'), scope: 'project',
      contentPathExcludes: state.exclusions, capturePath: project, ...(state.consent ? { skipped: state.consent } : {}) }),
    resolveRuflo: () => '/inert/ruflo', storeEncryptedAtRest: () => false,
    launchDetached: () => { throw Error('unexpected detached process'); },
    launchFreshTurn: () => { throw Error('unexpected detached process'); },
    runSteps: () => { throw Error('unexpected native writer'); },
    projectName: () => 'fixture', digest: hash, recordHookFailure: row => state.failures.push(row),
    failureScope: () => ({}), turnAttemptPending: () => false,
  });
  const privacyBody = privacy.slice(privacy.indexOf('const normalized ='), privacy.indexOf('// Only derived content'));
  vm.runInContext(privacyBody.replaceAll('export ', ''), ctx);
  const stateStart = captureSource.indexOf('const readTurnState =');
  const stateEnd = captureSource.indexOf('/**\n * Capture this turn', stateStart);
  assert(stateEnd > stateStart);
  vm.runInContext(lifecycle.antigravityTranscriptLines.toString(), ctx);
  vm.runInContext(['textOf', 'patchFiles', 'claudeTurn', 'readTail', 'readSettledTranscript', 'buildTurnRecord']
    .map(name => extract(captureSource, name)).join('\n') + '\n' + captureSource.slice(stateStart, stateEnd)
      .replace(/^export /gm, '').replaceAll('import.meta.url', "'file:///inert/native-capture.mjs'")
    + '\n' + extract(captureSource, 'captureTurnOutcome'), ctx);
  const capture = (overrides = {}) => ctx.captureTurnOutcome({ projectDir: project, event: 'Stop',
    payload: normalizeAntigravityEvent(payload), host: 'antigravity', home: dir, env: {},
    deadlineAt: Date.now() + 30_000, write: job => {
      state.writes.push(job); return [{ ...state.row }];
    }, ...overrides });
  const readSettled = (file, options) => Array.from(ctx.readSettledTranscript(file, { deadlineAt: Date.now() + 30000, ...options }));
  const identity = lifecycle.antigravityTranscriptIdentity(payload, dir);
  assert.equal(readSettled(file, { maxMs: 0, identity }).filter(Boolean).length, 3);
  const fullFile = path.join(path.dirname(file), 'transcript_full.jsonl');
  const fullPayload = normalizeAntigravityEvent({ ...payload, transcriptPath: fullFile });
  const fullText = fixture('brain-antigravity-full-transcript.jsonl');
  fs.writeFileSync(fullFile, fullText);
  assert.throws(() => oldReader.antigravityTranscriptIdentity(fullPayload, dir), /conversation/);
  const fullIdentity = reader.antigravityTranscriptIdentity(fullPayload, dir);
  const fullLines = readSettled(fullFile, { maxMs: 0, identity: fullIdentity });
  const fullProjection = reader.nativeTurnLines(fullLines, 'antigravity');
  const fullPublic = JSON.parse(fullText.trim().split('\n').at(-1)).content;
  assert.equal(JSON.parse(fullProjection[0]).message.content, fullPublic);
  assert(!JSON.stringify(fullProjection).includes('PRIVATE_'), 'thinking and unknown nested fields never enter the public projection');
  for (const name of ['transcript_full.json', 'transcript_full.jsonl.bak', 'other.jsonl', '../logs/transcript_full.jsonl'])
    assert.throws(() => reader.antigravityTranscriptIdentity({ ...payload, transcriptPath: path.dirname(file) + '/' + name }, dir), /conversation/);
  for (const value of [null, undefined, 3, {}])
    assert.throws(() => reader.antigravityTranscriptIdentity({ ...payload, transcriptPath: value }, dir), /conversation/);
  fs.unlinkSync(fullFile);
  assert.equal(capture({ payload: fullPayload }).refused, true, 'no compact-file fallback when the selected full file is absent');
  fs.symlinkSync(file, fullFile);
  assert.throws(() => reader.antigravityTranscriptIdentity(fullPayload, dir), /ownership/);
  fs.unlinkSync(fullFile); fs.writeFileSync(fullFile, '{torn');
  assert.equal(capture({ payload: { ...fullPayload, last_assistant_message: outcome } }).refused, true, 'no content or compact-file fallback');
  fs.writeFileSync(fullFile, fullText);
  const priorFull = reader.antigravityTranscriptIdentity(fullPayload, dir);
  fs.renameSync(fullFile, fullFile + '.held'); fs.writeFileSync(fullFile, fullText);
  assert.throws(() => readSettled(fullFile, { maxMs: 0, identity: priorFull }), /changed/);
  fs.unlinkSync(fullFile); fs.renameSync(fullFile + '.held', fullFile);
  assert.equal(state.writes.length, 0); state.failures.length = 0;

  for (const change of [{ conversationId: id.replace(/^1/, '2') }, { artifactDirectoryPath: project },
    { transcriptPath: path.join(project, 'transcript.jsonl') }])
    assert.throws(() => lifecycle.antigravityTranscriptIdentity({ ...payload, ...change }, dir), /conversation/);
  const foreign = path.join(dir, 'foreign.jsonl'); fs.writeFileSync(foreign, lines.join('\n'));
  fs.renameSync(file, file + '.held'); fs.symlinkSync(foreign, file);
  assert.throws(() => lifecycle.antigravityTranscriptIdentity(payload, dir), /ownership/);
  assert.throws(() => readSettled(file, { maxMs: 0, identity }));
  fs.unlinkSync(file); fs.renameSync(file + '.held', file);
  const priorFile = lifecycle.antigravityTranscriptIdentity(payload, dir);
  fs.renameSync(file, file + '.held'); writeTranscript(outcome);
  assert.throws(() => readSettled(file, { maxMs: 0, identity: priorFile }), /changed/);
  fs.unlinkSync(file); fs.renameSync(file + '.held', file);
  const priorDirectory = lifecycle.antigravityTranscriptIdentity(payload, dir);
  fs.renameSync(artifact, artifact + '.held'); fs.mkdirSync(path.dirname(file), { recursive: true }); writeTranscript(outcome);
  assert.throws(() => readSettled(file, { maxMs: 0, identity: priorDirectory }), /changed/);
  fs.rmSync(artifact, { recursive: true }); fs.symlinkSync(artifact + '.held', artifact);
  assert.throws(() => lifecycle.antigravityTranscriptIdentity(payload, dir), /ownership/);
  fs.unlinkSync(artifact); fs.renameSync(artifact + '.held', artifact);
  const stale = lifecycle.antigravityTranscriptIdentity(payload, dir); writeTranscript(outcome + 'changed');
  assert.throws(() => readSettled(file, { maxMs: 0, identity: stale }), /changed/);
  writeTranscript(outcome);
  let mutate = true;
  scopedFs.readSync = (...args) => { const n = fs.readSync(...args); if (mutate) { mutate = false; fs.appendFileSync(file, '\n'); } return n; };
  assert.throws(() => readSettled(file, { maxMs: 0, identity: lifecycle.antigravityTranscriptIdentity(payload, dir) }), /changed/);
  scopedFs.readSync = fs.readSync;
  scopedFs.readSync = (...args) => fs.readSync(...args) - 1;
  assert.throws(() => readSettled(file, { maxMs: 0, identity: lifecycle.antigravityTranscriptIdentity(payload, dir) }), /incomplete/);
  scopedFs.readSync = fs.readSync;
  const absent = { ...payload, transcriptPath: '/absent', last_assistant_message: outcome };
  const noRead = { ...payload };
  Object.defineProperty(noRead, 'transcriptPath', { get() { throw Error('transcript accessed after opt-out'); } });
  assert.match(capture({ env: { RUVNET_TURN_CAPTURE: 'off' }, payload: noRead }).skipped, /off/);
  let result = capture({ env: { RUVNET_TURN_CAPTURE: 'off' }, payload: absent });
  assert.match(result.skipped, /off/); assert.equal(state.failures.length, 0); assert.equal(state.writes.length, 0);
  state.consent = 'persisted opt-out'; result = capture({ payload: noRead });
  assert.equal(result.skipped, state.consent); assert.equal(state.failures.length, 0); state.consent = null;
  result = capture({ payload: absent }); assert.equal(result.refused, true); assert.equal(state.writes.length, 0);
  for (const text of ['{torn', lines.slice(1).join('\n')]) {
    fs.writeFileSync(file, text); result = capture(); assert.equal(result.refused, true); assert.equal(state.writes.length, 0);
  }
  writeTranscript(outcome); result = capture({ deadlineAt: Date.now() - 1 }); assert.equal(result.transcriptReason, 'deadline'); assert.equal(state.writes.length, 0);
  result = capture({ now: () => { ctx.Date = { now: () => Infinity }; return new Date(); } }); ctx.Date = Date; assert.equal(result.transcriptReason, 'deadline'); assert.equal(state.writes.length, 0);
  writeTranscript('tiny'); result = capture(); assert.equal(result.skipped, 'trivial turn'); assert.equal(state.writes.length, 0);
  state.exclusions = [path.join(project, 'private')]; writeTranscript(outcome + ' See ' + path.join(project, 'private', 'secret.md'));
  result = capture(); assert.match(result.skipped, /excluded resource/); assert.equal(state.writes.length, 0); state.exclusions = [];
  fs.writeFileSync(file, JSON.stringify({ ...rows(outcome)[0], content: 'x'.repeat(4 * 1024 * 1024) }) + '\n' + lines.slice(1).join('\n'));
  result = capture(); assert.equal(result.recorded, true); assert.equal(state.writes.length, 1);
  assert(!result.value.includes('PRIVATE_')); assert(!result.value.includes('FILES CHANGED')); assert(!result.value.includes('ACTIONS:'));
  result = capture(); assert.equal(result.recorded, false); assert.match(result.skipped, /already/); assert.equal(state.writes.length, 1);
  writeTranscript(outcome + ' A different result.'); state.row = { status: 1, verified: false };
  result = capture(); assert.equal(result.recorded, false); assert.equal(state.writes.length, 2);
  writeTranscript(outcome + ' Historical exact readback.'); state.row = { status: 0, verified: true, alreadyRecorded: true, committedAt: '2026-11-29T10:00:00.000Z' };
  result = capture(); assert.equal(result.alreadyRecorded, true);

  state.row = { status: 0, verified: true };
  const beforeFull = state.writes.length;
  result = capture({ payload: fullPayload }); assert.equal(result.recorded, true);
  assert.equal(state.writes.length, beforeFull + 1); assert(result.value.includes(fullPublic));
  assert(!result.value.includes('PRIVATE_'));

  // Execute existing lifecycle body; only its capture/store/learning boundaries are inert.
  const lifecycleState = { turn: { recorded: true, receipt: { verified: true } }, checkpoint: { stored: true, verified: true }, calls: [] };
  const env = { RUVNET_HOOK_HOST: 'antigravity', RUVNET_BRAIN_HOME: path.join(dir, 'brain') };
  const moduleFile = path.join(dir, 'snapshot-test.mjs');
  let body = extract(patched['session-snapshot-hook.mjs'], 'runLifecycleBoundary');
  body = body.replace("const { captureLearning } = await import('./learn-capture.mjs');", 'const { captureLearning } = globalThis.__agyFixture;');
  body = body.replaceAll("await import('./runtime-preferences.mjs')", 'globalThis.__agyFixture')
    .replaceAll("await import('./learn-capture.mjs')", 'globalThis.__agyFixture');
  fs.writeFileSync(moduleFile, `const {path,os,antigravityHookContext,normalizeHostEvent,captureTurnOutcome,checkpointNow,recordHookFailure,failureScope,projectDirectory}=globalThis.__agyFixture;\nconst CHECKPOINT_NEED_MS=2600;const effectiveBudgetMs=()=>30000;\nexport ${body}`);
  globalThis.__agyFixture = { path, os, antigravityHookContext, normalizeHostEvent: normalizeAntigravityEvent,
    projectDirectory: () => { throw Error('unexpected plugin cwd fallback'); }, failureScope: () => ({}),
    captureTurnOutcome: args => { lifecycleState.calls.push(['turn', args]); return lifecycleState.turn; },
    checkpointNow: args => { lifecycleState.calls.push(['checkpoint', args]); if (lifecycleState.checkpoint instanceof Error) throw lifecycleState.checkpoint; return lifecycleState.checkpoint; },
    captureLearning: (input, options) => { lifecycleState.calls.push(['learning', input, options]); return false; },
    learningContext: () => ({ enabled: false, disabledReason: 'fixture-opt-out' }),
    recordHookFailure: row => lifecycleState.calls.push(['failure', row]),
  };
  const boundary = (await import('file://' + moduleFile)).runLifecycleBoundary;
  const checkpointModule = path.join(dir, 'checkpoint-test.mjs');
  let checkpointBody = extract(patched['session-snapshot-hook.mjs'], 'checkpointNow');
  checkpointBody = checkpointBody.replace("const { checkpoint } = await import('./ruflo-memory-hooks.mjs');", 'const { checkpoint } = globalThis.__agyCheckpointFixture;');
  fs.writeFileSync(checkpointModule, 'const {resolveTurnDb,recordHookFailure,failureScope}=globalThis.__agyCheckpointFixture;\nconst correlationFields=()=>({});\nexport ' + checkpointBody);
  const checkpoints = { consent: {}, saved: {}, failures: [], calls: 0 };
  globalThis.__agyCheckpointFixture = { resolveTurnDb: () => checkpoints.consent, failureScope: () => ({}),
    recordHookFailure: row => checkpoints.failures.push(row), checkpoint: () => { checkpoints.calls++; return checkpoints.saved; } };
  const checkpointNow = (await import('file://' + checkpointModule)).checkpointNow;
  for (const [saved, failures] of [[{ stored: true, verified: true, key: 'exact' }, 0],
    [{ stored: false, skipped: 'project has not adopted a store' }, 0],
    [{ stored: false, skipped: 'canonical project store refused' }, 1],
    [{ stored: false, key: 'uncertain', skipped: 'store failed' }, 1],
    [{ stored: true, key: 'unverified', verified: false }, 1]]) {
    checkpoints.saved = saved; checkpoints.failures = [];
    assert.equal(await checkpointNow({ projectDir: project, event: 'Stop', payload, env }), saved);
    assert.equal(checkpoints.failures.length, failures); if (failures) assert.equal(checkpoints.failures[0].event, 'Stop');
  }
  checkpoints.consent = { skipped: 'persisted opt-out' }; const callsBefore = checkpoints.calls;
  assert.equal((await checkpointNow({ projectDir: project, event: 'Stop', payload, env })).skipped, 'persisted opt-out');
  assert.equal(checkpoints.calls, callsBefore); delete globalThis.__agyCheckpointFixture;
  // Exercise the final CLI promise/refusal boundary with inert body reports.
  const cli = path.join(dir, 'session-snapshot-hook.mjs');
  const tail = patched['session-snapshot-hook.mjs'].slice(patched['session-snapshot-hook.mjs'].indexOf("if (process.argv[1] && path.resolve"));
  fs.writeFileSync(cli, `import fs from 'node:fs';import path from 'node:path';\nconst failureScope=()=>({}),validFailureScope=()=>({}),redactText=s=>s,recordHookFailure=()=>{};\nconst runLifecycleBoundary=()=>Promise.resolve(JSON.parse(process.env.INERT_REPORT));\n` + tail);
  for (const [report, code] of [[{ turn: { refused: true } }, 1], [{ turn: { skipped: 'persisted opt-out' } }, 0],
    [{ turn: { pending: true } }, 0], [{ turn: { recorded: true }, checkpoint: { stored: false, key: 'uncertain' } }, 0],
    [{ turn: { recorded: true }, checkpoint: { stored: true, verified: false } }, 0]]) {
    const terminal = spawnSync(process.execPath, [cli, 'Stop'], { input: '{}', encoding: 'utf8',
      env: { ...process.env, ...env, INERT_REPORT: JSON.stringify(report) } });
    assert.equal(terminal.status, code, terminal.stderr);
    assert.equal(terminal.stdout, '', 'advisory body never prints a persistence success claim');
    if (code) assert.match(terminal.stderr, /refused/);
  }
  const runStop = () => boundary('Stop', payload, { env, deadlineAt: Date.now() + 30_000 });
  result = await runStop(); assert.equal(result.checkpoint.verified, true); assert.equal(lifecycleState.calls[1][1].event, 'Stop');
  for (const turn of [{ recorded: false }, { pending: true }, { recorded: true, receipt: { verified: false } },
    { recorded: true, receipt: { verified: true }, alreadyRecorded: true }, { skipped: 'trivial turn' }, { refused: true }]) {
    lifecycleState.turn = turn; lifecycleState.calls = []; await runStop(); assert(!lifecycleState.calls.some(c => c[0] === 'checkpoint'));
  }
  lifecycleState.turn = { recorded: true, receipt: { verified: true } }; lifecycleState.calls = [];
  result = await boundary('Stop', { ...payload, fullyIdle: false }, { env }); assert(result.skipped); assert.equal(lifecycleState.calls.length, 0);
  result = await boundary('Stop', payload, { env, deadlineAt: Date.now() + 100 }); assert.match(result.checkpoint.skipped, /not started/);
  lifecycleState.checkpoint = { stored: true, verified: false }; result = await runStop(); assert.equal(result.checkpoint.verified, false);
  lifecycleState.turn = { skipped: 'same turn outcome already queued or verified' }; lifecycleState.calls = []; await runStop();
  assert(!lifecycleState.calls.some(c => c[0] === 'checkpoint'), 'failed/uncertain checkpoint is not replayed on repeated Stop');
  lifecycleState.turn = { recorded: true, receipt: { verified: true } }; lifecycleState.checkpoint = Error('uncertain checkpoint');
  await assert.rejects(runStop(), /uncertain checkpoint/);
  const post = { ...payload, stepIdx: 3, toolCall: { name: 'run_command', args: { CommandLine: 'npm test', Cwd: '/foreign' } } };
  lifecycleState.calls = []; await boundary('PostToolUse', post, { env });
  assert.equal(lifecycleState.calls.length, 1); assert.equal(lifecycleState.calls[0][0], 'learning');
  assert.equal(lifecycleState.calls[0][1].cwd, project); assert.equal(lifecycleState.calls[0][1].tool_response, undefined);
  lifecycleState.calls = []; await boundary('PostToolUse', { ...post, error: 'tool failed' }, { env }); assert.equal(lifecycleState.calls.length, 0);
  const learningSource = originals['scripts/learn-capture.mjs'].source;
  const observed = [], learningState = { enabled: false };
  const learningCtx = vm.createContext({ process, Date, String,
    learningContext: () => ({ enabled: learningState.enabled }), failureScope: () => ({}), validFailureScope: () => ({}), shortHash: hash,
    defaultBrainHome: () => dir, resolveRuflo: () => '/inert/ruflo', observationKey: () => 'inert-observation',
    recentlyCaptured: () => false, captureInFlight: () => false, markCaptured: () => {},
    captureTimingWrite: fn => fn(() => {}), captureTimingRefusal: () => {}, recordHookFailure: () => {},
    recordLearningObservation: (_bin, _context, observation) => { observed.push(observation); return true; },
  });
  const vocabulary = learningSource.slice(learningSource.indexOf('const verbs ='), learningSource.indexOf('/**\n * One PostToolUse'));
  assert(vocabulary.includes('safeAction'));
  vm.runInContext(vocabulary.replace(/^export /gm, '') + '\n' + extract(learningSource, 'captureLearning'), learningCtx);
  const observe = input => learningCtx.captureLearning(normalizeAntigravityEvent(input), { env: {}, binary: '/inert/ruflo', brainHome: dir });
  assert.equal(observe(post), false); assert.equal(observed.length, 0);
  learningState.enabled = true; assert.equal(observe(post), true); assert.equal(observed.length, 1);
  assert.equal(observed[0].tool, 'Bash'); assert.equal(observed[0].action, 'npm test');
  assert.deepEqual(Object.keys(observed[0]).sort(), ['action', 'session', 'tool'], 'no fabricated result or success claim');
  assert.equal(observe({ ...post, error: 'failed' }), false); assert.equal(observed.length, 1);
  const postWrite = { ...JSON.parse(fixture('brain-antigravity-write-file.json')), cwd: project, hookEventName: 'PostToolUse' };
  for (const error of [undefined, '', 'failed write', null, false, [], { message: 'invalid native error' }]) {
    lifecycleState.calls = []; await boundary('PostToolUse', { ...postWrite, error }, { env });
    assert.equal(lifecycleState.calls.length, error === undefined || error === '' ? 1 : 0);
    if (lifecycleState.calls.length) assert.equal(lifecycleState.calls[0][1].tool_response, undefined);
  }
  learningState.enabled = false; assert.equal(observe(postWrite), false); assert.equal(observed.length, 1);
  learningState.enabled = true; assert.equal(observe(postWrite), true); assert.equal(observed.length, 2);
  assert.equal(observed[1].tool, 'Write'); assert.equal(observed[1].action, 'edit file', 'native privacy minimization is preserved');
  assert.deepEqual(Object.keys(observed[1]).sort(), ['action', 'session', 'tool']);
  assert(!JSON.stringify(observed[1]).includes(postWrite.toolCall.args.Content), 'no file content/result fabricated as learning');
  assert.equal(observe({ ...postWrite, error: 'write failed' }), false); assert.equal(observed.length, 2);
  for (const host of ['claude', 'codex', 'gemini']) {
    lifecycleState.calls = []; await boundary('Stop', payload, { env: { ...env, RUVNET_HOOK_HOST: host } });
    assert.deepEqual(lifecycleState.calls.map(c => c[0]), ['turn']);
  }
  delete globalThis.__agyFixture;
} finally { fs.rmSync(dir, { recursive: true, force: true }); }

// Exercise the actual managed-boundary preflight on a disposable released .212
// composition, not just virtual target status. No installed module is imported.
const upgradeHome = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'rsp-agy-upgrade-')));
try {
  const script = `
    import assert from 'node:assert/strict';
    import fs from 'node:fs';
    import path from 'node:path';
    const home=process.env.RUFLO_SOURCE_PATCH_HOME,root=path.join(home,'.cache/ruvnet-brain/versions/9.9.9');
    const write=(relative,body)=>{const f=path.join(root,relative);fs.mkdirSync(path.dirname(f),{recursive:true});fs.writeFileSync(f,body);};
    const {fixtureSources}=await import(${JSON.stringify(new URL('../lib/brain-managed-memory-boundary/transforms.mjs', import.meta.url).href)});
    const native=fixtureSources();
    write('.claude-plugin/plugin.json',JSON.stringify({name:'ruvnet-brain',version:'9.9.9'}));
    write('mcp/server.mjs',native.mcp);write('scripts/hijack-ruvnet.sh',native.nativeHijack);
    write('scripts/hook-shim.mjs',${JSON.stringify(fixture('brain-antigravity-shim.mjs'))}+native.nativeShim);
    write('scripts/hook-input.mjs',${JSON.stringify(fixture('brain-antigravity-input.mjs'))});
    write('scripts/native-turn-transcript.mjs',${JSON.stringify(fixture('brain-antigravity-transcript.mjs'))});
    write('scripts/turn-outcome-capture.mjs',${JSON.stringify(originals['scripts/turn-outcome-capture.mjs'].source)});
    write('scripts/session-snapshot-hook.mjs',${JSON.stringify(originals['scripts/session-snapshot-hook.mjs'].source)});
    write('scripts/ruflo-memory-hooks.mjs',${JSON.stringify(originals['scripts/ruflo-memory-hooks.mjs'].source)});
    write('scripts/learn-capture.mjs',${JSON.stringify(originals['scripts/learn-capture.mjs'].source)});
    fs.writeFileSync(path.join(home,'.cache/ruvnet-brain/active.json'),JSON.stringify({version:'9.9.9',codeRoot:'versions/9.9.9'}));
    const boundary=await import(${JSON.stringify(new URL('../lib/brain-managed-memory-boundary/patcher.mjs', import.meta.url).href)});
    const state=await import(${JSON.stringify(new URL('../lib/cwd/state.mjs', import.meta.url).href)});
    state.addPluginTargets(['brain-managed-memory-boundary']);
    const initial=boundary.apply();assert.equal(initial.errors,0);assert.equal(initial.incomplete,0,JSON.stringify(initial));
    const agy=await import(${JSON.stringify(new URL('../lib/brain-antigravity-hook-contract/patcher.mjs', import.meta.url).href)});
    const gemini=await import(${JSON.stringify(new URL('../lib/brain-gemini-transcript/patcher.mjs', import.meta.url).href)});
    const released=await import(${JSON.stringify(new URL('../lib/brain-antigravity-hook-contract/legacy.mjs', import.meta.url).href)});
    const file=path.join(root,'scripts/hook-shim.mjs'),backup=file+'.rsp-backup';
    const pristine=fs.readFileSync(backup,'utf8'),sibling=gemini.patchSource(fs.readFileSync(file,'utf8')).next;
    const spec=released.LEGACY_SPECS.find(s=>s.relative==='scripts/hook-shim.mjs');
    const previous=spec.edits.reduce((text,[,from,to])=>text.replace(from,()=>to),sibling);
    fs.writeFileSync(file,previous);state.addPluginTargets(['brain-gemini-transcript',agy.NAME]);
    const historical=agy.descriptor.historicalPatchSource;
    delete agy.descriptor.historicalPatchSource;
    const failed=boundary.composerPreflight();assert.equal(failed.ok,false);assert.match(failed.errors.join(' '),/patched-looking live bytes/);
    assert.equal(fs.readFileSync(file,'utf8'),previous);assert.equal(fs.readFileSync(backup,'utf8'),pristine);
    agy.descriptor.historicalPatchSource=historical;
    const accepted=boundary.composerPreflight();assert(accepted.ok,JSON.stringify(accepted));
    assert.equal(historical(sibling,previous).next,previous);assert.equal(agy.reverseSource(previous),sibling);
    const next=agy.patchSource(previous);assert.deepEqual(next.missing,[]);assert(agy.isPatched(next.next));
    assert.equal(agy.reverseSource(next.next),sibling);
    fs.writeFileSync(file,next.next);assert(boundary.composerPreflight().ok);
    for(const bad of [previous+'\\n// unowned edit\\n',previous.replace('antigravityContext = null','antigravityContext = false')]){
      fs.writeFileSync(file,bad);assert.equal(boundary.composerPreflight().ok,false);
      assert.equal(fs.readFileSync(file,'utf8'),bad);assert.equal(fs.readFileSync(backup,'utf8'),pristine);
    }
    fs.writeFileSync(file,previous);assert(boundary.composerPreflight().ok);
    // The .215 reader is shared with Gemini. Exercise the actual installer gate,
    // keeping unrelated preflight members as inert exact-anchor fixtures.
    for (const spec of gemini.SPECS) if (!fs.existsSync(path.join(root,spec.relative)))
      write(spec.relative,spec.edits.map(([,from])=>from).join('\\n'));
    const readerFile=path.join(root,'scripts/native-turn-transcript.mjs'),readerBackup=readerFile+'.rsp-backup';
    const readerPristine=fs.readFileSync(readerFile,'utf8'),readerSibling=gemini.patchSource(readerPristine).next;
    fs.writeFileSync(readerBackup,readerPristine);
    const {applyComposed}=await import(${JSON.stringify(new URL('../lib/plugin-compose.mjs', import.meta.url).href)});
    const install=()=>applyComposed(state.readState().pluginTargets,{files:[readerFile]});
    for(const readerOld of [historical(readerSibling).next,agy.patchSource(readerSibling).next.replace(${JSON.stringify('export ' + lifecycle.antigravityTranscriptLines.toString() + '\n\n')},'').replace(${JSON.stringify(lifecycle.antigravityTurnLines.toString())},()=>released.LEGACY_224_TURN_LINES)]){
    fs.writeFileSync(readerFile,readerOld);
    assert.equal(agy.reverseSource(readerOld),readerSibling);assert.equal(historical(readerSibling,readerOld).next,readerOld);
    const installed=install();assert.equal(installed.errors+installed.incomplete,0,JSON.stringify(installed));assert.equal(installed.patched,1);
    const readerNext=fs.readFileSync(readerFile,'utf8');assert.equal(readerNext,agy.patchSource(readerSibling).next);
    assert.equal(agy.reverseSource(readerNext),readerSibling);assert(gemini.isPatched(readerNext));
    assert.equal(fs.readFileSync(readerBackup,'utf8'),readerPristine);assert.equal(install().unchanged,1);
    const readerBad=readerOld.replace('stat.uid !== process.getuid()','false');fs.writeFileSync(readerFile,readerBad);
    const refused=install();assert(refused.errors+refused.incomplete>0);assert.equal(fs.readFileSync(readerFile,'utf8'),readerBad);
    assert.equal(fs.readFileSync(readerBackup,'utf8'),readerPristine);
    fs.writeFileSync(readerFile,readerNext);
    }
    // Actual .216 parser/shim upgrade through the same real managed/composer gates.
    const runtime=await import(${JSON.stringify(new URL('../lib/brain-antigravity-hook-contract/runtime.mjs', import.meta.url).href)});
    const old216=source=>agy.patchSource(source).next
      .replace(runtime.normalizeAntigravityEvent.toString(),()=>released.LEGACY_216_NORMALIZE)
      .replace(runtime.antigravityHookContext.toString(),()=>released.LEGACY_216_CONTEXT)
      .replace(runtime.antigravityHookContext.toString().replaceAll('path.isAbsolute','antigravityIsAbsolute'),
        ()=>released.LEGACY_216_CONTEXT.replaceAll('path.isAbsolute','antigravityIsAbsolute'));
    const old219=source=>agy.patchSource(source).next
      .replace(runtime.antigravityHookContext.toString(),()=>released.LEGACY_219_CONTEXT)
      .replace(runtime.antigravityHookContext.toString().replaceAll('path.isAbsolute','antigravityIsAbsolute'),
        ()=>released.LEGACY_219_CONTEXT.replaceAll('path.isAbsolute','antigravityIsAbsolute'));
    const old220=source=>agy.patchSource(source).next
      .replace(runtime.antigravityHookContext.toString(),()=>released.LEGACY_220_CONTEXT)
      .replace(runtime.antigravityHookContext.toString().replaceAll('path.isAbsolute','antigravityIsAbsolute'),
        ()=>released.LEGACY_220_CONTEXT.replaceAll('path.isAbsolute','antigravityIsAbsolute'));
    const inputSibling=gemini.patchSource(fs.readFileSync(path.join(root,'scripts/hook-input.mjs'),'utf8')).next;
    for(const releasedSource of [old216,old219,old220]) for(const [target,base] of [[file,sibling],[path.join(root,'scripts/hook-input.mjs'),
      inputSibling]]) {
      const saved=target+'.rsp-backup';if(!fs.existsSync(saved))fs.writeFileSync(saved,gemini.reverseSource(base));
      const before=fs.readFileSync(saved,'utf8'),old=releasedSource(base);fs.writeFileSync(target,old);
      assert.equal(agy.reverseSource(old),base);assert.equal(historical(base,old).next,old);
      assert(boundary.composerPreflight().ok);
      const apply=()=>applyComposed(state.readState().pluginTargets,{files:[target]});
      const result=apply();assert.equal(result.errors+result.incomplete,0,JSON.stringify(result));assert.equal(result.patched,1);
      const next=fs.readFileSync(target,'utf8');assert.equal(next,agy.patchSource(base).next);
      assert.equal(agy.reverseSource(next),base);assert(gemini.isPatched(next));assert.equal(apply().unchanged,1);
      assert.equal(fs.readFileSync(saved,'utf8'),before);
      const bad=old.replace('return { event, cwd: input.cwd };','return { event, cwd: "/foreign" };');fs.writeFileSync(target,bad);
      const denied=apply();assert(denied.errors+denied.incomplete>0);assert.equal(fs.readFileSync(target,'utf8'),bad);
      assert.equal(fs.readFileSync(saved,'utf8'),before);fs.writeFileSync(target,next);
    }
    // Actual erroneous .219 overlay on published 5.5.2, through the real managed gate.
    const published552=JSON.parse(fs.readFileSync(${JSON.stringify(new URL('./fixtures/brain-antigravity-input-5.5.2.json', import.meta.url).pathname)},'utf8')).source;
    const target552=path.join(root,'scripts/hook-input.mjs'),saved552=target552+'.rsp-backup';
    const old552=agy.SPECS.find(s=>s.relative==='scripts/hook-input.mjs').edits
      .reduce((text,[,from,to])=>text.replace(from,()=>to),published552)
      .replace(runtime.antigravityHookContext.toString().replaceAll('path.isAbsolute','antigravityIsAbsolute'),
        ()=>released.LEGACY_219_CONTEXT.replaceAll('path.isAbsolute','antigravityIsAbsolute'));
    fs.writeFileSync(saved552,published552);fs.writeFileSync(target552,old552);
    assert.equal(agy.reverseSource(old552),published552);assert(boundary.composerPreflight().ok);
    const apply552=()=>applyComposed(state.readState().pluginTargets,{files:[target552]});
    const result552=apply552();assert.equal(result552.errors+result552.incomplete,0,JSON.stringify(result552));
    const sibling552=gemini.patchSource(published552).next,next552=fs.readFileSync(target552,'utf8');
    assert.equal(next552,agy.patchSource(sibling552).next);assert(gemini.isPatched(next552));
    assert.equal(agy.reverseSource(next552),sibling552);assert.equal(fs.readFileSync(saved552,'utf8'),published552);
    assert.equal(apply552().unchanged,1,'the actual full selected set is idempotent');
    const previous220=old220(sibling552);fs.writeFileSync(target552,previous220);
    assert.equal(agy.reverseSource(previous220),sibling552);assert.equal(historical(sibling552,previous220).next,previous220);
    assert(boundary.composerPreflight().ok);const upgrade220=apply552();
    assert.equal(upgrade220.errors+upgrade220.incomplete,0,JSON.stringify(upgrade220));assert.equal(upgrade220.patched,1);
    assert.equal(fs.readFileSync(target552,'utf8'),next552);assert.equal(fs.readFileSync(saved552,'utf8'),published552);
    assert.equal(apply552().unchanged,1);
    const foreign552=next552.replace('content: args.Content','content: "foreign"');fs.writeFileSync(target552,foreign552);
    const refused552=apply552();assert(refused552.errors+refused552.incomplete>0);
    assert.equal(fs.readFileSync(target552,'utf8'),foreign552);assert.equal(fs.readFileSync(saved552,'utf8'),published552);
    fs.writeFileSync(target552,next552);
    for(const spec of released.LEGACY_217_LIFECYCLE_SPECS) {
      const target=path.join(root,spec.relative),saved=target+'.rsp-backup',raw=fs.readFileSync(target,'utf8');
      const base=gemini.patchSource(raw).next;
      const old=spec.edits.reduce((text,[,from,to])=>text.replace(from,()=>to),base);
      fs.writeFileSync(saved,raw);fs.writeFileSync(target,old);
      assert.equal(agy.reverseSource(old),base);assert.equal(historical(base,old).next,old);
      assert(boundary.composerPreflight().ok);
      const apply=()=>applyComposed(state.readState().pluginTargets,{files:[target]});
      const result=apply();assert.equal(result.errors+result.incomplete,0,JSON.stringify(result));
      const next=fs.readFileSync(target,'utf8');assert.equal(next,agy.patchSource(base).next);
      assert.equal(agy.reverseSource(next),base);assert.equal(fs.readFileSync(saved,'utf8'),raw);
      assert.equal(apply().unchanged,1);
      const foreign=old.replace("host !== 'antigravity'","host === 'foreign'");assert.notEqual(foreign,old);
      fs.writeFileSync(target,foreign);
      const refused=apply();assert(refused.errors+refused.incomplete>0);assert.equal(fs.readFileSync(saved,'utf8'),raw);
      fs.writeFileSync(target,next);
    }
    console.log('actual managed-boundary gate and .215/.216/.217/.219/.220 install: exact released provenance and upgrade accepted, foreign edits refused, pristine unchanged');
  `;
  const run = spawnSync(process.execPath, ['--input-type=module', '-'], { encoding: 'utf8', input: script,
    env: { ...process.env, HOME: upgradeHome, RUFLO_SOURCE_PATCH_HOME: upgradeHome,
      RSP_RUVNET_BRAIN_HOME: path.join(upgradeHome, '.cache/ruvnet-brain'),
      RSP_RUVNET_BRAIN_RUNTIME: path.join(upgradeHome, 'absent-runtime'), RSP_CODEX_HOME: path.join(upgradeHome, '.codex'),
      RSP_RUVNET_BRAIN_MARKETPLACE: path.join(upgradeHome, 'absent-market'),
      RSP_NO_SELF_UPDATE: '1', RSP_NO_MONITOR_RECOVER: '1', RSP_NO_LAUNCHCTL: '1', RSP_NO_HOST_AUTO_UPDATE: '1' } });
  assert.equal(run.status, 0, String(run.error || '') + run.stderr + run.stdout); assert.match(run.stdout, /actual managed-boundary gate/);
} finally { fs.rmSync(upgradeHome, { recursive: true, force: true }); }
console.log('brain-antigravity-lifecycle: exact .212/.215/.216/.219 upgrade, compact/full native bounded reader, ownership/privacy/consent, visible refusal, Stop checkpoint and no-replay fixtures passed');
