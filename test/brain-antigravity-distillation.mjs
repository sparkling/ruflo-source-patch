import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import vm from 'node:vm';
import { EventEmitter } from 'node:events';
import { spawnSync } from 'node:child_process';
import * as agy from '../lib/brain-antigravity-hook-contract/patcher.mjs';
import { LEGACY_217_LIFECYCLE_SPECS } from '../lib/brain-antigravity-hook-contract/legacy.mjs';
import { antigravityHookContext, normalizeAntigravityEvent } from '../lib/brain-antigravity-hook-contract/runtime.mjs';
import * as diagnostics from '../lib/brain-capture-diagnostics/patcher.mjs';
import * as launchOwner from '../lib/brain-capture-launch/patcher.mjs';
import * as captureOwner from '../lib/brain-capture-idempotency/patcher.mjs';
import * as turnStatus from '../lib/brain-turn-status/patcher.mjs';
import * as gemini from '../lib/brain-gemini-transcript/patcher.mjs';
import * as timeouts from '../lib/brain-hook-timeouts/patcher.mjs';
import { applyComposed, composeSource } from '../lib/plugin-compose.mjs';

const newest = process.argv.includes('--native-552');
const originals = JSON.parse(fs.readFileSync(new URL(`./fixtures/brain-native-${newest ? '5.5.2' : '5.4.1'}.json`, import.meta.url))).sources;
const hash = value => crypto.createHash('sha256').update(String(value)).digest('hex');
const extract = (source, name) => {
  const match = new RegExp(`(?:export )?(?:async )?function ${name}\\([\\s\\S]*?\\n}(?=\\n|$)`).exec(source);
  assert(match, name); return match[0].replace(/^export /, '').replaceAll('import.meta.url', "'file:///inert/native.mjs'");
};
const composed = {};
const legacyLearning = JSON.parse(fs.readFileSync(new URL('./fixtures/brain-antigravity-learning-50.json', import.meta.url)));
assert.equal(hash(legacyLearning.source), legacyLearning.sha256);
const legacyDiagnosed = diagnostics.patchSource(legacyLearning.source); assert.deepEqual(legacyDiagnosed.missing, []);
const legacyLaunched = launchOwner.patchSource(legacyDiagnosed.next); assert.deepEqual(legacyLaunched.missing, []);
const legacyPatched = agy.patchSource(legacyLaunched.next); assert.deepEqual(legacyPatched.missing, []);
assert(agy.isPatched(legacyPatched.next)); assert.equal(agy.reverseSource(legacyPatched.next), legacyLaunched.next);
assert.equal(launchOwner.reverseSource(agy.reverseSource(legacyPatched.next)), legacyDiagnosed.next);
assert(launchOwner.descriptor.isPatched(legacyPatched.next));
for (const name of ['turn-outcome-capture.mjs', 'session-snapshot-hook.mjs', 'learn-capture.mjs']) {
  const entry = originals['scripts/' + name]; assert.equal(hash(entry.source), entry.sha256);
  let prior = diagnostics.patchSource(entry.source).next;
  if (name === 'turn-outcome-capture.mjs') {
    const owned = captureOwner.patchSource(prior); assert.deepEqual(owned.missing, []); prior = owned.next;
  }
  if (name === 'learn-capture.mjs') {
    const native = agy.patchSource(prior); assert.deepEqual(native.missing, []);
    assert.equal(agy.reverseSource(native.next), prior);
    const launch = launchOwner.patchSource(prior); assert.deepEqual(launch.missing, []); prior = launch.next;
  } else if (gemini.SPECS.some(s => s.relative.endsWith('/' + name))) prior = gemini.patchSource(prior).next;
  const result = agy.patchSource(prior); assert.deepEqual(result.missing, [], name);
  assert(agy.isPatched(result.next)); assert.equal(agy.reverseSource(result.next), prior);
  assert.equal(spawnSync(process.execPath, ['--input-type=module', '--check'], { input: result.next }).status, 0);
  const old = LEGACY_217_LIFECYCLE_SPECS.find(s => s.relative.endsWith('/' + name));
  if (old) {
    const released = old.edits.reduce((s, [, from, to]) => s.replace(from, () => to), prior);
    assert.equal(agy.reverseSource(released), prior); assert.equal(agy.historicalPatchSource(prior, released).next, released);
    assert.equal(agy.patchSource(released).next, result.next, 'exact .217 upgrade with original siblings');
  }
  if (name === 'learn-capture.mjs') {
    const owner = launchOwner.descriptor;
    assert(owner.isPatched(result.next)); assert.equal(owner.patchSource(result.next).next, result.next);
    assert.equal(launchOwner.reverseSource(agy.reverseSource(result.next)), diagnostics.patchSource(entry.source).next);
    const foreign = result.next.replace('failed = false', 'failed = true');
    assert(!owner.isPatched(foreign), 'AGY marker cannot hide a modified native launch policy');
  }
  composed[name] = result.next;
}

