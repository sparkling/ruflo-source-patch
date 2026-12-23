// Check the parent/child and compaction boundary without a client or a live grant.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { decode, sha } from '../lib/ruflo-lesson-delivery/authority.mjs';
import { recipient } from '../lib/ruflo-lesson-delivery/recipient.mjs';

const a = { version: 3 };
const child = { kind: 'child', child: { id: 'child', parentThreadId: 'parent' },
  spawn: { id: 'call', tool: 'spawnAgent', status: 'completed',
    senderThreadId: 'parent', receiverThreadIds: ['child'] } };
const verify = (role, transition, expected = transition, session = role, approval = a) =>
  recipient({}, { a: approval, t: { role, session: role, transition } },
    session, 'turn', { role, transition: expected });
verify('parent', { kind: 'prompt' });
verify('child', child);
assert.throws(() => verify('child', child, child, 'neighbour'));
assert.throws(() => verify('child', child, { kind: 'prompt' }));
assert.throws(() => verify('child', { kind: 'prompt' }));
assert.throws(() => verify('child', child, 'prompt', 'child', { version: 2 }));
assert.throws(() => verify('parent', { kind: 'afterCompaction', nextTurn: 'turn' }));
for (const delta of [{ status: 'running' }, { senderThreadId: 'other' },
  { receiverThreadIds: ['other'] }, { receiverThreadIds: ['child', 'child'] }]) {
  assert.throws(() => verify('child', { ...child, spawn: { ...child.spawn, ...delta } }));
}
assert.throws(() => decode(Buffer.from('{"session":"a","\\u0073ession":"b"}')));
// A changed route needs explicit review and a matching pin in the delivery command.
const route = readFileSync(new URL('../lib/ruflo-project-guidance/bound-route.mjs', import.meta.url));
const delivery = readFileSync(new URL('../lib/ruflo-lesson-delivery/delivery.mjs', import.meta.url), 'utf8');
assert.equal(/const routeSha='([a-f0-9]{64})'/.exec(delivery)?.[1], sha(route));
console.log('Lesson recipient checks passed. A ticket alone cannot prove use.');
