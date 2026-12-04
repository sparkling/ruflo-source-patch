// Complete evidence-reader checks on disposable JSONL only; no native runtime.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { createDecisionMcpTranscriptReader } from '../lib/brain-decision-mcp/runtime.mjs';

export async function checkDecisionTranscript(api, ctx, consultation) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'rsp-decision-transcript-')));
  const file = path.join(dir, 'native.jsonl'), namespaces = ['project', 'default', 'lessons', 'continuity-events'];
  const encode = rows => rows.map(row => typeof row === 'string' ? row : JSON.stringify(row)).join('\n') + '\n';
  const filler = { type: 'assistant', message: { content: 'x'.repeat(3 * 1024 * 1024) } };
  const reader = (overrides = {}, now = () => 0) => createDecisionMcpTranscriptReader({ fs: { ...fs, ...overrides }, path, now });
  const read = (rows, overrides, now) => { fs.writeFileSync(file, encode(rows)); return reader(overrides, now)(file, 100); };
  const large = () => { const rows = consultation(); rows.splice(2, 0, filler); return rows; };
  try {
    const rows = large(), actual = read(rows);
    assert(fs.statSync(file).size > 2 * 1024 * 1024);
    assert.deepEqual(actual, rows.filter(row => row !== filler), 'only non-tool prose is discarded after parsing');
    assert.deepEqual((await api.recallProvider(actual, ctx).enumerateKeys({ storePath: ctx.storePath, namespaces })).value.project,
      ['decision-alpha'], 'complete valid consultation with identity beyond the former tail');
    assert.deepEqual(reader()(file, 100), actual, 'repeat is read-only and stable');
    const original = fs.readFileSync(file);
    assert.deepEqual(reader({ readSync: (fd, buffer, offset, length, position) =>
      fs.readSync(fd, buffer, offset, Math.min(length, 7919), position) })(file, 100), actual, 'short reads accumulate');
    assert.deepEqual(fs.readFileSync(file), original);
    const largeResult = consultation();
    const listBody = JSON.parse(largeResult[3].message.content[0].content[0].text);
    listBody.entries[0].content = 'v'.repeat(3 * 1024 * 1024);
    largeResult[3].message.content[0].content[0].text = JSON.stringify(listBody);
    assert.deepEqual((await api.recallProvider(read(largeResult), ctx).enumerateKeys({ storePath: ctx.storePath, namespaces })).value.project,
      ['decision-alpha'], 'a single complete tool result larger than the former tail remains exact');

    const pending = consultation().slice(0, -1);
    for (const row of pending) for (const block of row.message.content) {
      if (block.id) block.id += '-earlier'; if (block.tool_use_id) block.tool_use_id += '-earlier';
    }
    assert.throws(() => api.recallProvider(read([...pending, filler, ...consultation()]), ctx), /pending memory call/,
      'earlier unpaired memory call cannot disappear before a new identity');
    const ordered = consultation(); [ordered[1], ordered[2]] = [ordered[2], ordered[1]];
    assert.throws(() => api.recallProvider(read(ordered), ctx), /operation before completed owner identity/);
    const repeated = consultation(), extra = structuredClone(repeated.slice(2, 4));
    extra[0].message.content[0].id += '-repeat'; extra[1].message.content[0].tool_use_id += '-repeat'; repeated.push(...extra);
    await assert.rejects(api.recallProvider(read(repeated), ctx).enumerateKeys({ storePath: ctx.storePath, namespaces }),
      /incomplete enumeration/, 'completed inventory followed by offset zero is still refused');
    const foreign = consultation(); foreign[2].sessionId = 'foreign';
    assert.throws(() => api.recallProvider(read(foreign), ctx), /session, cwd or freshness/);
    const failed = consultation(); failed[3].message.content[0].is_error = true;
    assert.throws(() => api.recallProvider(read(failed), ctx), /failed or ambiguous completion/);

    for (const bad of [['{malformed', ...large()], [...large(), '{partial'],
      [JSON.stringify(filler), '{malformed interior', ...consultation()]])
      assert.throws(() => read(bad), /transcript unavailable: JSON/, 'malformed history is never dropped');
    const head = '{"type":"assistant","message":{"content":[{"type":"tool_use","name":"fixture","id":"utf8","input":{"value":"';
    const suffix = '"}}]}}';
    const prefix = head + 'x'.repeat(65535 - Buffer.byteLength(head));
    const unicode = prefix + '😀' + suffix;
    fs.writeFileSync(file, unicode);
    assert.deepEqual(reader()(file, 100), [JSON.parse(unicode)], 'UTF-8 split at chunk boundary and complete EOF without LF');
    for (const invalid of [Buffer.concat([Buffer.from(prefix), Buffer.from([0xf0, 0x9f]), Buffer.from(suffix)]),
      Buffer.concat([Buffer.from(encode(large())), Buffer.from([0xff])])]) {
      fs.writeFileSync(file, invalid); assert.throws(() => reader()(file, 100), /transcript unavailable: UTF-8/);
    }
    fs.writeFileSync(file, prefix + '😀');
    assert.throws(() => reader()(file, 100), /transcript unavailable: JSON/, 'split partial final record');

    fs.writeFileSync(file, encode(consultation()));
    const link = path.join(dir, 'linked.jsonl'); fs.symlinkSync(file, link);
    assert.throws(() => reader()(link, 100), /transcript unavailable: path/);
    const alias = path.join(dir, 'alias'); fs.symlinkSync(dir, alias);
    assert.throws(() => reader()(path.join(alias, 'native.jsonl'), 100), /transcript unavailable: path/);
    assert.throws(() => reader()('relative.jsonl', 100), /transcript unavailable: path/);
    assert.throws(() => reader()(dir, 100), /transcript unavailable: path/);
    const changedStat = (stat, field) => Object.assign(Object.create(Object.getPrototypeOf(stat)), stat, { [field]: stat[field] + 1n });
    assert.throws(() => reader({ lstatSync: (...args) => changedStat(fs.lstatSync(...args), 'uid') })(file, 100),
      /transcript unavailable: owner/);
    assert.throws(() => reader({ fstatSync: (...args) => changedStat(fs.fstatSync(...args), 'ino') })(file, 100),
      /transcript unavailable: opened identity/);
    const folder = path.join(dir, 'directory.jsonl'); fs.mkdirSync(folder);
    assert.throws(() => reader()(folder, 100), /transcript unavailable: owner/);

    for (const [name, change] of [
      ['append', () => fs.appendFileSync(file, '\n')],
      ['truncate', () => fs.truncateSync(file, 0)],
      ['same-size overwrite', () => { const data = fs.readFileSync(file); data[0] = 32; fs.writeFileSync(file, data); fs.utimesSync(file, 1, 1); }],
      ['replacement', () => { fs.renameSync(file, file + '.old'); fs.writeFileSync(file, encode(consultation())); }],
      ['retarget', () => { fs.renameSync(file, file + '.old'); fs.symlinkSync(file + '.old', file); }],
    ]) {
      fs.rmSync(file, { force: true }); fs.rmSync(file + '.old', { force: true });
      fs.writeFileSync(file, encode(consultation())); let changed = false, closed = 0;
      const raced = reader({ readSync: (...args) => { const count = fs.readSync(...args); if (!changed) { changed = true; change(); } return count; },
        closeSync: fd => { closed++; return fs.closeSync(fd); } });
      assert.throws(() => raced(file, 100), /transcript unavailable: changed snapshot/, name);
      assert.equal(closed, 1, 'owned descriptor closed after ' + name);
    }
    fs.rmSync(file, { force: true }); fs.writeFileSync(file, encode(large()));
    let reads = 0, closed = 0;
    assert.throws(() => reader({ readSync: (...args) => ++reads === 1 ? fs.readSync(...args) : 0,
      closeSync: fd => { closed++; return fs.closeSync(fd); } })(file, 100), /transcript unavailable: incomplete read/);
    assert.equal(closed, 1);
    let opened = 0;
    const expired = reader({ openSync: (...args) => { opened++; return fs.openSync(...args); } }, () => 100);
    for (const deadline of [undefined, NaN, Infinity, 0, 100]) assert.throws(() => expired(file, deadline), /deadline/);
    assert.equal(opened, 0, 'invalid/expired inherited deadline opens nothing');
    let clock = 0;
    assert.throws(() => reader({ readSync: (...args) => { const count = fs.readSync(...args); clock = 100; return count; } },
      () => clock)(file, 100), /deadline/, 'deadline consumed while reading');
    fs.writeFileSync(file, encode(consultation())); let ticks = 0;
    assert.throws(() => reader({}, () => ++ticks >= 5 ? 100 : 0)(file, 100), /deadline/, 'deadline rechecked after parsing');
    clock = 0;
    assert.throws(() => reader({ closeSync: fd => { fs.closeSync(fd); clock = 100; } }, () => clock)(file, 100),
      /deadline/, 'no success after late final closure');
    console.log('PASS: complete >2MiB consultation, unchanged guards, UTF-8/EOF, ownership, snapshot races and deadlines');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}