// Reproduce the real pre-upgrade bundle gate, including the retained 5.0 snapshot.
// Only discovery is scoped to disposable files; diagnostics prepare/preflight run normally.
if (!newest) {
const bundleDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rsp-agy-historical-bundle-'));
const owners = [diagnostics.descriptor, agy.descriptor, gemini.descriptor, timeouts.descriptor];
const savedOwners = owners.map(owner => ({ ...owner }));
try {
  const sources = new Map(diagnostics.SPECS.map(spec => [spec.relative, originals[spec.relative].source]));
  sources.set('scripts/session-snapshot-hook.mjs', fs.readFileSync(new URL('./fixtures/brain-capture-diagnostics/session-snapshot-hook.mjs', import.meta.url), 'utf8'));
  for (const [name, fixture] of [['hook-input', 'input'], ['hook-shim', 'shim'], ['native-turn-transcript', 'transcript']])
    sources.set(`scripts/${name}.mjs`, fs.readFileSync(new URL(`./fixtures/brain-antigravity-${fixture}.mjs`, import.meta.url), 'utf8'));
  const file = relative => path.join(bundleDir, relative);
  for (const [relative, source] of sources) {
    fs.mkdirSync(path.dirname(file(relative)), { recursive: true });
    fs.writeFileSync(file(relative), source); fs.writeFileSync(file(relative) + '.rsp-backup', source);
  }
  const diagFiles = diagnostics.SPECS.map(spec => file(spec.relative));
  const agyFiles = agy.SPECS.map(spec => file(spec.relative));
  const snapshotFile = file('scripts/session-snapshot-hook.mjs');
  Object.assign(owners[0], { discover: () => diagFiles,
    prepare: () => savedOwners[0].prepare(diagFiles), preflight: () => diagnostics.preflight(diagFiles) });
  Object.assign(owners[1], { discover: () => agyFiles, preflight: () => agy.preflight(agyFiles) });
  Object.assign(owners[2], { discover: () => [snapshotFile], preflight: () => {
    const missing = gemini.patchSource(fs.readFileSync(snapshotFile, 'utf8')).missing;
    return { ok: !missing.length, errors: missing };
  } });
  Object.assign(owners[3], { discover: () => [snapshotFile], preflight: () => timeouts.preflight([snapshotFile]) });
  const selected = owners.map(owner => owner.name), previous = new Map(), expected = new Map();
  for (const [relative, source] of sources) {
    const member = file(relative), selectedHere = owners.filter(owner => owner.discover().includes(member)).map(owner => owner.name);
    const preceding = composeSource(source, selectedHere.filter(name => name !== agy.NAME));
    const old = LEGACY_217_LIFECYCLE_SPECS.find(spec => spec.relative === relative);
    const current = old ? old.edits.reduce((text, [, from, to]) => text.replace(from, () => to), preceding)
      : relative === 'scripts/learn-capture.mjs' ? preceding : composeSource(source, selectedHere);
    previous.set(member, current); expected.set(member, composeSource(source, selectedHere));
    fs.writeFileSync(member, current);
  }
  assert.equal(hash(sources.get('scripts/session-snapshot-hook.mjs')), '03cd6223c18f09cdc6a0ff41f07483578c556023dc24b712fa72de5c902d5a99');
  assert.equal(hash(previous.get(snapshotFile)), '8d9efa60ee71c1b0c43ab4107377c81c277fa228327d272484364a682e0851ef', 'exact refused HZ .217 bytes');
  const apply = () => applyComposed(selected, { files: [...previous.keys()], cliTargets: [] });
  const installed = apply();
  assert.equal(installed.errors + installed.incomplete, 0, JSON.stringify(installed));
  assert.equal(installed.patched, 3, 'only capture, snapshot and learning gain .218 distillation');
  for (const [relative, source] of sources) {
    assert.equal(fs.readFileSync(file(relative), 'utf8'), expected.get(file(relative)));
    assert.equal(fs.readFileSync(file(relative) + '.rsp-backup', 'utf8'), source);
  }
  assert.equal(apply().patched, 0, 'repeat source application is unchanged');
  for (const bad of [previous.get(snapshotFile).replace('turn.recorded !== true', 'turn.recorded === true'),
    previous.get(snapshotFile).replace('captureLearning(payload, { env, detach: true })', 'captureLearning(payload, { env, detach: false })')]) {
    fs.writeFileSync(snapshotFile, bad);
    assert.equal(diagnostics.preflight(diagFiles).ok, false, 'unknown AGY/owner edits cannot fall through to native health');
    assert.equal(owners[0].isPatched(bad), false);
    const refused = apply(); assert(refused.incomplete > 0); assert.equal(refused.patched, 0);
    assert.equal(fs.readFileSync(snapshotFile, 'utf8'), bad);
    for (const [relative, source] of sources)
      assert.equal(fs.readFileSync(file(relative) + '.rsp-backup', 'utf8'), source);
    fs.writeFileSync(snapshotFile, expected.get(snapshotFile));
  }
} finally {
  owners.forEach((owner, index) => Object.assign(owner, savedOwners[index]));
  fs.rmSync(bundleDir, { recursive: true, force: true });
}
}

