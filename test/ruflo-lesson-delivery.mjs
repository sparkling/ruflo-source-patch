// Check the parent/child and compaction boundary without a client or a live grant.
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { authority, decode, mark, sha } from '../lib/ruflo-lesson-delivery/authority.mjs';
import { prepareChildHandoff } from '../lib/ruflo-lesson-delivery/delivery.mjs';
import { bindNextTurn, handoffSource, recipient } from '../lib/ruflo-lesson-delivery/recipient.mjs';
import { lessonProjection, macLessonProjection } from '../lib/ruflo-lesson-delivery/registration.mjs';
import { projectGit } from '../lib/ruflo-edit-consumer/snapshot.mjs';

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

// A native turn ID is allocated after the owner must pin the hook command.
// No turn can use the new ticket until the owner observes turn/started.
const base = realpathSync(process.argv[2]);
function directory(path) {
  mkdirSync(path, { mode: 0o700 });
  const s = statSync(path, { bigint: true });
  return { path, dev: String(s.dev), ino: String(s.ino) };
}
const store = directory(join(base, 'owner'));
const worktree = directory(join(base, 'work'));
const repository = directory(join(worktree.path, '.git'));
const file = (name, value) => {
  const path = join(store.path, name), bytes = JSON.stringify(value);
  writeFileSync(path, bytes, { flag: 'wx', mode: 0o600 });
  return { path, sha256: sha(bytes) };
};
function issue(name, transition) {
  const approval = file(name + '.json', {
    version: 3, scope: 'project', location: join(store.path, name + '.json'),
    role: 'parent', session: 'parent', worktree, repository, gitDir: repository.path,
    decision: { state: 'accepted' }, lesson: { state: 'accepted' },
    resumeQuery: 'Review calendar in sample.mjs', validFrom: 0, expiresAt: Number.MAX_SAFE_INTEGER,
  });
  const ticket = file(name + '.ticket', {
    version: 1, state: 'accepted', id: sha(name), store, gitDir: repository, approval,
    role: 'parent', session: 'parent', transition,
  });
  return { ticket: ticket.path, pin: ticket.sha256, role: 'parent' };
}
const first = issue('first', { kind: 'prompt' });
assert.equal(projectGit('darwin'), '/opt/homebrew/bin/git');
assert.equal(projectGit('linux'), '/usr/bin/git');
assert.throws(() => projectGit('other'), /unsupported/);
assert.equal(macLessonProjection, lessonProjection);
const runtime = { ...first, git: projectGit(), cli: join(base, 'cli'), compiler: join(base, 'compiler'),
  route: join(base, 'route'), screen: join(base, 'screen') };
const plan = { root: worktree.path, home: base, scratch: base, runtime };
assert.ok(lessonProjection(plan).argv.includes(runtime.git));
for (const git of ['git', '/unreviewed/git', projectGit(process.platform === 'linux' ? 'darwin' : 'linux')]) {
  assert.throws(() => lessonProjection({ ...plan, runtime: { ...runtime, git } }));
}
const { t } = authority(first), frame = sha('original frame');
mark(t, 'sent-' + t.id, frame);
const compacted = {
  kind: 'afterCompaction',
  item: { id: 'compact-item', type: 'contextCompaction', threadId: 'parent', turnId: 'compacting' },
  settled: { id: 'compacting', threadId: 'parent', status: 'completed' },
  previous: { ticket: first.ticket, pin: first.pin, frame },
  nextTurn: { source: 'turn/started' },
};
const fresh = issue('resume', compacted);
const resumed = (r, turn) => recipient(r, authority(r), 'parent', turn);
const start = (threadId, id, status = 'inProgress') => ({
  method: 'turn/started', params: { threadId, turn: { id, status, items: [] } },
});
const next = start('parent', 'actual');
assert.throws(() => bindNextTurn(fresh, next)); // Prior send alone is insufficient.
mark(t, 'observed-' + t.id, frame);
for (const event of [start('other', 'actual'), start('parent', 'compacting'),
  start('parent', 'actual', 'failed'), { ...next, method: 'turn/completed' },
  { hook_event_name: 'UserPromptSubmit', session_id: 'parent', turn_id: 'actual' }]) {
  assert.throws(() => bindNextTurn(fresh, event));
}
assert.throws(() => bindNextTurn(first, next));
assert.throws(() => bindNextTurn(issue('incomplete', {
  ...compacted, settled: { ...compacted.settled, status: 'interrupted' },
}), next));
assert.throws(() => bindNextTurn(issue('bad-receipt', {
  ...compacted, previous: { ...compacted.previous, frame: sha('other frame') },
}), next));
assert.throws(() => resumed(fresh, 'actual'));
bindNextTurn(fresh, next);
resumed(fresh, 'actual');
assert.throws(() => resumed(fresh, 'another'));
assert.throws(() => bindNextTurn(fresh, next));
assert.throws(() => bindNextTurn(fresh, start('parent', 'another')));
const fixed = issue('fixed', { ...compacted, nextTurn: 'exact' });
assert.throws(() => bindNextTurn(fixed, next));
assert.throws(() => resumed(fixed, 'actual'));
resumed(fixed, 'exact');

