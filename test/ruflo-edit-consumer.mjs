// Contract test. Run the actual check process against synthetic files. The
// in-memory receipts here do not prove client activation or durable storage.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, realpathSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beginEdit, freezeCheck, nextPrompt, recordEdit } from '../lib/ruflo-edit-consumer/index.mjs';
import { digest, session, sha } from '../lib/ruflo-edit-consumer/private.mjs';
import { runEditCheck } from '../lib/ruflo-edit-consumer/check.mjs';
import { runEditCheck as checkoutCheck } from '../scripts/codex-edit-check.mjs';

// The installed generation contains lib/ but excludes repository scripts.
assert.equal(checkoutCheck, runEditCheck);

const base = realpathSync(process.argv[2]);
const root = join(base, 'work'), state = join(base, 'state');
for (const dir of [root, state, join(root, 'test')]) mkdirSync(dir, { mode: 0o700 });
process.chdir(root);
const git = execFileSync('/bin/sh', ['-c', 'command -v git'], { encoding: 'utf8' }).trim();
const binding = { root, state, git };
const run = (...args) => execFileSync(git, args, { env: {
  PATH: process.env.PATH, HOME: base, TMPDIR: base, GIT_CONFIG_NOSYSTEM: '1',
} });
run('init', '-q', '--template=');
run('-c', 'user.name=Fixture', '-c', 'user.email=test@example.invalid', 'commit', '-qm', 'fixture', '--allow-empty');