if (newest) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rsp-agy-native-552-bundle-'));
  const owners = [diagnostics.descriptor, launchOwner.descriptor, captureOwner.descriptor,
    turnStatus.descriptor, gemini.descriptor, timeouts.descriptor, agy.descriptor];
  const saved = owners.map(owner => ({ ...owner }));
  try {
    const sources = new Map(diagnostics.SPECS.map(spec => [spec.relative, originals[spec.relative].source]));
    for (const [name, fixture] of [['hook-input', 'input'], ['hook-shim', 'shim'], ['native-turn-transcript', 'transcript']])
      sources.set(`scripts/${name}.mjs`, originals[`scripts/${name}.mjs`].source);
    const file = relative => path.join(root, relative), paths = [...sources.keys()].map(file);
    for (const [relative, source] of sources) {
      fs.mkdirSync(path.dirname(file(relative)), { recursive: true });
      fs.writeFileSync(file(relative), source); fs.writeFileSync(file(relative) + '.rsp-backup', source);
    }
    fs.writeFileSync(file('scripts/agentdb-recall-process.mjs'), 'export function resolveBatchTarget() {}');
    const relatives = [diagnostics.SPECS.map(s => s.relative), ['scripts/learn-capture.mjs', 'scripts/learning-store.mjs'],
      ['scripts/turn-outcome-capture.mjs'], ['scripts/turn-outcome-capture.mjs'],
      gemini.SPECS.map(s => s.relative).filter(r => sources.has(r)), ['scripts/session-snapshot-hook.mjs'], agy.SPECS.map(s => s.relative)];
    owners.forEach((owner, i) => {
      const files = relatives[i].map(file);
      Object.assign(owner, { discover: () => files,
        preflight: () => i === 0 ? diagnostics.preflight(files) : i === 2 ? captureOwner.preflight(files)
          : i === 3 ? turnStatus.preflight(files) : i === 5 ? timeouts.preflight(files)
          : i === 6 ? agy.preflight(files) : { ok: true, errors: [] } });
      if (i === 0) owner.prepare = () => saved[i].prepare(files);
    });
    const selected = owners.map(o => o.name), expected = new Map();
    for (const [relative, source] of sources) {
      const member = file(relative), here = owners.filter(o => o.discover().includes(member)).map(o => o.name);
      expected.set(member, composeSource(source, here));
    }
    const apply = () => applyComposed(selected, { files: paths, cliTargets: [] });
    const result = apply(); assert.equal(result.errors + result.incomplete, 0, JSON.stringify(result));
    for (const [relative, source] of sources) {
      assert.equal(fs.readFileSync(file(relative), 'utf8'), expected.get(file(relative)));
      assert.equal(fs.readFileSync(file(relative) + '.rsp-backup', 'utf8'), source);
    }
    assert.equal(apply().patched, 0);
    for (const [name, body] of [['turn-outcome-capture', 'turn-distill'], ['session-snapshot-hook', 'learningDistill']])
      assert(fs.readFileSync(file(`scripts/${name}.mjs`), 'utf8').includes(body), 'required AGY lifecycle member must be composed');
    const member = file('scripts/turn-outcome-capture.mjs'), current = fs.readFileSync(member, 'utf8');
    fs.writeFileSync(member, current.replace('committedValue = verdict.committedValue;', 'committedValue = "foreign";'));
    const refused = apply(); assert(refused.incomplete > 0); assert.equal(refused.patched, 0);
    assert(fs.readFileSync(member, 'utf8').includes('committedValue = "foreign";'));
  } finally { owners.forEach((owner, i) => Object.assign(owner, saved[i])); fs.rmSync(root, { recursive: true, force: true }); }
}

