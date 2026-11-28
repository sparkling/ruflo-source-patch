import assert from 'node:assert/strict';
import { geminiTurnLines } from '../lib/brain-gemini-transcript/runtime.mjs';
import { SPECS, patchSource, reverseSource, isPatched } from '../lib/brain-gemini-transcript/patcher.mjs';
const user = { id: 'u', type: 'user', content: [{ text: 'check this project' }] };
const call = { id: 'tool-1', name: 'run_shell_command', args: { command: 'npm test' }, status: 'scheduled' };
const initial = { id: 'a', type: 'gemini', content: '', toolCalls: [call] };
const finished = { ...initial, toolCalls: [{ ...call, status: 'success', result: [
  { functionResponse: { id: call.id, response: { output: 'Exit Code: 0' } } },
] }] };
const parse = records => geminiTurnLines(records.map(r => JSON.stringify(r))).map(JSON.parse);
let result = parse([user, initial, finished, { id: 'r', type: 'user', content: finished.toolCalls[0].result },
  { id: 'final', type: 'gemini', content: 'Actual final response' }]);
assert.equal(result.length, 4);
assert.equal(result[1].message.content[0].name, 'Bash');
assert.equal(result[2].message.content[0].is_error, false);
assert.equal(result[3].message.content, 'Actual final response');
assert.equal(parse([user, initial]).length, 2, 'scheduled tool has no invented result');
result = parse([user, { ...finished, toolCalls: [{ ...finished.toolCalls[0], status: 'cancelled' }] }]);
assert.equal(result[2].message.content[0].is_error, true);
result = parse([user, { ...finished, toolCalls: [{ ...finished.toolCalls[0], result: [{ functionResponse: { response: { error: 'native failure' } } }] }] }]);
assert.equal(result[2].message.content[0].is_error, true);
result = parse([user, finished, { $rewindTo: 'a' }]);
assert.equal(result.length, 1, 'rewound tools cannot certify completion');
assert.equal(parse([user, finished, { $rewindTo: 'missing' }]).length, 0);
result = parse([user, finished, { $patch: { id: 'a', content: 'corrected', toolCalls: [
  { id: call.id, result: [{ functionResponse: { response: { error: 'reconciled failure' } } }] },
] } }]);
assert.equal(result[1].message.content, 'corrected');
assert.equal(result[3].message.content[0].is_error, true);
assert.deepEqual(geminiTurnLines([JSON.stringify(user), '{torn']), []);
assert.deepEqual(geminiTurnLines([JSON.stringify({ ...user, content: 'x'.repeat(2 * 1024 * 1024) })]), []);
for (const spec of SPECS) {
  const before = spec.edits.map(([, from]) => from).join('\n');
  const patched = patchSource(before);
  assert.deepEqual(patched.missing, [], spec.relative);
  assert.equal(isPatched(patched.next), true);
  assert.equal(patchSource(patched.next).next, patched.next);
  assert.equal(reverseSource(patched.next), before);
  assert.ok(patchSource(before + '\n' + spec.edits[0][1]).missing.length, 'ambiguous anchors refuse');
}
const selectFinal = SPECS.find(s => s.relative.endsWith('turn-outcome-capture.mjs')).edits[0][2];
const select = new Function('host', 'message', 'turn', 'MIN_OUTCOME_CHARS', selectFinal + '\nreturn turn.finalText;');
assert.equal(select('gemini', 'final response repeated suffix', { finalText: 'final response' }, 5), 'final response');
assert.equal(select('gemini', 'host fallback', { finalText: '' }, 5), 'host fallback');
assert.equal(select('claude', 'native closing response', { finalText: 'old' }, 5), 'native closing response');
console.log('brain-gemini-transcript: native event and exact-anchor checks passed');