const entries = new Map();
const cached = new Map();
const inventories = [];
let page = rows => rows;
let writes = 0;
function put(namespace, key, content) {
  const id = 'entry_1700000000000_' + (entries.size + 1).toString(16).padStart(16, '0');
  entries.set(key, { namespace, key, id, content });
  return { namespace, key, id, contentSha256: sha(content) };
}
async function call(name, args) {
  if (name === 'memory_owner_identity') return { protocol: 1, cwd: root, pin: null };
  if (name === 'memory_retrieve') {
    const cacheHit = cached.has(args.key);
    if (!cacheHit) cached.set(args.key, { ...entries.get(args.key) });
    return { success: true, found: true, cacheHit, entry: cached.get(args.key) };
  }
  if (name === 'memory_list') {
    assert.deepEqual(args, { namespace: args.namespace, nativeResult: true, includeContent: true, limit: 32, offset: 0 });
    inventories.push(args.namespace);
    const rows = page([...entries.values()].filter(e => e.namespace === args.namespace).reverse());
    return { success: true, entries: rows.slice(0, args.limit), total: rows.length };
  }
  if (name === 'hooks_post-edit') {
    const taskId = 'edit-' + args.filePath + '-' + (1700000000000 + entries.size);
    const reference = put('feedback', 'feedback-' + taskId, JSON.stringify({ taskId, success: true, quality: 0.85 }));
    return { filePath: args.filePath, success: true, recorded: true,
      feedback: { recorded: true, stored: true, updates: 1, controller: 'bridge-store', reference } };
  }
  assert.equal(name, 'memory_store');
  assert.equal(args.appendOnly, true);
  assert.equal(args.appendConditions.length, expectedParents);
  for (const parent of args.appendConditions)
    assert.equal(sha(entries.get(parent.key).content), parent.sha256);
  writes++;
  return { success: true, id: put(args.namespace, args.key, args.value).id };
}
let expectedParents = 1;
const projection = { freezeCheck: spec => freezeCheck(binding, spec, call) };
const source = "import { value } from '../sample.mjs'; process.exitCode = value;\n";
const spec = { testFile: 'test/sample.test.mjs', sha256: sha(source) };
writeFileSync(spec.testFile, source);
const common = { cwd: root, session_id: 'fixture' };
const proof = () => session(binding, digest([root, common.session_id, null]), s => s.lastOutcome);
const prompt = turn_id => nextPrompt(binding, {
  ...common, turn_id, hook_event_name: 'UserPromptSubmit', prompt: '',
}, call);
const edit = async (turn_id, value, tool_use_id = 'edit-' + turn_id) => {
  const event = { ...common, turn_id, tool_use_id, tool_target_is_remote: false,
    tool_name: 'apply_patch', hook_event_name: 'PostToolUse' };
  const filePath = 'sample.mjs';
  writeFileSync(filePath, 'export const value = ' + value + ';\n');
  const ticket = beginEdit(binding, event, { filePath, operation: 'update', outcome: 'succeeded' });
  await recordEdit(binding, ticket, { filePath, success: true }, call);
  return event;
};
assert.deepEqual(await prompt('one'), {});
const first = await edit('one', 0);
await assert.rejects(runEditCheck(projection, first, { ...spec, sha256: 'unreviewed' }));
const settled = await runEditCheck(projection, first, spec);
assert.equal(settled.status, 'pass');
// Settlement read back the exact key. A warm key can lack its receipt ID
// even when the authoritative content page has the complete immutable row.
const frozen = [...entries.values()].find(row => sha(row.id) === settled.idSha256);
cached.get(frozen.key).id = '';
assert.match((await prompt('two')).hookSpecificOutput.additionalContext, /Check pass\./);
assert.deepEqual(proof(), { files: 1, verified: 1, read: 'matched' });
assert.deepEqual(inventories, ['feedback', 'feedback', 'edit-outcomes']);
assert.deepEqual(await prompt('two'), {});
const second = await edit('two', 1);
console.log('Negative control. The next isolated sample must fail with a nonzero exit.');
assert.equal((await runEditCheck(projection, second, spec)).status, 'fail');
assert.match((await prompt('three')).hookSpecificOutput.additionalContext, /Check fail\./);
const third = await edit('three', 0);
const job = { ...common, turn_id: 'three', checkId: 'lost', argv: [process.execPath, '--test', spec.testFile] };
const handle = await projection.freezeCheck({ ...job, editToolUseId: third.tool_use_id });
const result = { ...job, bindingId: handle.bindingId, status: 'exited', signal: null };
assert.equal((await handle.settle(result)).status, 'unknown');
assert.equal((await handle.settle({ ...result, exitCode: 0 })).status, 'duplicate');
assert.match((await prompt('four')).hookSpecificOutput.additionalContext, /Check unknown\./);
const fourth = await edit('four', 0);
const check = { ...job, turn_id: 'four', checkId: 'replaced' };
const previous = await projection.freezeCheck({ ...check, editToolUseId: fourth.tool_use_id });
await edit('four', 0, 'different-edit-same-bytes');
const late = { ...check, bindingId: previous.bindingId, status: 'exited', signal: null, exitCode: 0 };
assert.equal((await previous.settle(late)).status, 'stale');
assert.match((await prompt('five')).hookSpecificOutput.additionalContext, /Check unknown\. Earlier check stale\./);
// A matching cache entry alone cannot validate a missing or replaced parent.
for (const [n, mutate] of [
  rows => rows.slice(1),
  rows => [{ ...rows[0], id: rows[1].id }, ...rows.slice(1)],
  rows => [{ ...rows[0], content: 'different' }, ...rows.slice(1)],
  rows => [...rows, rows[0]],
].entries()) {
  const turn_id = 'missing-' + n;
  await prompt(turn_id);
  const e = await edit(turn_id, 0);
  const scope = { ...job, turn_id, checkId: turn_id };
  const pending = await projection.freezeCheck({ ...scope, editToolUseId: e.tool_use_id });
  page = mutate;
  assert.deepEqual(await pending.settle({ ...scope, bindingId: pending.bindingId,
    status: 'exited', signal: null, exitCode: 0 }), { status: 'unknown', write: 'none' });
  assert.deepEqual(await prompt('next-' + n), {});
  page = rows => rows;
}
assert.equal(writes, 2);
// The edit survives independently when the cached outcome has disappeared.
await prompt('outcome');
const last = await edit('outcome', 0);
assert.equal((await runEditCheck(projection, last, spec)).status, 'pass');
page = rows => rows.filter(e => e.namespace !== 'edit-outcomes');
assert.match((await prompt('done')).hookSpecificOutput.additionalContext, /Check unknown\./);
assert.deepEqual(proof(), { files: 1, verified: 1, read: 'absent' });
assert.equal(writes, 3);
// An already recorded pass covers only the file as it stood at check time.
page = rows => rows;
const checked = await edit('done', 0);
const passed = await runEditCheck(projection, checked, spec);
assert.equal(passed.status, 'pass');
assert.equal(passed.write, 'read-back');
const stored = [...entries.values()].find(row => sha(row.id) === passed.idSha256);
assert.equal(stored.namespace, 'edit-outcomes');
assert.equal(JSON.parse(stored.content).status, 'pass');
await edit('done', 1, 'changed-after-pass');
const context = (await prompt('after-pass')).hookSpecificOutput.additionalContext;
assert.match(context, /^Ruflo edit [a-f0-9]{16} update succeeded\. Check unknown\. Earlier check stale\.$/);
assert.equal(sha(entries.get(stored.key).content), passed.contentSha256);
assert.equal(writes, 4);
assert.deepEqual(await prompt('after-pass'), {});
// Separate edits in one turn can update A, then move it to B. The move
// supersedes A, but its snapshot must still prove that A remains absent.
const move = async (event, filePath) => {
  const moved = { ...event, tool_use_id: 'move-' + event.turn_id };
  renameSync('sample.mjs', filePath);
  const ticket = beginEdit(binding, moved, {
    operation: 'move', outcome: 'succeeded', from: join(root, 'sample.mjs'), filePath,
  });
  await recordEdit(binding, ticket, { filePath, success: true }, call);
  return moved;
};
const moved = await move(await edit('after-pass', 0), 'renamed.mjs');
const movedSource = source.replace('sample.mjs', 'renamed.mjs');
writeFileSync(spec.testFile, movedSource);
const movedSpec = { ...spec, sha256: sha(movedSource) };
const accepted = await runEditCheck(projection, moved, movedSpec);
assert.equal(accepted.status, 'pass');
assert.equal(accepted.write, 'read-back');
assert.match((await prompt('recreated')).hookSpecificOutput.additionalContext,
  /^Ruflo edit [a-f0-9]{16} move succeeded\. Check pass\.$/);