const project = '/inert/project', db = '/inert/project/store', brainHome = '/inert/brain';
const payload = { cwd: project, conversationId: '11111111-1111-4111-8111-111111111111',
  session_id: '11111111-1111-4111-8111-111111111111', fullyIdle: true,
  terminationReason: 'NO_TOOL_CALL', executionNum: 1, error: '' };
const calls = [], failures = [], state = {};
const reset = () => { Object.assign(state, { row: { verified: true }, enabled: true, tiny: false, private: false,
  duplicate: false, receipt: null, refused: false, launch: { launched: true }, db: true }); calls.length = 0; failures.length = 0; };
const c = vm.createContext({ fs: { statSync: () => ({ dev: 1, ino: 2 }), realpathSync: { native: s => s }, existsSync: () => state.db },
  path, os, crypto, Date, process, Buffer, antigravityHookContext,
  resolveTurnDb: () => ({ db, projectRoot: project, scope: 'project', ...(state.enabled ? {} : { skipped: 'consent disabled' }) }),
  resolveRuflo: () => '/inert/ruflo', projectName: () => 'fixture', digest: hash,
  readSettledTranscript: () => [], antigravityTranscriptIdentity: () => { if (state.refused) throw Error('refused'); return { file: '/inert/transcript' }; },
  nativeTurnLines: s => s, claudeTurn: () => ({ finalText: state.tiny ? 'tiny' : 'Public outcome. '.repeat(30), files: [], actions: [] }),
  privateTurn: turn => state.private ? { ...turn, finalText: '', excludedResource: true } : turn,
  storeEncryptedAtRest: () => false, MIN_OUTCOME_CHARS: 200, TURN_NAMESPACE: 'turns', STEP_TIMEOUT_MS: 60000,
  DETACH_BUDGET_THRESHOLD_MS: 2600, recordHookFailure: row => failures.push(row), failureScope: s => s,
  storeReceipt: () => state.receipt, verifiedReceipt: r => r?.verified, isLivePending: r => r?.pending,
  sameTurnSeen: () => state.duplicate, readTurnState: () => ({}), markTurnQueued: () => {},
  buildTurnRecord: () => 'public fixture', redactText: s => s,
  runSteps: () => { throw Error('unexpected native writer'); }, launchFreshTurn: () => ({ launched: true }),
  launchDetached: (steps, options) => { calls.push({ steps, options }); if (state.launch instanceof Error) throw state.launch; return state.launch; },
});
vm.runInContext(extract(composed['turn-outcome-capture.mjs'], 'captureTurnOutcome'), c);
const capture = overrides => c.captureTurnOutcome({ projectDir: project, event: 'Stop', payload, host: 'antigravity',
  env: {}, brainHome, deadlineAt: Date.now() + 30000, write: () => [state.row], ...overrides });
