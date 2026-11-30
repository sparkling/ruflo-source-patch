import assert from 'node:assert/strict';
import vm from 'node:vm';
import { antigravityTurnLines } from '../lib/brain-antigravity-hook-contract/lifecycle.mjs';
import { LEGACY_224_TURN_LINES } from '../lib/brain-antigravity-hook-contract/legacy.mjs';

const previous = vm.runInNewContext(`(${LEGACY_224_TURN_LINES})`, { Buffer });
const user = step_index => ({ step_index, source: 'USER_EXPLICIT', type: 'USER_INPUT', status: 'DONE', content: 'PRIVATE_USER' });
const publicRow = step_index => ({ step_index, source: 'MODEL', type: 'PLANNER_RESPONSE', status: 'DONE',
  content: 'Public closing result.', thinking: 'PRIVATE_THINKING', unknown: { content: 'PRIVATE_NESTED' } });
const tool = step_index => ({ step_index, source: 'SYSTEM_SDK', type: 'TOOL_RESULT', status: 'DONE', content: 'PRIVATE_TOOL' });
const encode = rows => rows.map(row => typeof row === 'string' ? row : JSON.stringify(row));
const history = [user(0), publicRow(31), publicRow(31), tool(47), tool(32), tool(379)];
const current = [user(381), ...Array.from({ length: 21 }, (_, i) => tool(i + 382)), publicRow(403)];
const lines = encode([...history, ...current]);
assert.throws(() => previous(lines), /step order/);
assert.deepEqual(antigravityTurnLines(lines), antigravityTurnLines(encode(current)));
assert.equal(JSON.parse(antigravityTurnLines(lines)[0]).message.content, 'Public closing result.');
assert(!antigravityTurnLines(lines).join('').includes('PRIVATE_'));
assert.deepEqual(antigravityTurnLines(encode(current)), Array.from(previous(encode(current))));
// Only the latest genuine user boundary scopes ordering. Prior malformed records
// and an overlapping/replayed boundary still refuse; none is silently trimmed.
for (const invalid of [
  [...history, ...current, publicRow(403)],
  [...history, user(381), tool(383), tool(382), publicRow(403)],
  [...history, user(378), publicRow(403)],
  [...history, ...current, user(381), publicRow(404)],
  [...history, ...current.slice(1)],
  [...history, ...current, tool(404)],
  [...history, ...current.slice(0, -1), { ...publicRow(403), source: 'SYSTEM_SDK' }],
  [...history, ...current.slice(0, -1), { ...publicRow(403), status: 'RUNNING' }],
  [...history, ...current.slice(0, -1), { ...publicRow(403), content: { text: 'PRIVATE_NESTED' } }],
  [user(0), '{truncated', ...current],
  [tool(-1), ...current], [tool(1.5), ...current], [tool('31'), ...current],
  [{ ...tool(31), step_index: undefined }, ...current],
  [{ ...tool(31), content: 'x'.repeat(2 * 1024 * 1024) }, ...current],
]) assert.throws(() => antigravityTurnLines(encode(invalid)), /Antigravity/);
// A later fully delimited turn can follow an earlier unordered one; no old text leaks.
assert.deepEqual(antigravityTurnLines(encode([...history, ...current, user(405), publicRow(406)])),
  antigravityTurnLines(encode([user(405), publicRow(406)])));
assert.throws(() => antigravityTurnLines(encode(current.slice(1))), /closing response/);
console.log('brain-antigravity-stop-order: historical disorder isolated; current boundary/order/privacy refusals preserved');
