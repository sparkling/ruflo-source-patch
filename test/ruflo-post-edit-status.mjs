// #5470. Exact postEditCommand block from @claude-flow/cli 3.88.0 dist/src/commands/hooks.js.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { runInNewContext } from 'node:vm';
import { descriptor } from '../lib/ruflo-post-edit-status/patcher.mjs';

const source = readFileSync(new URL('./fixtures/ruflo-post-edit-3.88.0.js', import.meta.url), 'utf8');
assert.equal(createHash('sha256').update(source).digest('hex'),
  '1579859890e001333704ceba708ea5762a20f01dd0d748436bc3fc9349366058');
const filePath = 'sample.txt';
const receipt = { recorded: true, filePath, success: false,
  feedback: { recorded: true, controller: 'intelligence+bridge-store', updates: 2 } };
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