reset(); let result = capture();
assert.equal(result.recorded, true); assert.equal(result.distill.queued, true); assert.equal(calls.length, 1);
assert.deepEqual([...calls[0].steps[0].args], ['memory', 'distill', 'run', '--db', db, '--namespace', 'turns', '--max-entries', '500']);
assert.equal(calls[0].options.event, 'Stop'); assert.equal(calls[0].steps[0].projectRoot, project);
assert.equal(result.distill.completed, undefined);
for (const change of [{ enabled: false }, { tiny: true }, { private: true }, { duplicate: true }, { refused: true },
  { receipt: { verified: true } }, { receipt: { pending: true } }, { row: { verified: false } },
  { row: { verified: true, alreadyRecorded: true, committedAt: '2026-01-01T00:00:00Z' } }, { db: false }]) {
  reset(); Object.assign(state, change); capture(); assert.equal(calls.length, 0, JSON.stringify(change));
}
reset(); result = capture({ env: { RUVNET_TURN_CAPTURE: 'off' } }); assert.equal(calls.length, 0); assert(result.skipped);
reset(); result = capture({ write: c.runSteps, deadlineAt: Date.now() + 100 }); assert.equal(result.pending, true); assert.equal(calls.length, 0);
for (const change of [{ fullyIdle: false }, { error: 'failed' }, { terminationReason: 'USER_CANCELED' }]) {
  reset(); capture({ payload: { ...payload, ...change } }); assert.equal(calls.length, 0);
}
for (const launch of [{ launched: false }, undefined, Error('unknown launch outcome')]) {
  reset(); state.launch = launch; result = capture(); assert.equal(result.recorded, true);
  assert.equal(result.distill.queued, false); assert.equal(calls.length, 1, 'never retry uncertain launch');
  if (launch instanceof Error) assert.equal(failures[0].event, 'Stop');
}
reset(); capture({ host: 'claude', payload: { ...payload, last_assistant_message: 'Public outcome. '.repeat(30) } });
assert.equal(calls.length, 0, 'other hosts retain Stop semantics');
reset(); capture({ event: 'SessionEnd', host: 'claude' }); assert.equal(calls.length, 1); assert.equal(calls[0].options.event, undefined);

// The exact existing launch job reaches the native runSteps event/failure ledger.
let spawned, child;
const workerFailures = [], receipts = [];
const worker = vm.createContext({ process, os, JSON, RUFLO_ENV: {}, fileURLToPath: () => '/inert/native.mjs',
  spawn: (_bin, args, options) => { spawned = { args, options }; child = new EventEmitter(); child.unref = () => {}; child.pid = 42; return child; },
  recordHookFailure: row => workerFailures.push(row), failureScope: s => s, validFailureScope: s => s || {},
  fs: {}, path, Date, redactText: s => s, digest: hash, maskExcludedPaths: s => s,
  spawnSync: () => { throw Error('unexpected native process'); }, readBack: () => {},
  resolveTurnDb: () => ({ skipped: 'consent withdrawn' }), appendReceipt: (_file, row) => receipts.push(row),
});
vm.runInContext(extract(composed['turn-outcome-capture.mjs'], 'launchDetached') + '\n'
  + extract(composed['turn-outcome-capture.mjs'], 'runSteps'), worker);
const step = { kind: 'distill', projectRoot: project, projectDir: project, brainHome, failureScope: { session: 'known' } };
worker.launchDetached([step], { receipts: '/inert/receipt', brainHome, projectDir: project, event: 'Stop' });
const job = JSON.parse(spawned.args[2]); assert.equal(job.event, 'Stop');
child.emit('error', { code: 'ENOENT' }); assert.equal(workerFailures[0].event, 'Stop'); assert.equal(workerFailures[0].session, 'known');
const refused = worker.runSteps(job, { projectDir: project, brainHome, env: {} });
assert.equal(refused[0].status, 1); assert.equal(workerFailures.at(-1).event, 'Stop'); assert.equal(receipts.length, 1);
worker.launchDetached([step], { receipts: '/inert/receipt', brainHome, projectDir: project });
assert.equal(JSON.parse(spawned.args[2]).event, undefined, 'legacy job bytes retain their default event');

