import assert from 'node:assert/strict';
import { FROM, TO, patchSource, reverse } from '../lib/ruflo-gemini-outcomes/patcher.mjs';
const source = `function parseEventJson(stdinData) {\n  const trimmed = stdinData.trim();\n${FROM}\n}`;
const patched = patchSource(source);
assert.deepEqual(patched.missing, []);
assert.equal(reverse(patched.next), source);
assert.equal(patchSource(patched.next).next, patched.next);
assert.ok(patchSource(source + '\n' + FROM).missing.length);
const parse = new Function('stdinData', patched.next + '\nreturn parseEventJson(stdinData);');
const run = event => parse(JSON.stringify(event));
const native = { hook_event_name: 'AfterTool', tool_name: 'run_shell_command', tool_input: { command: 'false' },
  tool_response: { returnDisplay: 'Command exited with code: 1', llmContent: 'Output: (empty)\nExit Code: 1' } };
assert.equal(run(native).hook_event_name, 'PostToolUseFailure');
assert.equal(run(native).tool_response.exit_code, 1);
assert.equal(run(native).error, 'Exit code 1');
assert.equal(run({ ...native, tool_response: { error: 'cancelled', interrupted: true } }).hook_event_name, 'PostToolUseFailure');
assert.equal(run({ ...native, tool_name: 'write_file', tool_response: { error: 'permission denied' } }).hook_event_name, 'PostToolUseFailure');
assert.equal(run({ ...native, tool_response: { llmContent: 'Output: fixture', returnDisplay: 'fixture' } }).hook_event_name, 'PostToolUse');
for (const hook_event_name of ['PostToolUse', 'PostToolUseFailure', 'BeforeTool']) {
  const event = { ...native, hook_event_name }; assert.deepEqual(run(event), event);
}
assert.equal(run(null), null);
assert.equal(TO.includes('invokeCli'), false, 'native dispatch remains outside normalization');
console.log('ruflo-gemini-outcomes: native success/failure semantics passed');
