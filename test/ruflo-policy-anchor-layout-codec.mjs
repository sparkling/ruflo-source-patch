import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import vm from 'node:vm';
import { createAnchorLayoutCodec } from '../lib/ruflo-policy-anchor-copy/layout-codec.mjs';
const native = JSON.parse(fs.readFileSync(new URL('./fixtures/ruflo-policy-anchor-layout/native-3.82.1.json', import.meta.url)));
const source = native.files['services/policy-ledger-anchor.js'];
assert.equal(crypto.createHash('sha256').update(source.source).digest('hex'), source.sha256);
const cut = source.source.slice(source.source.indexOf('function entryHash('), source.source.indexOf('// Identity-only, single-use'));
const { validEntry, entryHash } = vm.runInNewContext(cut + '\n({validEntry,entryHash})', { createHash: crypto.createHash });
const c = createAnchorLayoutCodec(crypto), key = Buffer.alloc(32, 7);
const binding = { version: c.FORMAT, owner: '1'.repeat(64), trust: '2'.repeat(64), epoch: '12345678-1234-1234-1234-123456789abc' };
const record = (seq, previous, extra = {}) => {
  const value = { seq, length: seq + 1, headHash: 'native-receipt', prevAnchorHash: previous, ts: 123, event: 'append', ...extra };
  return { ...value, hash: entryHash(value) };
};
const first = record(0, null), second = record(1, first.hash);
const tail = () => c.sign('tail', { ...binding, parentDigest: '3'.repeat(64), oldStateDigest: '4'.repeat(64), stateDigest: '5'.repeat(64),
  start: 1, count: 1, prefixHead: first.hash, head: second.hash, entries: [second] }, key);
const manifest = () => ({ ...binding, generation: 1,
  base: { digest: '6'.repeat(64), bytes: 100, count: 1, head: first.hash },
  sealed: { count: 0, digest: '6'.repeat(64) },
  tail: { slot: 1, digest: c.hash(c.encode(tail())), bytes: c.encode(tail()).length, start: 1, count: 1, head: second.hash },
  count: 2, head: second.hash });
