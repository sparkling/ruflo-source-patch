import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { syncBuiltinESMExports } from 'node:module';
import { nativeGraph, request, hash, codec, auth } from './fixtures/ruflo-policy-anchor-layout/native-graph.mjs';
import { createAnchorLayoutControl } from '../lib/ruflo-policy-anchor-copy/layout-control.mjs';
const temporary = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'rsp-layout-lifecycle-')));
const oldEnv = { ...process.env };
Object.assign(process.env, { HOME: temporary, XDG_CONFIG_HOME: path.join(temporary, 'config'),
  RSP_HOME: path.join(temporary, 'rsp'), CLAUDE_FLOW_POLICY_LEDGER_RETENTION: '2' });
delete process.env.CLAUDE_FLOW_POLICY_SIGNING_KEY;
let cases = 0;
async function test(name, fn) { await fn(); cases++; console.log('PASS ' + name); }
async function owner(graph, count = 3) {
  const root = fs.mkdtempSync(path.join(temporary, 'owner-'));
  await graph.runtime.setPolicyMode('enforce', root);
  for (let i = 0; i < count; i++) await graph.runtime.evaluatePolicyRequest(request(), root);
  const dir = path.join(root, '.claude-flow/policy'), log = path.join(dir, 'ledger-anchors.json');
  return { root, dir, log, state: path.join(dir, 'state.json'), before: fs.readFileSync(log),
    adoption: adoption(path.join(temporary, 'adoption-' + crypto.randomUUID() + '.json')) };
}
// Explicit durable test callback, not the framework adoption implementation.
function adoption(file) {
  let record;
  return { file, verifyBefore() {}, prepare(action, inputs) {
    if (record?.action === action && JSON.stringify(record.inputs) === JSON.stringify(inputs)) return record;
    record = { action, inputs, epoch: inputs.epoch ?? crypto.randomUUID(), publication: crypto.randomUUID(), status: 'prepared' };
    fs.writeFileSync(file, JSON.stringify(record), { mode: 0o600 });
    const fd = fs.openSync(file, 'r'); try { fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
    return record;
  }, assert(receipt, inputs) {
    assert.equal(receipt, record); assert.deepEqual(JSON.parse(fs.readFileSync(file)), record);
    assert.deepEqual(record.inputs, inputs);
  }, resume(action, fields) {
    assert.equal(record.action, action);
    for (const [k, v] of Object.entries(fields)) assert.equal(k === 'epoch' ? record.epoch : record.inputs[k], v);
    return record;
  }, complete(receipt, status, evidence) {
    assert.equal(receipt, record); record = { ...record, status, evidence }; fs.writeFileSync(file, JSON.stringify(record));
  }, get record() { return record; } };
}
try {
  const graph = await nativeGraph(temporary), old = await nativeGraph(temporary, { patched: false });
  await test('explicit actual native conversion preserves complete base and normal request semantics', async () => {
    const f = await owner(graph), originalState = JSON.parse(fs.readFileSync(f.state));
    const result = await graph.runtime.rspPolicyAnchorLayout(f.root, 'convert', f.adoption);
    assert.equal(result.status, 'active'); assert.equal(f.adoption.record.status, 'active');
    assert.deepEqual(fs.readFileSync(path.join(f.dir, 'anchor-epoch-' + result.epoch, 'base-v1.json')), f.before);
    assert.deepEqual(graph.runtime.loadPolicyState(f.root), originalState);
    assert.throws(() => old.runtime.loadPolicyState(f.root), /version/);
    assert.equal((await graph.runtime.verifyPolicyLedger(f.root, { full: true })).valid, true);
    await graph.runtime.evaluatePolicyRequest(request(), f.root);
    assert.equal((await graph.runtime.rspPolicyAnchorLayout(f.root)).requiresCapability, true);
    assert.throws(() => [...graph.reader.anchorEntries(f.log)], /corrupt/);
    const reversed = await graph.runtime.rspPolicyAnchorLayout(f.root, 'reverse', f.adoption);
    assert.equal(reversed.status, 'reversed'); assert.equal(f.adoption.record.status, 'reversed');
    assert.equal((await old.runtime.verifyPolicyLedger(f.root, { full: true })).valid, true);
    assert.equal((await graph.runtime.rspPolicyAnchorLayout(f.root)).requiresCapability, false);
    assert.equal([...old.reader.anchorEntries(f.log)].length, result.count + 1);
  });
  await test('conversion and reversal preserve all native state fields including unknown extensions', async () => {
    const f = await owner(graph), state = JSON.parse(fs.readFileSync(f.state));
    state.futureNativeField = { retained: ['exact', null, 17], nested: { enabled: false } };
    const trust = path.join(graph.anchors.policyTrustRoot(), hash(f.root));
    const key = fs.readFileSync(path.join(trust, 'anchor.key')), anchorPath = path.join(trust, 'state.anchor.json');
    const anchor = JSON.parse(fs.readFileSync(anchorPath));
    fs.writeFileSync(f.state, JSON.stringify(state, null, 2) + '\n');
    fs.writeFileSync(anchorPath, JSON.stringify({ ...anchor, authentication: auth(state, key) }, null, 2) + '\n');
    assert.equal((await old.runtime.verifyPolicyLedger(f.root, { full: true })).valid, true);
    await graph.runtime.rspPolicyAnchorLayout(f.root, 'convert', f.adoption);
    assert.deepEqual(graph.runtime.loadPolicyState(f.root), state);
    await graph.runtime.rspPolicyAnchorLayout(f.root, 'reverse', f.adoption);
    assert.deepEqual(JSON.parse(fs.readFileSync(f.state)), state);
    assert.equal((await old.runtime.verifyPolicyLedger(f.root, { full: true })).valid, true);
  });
  for (const phase of ['prepare-refusal', 'prepared-log-exchange']) await test('conversion ' + phase + ' leaves native state authoritative', async () => {
    const f = await owner(graph), state = fs.readFileSync(f.state), original = f.adoption.prepare;
    f.adoption.prepare = (...args) => {
      if (phase === 'prepare-refusal') throw Error('adoption-unavailable');
      const record = original(...args), other = path.join(f.dir, 'exchange');
      fs.writeFileSync(other, f.before, { mode: 0o600 }); fs.renameSync(other, f.log); return record;
    };
    await assert.rejects(graph.runtime.rspPolicyAnchorLayout(f.root, 'convert', f.adoption), /adoption-unavailable|changed/);
    assert.deepEqual(fs.readFileSync(f.state), state); assert.deepEqual(fs.readFileSync(f.log), f.before);
    assert(!fs.readdirSync(f.dir).some(n => n.startsWith('anchor-epoch-')));
  });
  for (const boundary of ['base-link', 'tail-0.json', 'state.json', 'state.anchor.json', 'ledger-anchors.json']) {
    for (const when of ['before', 'after']) await test('conversion crash ' + when + ' ' + boundary + ' reconciles publication only', async () => {
      const f = await owner(graph), method = boundary === 'base-link' ? 'linkSync' : 'renameSync', original = fs[method];
      let stopped = false;
      fs[method] = (from, to) => {
        if (!stopped && path.basename(to) === (boundary === 'base-link' ? 'base-v1.json' : boundary)) {
          stopped = true; if (when === 'after') original(from, to); throw Error('conversion-stop');
        }
        return original(from, to);
      }; syncBuiltinESMExports();
      try { await assert.rejects(graph.runtime.rspPolicyAnchorLayout(f.root, 'convert', f.adoption), /conversion-stop/); }
      finally { fs[method] = original; syncBuiltinESMExports(); }
      assert(stopped);
      const incomplete = boundary === 'state.json' && when === 'after' || boundary === 'state.anchor.json' && when === 'before';
      if (incomplete) {
        const state = fs.readFileSync(f.state);
        await assert.rejects(graph.runtime.rspPolicyAnchorLayout(f.root, 'convert', f.adoption), /authentication/);
        assert.deepEqual(fs.readFileSync(f.state), state); return;
      }
      const result = await graph.runtime.rspPolicyAnchorLayout(f.root, 'convert', f.adoption);
      assert.equal(result.status, 'active'); assert.equal(f.adoption.record.status, 'active');
      assert.equal((await graph.runtime.verifyPolicyLedger(f.root, { full: true })).length, 3);
      assert.deepEqual(fs.readFileSync(path.join(f.dir, 'anchor-epoch-' + result.epoch, 'base-v1.json')), f.before);
    });
  }
  await test('ordinary recovery selects initial M from authenticated E with native base beyond metadata limit', async () => {
    const f = await owner(graph, 35); assert(f.before.length > 8192);
    const rename = fs.renameSync; let stopped = false;
    fs.renameSync = (from, to) => {
      if (to === f.log && !stopped) { stopped = true; throw Error('initial-M-stop'); } return rename(from, to);
    }; syncBuiltinESMExports();
    try { await assert.rejects(graph.runtime.rspPolicyAnchorLayout(f.root, 'convert', f.adoption), /initial-M-stop/); }
    finally { fs.renameSync = rename; syncBuiltinESMExports(); }
    assert.equal((await graph.runtime.verifyPolicyLedger(f.root, { full: true })).length, 35);
    assert.equal(JSON.parse(fs.readFileSync(f.log)).generation, 0);
    assert.equal(f.adoption.record.status, 'prepared', 'runtime settlement does not forge framework completion');
  });
  for (const boundary of ['ready-state', 'ready-anchor', 'v1-log', 'native-state', 'native-anchor']) {
    for (const when of ['before', 'after']) await test('reversal crash ' + when + ' ' + boundary + ' preserves exact history', async () => {
      const f = await owner(graph); await graph.runtime.rspPolicyAnchorLayout(f.root, 'convert', f.adoption);
      const rename = fs.renameSync; let stateWrites = 0, anchorWrites = 0, stopped = false;
      fs.renameSync = (from, to) => {
        const name = path.basename(to);
        const stage = name === 'state.json' ? (++stateWrites === 1 ? 'ready-state' : 'native-state')
          : name === 'state.anchor.json' ? (++anchorWrites === 1 ? 'ready-anchor' : 'native-anchor')
            : to === f.log ? 'v1-log' : undefined;
        if (!stopped && stage === boundary) {
          stopped = true; if (when === 'after') rename(from, to); throw Error('reversal-stop');
        } return rename(from, to);
      }; syncBuiltinESMExports();
      try { await assert.rejects(graph.runtime.rspPolicyAnchorLayout(f.root, 'reverse', f.adoption), /reversal-stop/); }
      finally { fs.renameSync = rename; syncBuiltinESMExports(); }
      assert(stopped);
      const incomplete = ['ready-state', 'native-state'].includes(boundary) && when === 'after'
        || ['ready-anchor', 'native-anchor'].includes(boundary) && when === 'before';
      if (incomplete) {
        const state = fs.readFileSync(f.state), log = fs.readFileSync(f.log);
        await assert.rejects(graph.runtime.rspPolicyAnchorLayout(f.root, 'reverse', f.adoption), /authentication/);
        assert.deepEqual(fs.readFileSync(f.state), state); assert.deepEqual(fs.readFileSync(f.log), log); return;
      }
      const result = await graph.runtime.rspPolicyAnchorLayout(f.root, 'reverse', f.adoption);
      assert.equal(result.status ?? f.adoption.record.status, 'reversed');
      assert.equal((await old.runtime.verifyPolicyLedger(f.root, { full: true })).length, 3);
      assert.deepEqual([...old.reader.anchorEntries(f.log)], [...old.reader.anchorEntries(path.join(f.dir, 'anchor-epoch-' + f.adoption.record.epoch, 'base-v1.json'))]);
    });
  }
  await test('ordinary request finishes authenticated reverse-ready bytes and refuses request replay', async () => {
    const f = await owner(graph); await graph.runtime.rspPolicyAnchorLayout(f.root, 'convert', f.adoption);
    const rename = fs.renameSync; let stopped = false;
    fs.renameSync = (from, to) => {
      if (to === f.log && !stopped) { stopped = true; throw Error('reverse-M-stop'); } return rename(from, to);
    }; syncBuiltinESMExports();
    try { await assert.rejects(graph.runtime.rspPolicyAnchorLayout(f.root, 'reverse', f.adoption), /reverse-M-stop/); }
    finally { fs.renameSync = rename; syncBuiltinESMExports(); }
    let evaluations = 0;
    await assert.rejects(graph.runtime.withPolicyTransaction(f.root, () => { evaluations++; }), /reversal-settled-no-request-replay/);
    assert.equal(evaluations, 0); assert.equal((await old.runtime.verifyPolicyLedger(f.root, { full: true })).length, 3);
    assert.equal(f.adoption.record.status, 'prepared', 'automatic settlement cannot mark adoption reversed');
  });
  for (const field of ['manifestDigest', 'digest', 'head', 'bytes', 'count']) await test('reverse-ready rejects coercible ' + field, async () => {
    const f = await owner(graph); await graph.runtime.rspPolicyAnchorLayout(f.root, 'convert', f.adoption);
    const e = JSON.parse(fs.readFileSync(f.state)), controls = createAnchorLayoutControl(codec);
    const ready = controls.ready(e, { digest: 'a'.repeat(64), bytes: 1 });
    ready.rspAnchorPublication.reversal[field] = [ready.rspAnchorPublication.reversal[field]];
    assert.throws(() => controls.decode(ready), /digest|integer/);
  });
  console.log('PASS native anchor lifecycle: ' + cases + ' cases');
} finally {
  for (const k of Object.keys(process.env)) if (!(k in oldEnv)) delete process.env[k]; Object.assign(process.env, oldEnv);
  fs.rmSync(temporary, { recursive: true, force: true });
}
