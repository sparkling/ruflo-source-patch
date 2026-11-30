import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import vm from 'node:vm';
import { spawnSync } from 'node:child_process';
import { HANDOFF_HELPER, HANDOFF_EDITS, LEGACY_HANDOFF_EDITS } from '../lib/brain-capture-idempotency/handoff.mjs';
import { NATIVE_PAIR_EDITS, NATIVE_PAIR_HELPER } from '../lib/brain-capture-idempotency/native-pair.mjs';
import { EDITS, patchSource, reverseSource, isPatched } from '../lib/brain-capture-idempotency/patcher.mjs';
import { NATIVE_552_EDITS } from '../lib/brain-capture-idempotency/native-552.mjs';
import { patchSource as diagnose, reverseSource as undiagnose, isPatched as diagnosed } from '../lib/brain-capture-diagnostics/patcher.mjs';
import { composeSource, COMPOSE_TARGETS } from '../lib/plugin-compose.mjs';
import { PLUGIN_TARGETS, PLUGIN_INFO } from '../lib/plugin-registry.mjs';
import { VENDOR_SPECS } from '../lib/brain-managed-memory-boundary/transforms.mjs';

const fixture = name => fs.readFileSync(new URL(`./fixtures/brain-capture-diagnostics/${name}`, import.meta.url), 'utf8');
const native = fixture('turn-outcome-capture.mjs.part1') + fixture('turn-outcome-capture.mjs.part2');
const hash = value => crypto.createHash('sha256').update(value).digest('hex');
assert.equal(hash(native), 'e55c539a53fab2d9dc56be788c2af6df82b2083dd112fda74fb6631d720f2d34');
const patched = patchSource(native);
assert.deepEqual(patched.missing, []); assert(isPatched(patched.next));
assert.equal(patchSource(patched.next).next, patched.next);
assert.equal(reverseSource(patched.next), native);
const released = EDITS.reduce((source, [, from, to]) => source.replace(from, () => to), native);
assert.equal(patchSource(released).next, patched.next, 'exact4.46.118 migration');
assert.equal(reverseSource(released), native, 'prior release remains reversible');
const release162 = [...NATIVE_PAIR_EDITS, ...LEGACY_HANDOFF_EDITS].reduce((source, [, from, to]) => source.replace(from, () => to), released);
assert.equal(patchSource(release162).next, patched.next, 'exact two-slot release migration');
assert.equal(reverseSource(release162), native, 'two-slot release remains reversible');
const composed = diagnose(patched.next).next;
const modernEntry = JSON.parse(fs.readFileSync(new URL('./fixtures/brain-native-5.4.1.json',import.meta.url))).sources['scripts/turn-outcome-capture.mjs'];
assert.equal(hash(modernEntry.source),modernEntry.sha256);
const modernBefore=diagnose(modernEntry.source).next, modern=patchSource(modernBefore);
assert.deepEqual(modern.missing,[]);assert(isPatched(modern.next));
assert.equal(reverseSource(modern.next),modernBefore);
assert.equal(patchSource(modern.next).next,modern.next);
assert(!isPatched(modern.next.replace("if (turn.actions.length) parts.push", "if (false) parts.push")));
const newestEntry = JSON.parse(fs.readFileSync(new URL('./fixtures/brain-native-5.5.2.json', import.meta.url))).sources['scripts/turn-outcome-capture.mjs'];
assert.equal(hash(newestEntry.source), newestEntry.sha256);
const newestBefore = diagnose(newestEntry.source).next, newest = patchSource(newestBefore);
assert.deepEqual(newest.missing, []); assert(isPatched(newest.next));
assert.equal(reverseSource(newest.next), newestBefore);
assert.equal(patchSource(newest.next).next, newest.next);
for (const [, from, to] of NATIVE_552_EDITS) {
  if (newestBefore.includes(from))
    assert(patchSource(newestBefore.replace(from, '// unknown native boundary')).missing.length);
  if (!newest.next.includes(to)) continue; // Later exact entrypoint layer owns this text.
  const foreign = newest.next.replace(to, '// unknown selected boundary');
  assert(!isPatched(foreign)); assert(patchSource(foreign).missing.length);
  assert.equal(reverseSource(foreign), foreign);
}
assert(newest.next.includes("Object.defineProperty({ ...row }, 'committedValue', { value: committedValue, enumerable: false })"));
assert(newest.next.includes('const rebuilt = maskExcludedPaths(redactText(buildTurnRecord({'));
assert.equal(composed, patchSource(diagnose(native).next).next);
assert(diagnosed(composed) && isPatched(composed), 'each owner still recognizes exact composition');
assert.equal(undiagnose(reverseSource(composed)), native);
assert.equal(reverseSource(undiagnose(composed)), native);
assert(COMPOSE_TARGETS.includes('brain-capture-idempotency') && PLUGIN_TARGETS.includes('brain-capture-idempotency'));
assert(PLUGIN_INFO['brain-capture-idempotency'].includes('#520'));
assert.equal(composeSource(native, ['brain-capture-diagnostics', 'brain-capture-idempotency']), composed);
assert.equal(composeSource(diagnose(native).next, ['brain-capture-idempotency']), composed, 'existing diagnostics gain only retry proof');
for (const source of [native, patched.next, composed, newest.next]) {
  const changed = source.replace("if (turn.actions.length) parts.push", "if (false) parts.push");
  assert(patchSource(changed).missing.length, 'unknown constructor semantics refuse application');
  assert(!isPatched(changed)); assert.equal(reverseSource(changed), changed);
}
for (const [, from, to] of EDITS) {
  assert(patchSource(native.replace(from, '// unknown upstream')).missing.length);
  assert(patchSource(native + '\n' + from).missing.length);
  if (!patched.next.includes(to)) continue; // Later exact layer owns this boundary.
  const changed = patched.next.replace(to, '// unknown local edit');
  assert(!isPatched(changed)); assert(patchSource(changed).missing.length);
  assert.equal(reverseSource(changed), changed);
}
for (const [, , to] of [...NATIVE_PAIR_EDITS, ...HANDOFF_EDITS]) {
  if (!patched.next.includes(to)) continue;
  const changed = patched.next.replace(to, '// unknown pair edit');
  assert(!isPatched(changed)); assert(patchSource(changed).missing.length);
  assert.equal(reverseSource(changed), changed);
}
for (const source of [patched.next, composed, newest.next]) assert.equal(spawnSync(process.execPath,
  ['--input-type=module', '--check'], { input: source, encoding: 'utf8' }).status, 0);

