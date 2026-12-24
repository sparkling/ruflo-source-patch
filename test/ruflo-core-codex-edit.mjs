// ruvnet/ruflo #5469 and #5473. From a clean copy run
// node test/ruflo-core-codex-edit.mjs
// Synthetic regression. No installation, registry, service or actual store.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { lstatSync, readFileSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { compileFunction, runInNewContext } from 'node:vm';
import { handler, project } from './fixtures/ruflo-core-codex-edit/handler.mjs';
import { cliContract } from './fixtures/ruflo-core-codex-edit/contract.mjs';

const sha = bytes => createHash('sha256').update(bytes).digest('hex');
function pinned(url, expected) {
  const path = fileURLToPath(url);
  const st = lstatSync(path);
  assert.ok(st.isFile() && !st.isSymbolicLink() && realpathSync(path) === path);
  const bytes = readFileSync(path);
  assert.equal(sha(bytes), expected, 'unexpected file bytes at ' + path);
  assert.deepEqual(Buffer.from(bytes.toString()), bytes);
  return bytes.toString();
}
const source = new URL('../lib/ruflo-core-codex-edit/source.mjs', import.meta.url);
pinned(source, '7b5facfbb70102c7a23183d9c2c6bec8f16b20c32d744579ed59b1469a74a723');
const { pristine, deltas, unit, legacy, cli } = JSON.parse(pinned(
  new URL('./fixtures/ruflo-core-codex-edit/inputs.json', import.meta.url),
  'f71bd4c1dd6a181c93e21bbb0c366d1d78f623be710c0809ae443886a4cdf90d'));
// Reuse the reviewed CLI transformations. Exclude discovery and registration.
const command = pinned(new URL('../lib/ruflo-post-edit-status/patcher.mjs', import.meta.url),
  '7a2f05f7e2ea7a08a0cfe595db509da081bda40a1a3f132c62943c89cc64ecfd');
const startCommand = command.indexOf('export const NAME =');
const endCommand = command.indexOf('export const discover =');
assert.ok(startCommand >= 0 && endCommand > startCommand);
cli.patcher = command.slice(startCommand, endCommand);
cli.feedback = pinned(new URL('../lib/ruflo-post-edit-status/feedback.mjs', import.meta.url),
  '90e35ec629a6e83e6df869943e808f947305a9a9e7684f3a8301177ea52d5672');
const { patchSource, reverse, hasPatch, isPatched, NAME } = await import(source);
assert.equal(NAME, 'ruflo-core-codex-edit');
const mapped = [
  ['51c455697e699c30e5aa9af21965712ef673a4765188b2d2b69ca6deea23d347',
    '7a2a5e4edf6422c79d4175c0c08c1b84c1c7be3ed9e721a0e94d8839e2a20e45',
    'c8daa6dae629eea354775fe630cc8bf84495c92974b7063670250261b5f2e24a'],
  ['45eaf19d4c248fecd4b8901e6b4ecc31f05b6c12a1b8a53343757fa56f7796a6',
    '7ddc50d586adad486bcc4d56b6b2c7698dbeee1f56998a85b91899f6df3fc1f8',
    'c926baf156062c29fd77b5f67f3527da1894ebb48c20b3c2ab227c6e53424777'],
];
function replaceOnce(text, [from,to]) {
  assert.equal(text.split(from).length, 2);
  return text.replace(from, () => to);
}
// #4127 then #3306. Do not offer either intermediate as a third supported base.
const gemini = replaceOnce(pristine, deltas[0]);
const wrapper = replaceOnce(pristine, deltas[1]);
const current = replaceOnce(gemini, deltas[1]);
assert.equal(sha(gemini), '506e0482ecac88ecdaa5e5f3bac31c51c03e23cf4f141eb1f70442e94bd79b04');
assert.equal(sha(wrapper), '477b8ff44c777ead6fa7ebb80b9d8d2008dddcbf7f8ab4fd378bfd734fe76301');
assert.equal(sha(current), mapped[1][0]);
assert.equal(sha(pristine), mapped[0][0]);
const uncompose = text => deltas.slice().reverse().reduce((s,[a,b]) => replaceOnce(s, [b,a]), text);
assert.equal(uncompose(current), pristine);
let refused = 0;
function reject(bytes) {
  assert.ok(!isPatched(bytes));
  assert.deepEqual(patchSource(bytes), { next: bytes, applied: [], missing: ['verified Core post-edit composition'] });
  assert.equal(reverse(bytes), bytes);
  refused++;
}
for (const bad of [gemini, wrapper, '', pristine.replaceAll('\n', '\r\n'), current + ' ', current + pristine]) reject(bad);