// Native snapshot: one capture, one consent-selected observation dispatch, independent checkpoint.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rsp-agy-distill-'));
try {
  const learningMember = path.join(dir, 'learn-capture.mjs'); fs.writeFileSync(learningMember, composed['learn-capture.mjs']);
  assert.equal(diagnostics.preflight([learningMember]).ok, true, 'actual named-owner preflight removes only exact AGY/launch contributions');
  fs.writeFileSync(learningMember, composed['learn-capture.mjs'].replace('failed = false', 'failed = true'));
  assert.equal(diagnostics.preflight([learningMember]).ok, false, 'foreign launch edits remain refused');
  const snapshot = { calls: [], enabled: true, queued: true, turn: { recorded: true, receipt: { verified: true } } };
  globalThis.__agyDistillFixture = { path, os, antigravityHookContext, normalizeHostEvent: normalizeAntigravityEvent,
    projectDirectory: () => { throw Error('cwd fallback'); }, failureScope: s => s,
    captureTurnOutcome: () => { snapshot.calls.push('capture'); return snapshot.turn; },
    checkpointNow: () => { snapshot.calls.push('checkpoint'); return { stored: false, key: 'pending' }; },
    learningContext: options => { assert.equal(options.cwd, project); assert.equal(options.env.RUVNET_HOOK_HOST, 'antigravity');
      return { enabled: snapshot.enabled, scope: 'user', disabledReason: 'learning-off' }; },
    detachLearning: (mode, options) => { assert.equal(mode, '--distill'); assert.equal(options.event, 'Stop');
      assert.equal(options.cwd, project); snapshot.calls.push('observe-distill');
      if (snapshot.queued instanceof Error) throw snapshot.queued; return snapshot.queued; },
    recordHookFailure: row => { assert.equal(row.event, 'Stop'); snapshot.calls.push('failure'); },
  };
  const body = extract(composed['session-snapshot-hook.mjs'], 'runLifecycleBoundary')
    .replaceAll("await import('./runtime-preferences.mjs')", 'globalThis.__agyDistillFixture')
    .replaceAll("await import('./learn-capture.mjs')", 'globalThis.__agyDistillFixture');
  const file = path.join(dir, 'snapshot.mjs');
  fs.writeFileSync(file, 'const {path,os,antigravityHookContext,normalizeHostEvent,projectDirectory,failureScope,captureTurnOutcome,checkpointNow,recordHookFailure}=globalThis.__agyDistillFixture;\nconst CHECKPOINT_NEED_MS=2600,effectiveBudgetMs=()=>30000;\nexport ' + body);
  const boundary = (await import('file://' + file)).runLifecycleBoundary;
  const run = input => boundary('Stop', input || payload, { env: { RUVNET_HOOK_HOST: 'antigravity' } });
  result = await run(); assert.deepEqual(snapshot.calls, ['capture', 'observe-distill', 'checkpoint']);
  assert.equal(result.learningDistill.queued, true); assert.equal(result.learningDistill.completed, undefined);
  for (const turn of [{ recorded: false }, { skipped: 'tiny' }, { refused: true }, { pending: true },
    { recorded: true, receipt: { verified: false } }, { recorded: true, receipt: { verified: true }, alreadyRecorded: true }]) {
    snapshot.turn = turn; snapshot.calls = []; await run(); assert.deepEqual(snapshot.calls, ['capture']);
  }
  snapshot.turn = { recorded: true, receipt: { verified: true } };
  for (const change of [{ fullyIdle: false }, { error: 'failed' }, { terminationReason: 'ERROR' }]) {
    snapshot.calls = []; await run({ ...payload, ...change }); assert.equal(snapshot.calls.length, 0);
  }
  snapshot.enabled = false; snapshot.calls = []; result = await run(); assert.equal(result.learningDistill.queued, false);
  assert.deepEqual(snapshot.calls, ['capture', 'checkpoint']); snapshot.enabled = true;
  for (const value of [false, undefined, Error('launch unknown')]) {
    snapshot.queued = value; snapshot.calls = []; result = await run(); assert.equal(result.learningDistill.queued, false);
    assert.equal(snapshot.calls.filter(s => s === 'observe-distill').length, 1); assert(snapshot.calls.includes('checkpoint'));
  }
} finally { delete globalThis.__agyDistillFixture; fs.rmSync(dir, { recursive: true, force: true }); }

