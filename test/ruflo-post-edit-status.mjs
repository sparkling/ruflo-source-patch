// #5470. Exact postEditCommand block from @claude-flow/cli 3.88.0 dist/src/commands/hooks.js.
import assert from 'node:assert/strict';
import { lstatSync, readFileSync, realpathSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { runInNewContext } from 'node:vm';
import { descriptor } from '../lib/ruflo-post-edit-status/patcher.mjs';
import { patchFeedback, reverseFeedback } from '../lib/ruflo-post-edit-status/feedback.mjs';
import { patchGroup, qualifyInputs, reverseGroup } from '../lib/ruflo-post-edit-status/group.mjs';

const source = readFileSync(new URL('./fixtures/ruflo-post-edit-3.88.0.js', import.meta.url), 'utf8');
assert.equal(createHash('sha256').update(source).digest('hex'),
  '1579859890e001333704ceba708ea5762a20f01dd0d748436bc3fc9349366058');
const filePath = 'sample.txt';
const receipt = { recorded: true, filePath, success: false,
  feedback: { recorded: true, stored: true, controller: 'intelligence+bridge-store', updates: 2 } };

// #5474. Keep the exact published return sites, controlling the two effects independently.
const bridge = `export async function bridgeRecordFeedback(options) {
    try {
        let controller = options.trajectory ? 'intelligence' : 'none';
        let updated = Number(options.trajectory);
        const storeResult = await bridgeStoreEntry({
            key: \`feedback-\${options.taskId}\`,
            value: JSON.stringify(options),
            namespace: 'feedback',
            tags: [options.success ? 'success' : 'failure', options.agent || 'unknown'],
            dbPath: options.dbPath,
        });
        if (storeResult?.success) {
            controller = controller === 'none' ? 'bridge-store' : \`\${controller}+bridge-store\`;
            updated++;
        }
        return { success: true, controller, updated };
    }
    catch {
        return null;
    }
}`;
const hooks = ['Edit', 'Task'].map(name => `export const hooksPost${name} = {
    handler: feedbackResult => {
        return {
            feedback: feedbackResult ? {
                recorded: feedbackResult.success,
                controller: feedbackResult.controller,
                updates: feedbackResult.updated,
            } : { recorded: false, controller: 'unavailable', updates: 0 },
        };
    },
};`).join('\n');
const base = { bridge, hooks };
const candidate = patchFeedback(base);
// Two successes at the same path are different observations. The next reader
// needs the actual stored key and complete entry ID, never a list prefix.
const editId = 'entry_1700000000000_1122334455667788';
const [editHook, taskHook] = runInNewContext(
  candidate.hooks.replaceAll('export ', '') + '\n[hooksPostEdit, hooksPostTask]');
async function checkReference(store, expected, success = true) {
  let input;
  const record = runInNewContext(candidate.bridge.slice(7) + '\nbridgeRecordFeedback', {
    crypto: { createHash }, bridgeStoreEntry: async item => { input = item; return store; },
  });
  const options = { taskId: 'edit-src/calendar.js-1700000000000', success, quality: success ? 0.85 : 0.3 };
  const result = await record(options);
  assert.equal(input.value, JSON.stringify(options));
  assert.equal(input.key, 'feedback-' + options.taskId);
  const edit = JSON.parse(JSON.stringify(editHook.handler(result))).feedback;
  assert.equal(Object.hasOwn(edit, 'reference'), expected);
  assert.equal(Object.hasOwn(taskHook.handler(result).feedback, 'reference'), false);
  if (expected) {
    assert.deepEqual(edit.reference, { namespace: 'feedback', key: input.key, id: store.id,
      contentSha256: createHash('sha256').update(input.value).digest('hex') });
    return edit.reference;
  }
}
// Same path, timestamp and content. A cached reference to the first write
// would give the next prompt credit for the wrong edit.
const firstEdit = await checkReference({ success: true, id: editId }, true);
const secondEdit = await checkReference({ success: true, id: 'entry_1700000000000_aabbccddeeff0011' }, true);
assert.equal(firstEdit.key, secondEdit.key);
assert.equal(firstEdit.contentSha256, secondEdit.contentSha256);
assert.notEqual(firstEdit.id, secondEdit.id);
const failedEdit = await checkReference({ success: true, id: editId }, true, false);
assert.notEqual(firstEdit.contentSha256, failedEdit.contentSha256);
for (const id of [null, undefined, false, 5, {}, '', ' ', editId.slice(0, 20), editId + '\n'])
  await checkReference({ success: true, id }, false);
for (const props of [{ success: false }, { success: 1 }, { error: '' }, { persistWarning: undefined }])
  await checkReference({ success: true, id: editId, ...props }, false);
assert.notEqual(candidate.bridge, bridge);
assert.notEqual(candidate.hooks, hooks);
assert.deepEqual(reverseFeedback(candidate), base);
assert.deepEqual(patchFeedback(candidate), candidate);
assert.deepEqual(patchFeedback(reverseFeedback(candidate)), candidate);
for (const drift of [
  { ...base, bridge: bridge + bridge }, { ...base, hooks: hooks + hooks },
  { ...base, hooks: hooks.replace('hooksPostTask', 'hooksBeforeTask') },
  { ...base, hooks: hooks.replace('updates: feedbackResult.updated', 'updates: 1') },
  { ...base, bridge: bridge.replace('controller, updated', 'updated') },
  { ...base, bridge: candidate.bridge }, { ...base, hooks: candidate.hooks },
  { ...candidate, bridge: candidate.bridge.replace('updated > 0', 'true') },
  { ...candidate, hooks: candidate.hooks.replace('stored: feedbackResult.stored', 'stored: true') },
]) {
  assert.throws(() => patchFeedback(drift), /unqualified/);
  assert.throws(() => reverseFeedback(drift), /unqualified/);
}

async function invoke(script, format, success, result) {
  let calls = 0, json, text, error;
  const command = runInNewContext(script + '\npostEditCommand', {
    output: {
      printInfo() {}, highlight: x => x, writeln() {},
      printJson: data => { json = data; }, printSuccess: s => { text = s; }, printError: s => { error = s; },
    },
    MCPClientError: Error,
    callMCPTool: async (name, params) => {
      calls++;
      assert.equal(name, 'hooks_post-edit');
      assert.equal(params.filePath, filePath);
      assert.equal(params.success, success);
      if (result instanceof Error) throw result;
      return result;
    },
  });
  const response = await command.action({ flags: { success, file: filePath, format } });
  assert.equal(calls, 1);
  return { response, json, text, error };
}
const baseline = await invoke(source, 'json', false, receipt);
assert.equal(baseline.response.exitCode, 1);
assert.equal(baseline.json.feedback.recorded, true);
const { next: script, applied, missing } = descriptor.patchSource(source);
for (const trajectory of [false, true]) {
  for (const store of [null, undefined, new Error('refused'), { success: false }, { success: 1 },
    { success: true, persistWarning: 'unconfirmed' }, { success: true, error: 'refused' }, { success: true }]) {
    const stored = store?.success === true && !store.persistWarning && !store.error;
    let calls = 0;
    const record = runInNewContext(candidate.bridge.slice(7) + '\nbridgeRecordFeedback', {
      bridgeStoreEntry: async input => {
        calls++;
        assert.equal(input.key, 'feedback-probe');
        if (store instanceof Error) throw store;
        return store;
      },
    });
    const answer = await record({ trajectory, taskId: 'probe' });
    assert.equal(calls, 1);
    const pair = runInNewContext(candidate.hooks.replaceAll('export ', '') + '\n[hooksPostEdit, hooksPostTask]');
    for (const hook of pair) {
      const project = value => JSON.parse(JSON.stringify(hook.handler(value))).feedback;
      assert(!Object.hasOwn(project({ success: true, updated: 1, controller: 'bridge-store' }), 'stored'));
      const feedback = project(answer);
      if (store instanceof Error) {
        assert.deepEqual(feedback, { recorded: false, controller: 'unavailable', updates: 0 });
      } else {
        assert.equal(feedback.recorded, trajectory || stored);
        assert.equal(feedback.stored, stored);
        assert.equal(feedback.updates, Number(trajectory) + Number(stored));
        assert.equal(feedback.controller.split('+').at(-1), stored ? 'bridge-store' : trajectory ? 'intelligence' : 'none');
      }
      const result = await invoke(script, 'json', false, { ...receipt, feedback });
      assert.equal(result.response.exitCode, stored ? 0 : 1);
    }
  }
}
assert.deepEqual(missing, []);
assert.deepEqual(applied, [descriptor.name]);
assert(descriptor.isPatched(script));
assert.equal(descriptor.reverse(script), source);
assert.equal(descriptor.patchSource(script).next, script);
assert.equal(descriptor.patchSource(descriptor.reverse(script)).next, script);
const sibling = 'const unrelated = true;\n';
assert.equal(descriptor.patchSource(sibling + source).next, sibling + script);
for (const drift of [source + source, '', source.replace('mcpFailed', 'changed'),
  script.replace('feedback.updates > 0', 'true'), script + script]) {
  assert(!descriptor.isPatched(drift));
  assert.equal(descriptor.patchSource(drift).next, drift);
  assert.deepEqual(descriptor.patchSource(drift).missing, [descriptor.name]);
  assert.equal(descriptor.reverse(drift), drift);
}
for (const format of ['json', 'text']) {
  // #5474: a trajectory update can mask a refused bridge write.
  const partial = { ...receipt, success: true,
    feedback: { recorded: true, controller: 'intelligence', updates: 1 } };
  assert.equal((await invoke(source, format, true, partial)).response.success, true);
  const unconfirmed = await invoke(script, format, true, partial);
  assert.equal(unconfirmed.response.exitCode, 1);
  assert.equal(unconfirmed.response.success, false);
  for (const success of [false, true]) {
    const good = { ...receipt, success };
    const result = await invoke(script, format, success, good);
    assert.equal(result.response.success, true, 'confirmed recording of edit outcome ' + success);
    assert.equal(result.error, undefined);
    if (format === 'json') {
      assert.equal(result.response.exitCode, 0);
      assert.equal(result.json, good);
      assert.equal(result.json.success, success);
    } else assert.match(result.text, /Outcome recorded/);
    for (const bad of [
      null, undefined, {}, new Error('recorder unavailable'),
      { success: false, error: 'invalid path' }, { ...good, error: 'write failed' },
      { ...good, filePath: 'other' }, { ...good, success: !success }, { ...good, recorded: false },
      { ...good, feedback: null }, ...[
        ...[false, undefined, 1, 'true', null].map(stored => ({ stored })),
        { recorded: false }, { controller: 'intelligence' }, { controller: 'not-bridge-store' },
        { controller: 'none', updates: 0 },
        { controller: undefined }, { controller: 'unavailable' }, { updates: 0 }, { updates: '1' },
      ].map(fields => ({ ...good, feedback: { ...good.feedback, ...fields } })),
    ]) {
      const failed = await invoke(script, format, success, bad);
      assert.equal(failed.response.exitCode, 1);
      assert.equal(failed.response.success, false);
      assert.equal(failed.text, undefined);
      if (format === 'json' && !(bad instanceof Error)) {
        assert.equal(failed.json.error, bad?.error ?? 'Edit feedback recording unconfirmed');
      } else assert.match(failed.error, /Post-edit hook failed/);
    }
  }
}

// A fragment that passes the local checks cannot qualify a physical CLI group.
const fragments = { command: source, bridge, hooks };
const mustReject = item => {
  for (const transform of [patchGroup, reverseGroup])
    assert.throws(() => transform(item), /unqualified Ruflo post-edit group/);
  assert.throws(() => qualifyInputs(item, item), /unqualified Ruflo post-edit group/);
};
for (const item of [null, {}, base, fragments, { ...candidate, command: script },
  { ...fragments, hooks: null }, { ...fragments, bridge: Buffer.from(bridge) },
  { ...fragments, get command() { throw new Error('must not invoke an accessor'); } }])
  mustReject(item);

// An explicit physical CLI supplies the six complete sources. Never discover
// packages automatically or execute code from the installation under test.
if (process.argv[2] === '--cli-root') {
  assert.equal(process.argv.length, 4);
  const root = process.argv[3];
  assert.equal(realpathSync(root), root);
  const read = rel => {
    const file = root + '/' + rel;
    assert.equal(realpathSync(file), file);
    const stat = lstatSync(file);
    assert.ok(stat.isFile() && stat.nlink === 1);
    const bytes = readFileSync(file);
    assert.deepEqual(Buffer.from(bytes.toString()), bytes);
    return bytes.toString();
  };
  const pkg = JSON.parse(read('package.json'));
  assert.equal(pkg.name, '@claude-flow/cli');
  assert.equal(pkg.version, '3.88.0');
  const inputs = ['.rsp-backup', ''].map(suffix => Object.freeze({
    bridge: read('dist/src/memory/memory-bridge.js' + suffix),
    hooks: read('dist/src/mcp-tools/hooks-tools.js' + suffix),
    command: read('dist/src/commands/hooks.js' + suffix),
  }));
  const receipt = qualifyInputs(...inputs);
  const variants = [];
  for (const original of inputs) {
    const fixed = Object.freeze(patchGroup(original));
    assert.deepEqual(fixed, { ...patchFeedback(original), command: descriptor.patchSource(original.command).next });
    assert.deepEqual(patchGroup(fixed), fixed);
    assert.deepEqual(reverseGroup(fixed), original);
    assert.deepEqual(reverseGroup(original), original);
    assert.deepEqual(patchGroup(reverseGroup(fixed)), fixed);
    variants.push(original, fixed);
  }
  for (const backup of variants) for (const current of variants) {
    if (backup === inputs[0] && current === inputs[1]) continue;
    assert.throws(() => qualifyInputs(backup, current), /unqualified Ruflo post-edit group/);
  }
  let mixed = 0;
  for (const a of variants) for (const b of variants) for (const c of variants) {
    if (a === b && b === c) continue;
    mustReject(Object.freeze({ bridge: a.bridge, hooks: b.hooks, command: c.command }));
    mixed++;
  }
  assert.equal(mixed, 60);
  for (const item of variants) {
    for (const k of Object.keys(item)) mustReject({ ...item, [k]: item[k] + ' ' });
    mustReject({ ...item, extra: item.command });
    mustReject({ ...item, get hooks() { throw new Error('must not invoke an accessor'); } });
  }
  console.log(JSON.stringify({ root, version: pkg.version, inputs: receipt }));
  console.log('Verified CLI 3.88.0 slots, rejected 15 incorrect pairs, 60 mixed revisions and 12 one-byte changes.');
} else console.log('Complete CLI files require --cli-root with both the original and composed 3.88.0 sources.');
