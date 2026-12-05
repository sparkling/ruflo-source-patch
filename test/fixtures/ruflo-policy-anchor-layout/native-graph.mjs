// Exact published static dependency closure in a disposable directory. No
// installed package, package script, hook, MCP client or managed store is used.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { transformLayout, reverseLayout } from '../../../lib/ruflo-policy-anchor-copy/layout-transforms.mjs';
import { createAnchorLayoutCodec } from '../../../lib/ruflo-policy-anchor-copy/layout-codec.mjs';
const native = JSON.parse(fs.readFileSync(new URL('./native-3.82.1.json', import.meta.url)));
const dependencies = JSON.parse(fs.readFileSync(new URL('./native-dependencies-3.82.1.json', import.meta.url)));
export const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
export const codec = createAnchorLayoutCodec(crypto);
export const auth = (value, key) => crypto.createHmac('sha256', key).update(JSON.stringify(value)).digest('hex');
export async function nativeGraph(parent, { patched = true } = {}) {
  const graph = fs.mkdtempSync(path.join(parent, 'graph-'));
  materializeNative(graph, { patched });
  const runtime = await import(pathToFileURL(path.join(graph, 'dist/src/services/policy-runtime.js')));
  const anchors = await import(pathToFileURL(path.join(graph, 'dist/src/services/policy-ledger-anchor.js')));
  const reader = await import(pathToFileURL(path.join(graph, 'dist/src/services/policy-anchor-log.js')));
  return { graph, runtime, anchors, reader };
}
export function materializeNative(graph, { patched = false } = {}) {
  const files = { ...dependencies.files, ...Object.fromEntries(Object.entries(native.files).map(([n, v]) => ['cli/dist/src/' + n, v])) };
  for (const [name, row] of Object.entries(files)) {
    assert.equal(hash(row.source), row.sha256, name + ' exact native hash');
    const relative = name.startsWith('security/') ? 'node_modules/@claude-flow/security/' + name.slice(9) : name.slice(4);
    const file = path.join(graph, relative); fs.mkdirSync(path.dirname(file), { recursive: true });
    let source = row.source;
    if (patched && /^cli\/dist\/src\/(?:services\/policy-(?:runtime|anchor-log|ledger-anchor)|commands\/policy)\.js$/.test(name)) {
      source = transformLayout(source); assert.equal(reverseLayout(source), row.source, name + ' exact inverse');
    }
    fs.writeFileSync(file, source);
  }
}
export const request = () => ({ identity: { id: 'synthetic-layout-test', type: 'agent' },
  action: { type: 'memory.read', resource: 'synthetic-fixture' } });
// Test setup only: seed an already converted, self-authenticated fixture from
// actual native v1 state/history. This does NOT exercise conversion/adoption.
export async function seedLayout(parent, graph, count = 3) {
  const root = fs.mkdtempSync(path.join(parent, 'owner-'));
  await graph.runtime.setPolicyMode('enforce', root);
  for (let i = 0; i < count; i++) await graph.runtime.evaluatePolicyRequest(request(), root);
  const dir = path.join(root, '.claude-flow/policy'), statePath = path.join(dir, 'state.json');
  const state = JSON.parse(fs.readFileSync(statePath)), base = fs.readFileSync(path.join(dir, 'ledger-anchors.json'));
  const entries = [...graph.reader.anchorEntries(path.join(dir, 'ledger-anchors.json'))];
  const trustRoot = fs.realpathSync(graph.anchors.policyTrustRoot()), trust = path.join(trustRoot, hash(root));
  const key = fs.readFileSync(path.join(trust, 'anchor.key')), epoch = crypto.randomUUID();
  const binding = { version: codec.FORMAT, owner: hash(root), trust: hash(trustRoot), epoch };
  const epochDir = path.join(dir, 'anchor-epoch-' + epoch); fs.mkdirSync(epochDir, { mode: 0o700 });
  const put = (name, value, location = dir) => fs.writeFileSync(path.join(location, name), Buffer.isBuffer(value)
    ? value : Buffer.from(JSON.stringify(value, null, 2) + '\n'), { mode: 0o600 });
  put('base-v1.json', base, epochDir);
  const tail = codec.sign('tail', { ...binding, parentDigest: hash(base), oldStateDigest: hash(JSON.stringify(state)),
    stateDigest: hash(JSON.stringify(state)), start: entries.length, count: 0, prefixHead: entries.at(-1).hash,
    head: entries.at(-1).hash, entries: [] }, key);
  const body = codec.encode(tail); put('tail-0.json', body, epochDir);
  const m = { ...binding, generation: 0, base: { digest: hash(base), bytes: base.length, count: entries.length, head: entries.at(-1).hash },
    sealed: { count: 0, digest: hash(base) }, tail: { slot: 0, digest: hash(body), bytes: body.length,
      start: entries.length, count: 0, head: entries.at(-1).hash }, count: entries.length, head: entries.at(-1).hash };
  const text = codec.encode(m).toString(), envelope = codec.envelope(state, { owner: binding.owner, trust: binding.trust, epoch,
    parentDigest: hash(base), targetText: text, targetDigest: hash(text), tailDigest: m.tail.digest, tailBytes: body.length });
  put('state.json', envelope); put('ledger-anchors.json', Buffer.from(text));
  const anchor = JSON.parse(fs.readFileSync(path.join(trust, 'state.anchor.json')));
  put('state.anchor.json', { ...anchor, authentication: auth(envelope, key) }, trust);
  return { root, dir, epochDir, key, binding, state, envelope, trust, put,
    json: (name, where = dir) => JSON.parse(fs.readFileSync(path.join(where, name))) };
}