// Existing observation owner rechecks consent/target in the child; no learner replacement.
const learning = { enabled: true, target: '/inert/user-store', spawned: [], failures: [], operations: [], error: null };
const nativeProcess = { execPath: '/inert/node', pid: 99, cwd: () => '/inert/plugin', env: {}, argv: ['/inert/node', 'learn', '--distill', 'Stop'] };
const l = vm.createContext({ process: nativeProcess, Date, JSON, String, path, os, fileURLToPath: () => '/inert/learn.mjs',
  defaultBrainHome: () => brainHome, validFailureScope: s => s || {}, failureScope: s => s, shortHash: hash,
  observationKey: () => 'unused', captureTimingRefusal: () => {},
  recordHookFailure: row => learning.failures.push(row), resolveRuflo: () => '/inert/ruflo',
  learningContext: () => ({ enabled: learning.enabled, projectDir: project, scope: 'user' }),
  learningTarget: () => { if (learning.target instanceof Error) throw learning.target; return learning.target; },
  runLearningRuflo: (_binary, args, db, options) => { learning.operations.push({ args, db, options }); return learning.error || { status: 0 }; },
  spawn: (_bin, args, options) => { if (learning.error) throw learning.error; learning.spawned.push({ args, options });
    const emitter = new EventEmitter(); emitter.unref = () => {}; return emitter; },
  LEARNING_NAMESPACE: 'learning-observations',
});
vm.runInContext(extract(originals['scripts/learning-store.mjs'].source, 'distillObservations') + '\n'
  + extract(composed['learn-capture.mjs'], 'detachLearning') + '\n' + extract(composed['learn-capture.mjs'], 'runDetached'), l);
assert.equal(l.detachLearning('--distill', { event: 'Stop', cwd: project, env: {}, brainHome }), true);
assert.equal(learning.spawned[0].args[2], 'Stop'); assert.equal(learning.spawned[0].options.cwd, project);
assert.equal(learning.operations.length, 0, 'spawn is not completed distillation');
l.runDetached('--distill'); assert.equal(learning.operations.length, 1);
assert.deepEqual([...learning.operations[0].args], ['memory', 'distill', 'run', '--db', '/inert/user-store',
  '--namespace', 'learning-observations', '--max-entries', '500', '--judge', 'structural', '--budget-usd', '0']);
learning.enabled = false; l.runDetached('--distill'); assert.equal(learning.operations.length, 1);
learning.enabled = true; learning.target = Error('owner changed'); l.runDetached('--distill');
assert.equal(learning.operations.length, 1); assert.equal(learning.failures.at(-1).event, 'Stop');
learning.target = '/inert/user-store'; learning.error = { status: 1 }; l.runDetached('--distill');
assert.equal(learning.failures.at(-1).event, 'Stop');
learning.error = Object.assign(Error('failed spawn'), { code: 'ENOENT' });
assert.equal(l.detachLearning('--distill', { event: 'Stop', cwd: project, env: {}, brainHome }), false);
assert.equal(learning.failures.at(-1).event, 'Stop');
learning.error = null; l.detachLearning('--distill', { env: {}, brainHome });
assert.equal(learning.spawned.at(-1).args.length, 2); assert.equal(learning.spawned.at(-1).options.cwd, '/inert/plugin');
nativeProcess.argv.pop(); learning.error = { status: 1 }; l.runDetached('--distill');
assert.equal(learning.failures.at(-1).event, 'SessionEnd', 'legacy event default unchanged');
vm.runInContext(extract(legacyPatched.next, 'detachLearning') + '\n' + extract(legacyPatched.next, 'runDetached'), l);
nativeProcess.argv.push('Stop'); learning.error = null;
assert.equal(l.detachLearning('--distill', { event: 'Stop', cwd: project, env: {}, brainHome }), true);
assert.equal(learning.spawned.at(-1).args[2], 'Stop'); assert.equal(learning.spawned.at(-1).options.cwd, project);
learning.error = { status: 1 }; l.runDetached('--distill'); assert.equal(learning.failures.at(-1).event, 'Stop');
console.log('brain-antigravity-distillation: two native owners, fresh verified Stop only, exact scope/consent, queued-not-completed, actual-event failures and .217 inverse passed');
if (!newest) {
  const result = spawnSync(process.execPath, [new URL(import.meta.url).pathname, '--native-552'], { encoding: 'utf8', timeout: 60000 });
  assert.equal(result.status, 0, result.stderr || result.stdout);
}