const state = { version: 2, mode: 'observe', rules: [], receipts: [] };
let cases = 0;
function test(name, action) { action(); cases++; console.log('PASS ' + name); }
try {
  test('native entry and exact timestamp/event bytes retained', () => {
    const rendered = c.encode(tail()), parsed = c.parse(rendered);
    c.tail(parsed, binding, key, validEntry);
    assert.deepEqual(parsed.entries, [second]); assert.equal(rendered[rendered.length - 1], 10);
    assert.deepEqual(c.encode(parsed), rendered); c.manifest(manifest());
  });
  for (const change of [t => t.owner = 'a'.repeat(64), t => t.epoch = 'other', t => t.parentDigest = 'bad',
    t => t.oldStateDigest = 'b'.repeat(64), t => t.entries[0].ts++, t => t.entries[0].event = 'foreign',
    t => t.count++, t => t.start = -1, t => t.start = Number.MAX_SAFE_INTEGER + 1, t => t.extra = true]) {
    test('changed authenticated structural/entry field refuses', () => {
      const t = structuredClone(tail()); change(t); assert.throws(() => c.tail(t, binding, key, validEntry));
    });
  }
  test('valid MAC cannot replace native entry validation', () => {
    const t = tail(); delete t.authentication; t.entries[0] = { ...t.entries[0], ts: 99 };
    assert.throws(() => c.tail(c.sign('tail', t, key), binding, key, validEntry), /native-entry/);
  });
  for (const bytes of [Buffer.from('{"a":1,"a":1}\n'), Buffer.from('{"a":1} trailing\n'),
    Buffer.from('{"a":1}\n\n'), Buffer.from('{"x":"\\ud800"}\n'), Buffer.from([0xff]), Buffer.from('{')]) {
    test('malformed/noncanonical structural bytes refuse', () => {
      // JSON escaped lone surrogates are valid native JSON; preserve that case.
      if (bytes.includes(Buffer.from('ud800'))) assert.equal(c.parse(bytes).x.length, 1);
      else assert.throws(() => c.parse(bytes));
    });
  }
  test('domain and key cannot be substituted', () => {
    assert.throws(() => c.authenticate('chunk', tail(), key), /authentication/);
    assert.throws(() => c.tail(tail(), binding, Buffer.alloc(32, 8), validEntry), /authentication/);
  });
  test('namespaced state preserves native fields and requires exact target binding', () => {
    const m = manifest(), text = c.encode(m).toString();
    const publication = { owner: binding.owner, trust: binding.trust, epoch: binding.epoch, parentDigest: '3'.repeat(64),
      targetText: text, targetDigest: c.hash(Buffer.from(text)), tailDigest: m.tail.digest, tailBytes: m.tail.bytes };
    const e = c.envelope(state, publication);
    assert.equal(e.mode, state.mode); assert.equal(e.version, c.STATE);
    assert.deepEqual(c.unwrap(e).state, state);
    for (const bad of [{ ...e, rspAnchorNativeVersion: 99 }, { ...e, rspAnchorPublication: { ...publication, targetText: text + ' ' } },
      { ...e, rspAnchorPublication: { ...publication, tailBytes: 0 } }]) assert.throws(() => c.unwrap(bad));
    assert.throws(() => c.envelope({ ...state, rspAnchorPublication: null }, publication), /native-state/);
  });
  test('native per-entry UTF8 limit remains separate from window/envelope', () => {
    const large = record(1, first.hash, { by: '' });
    const overhead = Buffer.byteLength(JSON.stringify(large));
    large.by = 'x'.repeat(c.ENTRY_LIMIT - overhead); large.hash = entryHash(large);
    assert.equal(Buffer.byteLength(JSON.stringify(large)), c.ENTRY_LIMIT);
    const t = tail(); delete t.authentication; t.entries = [large]; t.head = large.hash;
    const signed = c.sign('tail', t, key); c.tail(signed, binding, key, validEntry); c.parse(c.encode(signed));
    t.entries[0].by += 'x'; t.entries[0].hash = entryHash(t.entries[0]); t.head = t.entries[0].hash;
    assert.throws(() => c.tail(c.sign('tail', t, key), binding, key, validEntry), /entry-too-large/);
  });
  test('manifest cannot conceal count/slot/chain contradictions', () => {
    for (const change of [m => m.count++, m => m.tail.slot = 2, m => m.tail.start = 0,
      m => m.sealed.digest = '7'.repeat(64), m => m.base.count = 0, m => m.generation = Infinity]) {
      const m = manifest(); change(m); assert.throws(() => c.manifest(m));
    }
  });
  // Canonical JSON preserves one-element arrays; RegExp.test would coerce
  // them into valid-looking digests/UUIDs. Re-sign structural negatives so
  // a correct MAC cannot conceal the type defect at a later binding join.
  const canonical = value => c.parse(c.encode(value));
  const set = (value, field, replacement) => {
    const parts = field.split('.'), last = parts.pop();
    const object = parts.reduce((parent, part) => parent[part], value);
    object[last] = replacement(object[last]);
  };
  for (const field of ['owner', 'trust', 'epoch', 'head', 'base.digest', 'base.head',
    'sealed.digest', 'tail.digest', 'tail.head']) test('canonical manifest refuses array ' + field, () => {
    const value = manifest(); set(value, field, v => [v]);
    assert.throws(() => c.manifest(canonical(value)), /-(owner|digest)$/);
  });
  const unsignedTail = () => { const value = tail(); delete value.authentication; return value; };
  const unsignedChunk = () => {
    const value = unsignedTail();
    delete value.parentDigest; delete value.oldStateDigest; delete value.stateDigest;
    return { ...value, ordinal: 0, previousDigest: '6'.repeat(64),
      sourceTailDigest: '7'.repeat(64), publication: binding.epoch };
  };
  for (const type of ['tail', 'chunk']) {
    const fields = ['owner', 'trust', 'epoch', 'prefixHead', 'head', ...(type === 'tail'
      ? ['parentDigest', 'oldStateDigest', 'stateDigest']
      : ['previousDigest', 'sourceTailDigest', 'publication'])];
    for (const field of fields) test('valid-MAC canonical ' + type + ' refuses array ' + field, () => {
      const value = type === 'tail' ? unsignedTail() : unsignedChunk(); set(value, field, v => [v]);
      const signed = canonical(c.sign(type, value, key)); c.authenticate(type, signed, key);
      assert.throws(() => c[type](signed, binding, key, validEntry), /-(owner|digest|publication)$/);
    });
    test('canonical ' + type + ' refuses array authentication', () => {
      const value = c.sign(type, type === 'tail' ? unsignedTail() : unsignedChunk(), key);
      value.authentication = [value.authentication];
      assert.throws(() => c[type](canonical(value), binding, key, validEntry), /digest/);
    });
  }
  for (const field of ['owner', 'trust', 'epoch', 'parentDigest', 'targetDigest', 'tailDigest']) {
    test('state publication refuses canonical array ' + field, () => {
      const m = manifest(), text = c.encode(m).toString();
      const publication = { owner: binding.owner, trust: binding.trust, epoch: binding.epoch,
        parentDigest: '3'.repeat(64), targetText: text, targetDigest: c.hash(Buffer.from(text)),
        tailDigest: m.tail.digest, tailBytes: m.tail.bytes };
      set(publication, field, v => [v]);
      assert.throws(() => c.unwrap(canonical(c.envelope(state, publication))), /-(digest|state-publication)$/);
    });
  }
  test('digest scalar types and explicit nullable behavior remain distinct', () => {
    c.digest('0'.repeat(64)); c.digest(null, true);
    for (const value of [null, undefined, 0, false, {}, [], ['0'.repeat(64)]]) {
      assert.throws(() => c.digest(value));
      if (value !== null) assert.throws(() => c.digest(value, true));
    }
    const value = unsignedTail(); value.parentDigest = null;
    c.tail(canonical(c.sign('tail', value, key)), binding, key, validEntry);
    const initial = { ...unsignedTail(), parentDigest: null, start: 0, count: 1,
      prefixHead: null, head: first.hash, entries: [first] };
    c.tail(canonical(c.sign('tail', initial, key)), binding, key, validEntry);
    c.chunk(canonical(c.sign('chunk', unsignedChunk(), key)), binding, key, validEntry);
  });
  assert.equal(cases, 56);
  console.log('PASS anchor layout codec: ' + cases + ' cases');
} finally { /* Pure fixture only; no runtime or policy owner imported. */ }
