// Disposable synthetic data only; actual pinned native parser, validEntry,
// HMAC function and atomic-writer source, with modeled policy-audit callbacks.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { createAnchorLayoutIO } from '../../../lib/ruflo-policy-anchor-copy/layout-io.mjs';
import { createAnchorLayoutCodec } from '../../../lib/ruflo-policy-anchor-copy/layout-codec.mjs';
import { createAnchorLayoutHistory } from '../../../lib/ruflo-policy-anchor-copy/layout-history.mjs';
import { createAnchorMutableWrites, mutableWriterEdits } from '../../../lib/ruflo-policy-anchor-copy/layout-mutable.mjs';
import { applyLayoutEdits, pinnedReaderEdits } from '../../../lib/ruflo-policy-anchor-copy/layout-reader.mjs';
import { createAnchorLayoutProtocol } from '../../../lib/ruflo-policy-anchor-copy/layout-protocol.mjs';
export const native = JSON.parse(fs.readFileSync(new URL('./native-3.82.1.json', import.meta.url)));
export const hash = b => crypto.createHash('sha256').update(b).digest('hex');
for (const v of Object.values(native.files)) assert.equal(hash(v.source), v.sha256);
const ledger = native.files['services/policy-ledger-anchor.js'].source;
const cut = ledger.slice(ledger.indexOf('function entryHash('), ledger.indexOf('// Identity-only, single-use'));
export const { entryHash, validEntry } = vm.runInNewContext(cut + '\n({entryHash,validEntry})', { createHash: crypto.createHash });
export const c = createAnchorLayoutCodec(crypto), key = Buffer.alloc(32, 2);
export function entry(seq, previous, extra = {}) {
  const value = { seq, length: seq + 1, headHash: 'receipt-' + seq, prevAnchorHash: previous, ts: 123 + seq, event: 'append', ...extra };
  return { ...value, hash: entryHash(value) };
}
const source = native.files['services/policy-runtime.js'].source;
const atomic = source.slice(source.indexOf('export async function writeJsonAtomic('), source.indexOf('// #3164: a writer killed'));
const primitives = source.slice(source.indexOf('const RENAME_RETRY_DELAYS_MS'), source.indexOf('/** Recover only an incomplete'));
const auth = source.slice(source.indexOf('function stateAuthentication('), source.indexOf('function verifyStateAnchor('));
export const nativeAuthentication = Function('createHmac', auth + ';return stateAuthentication;')(crypto.createHmac);
export function nativeWriter(adapter, mutable, symbol) {
  return Function('fs', 'path', 'crypto', 'ATOMIC_JSON_WRITER', 'rspLayoutMutable', `
    const {openSync,closeSync,writeFileSync,fsyncSync,renameSync,unlinkSync,existsSync,mkdirSync,constants:fsConstants}=fs;
    const {dirname,join}=path,{randomUUID}=crypto;
    async function sleep(ms){await new Promise(resolve=>setTimeout(resolve,ms));}
    ${primitives}
    ${applyLayoutEdits(atomic, mutableWriterEdits).replace('export async function', 'async function')}
    return writeJsonAtomic;`)(adapter, path, crypto, symbol, mutable);
}
export async function makeProtocol(parent, { baseCount = 1, tailBy, hooks = {}, stop = () => {} } = {}) {
  const root = fs.mkdtempSync(path.join(parent, 'protocol-')), epoch = crypto.randomUUID();
  const dir = path.join(root, 'anchor-epoch-' + epoch); fs.mkdirSync(dir, { mode: 0o700 });
  const readerFile = path.join(root, 'reader.mjs');
  fs.writeFileSync(readerFile, applyLayoutEdits(native.files['services/policy-anchor-log.js'].source, pinnedReaderEdits));
  const reader = await import(pathToFileURL(readerFile));
  const binding = { version: c.FORMAT, owner: hash(root), trust: hash(root + '/synthetic-trust'), epoch };
  const base = []; let previous = null;
  for (let i = 0; i < baseCount; i++) { const e = entry(i, previous); base.push(e); previous = e.hash; }
  const baseBytes = Buffer.from(JSON.stringify({ version: 1, entries: base }) + '\n');
  const put = (file, value) => fs.writeFileSync(file, Buffer.isBuffer(value) ? value : c.encode(value), { mode: 0o600 });
  put(path.join(dir, 'base-v1.json'), baseBytes);
  const tailEntries = tailBy === undefined ? [] : [entry(baseCount, previous, { by: tailBy })];
  const last = tailEntries.at(-1) ?? base.at(-1), count = base.length + tailEntries.length;
  const state = { version: 2, mode: 'observe', rules: [], receipts: [], ledgerLength: count, ledgerHead: last.headHash };
  const stateDigest = hash(Buffer.from(JSON.stringify(state)));
  const tail = c.sign('tail', { ...binding, parentDigest: hash(baseBytes), oldStateDigest: stateDigest, stateDigest,
    start: baseCount, count: tailEntries.length, prefixHead: previous, head: last.hash, entries: tailEntries }, key);
  const tailBytes = c.encode(tail); put(path.join(dir, 'tail-0.json'), tailBytes);
  const manifest = { ...binding, generation: 0, base: { digest: hash(baseBytes), bytes: baseBytes.length, count: baseCount, head: previous },
    sealed: { count: 0, digest: hash(baseBytes) }, tail: { slot: 0, digest: hash(tailBytes), bytes: tailBytes.length,
      start: baseCount, count: tailEntries.length, head: last.hash }, count, head: last.hash };
  const text = c.encode(manifest).toString(), initial = c.envelope(state, { owner: binding.owner, trust: binding.trust, epoch,
    parentDigest: hash(baseBytes), targetText: text, targetDigest: hash(Buffer.from(text)), tailDigest: manifest.tail.digest, tailBytes: tailBytes.length });
  put(path.join(root, 'ledger-anchors.json'), Buffer.from(text)); put(path.join(root, 'state.json'), initial);
  put(path.join(root, 'state.anchor.json'), { authentication: nativeAuthentication(initial, key) });
  const counters = { writes: 0, audits: 0, mirrors: 0, evaluations: 0, handlers: 0, peakFDs: 0 }, fds = new Set();
  const adapter = { ...fs,
    openSync(...a) { const fd = fs.openSync(...a); fds.add(fd); counters.peakFDs = Math.max(counters.peakFDs, fds.size); return fd; },
    closeSync(fd) { fds.delete(fd); return fs.closeSync(fd); },
    writeSync(...a) { const n = fs.writeSync(...a); counters.writes += n; return n; },
    writeFileSync(file, bytes, ...args) { counters.writes += Buffer.byteLength(bytes); return fs.writeFileSync(file, bytes, ...args); },
    ...hooks,
  };
  const io = createAnchorLayoutIO(adapter, path, crypto, root), epochIO = createAnchorLayoutIO(adapter, path, crypto, dir);
  const mutable = createAnchorMutableWrites(adapter, path, Symbol.for('test-native-atomic'));
  const writeAtomicNative = nativeWriter(adapter, mutable, Symbol.for('test-native-atomic'));
  const json = file => JSON.parse(fs.readFileSync(path.join(root, file)));
  function load() {
    const envelope = json('state.json'); let statePin = io.read('state.json', 4 * 1024 * 1024).identity;
    let authPin = io.read('state.anchor.json', 8192).identity;
    const assertState = expected => {
      const a = io.read('state.json', 4 * 1024 * 1024), b = io.read('state.anchor.json', 8192);
      if (a.identity !== statePin || b.identity !== authPin || JSON.stringify(JSON.parse(a.body)) !== JSON.stringify(expected)
          || JSON.parse(b.body).authentication !== nativeAuthentication(expected, key)) throw Error('state-pair-refused');
    };
    const deps = { fs: adapter, crypto, codec: c, io, epochIO, key, binding, validEntry, mutable, assertState,
      history: m => createAnchorLayoutHistory(epochIO, c, key, binding, reader.rspPinnedAnchorEntries, validEntry, m),
      async writeState(next, guard = () => {}) {
        guard(); stop('before-state'); await writeAtomicNative(io.file('state.json'), next); stop('after-state'); guard();
        await writeAtomicNative(io.file('state.anchor.json'), { authentication: nativeAuthentication(next, key) });
        statePin = io.read('state.json', 4 * 1024 * 1024).identity; authPin = io.read('state.anchor.json', 8192).identity;
        stop('after-state-pair'); guard();
      },
      async writeAtomic(file, value) { stop('before-' + path.basename(file)); await writeAtomicNative(file, value); stop('after-' + path.basename(file)); },
      audit(nativeState, h, current) {
        counters.audits++; const tip = h.verify().last;
        if (tip.length > nativeState.ledgerLength || (current && tip.length !== nativeState.ledgerLength)) throw Error('modeled-native-state-boundary');
      },
      async refreshMirror() { counters.mirrors++; },
    };
    return createAnchorLayoutProtocol(deps, envelope);
  }
  return { root, dir, binding, io, epochIO, json, put, load, state, manifest, counters, fds,
    next: () => { const e = json('state.json'), m = JSON.parse(e.rspAnchorPublication.targetText), last = entry(m.count, m.head);
      return { entry: last, state: { ...c.unwrap(e).state, ledgerLength: m.count + 1, ledgerHead: last.headHash } }; } };
}