const section = (source, start, end) => {
  const from = source.indexOf(start), to = source.indexOf(end, from);
  assert(from >= 0 && to > from); return source.slice(from, to);
};
const plain = source => source.replace(/^import .*;\n/gm, '').replace(/\bexport /g, '');
const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'rsp-turn-idempotency-'));
let sequence = 0;
const atFirst = '2026-11-02T10:00:00.000Z', atRetry = '2026-11-02T11:00:00.000Z';
const outcome = 'The synthetic native turn concluded that exact committed data should retain its original capture time. '
  + 'All output fields must match the existing constructor, and a failed read remains unverified. '.repeat(2);
function harness(source) {
  // The modern patch places shared helpers at the native child-driver boundary;
  // this VM already injects those exact helpers once above the selected bodies.
  source = source.replace(NATIVE_PAIR_HELPER + HANDOFF_HELPER, '');
  const project = path.join(sandbox, 'project-' + sequence++), home = path.join(project, 'brain');
  fs.mkdirSync(home, { recursive: true });
  const db = path.join(project, 'inert-memory.db'), values = new Map(), failures = [], calls = [];
  let readUnavailable = false, readTerminal = {}, transformRead = value => value, mutateStep = step => step, beforeStore;
  const ctx = vm.createContext({ fs, os, path, crypto, Buffer, process, Date, spawnSync,
    resolveTurnDb: () => ({ projectRoot: project, db, scope: 'project', contentPathExcludes: [], capturePath: project }),
    storeEncryptedAtRest: () => false, resolveRuflo: () => '/inert/ruflo',
    rufloInvocation: (binary, args) => ({ executable: binary, args }),
    rufloRunDir: () => fs.mkdtempSync(path.join(project, 'scratch-')), rufloScratchRoot: () => project,
    nativeTurnLines: lines => lines, privateTurn: turn => turn, turnWorkerProcessStart: () => null,
    maskExcludedPaths: text => text, recordHookFailure: row => failures.push(row),
    failureScope: () => ({}), validFailureScope: () => ({}),
  });
  vm.runInContext(HANDOFF_HELPER.replaceAll('import.meta.url', "'/inert/turn-outcome-capture.mjs'"), ctx, { timeout: 1000 });
  vm.runInContext(plain(section(fixture('continuity-events.mjs'), 'function canonicalize(', '/** Redact, then')), ctx, { timeout: 1000 });
  const privacy = fs.readFileSync(new URL('./fixtures/brain-native-4510/scripts/turn-capture-privacy.mjs', import.meta.url), 'utf8');
  vm.runInContext(plain(section(privacy, 'export function captureFailureReason(', '/** One notice')), ctx, { timeout: 1000 });
  // Run native parser/constructor/capture/worker bodies. Only process, consent and storage seams are inert.
  const body = section(source, 'const digest = ', 'function textOf(')
    + section(source, 'function textOf(', '/** Persisted per-canonical')
    + section(source, 'const projectName = ', '/** Bounded recent evidence');
  vm.runInContext(plain(body).replaceAll('fileURLToPath(import.meta.url)', "'/inert/turn-outcome-capture.mjs'"), ctx, { timeout: 1000 });
  const arg = (args, flag) => args[args.indexOf(flag) + 1];
  const run = (binary, args) => {
    calls.push(args[1]); assert.equal(arg(args, '--path'), db);
    const key = arg(args, '--key');
    if (args[1] === 'retrieve') return readUnavailable ? { status: 1, stderr: 'inert read unavailable' }
      : { status: 0, stdout: transformRead(values.get(key) ?? ''), ...readTerminal };
    assert.equal(args[1], 'store'); assert(args.includes('--append-only') && args.includes('--no-upsert'));
    if (beforeStore) { const hook = beforeStore; beforeStore = undefined; hook(key, arg(args, '--value')); }
    if (values.has(key)) return { status: 1, stderr: '[ERROR] immutable append rejected: logical key already exists' };
    values.set(key, arg(args, '--value')); return { status: 0 };
  };
  const transcript = actions => [{ type: 'user', message: { role: 'user', content: 'synthetic request' } },
    { type: 'assistant', message: { role: 'assistant', content: actions.map(description => ({ type: 'tool_use', name: 'Bash', input: { command: 'git status', description } })) } },
    { type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: outcome }] } }].map(JSON.stringify);
  const capture = ({ at = atFirst, actions = ['Checked the synthetic source'], event = 'Stop', session = 'inert-session' } = {}) => ctx.captureTurnOutcome({
    projectDir: project, brainHome: home, ruflo: '/inert/ruflo', event, host: 'claude',
    payload: { session_id: session, transcript_path: '/inert/transcript' }, now: () => new Date(at),
    readTranscript: () => transcript(actions), run,
    launch: () => { throw Error('no detached work expected'); },
    write: (request, options) => ctx.runSteps({ ...request, steps: request.steps.map(mutateStep) }, options),
  });
  return { ctx, capture, home, db, project, values, calls, failures,
    set unavailable(value) { readUnavailable = value; }, set transform(value) { transformRead = value; },
    set terminal(value) { readTerminal = value; },
    set mutate(value) { mutateStep = value; }, set before(value) { beforeStore = value; } };
}
try {
  // A native generation advance must not orphan this owner's released pair
  // contribution merely because the older #520 marker is no longer emitted.
  const discoveryHome = path.join(fs.realpathSync(sandbox), 'discovery'), brainHome = path.join(discoveryHome, 'brain');
  const activeRoot = path.join(brainHome, 'versions/5.5.2'), ownedRoot = path.join(brainHome, 'versions/5.4.1');
  for (const root of [activeRoot, ownedRoot]) {
    for (const relative of [...VENDOR_SPECS.map(s => s.relative), 'scripts/hook-input.mjs', '.claude-plugin/plugin.json']) {
      const file = path.join(root, relative); fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, relative.endsWith('plugin.json')
        ? JSON.stringify({ name: 'ruvnet-brain', version: path.basename(root) }) : '// inert native member');
    }
    fs.writeFileSync(path.join(root, 'scripts/turn-outcome-capture.mjs'), root === ownedRoot ? modern.next : newestEntry.source);
  }
  fs.writeFileSync(path.join(brainHome, 'active.json'), JSON.stringify({ version: '5.5.2', codeRoot: 'versions/5.5.2' }));
  assert(!modern.next.includes('stuinfla/ruvnet-brain#520 committed-turn'));
  const discovery = spawnSync(process.execPath, ['--input-type=module', '-e',
    `import { discover } from ${JSON.stringify(new URL('../lib/brain-capture-idempotency/patcher.mjs', import.meta.url).href)};
     console.log(JSON.stringify(discover()));`], { env: { ...process.env,
    RUFLO_SOURCE_PATCH_HOME: discoveryHome, RSP_RUVNET_BRAIN_HOME: brainHome }, encoding: 'utf8' });
  assert.equal(discovery.status, 0, discovery.stderr);
  assert.deepEqual(JSON.parse(discovery.stdout).sort(), [activeRoot, ownedRoot]
    .map(root => path.join(root, 'scripts/turn-outcome-capture.mjs')).sort());

  // Native control: the first write commits despite a missing receipt; the same turn cannot retry.
  const old = harness(native); old.unavailable = true;
  const oldFirst = old.capture(); assert.equal(oldFirst.recorded, false); assert.equal(old.values.size, 1);
  old.unavailable = false; const oldRetry = old.capture({ at: atRetry, event: 'SessionEnd' });
  assert.equal(oldRetry.key, oldFirst.key); assert.equal(oldRetry.recorded, false);
  assert.equal(oldRetry.receipt.error, 'duplicate turn key holds different content');
  assert.notEqual(oldRetry.value, old.values.get(oldRetry.key));

  for (const source of [patched.next, composed, modern.next, newest.next]) {
    const h = harness(source); h.unavailable = true;
    const first = h.capture(); assert.equal(first.recorded, false);
    const committed = h.values.get(first.key); h.unavailable = false;
    const retry = h.capture({ at: atRetry, event: 'SessionEnd' });
    assert.equal(retry.key, first.key); assert.equal(retry.recorded, true); assert.equal(retry.alreadyRecorded, true);
    assert.equal(retry.value, committed, 'report exposes the actual original committed value');
    assert.equal(h.values.get(first.key), committed, 'immutable original is never overwritten');
    assert.equal(retry.receipt.alreadyRecorded, true); assert.equal(retry.receipt.committedAt, atFirst);
    assert.equal(retry.receipt.committedValueSha256, hash(committed));
    if (source === newest.next) {
      assert.equal(retry.receipt.committedValue, committed);
      assert(!Object.keys(retry.receipt).includes('committedValue'));
      assert(!JSON.stringify(retry.receipt).includes(committed));
    }
    assert.deepEqual(h.calls, ['store', 'retrieve', 'retrieve'], 'initial append/read then read-only reconciliation; no replay');
    const receiptText = fs.readFileSync(path.join(h.home, 'turn-capture', 'receipts.jsonl'), 'utf8');
    assert(!receiptText.includes(outcome), 'receipts expose value identity, not another durable payload');
    assert.equal(h.capture({ at: atRetry }).skipped, 'same turn outcome already queued or verified');
    assert.equal(h.calls.length, 3, 'native dedup continues after exact existing-record proof');
    const equal = harness(source); equal.unavailable = true; equal.capture(); equal.unavailable = false;
    assert.equal(equal.capture().alreadyRecorded,true,'same-time reconciliation retains original committed identity');
    for(const terminal of [{error:Error('terminal failure')},{signal:'SIGTERM'}]) {
      const refused=harness(source);refused.terminal=terminal;
      assert.equal(refused.capture().recorded,false,'stdout plus terminal failure cannot prove persistence');
    }
  }
  const privateValue = harness(newest.next);
  const nativeRedact = privateValue.ctx.redactText;
  privateValue.ctx.redactText = text => nativeRedact(text).replaceAll('Checked the synthetic source', '[excluded resource]');
  privateValue.unavailable = true; const privateFirst = privateValue.capture(); privateValue.unavailable = false;
  const privateRetry = privateValue.capture({ at: atRetry, event: 'SessionEnd' });
  assert.equal(privateRetry.recorded, true); assert.equal(privateRetry.alreadyRecorded, true);
  assert.equal(privateRetry.value, privateValue.values.get(privateFirst.key));
  assert(privateRetry.value.includes('[excluded resource]'));
  assert(!privateRetry.value.includes('Checked the synthetic source'), 'native committed report must not reconstruct unmasked content');

  const fresh = harness(composed), first = fresh.capture();
  assert.equal(first.recorded, true); assert.equal(first.alreadyRecorded, undefined);
  assert.equal(first.receipt.committedAt, undefined); assert.deepEqual(fresh.calls, ['store', 'retrieve']);
  const exact = harness(composed); exact.unavailable = true; exact.capture(); exact.unavailable = false;
  const equal = exact.capture(); assert.equal(equal.recorded, true); assert.equal(equal.alreadyRecorded, true);
  assert.equal(equal.receipt.committedAt, atFirst); assert.equal(equal.receipt.committedValueSha256, hash(equal.value));
  assert.deepEqual(exact.calls, ['store', 'retrieve', 'retrieve']);

  for (const mutate of [step => { delete step.turnRecord; return step; },
    step => ({ ...step, turnRecord: { ...step.turnRecord, project: 'spoofed' } }),
    step => ({ ...step, turnRecord: { ...step.turnRecord, host: 'spoofed' } }),
    step => ({ ...step, turnRecord: { ...step.turnRecord, session: 'spoofed' } }),
    step => ({ ...step, turnRecord: { ...step.turnRecord, turn: { ...step.turnRecord.turn, actions: ['spoofed'] } } })]) {
    const h = harness(composed); h.unavailable = true; h.capture(); h.unavailable = false; h.mutate = mutate;
    const retry = h.capture({ at: atRetry }); assert.equal(retry.recorded, false); assert.equal(retry.alreadyRecorded, undefined);
    assert.equal(retry.receipt.error, 'duplicate turn key holds different content'); assert.equal(h.values.size, 1);
  }
  const changed = harness(composed); changed.unavailable = true; const initial = changed.capture(); changed.unavailable = false;
  const differentActions = changed.capture({ at: atRetry, actions: ['A different substantive action'] });
  assert.equal(differentActions.key, initial.key, 'native key omits actions; this must not hide an action change');
  assert.equal(differentActions.recorded, false); assert.equal(differentActions.receipt.alreadyRecorded, undefined);

  for (const source of [patched.next, composed, newest.next]) {
    for (const transform of [value => value.replace(atFirst, 'not-an-ISO-time'),
      value => value.replace(atFirst, '2026-02-31T10:00:00.000Z'),
      value => value.replace('OUTCOME:', 'ALTERED OUTCOME:'), value => value + ' trailing corruption',
      value => value + '\n', value => ' ' + value]) {
      const h = harness(source); h.unavailable = true; h.capture(); h.unavailable = false; h.transform = transform;
      const retry = h.capture({ at: atRetry }); assert.equal(retry.recorded, false); assert.equal(retry.alreadyRecorded, undefined);
      assert.deepEqual(h.calls, ['store', 'retrieve', 'retrieve']);
    }
    for (const terminal of [{ status: 1 }, { status: null }, { error: Object.assign(new Error('failed read'), { code: 'EIO' }) }, { signal: 'SIGTERM' }]) {
      const h = harness(source); h.unavailable = true; h.capture(); h.unavailable = false; h.terminal = terminal;
      const retry = h.capture({ at: atRetry }); assert.equal(retry.recorded, false); assert.equal(retry.alreadyRecorded, undefined);
      assert.deepEqual(h.calls, ['store', 'retrieve', 'retrieve']);
    }
  }
  const missing = harness(composed); missing.unavailable = true; missing.capture();
  assert.equal(missing.capture({ at: atRetry }).receipt.error, 'exact turn readback failed: inert read unavailable');
  assert.deepEqual(missing.calls, ['store', 'retrieve', 'retrieve']);

  const intent = harness(composed);
  intent.before = () => {
    const row = JSON.parse(fs.readFileSync(path.join(intent.home, 'turn-capture/receipts.jsonl'), 'utf8').trim().split('\n').at(-1));
    assert.equal(row.pending, true); assert.equal(row.verified, false);
  };
  intent.unavailable = true; intent.capture(); intent.unavailable = false;
  // Native receipts are bounded. Retained same-turn state also prevents an
  // uncertain write being reissued after its receipt rotates out of the tail.
  fs.unlinkSync(path.join(intent.home, 'turn-capture/receipts.jsonl'));
  const stateFile = path.join(intent.home, 'turn-capture/last-turn.json');
  const state = JSON.parse(fs.readFileSync(stateFile));
  for (const row of Object.values(state)) row.at = Date.now() - 200_000;
  fs.writeFileSync(stateFile, JSON.stringify(state));
  assert.equal(intent.capture({ at: atRetry }).recorded, true);
  assert.deepEqual(intent.calls, ['store', 'retrieve', 'retrieve']);
  const noIntent = harness(composed);
  fs.writeFileSync(path.join(noIntent.home, 'turn-capture'), 'inert blocked receipt directory');
  assert.equal(noIntent.capture().recorded, false);
  assert.deepEqual(noIntent.calls, [], 'missing attempt receipt refuses before dispatch');
  for (const change of ['consent', 'root', 'inode', 'privacy', 'encryption']) {
    const h = harness(composed);
    h.mutate = step => {
      if (change === 'consent') h.ctx.resolveTurnDb = () => ({ skipped: 'persisted turn capture opt-out' });
      if (change === 'root') step.projectRoot += '-changed';
      if (change === 'inode') step.rootIdentity = 'changed';
      if (change === 'privacy') h.ctx.maskExcludedPaths = () => 'new exclusion changed content';
      if (change === 'encryption') { h.ctx.storeEncryptedAtRest = () => true; h.ctx.ENCRYPTED_STORE_REASON = 'encrypted store'; }
      return step;
    };
    assert.equal(h.capture().recorded, false, change + ' revalidated after planning');
    assert.deepEqual(h.calls, [], change + ' refuses before native dispatch');
  }

  // A concurrent writer wins after planning but before append. Only an identical full record qualifies.
  for (const conflicting of [false, true]) {
    const h = harness(composed);
    h.before = (key, value) => h.values.set(key, value.replace(atRetry, atFirst)
      .replace('Checked the synthetic source', conflicting ? 'Other writer changed the action' : 'Checked the synthetic source'));
    const result = h.capture({ at: atRetry }); assert.equal(result.recorded, !conflicting);
    assert.equal(result.alreadyRecorded, conflicting ? undefined : true);
    assert.deepEqual(h.calls, ['store', 'retrieve']); assert.equal(h.values.size, 1);
    if (!conflicting) assert.equal(result.value, h.values.get(result.key));
  }
  console.log('Brain#520: native timestamp retry failure reproduced; full constructor proof, committed value/time receipts, conflicts/read failures, concurrent append, no replay and exact composition PASS');
} finally { fs.rmSync(sandbox, { recursive: true, force: true }); }