// Exact 03J suite. Supply its explicitly staged input in memory, preserving
// all checks after the old disk bootstrap and its exact 96-event generator.
assert.equal(sha(unit), '375e90c14ebd43f537f492d6d9af913dda1e58b94616dfe6b332d6cc03107502');
assert.equal(sha(legacy), '67f3418e8a89bf8c26eb4f343076bc0f28104cd0e8701eccf37c9da72493039b');
const start = unit.indexOf('const sha =');
assert.ok(start > 0 && start === unit.lastIndexOf('const sha ='));
const originalTest = compileFunction(unit.slice(start), [
  'original','patchSource','reverse','isPatched','NAME','createHash','assert','runInNewContext','console',
]);
const cases = compileFunction(legacy + '\nreturn cases;', ['assert'])(assert);
assert.equal(cases.length, 96);

const post = { hook_event_name: 'PostToolUse', tool_name: 'Edit', tool_use_id: 'edit-1', session_id: 'session' };
const edit = (file, extra = {}) => ({ ...post, tool_input: { file_path: file }, ...extra });
const failed = file => edit(file, { hook_event_name: 'PostToolUseFailure', error: 'refused' });
const argv = (file, ok = true) => ['hooks','post-edit','-f',file,'-s',String(ok)];
const body = [
  '*** Delete File: old.txt', '*** Update File: edit.txt', '@@', '-before', '+after',
  '*** Add File: created.txt', '+*** Delete File: decoy', '*** Update File: from.txt',
  '*** Move to: to.txt', '@@', '-x', '+y',
].join('\n');
const expected = ['created.txt','edit.txt','to.txt','old.txt'];
function direct(lines = body, summary = 'A created.txt\nM edit.txt\nM to.txt\nD old.txt\n') {
  return { ...post, tool_name: 'apply_patch', turn_id: 't-1', model: 'example', cwd: project,
    transcript_path: null, tool_target_is_remote: false, permission_mode: 'default',
    tool_input: { command: '*** Begin Patch\n' + lines + '\n*** End Patch' },
    tool_response: 'Exit code: 0\nWall time: 0.1 seconds\nOutput:\nSuccess. Updated the following files:\n' + summary };
}
const single = direct('*** Add File: a\n+hello', 'A a\n');
// Exercise the actual combined shim without a live CLI. If Core cannot
// claim the event, the same edit must still need its one-use ticket.
const combined = readFileSync(new URL('../lib/ruflo-edit-consumer/combined.mjs', import.meta.url), 'utf8');
const coreProjection = compileFunction(
  combined.slice(combined.indexOf('function change('), combined.indexOf('function commandSource(')) +
  '\nreturn coreSource;', ['consumer', 'fileURLToPath', 'requireProof'])(
  new URL('file:///consumer/index.mjs'), fileURLToPath, assert.ok);
