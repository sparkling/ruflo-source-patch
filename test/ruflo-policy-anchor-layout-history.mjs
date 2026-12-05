import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import vm from 'node:vm';
import { pathToFileURL } from 'node:url';
import { createAnchorLayoutIO } from '../lib/ruflo-policy-anchor-copy/layout-io.mjs';
import { createAnchorLayoutCodec } from '../lib/ruflo-policy-anchor-copy/layout-codec.mjs';
import { createAnchorLayoutHistory } from '../lib/ruflo-policy-anchor-copy/layout-history.mjs';
import { applyLayoutEdits, pinnedReaderEdits } from '../lib/ruflo-policy-anchor-copy/layout-reader.mjs';
import { patchAuthenticatedCopy, reverseAuthenticatedCopy } from '../lib/ruflo-policy-anchor-copy/patcher.mjs';

const temporary = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'rsp-anchor-history-')));
const fixture = JSON.parse(fs.readFileSync(new URL('./fixtures/ruflo-policy-anchor-layout/native-3.82.1.json', import.meta.url)));
const hash = b => crypto.createHash('sha256').update(b).digest('hex');
for (const value of Object.values(fixture.files)) assert.equal(hash(value.source), value.sha256);
const nativeReader = fixture.files['services/policy-anchor-log.js'].source;
const nativeLedger = fixture.files['services/policy-ledger-anchor.js'].source;
const functions = nativeLedger.slice(nativeLedger.indexOf('function entryHash('), nativeLedger.indexOf('// Identity-only, single-use'));
const { entryHash, validEntry } = vm.runInNewContext(functions + '\n({entryHash,validEntry})', { createHash: crypto.createHash });
const c = createAnchorLayoutCodec(crypto), key = Buffer.alloc(32, 1);
const binding = { version: c.FORMAT, owner: '1'.repeat(64), trust: '2'.repeat(64), epoch: crypto.randomUUID() };
const renderedReader = applyLayoutEdits(nativeReader, pinnedReaderEdits);
fs.writeFileSync(path.join(temporary, 'reader.mjs'), renderedReader);
const reader = await import(pathToFileURL(path.join(temporary, 'reader.mjs')));
let tests = 0;
function test(name, action) { action(); tests++; console.log('PASS ' + name); }
function entry(seq, previous) {
  const e = { seq, length: seq + 1, headHash: 'receipt-' + seq, prevAnchorHash: previous, ts: seq, event: 'append' };
  return { ...e, hash: entryHash(e) };
}
function make(chunks = 2, adapter = fs) {
  const root = fs.mkdtempSync(path.join(temporary, 'case-'));
  const put = (name, bytes) => fs.writeFileSync(path.join(root, name), bytes, { mode: 0o600 });
  const records = [entry(0, null)];
  const base = Buffer.from(JSON.stringify({ entries: records, version: 1, retainedNativeUnknownField: true }) + '\n');
  put('base-v1.json', base);
  let previousDigest = hash(base);
  for (let ordinal = 0; ordinal < chunks; ordinal++) {
    const e = entry(records.length, records.at(-1).hash); records.push(e);
    const chunk = c.sign('chunk', { ...binding, ordinal, previousDigest,
      sourceTailDigest: 'a'.repeat(64), publication: crypto.randomUUID(), start: ordinal + 1, count: 1,
      prefixHead: e.prevAnchorHash, head: e.hash, entries: [e] }, key);
    const bytes = c.encode(chunk); put('chunk-' + ordinal + '.json', bytes); previousDigest = hash(bytes);
  }
  const last = entry(records.length, records.at(-1).hash); records.push(last);
  const tail = c.sign('tail', { ...binding, parentDigest: 'b'.repeat(64), oldStateDigest: 'c'.repeat(64), stateDigest: 'd'.repeat(64),
    start: records.length - 1, count: 1, prefixHead: last.prevAnchorHash, head: last.hash, entries: [last] }, key);
  const bytes = c.encode(tail); put('tail-0.json', bytes);
  const manifest = { ...binding, generation: chunks + 1, base: { digest: hash(base), bytes: base.length, count: 1, head: records[0].hash },
    sealed: { count: chunks, digest: previousDigest }, tail: { slot: 0, digest: hash(bytes), bytes: bytes.length, start: records.length - 1,
      count: 1, head: last.hash }, count: records.length, head: last.hash };
  const io = createAnchorLayoutIO(adapter, path, crypto, root);
  const open = (m = manifest) => createAnchorLayoutHistory(io, c, key, binding, reader.rspPinnedAnchorEntries, validEntry, m);
  return { root, put, manifest, records, io, open };
}
try {
  test('exact inverse preserves native grammar and existing copy overlay', () => {
    assert.equal(applyLayoutEdits(renderedReader, pinnedReaderEdits, true), nativeReader);
    const copy = patchAuthenticatedCopy(nativeReader); assert.deepEqual(copy.missing, []);
    const both = applyLayoutEdits(copy.next, pinnedReaderEdits);
    assert.equal(reverseAuthenticatedCopy(applyLayoutEdits(both, pinnedReaderEdits, true)), nativeReader);
    assert.throws(() => applyLayoutEdits(nativeReader.replace('const CHUNK_BYTES = 64 * 1024;', 'const CHUNK_BYTES = 3;'), pinnedReaderEdits));
  });
  test('native borrowed descriptor remains open on success and syntax failure', () => {
    const f = make(); const held = f.io.open('base-v1.json');
    assert.equal([...reader.rspPinnedAnchorEntries(held.fd)].length, 1); f.io.check(held); f.io.close(held);
    f.put('bad.json', Buffer.from('{')); const bad = f.io.open('bad.json');
    assert.throws(() => [...reader.rspPinnedAnchorEntries(bad.fd)]);
    f.io.check(bad); f.io.close(bad);
  });
  test('complete native base/chunks/tail retain all entry identities', () => {
    const f = make(), h = f.open();
    try {
      assert.deepEqual([...h.entries()], f.records); const first = h.verify();
      assert.equal(h.verify().fingerprint, first.fingerprint); assert.equal(first.last.hash, f.manifest.head);
    } finally { h.close(); }
  });
  test('unselected/partial unique evidence is not silently admitted or scanned', () => {
    const f = make(); f.put('tmp-unused.json', Buffer.from('{')); f.put('uncommitted-unknown.json', Buffer.from('foreign'));
    const h = f.open(); try { assert.equal(h.verify().count, 4); } finally { h.close(); }
  });
  for (const kind of ['missing', 'symlink', 'extra-link', 'unsafe-mode', 'different-bytes']) test('selected tail refuses ' + kind, () => {
    const f = make(), file = path.join(f.root, 'tail-0.json');
    if (kind === 'missing') fs.unlinkSync(file);
    if (kind === 'symlink') { fs.renameSync(file, file + '-other'); fs.symlinkSync(file + '-other', file); }
    if (kind === 'extra-link') fs.linkSync(file, file + '-other');
    if (kind === 'unsafe-mode') fs.chmodSync(file, 0o644);
    if (kind === 'different-bytes') f.put('tail-0.json', Buffer.from('{}\n'));
    assert.throws(() => f.open());
  });
  test('pinned selected slot cannot be reopened after same-byte replacement', () => {
    const f = make(), h = f.open(); h.verify();
    f.put('replacement.json', fs.readFileSync(path.join(f.root, 'tail-0.json')));
    fs.renameSync(path.join(f.root, 'replacement.json'), path.join(f.root, 'tail-0.json'));
    try { assert.throws(() => h.verify(), /changed/); } finally { h.close(); }
  });
  test('second full pass rejects same-byte replaced immutable identity', () => {
    const f = make(), h = f.open(); h.verify();
    f.put('replacement.json', fs.readFileSync(path.join(f.root, 'chunk-0.json')));
    fs.renameSync(path.join(f.root, 'replacement.json'), path.join(f.root, 'chunk-0.json'));
    try { assert.throws(() => h.verify(), /source-changed/); } finally { h.close(); }
  });
  for (const kind of ['base-byte', 'chunk-byte', 'chunk-mac', 'chunk-order', 'chunk-parent', 'interior-entry']) test('full history refuses ' + kind, () => {
    const f = make(), file = path.join(f.root, 'chunk-0.json');
    if (kind === 'base-byte') fs.appendFileSync(path.join(f.root, 'base-v1.json'), ' ');
    else if (kind === 'chunk-byte') fs.appendFileSync(file, ' ');
    else {
      const chunk = JSON.parse(fs.readFileSync(file));
      if (kind === 'chunk-mac') chunk.authentication = '0'.repeat(64);
      if (kind === 'chunk-order') chunk.ordinal++;
      if (kind === 'chunk-parent') chunk.previousDigest = '0'.repeat(64);
      if (kind === 'interior-entry') chunk.entries[0].ts++;
      if (kind !== 'chunk-mac') { delete chunk.authentication; Object.assign(chunk, c.sign('chunk', chunk, key)); }
      f.put('chunk-0.json', c.encode(chunk));
    }
    const h = f.open(); try { assert.throws(() => h.verify()); } finally { h.close(); }
  });
  test('caller mutation of exposed tail cannot bypass native/MAC read', () => {
    const f = make(), h = f.open();
    try { h.tail.entries[0].ts++; assert.throws(() => h.verify(), /tail-memory-changed/); } finally { h.close(); }
  });
  test('early generator closure releases historical fd but never completes proof', () => {
    const f = make(), h = f.open(), iter = h.entries();
    assert.equal(iter.next().value.hash, f.records[0].hash); iter.return();
    try { assert.equal(h.verify().count, 4); } finally { h.close(); }
  });
  test('256 immutable chunks use bounded live descriptors and no directory listing', () => {
    const open = new Set(); let peak = 0, syncs = 0;
    const adapter = { ...fs, readdirSync() { throw Error('forbidden census'); },
      openSync(...args) { const fd = fs.openSync(...args); open.add(fd); peak = Math.max(peak, open.size); return fd; },
      closeSync(fd) { open.delete(fd); return fs.closeSync(fd); },
    };
    const f = make(256, adapter), h = f.open();
    try {
      assert.equal(h.verify().count, 258); h.sync(fd => { fs.fsyncSync(fd); syncs++; });
      assert.equal(syncs, 258); assert(peak <= 3, 'layout fd budget including directory');
      assert.equal(open.size, 1, 'only selected mutable tail remains pinned');
    } finally { h.close(); }
    assert.equal(open.size, 0);
  });
  assert.equal(tests, 20);
  console.log('PASS anchor layout history: ' + tests + ' cases');
} finally { fs.rmSync(temporary, { recursive: true, force: true }); }