const recreated = await move(await edit('recreated', 0), 'elsewhere.mjs');
writeFileSync('sample.mjs', 'unexpected');
await assert.rejects(runEditCheck(projection, recreated, movedSpec), /unverified edit evidence/);
assert.deepEqual(await prompt('after-recreation'), {});
assert.equal(writes, 5);
writeFileSync(spec.testFile, source);
// A denied outcome read cannot supply a pass. Preserve the verified edit
// independently and spend the turn without retrying the denied operation.
for (const [i, failure] of [() => ({ refused: true }), () => { throw Error('unavailable'); }].entries()) {
  const turn = 'outcome-denied-' + i;
  await prompt(turn);
  const event = await edit(turn, 0);
  assert.equal(beginEdit(binding, event, {
    operation: 'update', outcome: 'succeeded', filePath: 'sample.mjs',
  }), null);
  const receipt = await runEditCheck(projection, event, spec);
  assert.equal(receipt.write, 'read-back');
  const attempts = [];
  const delivery = await nextPrompt(binding, {
    ...common, turn_id: turn + '-next', hook_event_name: 'UserPromptSubmit', prompt: '',
  }, (name, args) => {
    if (args.namespace !== 'edit-outcomes') return call(name, args);
    attempts.push(name);
    return failure();
  });
  assert.deepEqual(attempts, ['memory_list']);
  assert.deepEqual(proof(), { files: 1, verified: 1, read: i === 0 ? 'invalid-page' : 'unavailable' });
  assert.match(delivery.hookSpecificOutput?.additionalContext ?? '',
    /^Ruflo edit [a-f0-9]{16} update succeeded\. Check unknown\.$/);
  assert.deepEqual(await prompt(turn + '-after'), {});
}
assert.equal(writes, 7);
// A rejected prompt must not consume the preceding edit, even before
// the hook can load a client. Exercise the actual stdin wrapper.
await prompt('wrapper');
await edit('wrapper', 0);
const hook = fileURLToPath(new URL('../lib/ruflo-edit-consumer/hook.mjs', import.meta.url));
for (const flag of ['interrupted', 'rejected', 'isError', 'signal', 'cancelled']) {
  const input = JSON.stringify({ ...common, turn_id: 'blocked-' + flag, hook_event_name: 'UserPromptSubmit',
    prompt: '', [flag]: true });
  assert.equal(execFileSync(process.execPath, [hook, root, state, git, '/absent', sha('absent')],
    { input, encoding: 'utf8' }), '{}\n');
}
assert.match((await prompt('after-wrapper')).hookSpecificOutput?.additionalContext ?? '',
  /^Ruflo edit [a-f0-9]{16} update succeeded\. Check unknown\.$/);
