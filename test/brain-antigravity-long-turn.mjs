import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { antigravityTurnLines, antigravityTranscriptLines,
  antigravityTranscriptIdentity, verifyAntigravityTranscript } from '../lib/brain-antigravity-hook-contract/lifecycle.mjs';
import { patchSource, reverseSource, historicalPatchSource } from '../lib/brain-antigravity-hook-contract/patcher.mjs';
import { LEGACY_ORDERED_TURN_LINES, LEGACY_224_TURN_LINES, LEGACY_224_CAPTURE_SPECS } from '../lib/brain-antigravity-hook-contract/legacy.mjs';

const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'rsp-agy-long-')));
const id = '11111111-1111-4111-8111-111111111111';
const artifact = path.join(home, '.gemini/antigravity-cli/brain', id);
const file = path.join(artifact, '.system_generated/logs/transcript_full.jsonl');
fs.mkdirSync(path.dirname(file), { recursive: true });
const payload = { conversationId: id, artifactDirectoryPath: artifact, transcriptPath: file };
const user = step_index => ({ step_index, source: 'USER_EXPLICIT', type: 'USER_INPUT', status: 'DONE', content: 'PRIVATE_USER' });
const tool = step_index => ({ step_index, source: 'SYSTEM_SDK', type: 'TOOL_RESULT', status: 'DONE', content: 'PRIVATE_TOOL_'.repeat(850) });
const final = step_index => ({ step_index, source: 'MODEL', type: 'PLANNER_RESPONSE', status: 'DONE', content: 'Public outcome 🦊.', thinking: 'PRIVATE_THINKING' });
const current = [user(337), ...Array.from({ length: 318 }, (_, i) => tool(338 + i)), final(656)];
const encode = rows => rows.map(row => typeof row === 'string' ? row : JSON.stringify(row)).join('\n');
const expected = JSON.stringify({ type: 'assistant', message: { role: 'assistant', content: final(0).content } });
const identity = () => antigravityTranscriptIdentity(payload, home);
const write = rows => fs.writeFileSync(file, encode(rows));
const read = () => antigravityTurnLines(antigravityTranscriptLines(identity(), Date.now() + 30000));
const previous = vm.runInNewContext(`(${LEGACY_ORDERED_TURN_LINES})`, { Buffer });