const cliRoot = '/tools/lib/node_modules/@claude-flow/cli';
const ownerConfig = '/owner/config';
const render = coreProjection(patchSource(current).next, { root: project }, cliRoot, ownerConfig);
const replay = handler(render, true).session();
const ticket = 'a'.repeat(64) + '.' + 'b'.repeat(64);
let admissions = 0;
const options = {
  env: { RUFLO_HOOK_CLI_OVERRIDE: '"/runtime/bin/node" "' + cliRoot + '/bin/cli.js"',
    RUFLO_MEMORY_OWNER_CONFIG: ownerConfig },
  dedupUnavailable: true, beginEdit: () => admissions++ === 0 ? ticket : null,
};
const admitted = replay(single, options);
assert.equal(admitted.attempted.length, 1);
assert.equal(admitted.claims.length, 0);
assert.deepEqual(admitted.calls.map(c => c.stdin), [ticket]);
const repeated = replay(single, options);
assert.equal(admissions, 2);
assert.deepEqual(repeated.calls, []);
const inputs = [
  [single, ['a']],
  [direct('*** Delete File: gone', 'D gone\n'), ['gone']],
  [direct('*** Update File: left\n*** Move to: right\n@@\n context', 'M right\n'), ['right']],
  [direct('*** Update File: same\n@@\n-a\n+b', 'M same\n'), ['same']],
  [direct('*** Add File: 123\n+x\n*** Add File: false\n+y', 'A 123\nA false\n'), ['123','false']],
  [direct(), expected],
];
const trace = calls => calls.map(c => c.argv);
function checkLegacy(vm, patched) {
  let positive = 0, negative = 0, skip = 0;
  for (const row of cases) {
    const expected = patched ? row.fixed : row.native;
    const { calls, diagnostics, attempted } = vm.once(row.wire);
    assert.equal(attempted.length, 1, row.label);
    assert.deepEqual(diagnostics, []);
    assert.deepEqual(trace(calls), expected ? [['hooks','post-edit',...expected]] : [], row.label);
    if (expected) {
      assert.equal(calls[0].stdin, row.wire);
      if (expected[3] === 'true') positive++;
      else negative++;
    } else skip++;
  }
  assert.deepEqual([positive,negative,skip], patched ? [10,2,84] : [81,3,12]);
  return { positive, negative, skip };
}