// A nested Codex thread shares the parent's session and refuses direct turns.
// Its parent can relay a decision from an observed lesson to that child alone.
const activity = { type: 'subAgentActivity', kind: 'started', id: 'call',
  threadId: 'parent', turnId: 'bootstrap', agentThreadId: 'child' };
const viaParent = {
  kind: 'handoff', started: activity,
  completed: { ...activity, id: 'done', kind: 'completed' },
  settled: { id: 'bootstrap', status: 'completed', threadId: 'parent' },
  child: { id: 'child', parentThreadId: 'parent', sessionId: 'parent', canAcceptDirectInput: false },
  previous: { ticket: fresh.ticket, pin: fresh.pin, frame, turn: 'actual' },
};
const linked = (transition, overrides = {}) => {
  const owner = authority(fresh);
  return handoffSource({ role: 'child' }, {
    t: { ...owner.t, role: 'child', session: 'child', id: sha('handoff'), transition },
    a: { ...owner.a, role: 'child', session: 'child', ...overrides },
  });
};
assert.throws(() => verify('child', viaParent)); // Never a direct child hook.
assert.throws(() => prepareChildHandoff(fresh, 'Review a parent-only request'));
const restored = authority(fresh).t;
mark(restored, 'sent-' + restored.id, frame);
assert.throws(() => linked(viaParent));
mark(restored, 'observed-' + restored.id, frame);
assert.deepEqual(linked(viaParent).binding.t, restored);
for (const resumeQuery of [undefined, null, '', 'Test calendar in sample.mjs']) {
  assert.throws(() => linked(viaParent, { resumeQuery }));
}
assert.throws(() => linked(viaParent, { head: 'other' }));
for (const bad of [
  { child: { ...viaParent.child, id: 'parent' } },
  { child: { ...viaParent.child, sessionId: 'foreign' } },
  { child: { ...viaParent.child, canAcceptDirectInput: true } },
  { started: { ...activity, kind: 'interacted' } },
  { completed: { ...viaParent.completed, agentThreadId: 'sibling' } },
  { completed: { ...viaParent.completed, turnId: 'another' } },
  { settled: { ...viaParent.settled, status: 'interrupted' } },
  { previous: { ...viaParent.previous, turn: 'wrong' } },
  { previous: { ...viaParent.previous, frame: sha('forged') } },
]) assert.throws(() => linked({ ...viaParent, ...bad }));

// A changed route needs explicit review and a matching pin in the delivery command.
const route = readFileSync(new URL('../lib/ruflo-project-guidance/bound-route.mjs', import.meta.url));
const delivery = readFileSync(new URL('../lib/ruflo-lesson-delivery/delivery.mjs', import.meta.url), 'utf8');
assert.equal(/const routeSha='([a-f0-9]{64})'/.exec(delivery)?.[1], sha(route));
console.log('Lesson recipient checks passed. A ticket alone cannot prove use.');