try {
  write(current);
  const bytes = fs.readFileSync(file);
  assert(bytes.length > 3 * 1024 * 1024);
  const oldTail = bytes.subarray(bytes.length - 2 * 1024 * 1024).toString().split('\n').slice(1);
  assert.throws(() => previous(oldTail), /closing response/);
  assert.deepEqual(read(), [expected]);
  assert(!read().join('').includes('PRIVATE_'));
  const legacySmall = [user(0), final(1)];
  assert.deepEqual(antigravityTurnLines(encode(legacySmall).split('\n')), Array.from(previous(encode(legacySmall).split('\n'))));

  // Observe real bounded reads without changing the retained native runtime.
  let maxRead = 0, closes = 0, clock = 0;
  const scopedFs = Object.create(fs);
  scopedFs.readSync = (fd, buffer, offset, length, position) => {
    maxRead = Math.max(maxRead, length); return fs.readSync(fd, buffer, offset, length, position);
  };
  scopedFs.closeSync = fd => { closes++; fs.closeSync(fd); };
  const ctx = vm.createContext({ antigravityFs: scopedFs, verifyAntigravityTranscript, Buffer, TextDecoder, Date: { now: () => clock } });
  const stream = vm.runInContext(`(${antigravityTranscriptLines.toString()})`, ctx);
  assert.deepEqual(antigravityTurnLines(stream(identity(), 30000)), [expected]);
  assert.equal(maxRead, 64 * 1024); assert.equal(closes, 1);

  // UTF-8 characters spanning chunk boundaries survive, while non-public fields do not.
  write([user(0), { ...tool(1), content: 'a'.repeat(65500) + '🦊'.repeat(100) }, final(2)]);
  assert.deepEqual(read(), [expected]);
  for (const rows of [current.slice(1), [...current, tool(657)], [...current, final(656)],
    [user(337), tool(339), tool(338), final(656)], [user(337), '{torn', final(656)],
    [...current.slice(0, -1), { ...final(656), status: 'RUNNING' }],
    [...current.slice(0, -1), { ...final(656), content: { text: 'PRIVATE_NESTED' } }]]) {
    write(rows); assert.throws(read, /Antigravity/);
  }
  write([user(0), '{torn', final(2)]);
  const beforeClose = closes;
  assert.throws(() => antigravityTurnLines(stream(identity(), 30000)), /malformed/);
  assert.equal(closes, beforeClose + 1, 'parser refusal closes the opened descriptor');

  write(legacySmall);
  let iterator = stream(identity(), 30000); iterator.next(); clock = 30000;
  assert.throws(() => iterator.next(), /deadline/);
  clock = 0; iterator = stream(identity(), 30000); iterator.next(); iterator.next(); clock = 30000;
  assert.throws(() => iterator.next(), /deadline/, 'final unterminated record parsing is budgeted');
  clock = 0; iterator = stream(identity(), 30000); iterator.next(); fs.appendFileSync(file, '\n');
  assert.throws(() => Array.from(iterator), /changed/);
  write(legacySmall);
  const readSync = scopedFs.readSync;
  scopedFs.readSync = (...args) => readSync(...args) - 1;
  assert.throws(() => antigravityTurnLines(stream(identity(), 30000)), /incomplete/);
  scopedFs.readSync = readSync;

  // Complete file streaming accepts large records and histories without a size quota.
  write([user(0), { ...tool(1), content: 'x'.repeat(4 * 1024 * 1024) }, final(2)]);
  assert.deepEqual(read(), [expected]);
  fs.writeFileSync(file, JSON.stringify(user(0)) + '\n');
  for (let i = 1; i < 7000; i++) fs.appendFileSync(file, JSON.stringify(tool(i)) + '\n');
  fs.appendFileSync(file, JSON.stringify(final(7000)));
  assert(fs.statSync(file).size > 64 * 1024 * 1024);
  assert.deepEqual(read(), [expected]);
  // Exact old-tail alignment does not discard a complete boundary record.
  const ending = JSON.stringify(final(2)) + '\n';
  const boundary = { ...user(1), content: '' };
  boundary.content = 'x'.repeat(2 * 1024 * 1024 - Buffer.byteLength(JSON.stringify(boundary) + '\n' + ending));
  fs.writeFileSync(file, JSON.stringify(tool(0)) + '\n' + JSON.stringify(boundary) + '\n' + ending);
  assert.deepEqual(read(), [expected]);
  // Complete final records need no LF; CRLF and malformed UTF-8 are explicit.
  fs.writeFileSync(file, encode(legacySmall).replaceAll('\n', '\r\n'));
  assert.deepEqual(read(), [expected]);
  fs.writeFileSync(file, Buffer.concat([Buffer.from(encode(legacySmall)), Buffer.from([0xff])]));
  assert.throws(read, /UTF-8/);
  write(legacySmall);
  assert.throws(() => antigravityTurnLines(stream(identity())), /deadline/);
  assert.throws(() => antigravityTurnLines(stream(identity(), Infinity)), /deadline/);
  for (const mutate of [() => fs.truncateSync(file, 1),
    () => { fs.renameSync(file, file + '.old'); write(legacySmall); },
    () => { const body = fs.readFileSync(file); body[10] = 120; fs.writeFileSync(file, body); }]) {
    write(legacySmall); clock = 0; const pending = stream(identity(), 30000); pending.next(); mutate();
    assert.throws(() => Array.from(pending), /changed/);
  }

  // Prior exact reader and capture overlays can upgrade and reverse without
  // retiring native clients' readers or accepting unknown historical edits.
  const nativeReader = fs.readFileSync(new URL('./fixtures/brain-antigravity-transcript.mjs', import.meta.url), 'utf8');
  const reader = patchSource(nativeReader).next;
  for (const oldFunction of [LEGACY_224_TURN_LINES, LEGACY_ORDERED_TURN_LINES]) {
    const old = reader.replace(`export ${antigravityTranscriptLines.toString()}\n\n`, '')
      .replace(antigravityTurnLines.toString(), () => oldFunction);
    assert.equal(reverseSource(old), nativeReader);
    assert.equal(patchSource(old).next, reader);
    assert.equal(historicalPatchSource(nativeReader, old).next, old);
    assert(patchSource(old.replace('lastStep = -1', 'lastStep = 0')).missing.length);
  }
  const nativeCapture = JSON.parse(fs.readFileSync(new URL('./fixtures/brain-native-5.4.1.json', import.meta.url))).sources['scripts/turn-outcome-capture.mjs'].source;
  const capture = patchSource(nativeCapture).next;
  const oldCapture = LEGACY_224_CAPTURE_SPECS.find(s => s.relative === 'scripts/turn-outcome-capture.mjs').edits.reduce((out, [, from, next]) => out.replace(from, () => next), nativeCapture);
  assert.equal(reverseSource(oldCapture), nativeCapture);
  assert.equal(patchSource(oldCapture).next, capture);
  assert.equal(historicalPatchSource(nativeCapture, oldCapture).next, oldCapture);
  assert(patchSource(oldCapture.replace('Antigravity transcript read was incomplete', 'ignore short read')).missing.length);
  console.log('brain-antigravity-long-turn: full streaming, exact boundary/public projection, ownership/short-read/deadline refusals and prior overlay upgrade pass');
} finally { fs.rmSync(home, { recursive: true, force: true }); }