function checkClaims(vm, patched, composed) {
  const send = vm.session();
  const one = edit('one');
  const two = edit('two');
  const first = send({ ...one, tool_input: { file_path: 'one', path: 'two' } });
  assert.deepEqual(trace(first.calls), patched ? [] : [argv('one')]);
  const id = sha('ruflo-hook-dedup-v1\0' + project + '\0post-edit\0event:PostToolUse:edit-1');
  assert.deepEqual(first.claims, [id]);
  assert.deepEqual(send(one).calls, []); // the rejected event still owns the ID
  assert.deepEqual(trace(send({ ...one, tool_use_id: 'edit-2' }).calls), [argv('one')]);
  assert.deepEqual(trace(send(failed('one')).calls), [argv('one', false)]);
  const bySession = vm.session();
  assert.equal(bySession({ ...one, tool_use_id: undefined }).calls.length, 1);
  assert.equal(bySession({ ...two, tool_use_id: undefined }).calls.length, 0);
  const keyed = vm.session();
  const firstKey = keyed({ ...one, tool_use_id: undefined, toolUseId: 'key', hook_event_id: 'hook' });
  assert.equal(firstKey.calls.length, 1);
  assert.deepEqual(keyed({ ...one, tool_use_id: 'key' }).calls, []);
  const owned = vm.once(one, { env: { RUFLO_MODS_OWNS: 'other, post-edit ' } });
  assert.deepEqual([owned.read, owned.calls.length, owned.claims.length], [0,0,0]);
  const busy = vm.session();
  for (let n = 0; n < 5; n++) {
    const out = busy(edit('x' + n, { tool_use_id: 'slot-' + n }));
    assert.equal(out.calls.length, n < 4 ? 1 : 0);
    assert.equal(out.claims.length, n + 1);
  }
  if (composed) {
    const broken = vm.once(one, { broken: true });
    assert.deepEqual(broken.calls, []);
    assert.equal(broken.diagnostics.length, 1);
    assert.match(broken.diagnostics[0], /#3306.*refused.*selected CLI entry/);
    const gemini = vm.once(edit('g', { hook_event_name: 'AfterTool', tool_response: { isError: true } }));
    assert.deepEqual(trace(gemini.calls), [argv('g',false)]);
  }
  const shell = { ...post, tool_input: { command: 'inert' } };
  const on = vm.once(shell, { command: 'post-command' });
  assert.deepEqual(trace(on.calls), [['hooks','post-command','-c','inert','-s','true','-e','0']]);
  const off = vm.once(shell, { command: 'post-command', env: { CLAUDE_FLOW_HOOKS_RECORD_COMMANDS: 'off' } });
  assert.deepEqual(off.calls, []);
}

function checkReader(vm, patched) {
  let splits = 0;
  for (const glyph of ['é', '€', '🐝']) {
    for (let i = 1; i < Buffer.byteLength(glyph); i++) {
      const file = 'notes/caf' + glyph + '.txt';
      const text = JSON.stringify(edit(file));
      const pad = 65536 - i - Buffer.byteLength(text.slice(0, text.indexOf(glyph)));
      const wire = ' '.repeat(pad) + text;
      const bytes = Buffer.from(wire);
      assert.equal(bytes.indexOf(glyph), 65536 - i);
      const out = vm.once(wire);
      assert.equal(out.read, bytes.length);
      const decoded = bytes.subarray(0,65536).toString() + bytes.subarray(65536).toString();
      assert.notEqual(decoded, wire);
      const received = patched ? wire : decoded;
      assert.equal(out.calls[0].stdin, received);
      assert.deepEqual(trace(out.calls), [argv(JSON.parse(received).tool_input.file_path)]);
      assert.equal(vm.once(bytes.subarray(0,65536)).calls.length, 0);
      const command = direct('*** Add File: x\n+' + glyph, 'A x\n');
      const before = JSON.stringify(command).indexOf(glyph);
      command.tool_input.command = command.tool_input.command.replace(glyph, 'a'.repeat(65536 - i - before) + glyph);
      assert.equal(Buffer.from(JSON.stringify(command)).indexOf(glyph), 65536 - i);
      assert.deepEqual(trace(vm.once(command).calls), patched ? [argv('x')] : []);
      splits++;
    }
  }
  const complete = Buffer.from(JSON.stringify(edit('complete')));
  assert.equal(vm.once(complete, { readError: true }).calls.length, patched ? 0 : 1);
  const malformed = Buffer.from(complete);
  malformed[malformed.indexOf('complete')] = 0xff;
  assert.deepEqual(trace(vm.once(malformed).calls), patched ? [] : [argv('\uFFFDomplete')]);
  for (const tail of [[0xff], [0xf0,0x9f]]) {
    assert.deepEqual(vm.once(Buffer.concat([complete, Buffer.from(tail)])).calls, []);
  }
  return splits;
}

function checkCommands(vm, patched) {
  const actual = [];
  for (const [payload, targets] of inputs) {
    const out = vm.once(payload);
    assert.deepEqual(trace(out.calls), patched ? targets.map(file => argv(file)) : []);
    for (const call of out.calls) assert.equal(call.stdin, '');
    actual.push(...out.calls);
  }
  if (!patched) return actual;
  const conflict = { ...single, tool_input: { ...single.tool_input, path: 'would-fall-back' } };
  const output = single.tool_response;
  const bad = [
    ...[{ success: false }, { cancelled: true }, { refused: true }, { rejected: true }, { status: 'unknown' },
      { error: 'refused' }, { interrupted: true }, { hook_event_name: 'PostToolUseFailure' },
      { tool_target_is_remote: true }, { agent_id: 7 }, { toolUseId: 'collision' }, { sessionId: 'other' },
      { cwd: '/different' }, { tool_use_id: 'bad id' }, { tool_name: 'Edit' }, { tool_response: null },
      { tool_response: output.replace('0.1','0.01') }, { tool_response: output.replace('code: 0','code: 1') },
      { tool_response: output + 'D phantom\n' }].map(c => ({ ...single, ...c })),
    conflict, edit('a', { tool_name: 'apply_patch' }),
    direct(body, 'A created.txt\nM edit.txt\nM from.txt\nD old.txt\n'),
    direct(body.replace('to.txt', 'EDIT.txt')), direct(body.replace('old.txt', '../bad')),
    direct(body.replace('old.txt', '-flag')), direct(body.replace('old.txt', '/external/x')),
    direct(body.replace('@@', '@@\n@@')), direct(body + '\n*** Add File: later'),
    direct('*** Add File: a\n+' + 'x'.repeat(1024 * 1024), 'A a\n'),
    JSON.stringify(single).replace('"command":', '"comm\\u0061nd":"invalid","command":'),
    '{"tool_input":{"path":"x"},' + JSON.stringify(single).slice(1),
    '{"tool_name":"apply_patch",' + JSON.stringify(edit('x')).slice(1),
    '{"tool_\\u0075se_id":"other",' + JSON.stringify(edit('x')).slice(1),
    JSON.stringify(edit('x', { toolUseId: 'other' })).replace('toolUseId', 'toolUseI\\u0064'),
    JSON.stringify(edit('x', { sessionId: 'other' })).replace('sessionId', 'sessionI\\u0064'),
  ];
  for (const [i, payload] of bad.entries()) assert.deepEqual(vm.once(payload).calls, [], 'adverse ' + i);
  assert.deepEqual(vm.once(single, { env: { CLAUDE_PROJECT_DIR: '/different' } }).calls, []);
  assert.deepEqual(vm.once(direct(), { env: { RUFLO_HOOK_MAX_PARALLEL: '3' } }).calls, []);
  const duplicate = vm.session();
  assert.equal(duplicate(single).calls.length, 1);
  assert.deepEqual(duplicate(single).calls, []);
  const limited = vm.session();
  assert.equal(limited(edit('first', { tool_use_id: 'other' })).calls.length, 1);
  assert.deepEqual(trace(limited(direct()).calls), expected.slice(0,3).map(file => argv(file)));
  assert.deepEqual(limited(direct()).calls, []);
  return actual;
}

const result = { stages: [], unit: [], contract: [] };
for (const [i, base] of [pristine, current].entries()) {
  const [before, after, predecessor] = mapped[i];
  originalTest(base, patchSource, reverse, isPatched, NAME, createHash, assert, runInNewContext,
    { log: text => result.unit.push(JSON.parse(text)) });
  const fixed = patchSource(base).next;
  const restored = reverse(fixed);
  const reapplied = patchSource(restored).next;
  assert.equal(sha(fixed), after);
  assert.equal(sha(restored), before);
  assert.deepEqual(patchSource(fixed), { next: fixed, applied: [], missing: [] });
  assert.ok(hasPatch(fixed) && isPatched(fixed));
  assert.equal(restored, base);
  assert.equal(reapplied, fixed);
  if (i) assert.equal(uncompose(restored), pristine);
  const old = fixed.replace(/  if \(Object\.hasOwn\(event\.tool_input, 'file_path'\)[^\n]*\n[^\n]*\n/, '');
  assert.equal(sha(old), predecessor);
  for (const text of [old, base.slice(1), fixed + '\n', fixed.replace('fatal: true', 'fatal: false'),
    fixed.replace('tool_target_is_remote', 'remote'), fixed.replace('claimSideEffectEvent', 'ignored'),
    base.replace('const file = event?', 'const target = event?'), fixed + fixed]) reject(text);
  for (const [stage, bytes] of Object.entries({ base, fixed, restored, reapplied })) {
    const patched = stage === 'fixed' || stage === 'reapplied';
    const vm = handler(bytes, i === 1);
    const legacy = checkLegacy(vm, patched);
    checkClaims(vm, patched, i === 1);
    const splits = checkReader(vm, patched);
    const selected = checkCommands(vm, patched);
    if (patched) {
      for (const sample of [failed('failed'), edit('../outside')]) selected.push(...vm.once(sample).calls);
      assert.deepEqual(trace(selected.slice(-2)), [argv('failed', false), argv('../outside')]);
      if (stage === 'fixed') result.contract.push(await cliContract(cli, selected));
    }
    const selection = trace(selected).map(args => [args[3], args[5]]);
    result.stages.push({ stage, sha256: sha(bytes), legacy, splits, selection, ...vm.counts() });
  }
}
for (let i = 0; i < 8; i++) {
  if (i % 4 < 2) continue;
  const { stage, ...earlier } = result.stages[i - 2];
  assert.deepEqual(result.stages[i], { ...earlier, stage: stage === 'base' ? 'restored' : 'reapplied' });
}
assert.equal(result.unit.length, 2);
console.log(JSON.stringify({ ...result, refused }, null, 2));