// If Core cannot claim the event, a changed path must not buy another
// recorder call with the same tool ID. A genuine batch still gets one per file.
await prompt('claims');
const claimed = await edit('claims', 0);
const again = { filePath: 'also.mjs', operation: 'add', outcome: 'succeeded' };
writeFileSync(again.filePath, 'also');
assert.equal(beginEdit(binding, claimed, again), null);
const pair = { ...claimed, tool_use_id: 'real-pair' };
const part = { ...again, filePath: 'second.mjs' };
writeFileSync(part.filePath, 'second');
for (const effect of [again, part]) {
  const ticket = beginEdit(binding, pair, effect, 2);
  assert.ok(ticket);
  await recordEdit(binding, ticket, { filePath: effect.filePath, success: true }, call);
}
assert.equal(beginEdit(binding, pair, { ...again, filePath: 'sample.mjs' }, 2), null);
assert.equal(beginEdit(binding, claimed, part), null);
assert.equal((await prompt('claims-end')).hookSpecificOutput.additionalContext.split('\n').length, 3);
assert.equal(beginEdit(binding, { ...claimed, turn_id: 'claims-end' }, part), null);
// A later, separately recorded add at the old name can explain its return.
// Both receipts and both live targets are still needed for the check.
expectedParents = 2;
for (const mode of ['valid', 'missing', 'changed-source', 'changed-destination']) {
  const turn = 'replace-' + mode, target = turn + '.mjs';
  await prompt(turn);
  const relocation = await move(await edit(turn, 0), target);
  const addition = { ...relocation, tool_use_id: 'add-' + turn };
  const filePath = 'sample.mjs', bytes = 'export const value = 0;\n';
  writeFileSync(filePath, bytes, { flag: 'wx' });
  const ticket = beginEdit(binding, addition, { operation: 'add', outcome: 'succeeded', filePath });
  assert.ok(ticket);
  if (mode !== 'missing') await recordEdit(binding, ticket, { filePath, success: true }, call);
  if (mode === 'changed-source') writeFileSync(filePath, 'changed');
  if (mode === 'changed-destination') writeFileSync(target, 'changed');
  if (mode !== 'valid') {
    await assert.rejects(runEditCheck(projection, addition, spec), /unverified edit evidence/);
    continue;
  }
  const receipt = await runEditCheck(projection, addition, spec);
  assert.equal(receipt.status, 'pass');
  assert.equal(receipt.write, 'read-back');
  const delivered = (await prompt(turn + '-next')).hookSpecificOutput.additionalContext;
  assert.match(delivered, /move succeeded\. Check pass\.\nRuflo edit [a-f0-9]{16} add succeeded\. Check pass\.$/);
}
assert.equal(writes, 8);
// Later updates replace the current bytes, not the evidence explaining
// how the path returned. An update alone is never evidence of creation.
for (const mode of ['recorded', 'no-add', 'missing-receipt', 'drift']) {
  const turn = 'later-' + mode, filePath = 'sample.mjs';
  await prompt(turn);
  const relocation = await move(await edit(turn, 0), turn + '.mjs');
  writeFileSync(filePath, 'new file', { flag: 'wx' });
  if (mode !== 'no-add') {
    const added = { ...relocation, tool_use_id: 'create-' + turn };
    const ticket = beginEdit(binding, added, { operation: 'add', outcome: 'succeeded', filePath });
    assert.ok(ticket);
    if (mode !== 'missing-receipt') await recordEdit(binding, ticket, { filePath, success: true }, call);
  }
  await edit(turn, 1, 'amend-' + turn);
  const latest = await edit(turn, 0, 'last-' + turn);
  if (mode === 'drift') writeFileSync(filePath, 'unrecorded');
  if (mode !== 'recorded') {
    await assert.rejects(runEditCheck(projection, latest, spec), /unverified edit evidence/);
    continue;
  }
  const result = await runEditCheck(projection, latest, spec);
  assert.ok([...entries.values()].filter(e => e.namespace === 'feedback').length > 32);
  assert.equal(result.status, 'pass');
  assert.equal(result.write, 'read-back');
  const lines = (await prompt(turn + '-next')).hookSpecificOutput.additionalContext.split('\n');
  assert.equal(lines.length, 2);
  assert.match(lines[0], /move succeeded\. Check pass\.$/);
  assert.match(lines[1], /update succeeded\. Check pass\.$/);
}
assert.equal(writes, 9);
// A sealed pass and a warm key are insufficient for every failed live read.
expectedParents = 1;
for (const [kind, change] of [
  ['invalid-page', p => ({ ...p, cacheHit: true })],
  ['ambiguous', p => ({ ...p, entries: [p.entries[0], ...p.entries], total: p.total + 1 })],
  ['mismatch', p => ({ ...p, entries: [{ ...p.entries[0], content: 'other' }] })],
]) {
  const turn = 'bad-page-' + kind;
  await prompt(turn);
  const e = await edit(turn, 0);
  assert.equal((await runEditCheck(projection, e, spec)).status, 'pass');
  const reads = [];
  const delivered = await nextPrompt(binding, {
    ...common, turn_id: turn + '-next', hook_event_name: 'UserPromptSubmit', prompt: '',
  }, async (name, args) => {
    const response = await call(name, args);
    if (args.namespace !== 'edit-outcomes') return response;
    reads.push(name);
    return change(response);
  });
  assert.deepEqual(reads, ['memory_list']);
  assert.match(delivered.hookSpecificOutput.additionalContext, /Check unknown\.$/);
  assert.deepEqual(proof(), { files: 1, verified: 1, read: kind });
}
assert.equal(writes, 12);
console.log('Edit checks passed with explicit exits, one-use delivery, missing results and invalidation after a recorded pass.');
