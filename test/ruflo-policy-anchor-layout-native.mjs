import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { syncBuiltinESMExports } from 'node:module';
import { nativeGraph, seedLayout, request, hash, codec, auth } from './fixtures/ruflo-policy-anchor-layout/native-graph.mjs';
const temporary = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'rsp-anchor-native-')));
const prior = { ...process.env };
let cases = 0;
async function test(name, action) { await action(); cases++; console.log('PASS ' + name); }
try {
  process.env.HOME = path.join(temporary, 'home'); process.env.XDG_CONFIG_HOME = path.join(temporary, 'config');
  process.env.RUFLO_SOURCE_PATCH_HOME = process.env.HOME;
  process.env.CLAUDE_FLOW_POLICY_LEDGER_RETENTION = '2';
  delete process.env.CLAUDE_FLOW_POLICY_SIGNING_KEY; delete process.env.CLAUDE_FLOW_POLICY_KEY_ID;
  fs.mkdirSync(process.env.HOME); fs.mkdirSync(process.env.XDG_CONFIG_HOME);
  const graph = await nativeGraph(temporary), old = await nativeGraph(temporary, { patched: false });
  await test('actual native engine, authority, archive and mirror accept the seeded authenticated layout', async () => {
    const f = await seedLayout(temporary, graph);
    const before = f.json('state.json');
    const result = await graph.runtime.evaluatePolicyRequest(request(), f.root);
    assert.equal(result.enforcedOutcome, 'denied');
    assert.equal(f.json('state.json').version, codec.STATE);
    assert.equal(f.json('state.json').mode, 'enforce');
    assert.notDeepEqual(f.json('state.json'), before);
    const verified = await graph.runtime.verifyPolicyLedger(f.root, { full: true });
    assert(verified.valid, JSON.stringify(verified)); assert.equal(verified.length, 4);
    assert.equal(f.json('ledger-anchors.json').count, 4);
    assert.equal(f.json('ledger-anchor-head.json', f.trust).hash, f.json('ledger-anchors.json').head);
  });
  await test('ordinary native version1 path keeps native atomic serialization and no format activation', async () => {
    const root = fs.mkdtempSync(path.join(temporary, 'v1-'));
    await graph.runtime.evaluatePolicyRequest(request(), root);
    const state = JSON.parse(fs.readFileSync(path.join(root, '.claude-flow/policy/state.json')));
    assert.equal(state.version, 2); assert(!Object.hasOwn(state, 'rspAnchorPublication'));
    assert((await graph.runtime.verifyPolicyLedger(root, { full: true })).valid);
  });
  for (const operation of ['load', 'verify', 'establish', 'evaluate', 'autoMigrate', 'mode']) {
    await test('qualified old native ' + operation + ' refuses namespaced state without writes', async () => {
      const f = await seedLayout(temporary, graph), before = fs.readFileSync(path.join(f.dir, 'state.json'));
      const m = fs.readFileSync(path.join(f.dir, 'ledger-anchors.json'));
      const run = () => ({ load: () => old.runtime.loadPolicyState(f.root), verify: () => old.runtime.verifyPolicyLedger(f.root),
        establish: () => old.runtime.verifyPolicyLedger(f.root, { establishAnchor: true }),
        evaluate: () => old.runtime.evaluatePolicyRequest(request(), f.root),
        autoMigrate: () => old.runtime.autoMigratePolicyStateIfNeeded(f.root), mode: () => old.runtime.setPolicyMode('observe', f.root) })[operation]();
      await assert.rejects(async () => run(), /unsupported-policy-state-version/);
      assert.deepEqual(fs.readFileSync(path.join(f.dir, 'state.json')), before);
      assert.deepEqual(fs.readFileSync(path.join(f.dir, 'ledger-anchors.json')), m);
    });
  }
  for (const boundary of ['tail-1.json', 'state.json', 'state.anchor.json', 'ledger-anchors.json']) {
    for (const when of ['before', 'after']) await test('native publication interruption ' + when + ' ' + boundary, async () => {
      const f = await seedLayout(temporary, graph), originalRename = fs.renameSync;
      const destination = path.join(boundary === 'tail-1.json' ? f.epochDir : boundary === 'state.anchor.json' ? f.trust : f.dir, boundary);
      let stopped = false, evaluated = 0;
      fs.renameSync = (from, to) => {
        if (!stopped && to === destination) {
          stopped = true; if (when === 'after') originalRename(from, to); throw Error('injected-publication-stop');
        }
        return originalRename(from, to);
      };
      syncBuiltinESMExports();
      try {
        await assert.rejects(graph.runtime.withPolicyTransaction(f.root, engine => {
          evaluated++; return engine.evaluate(request());
        }), /injected-publication-stop/);
      } finally { fs.renameSync = originalRename; syncBuiltinESMExports(); }
      assert(stopped); assert.equal(evaluated, 1);
      const pairIncomplete = boundary === 'state.json' && when === 'after'
        || boundary === 'state.anchor.json' && when === 'before';
      if (pairIncomplete) {
        await assert.rejects(graph.runtime.verifyPolicyLedger(f.root, { full: true }), /state-authentication/);
        await assert.rejects(graph.runtime.withPolicyTransaction(f.root, () => { evaluated++; }), /state-authentication/);
        assert.equal(evaluated, 1); return;
      }
      const committed = boundary === 'state.anchor.json' && when === 'after' || boundary === 'ledger-anchors.json';
      const tailFile = path.join(f.epochDir, 'tail-1.json');
      const tail = fs.existsSync(tailFile) ? fs.readFileSync(tailFile) : undefined;
      const verified = await graph.runtime.verifyPolicyLedger(f.root, { full: true });
      assert(verified.valid, JSON.stringify(verified)); assert.equal(verified.length, committed ? 4 : 3);
      assert.equal(evaluated, 1, 'publication settlement never invokes the failed request');
      if (tail) {
        const retained = committed ? tailFile : path.join(f.epochDir, 'uncommitted-' + hash(tail) + '.json');
        assert.deepEqual(fs.readFileSync(retained), tail, 'exact original timestamp/event/body survives recovery');
      }
    });
  }
  for (const damage of ['base-interior', 'missing-base', 'manifest-owner', 'state-HMAC', 'missing-key', 'mirror-future']) {
    await test('actual native authority refuses ' + damage + ' before operation', async () => {
      const f = await seedLayout(temporary, graph), base = path.join(f.epochDir, 'base-v1.json');
      if (damage === 'base-interior') fs.writeFileSync(base, fs.readFileSync(base, 'utf8').replace('"append"', '"tamper"'));
      if (damage === 'missing-base') fs.unlinkSync(base);
      if (damage === 'manifest-owner') { const m = f.json('ledger-anchors.json'); m.owner = 'a'.repeat(64); f.put('ledger-anchors.json', codec.encode(m)); }
      if (damage === 'state-HMAC') { const e = f.json('state.json'); e.mode = 'legacy'; f.put('state.json', e); }
      if (damage === 'missing-key') fs.unlinkSync(path.join(f.trust, 'anchor.key'));
      if (damage === 'mirror-future') { const m = f.json('ledger-anchor-head.json', f.trust); m.seq += 20; f.put('ledger-anchor-head.json', m, f.trust); }
      const before = fs.readFileSync(path.join(f.dir, 'state.json')); let evaluated = 0;
      await assert.rejects(graph.runtime.withPolicyTransaction(f.root, () => { evaluated++; }));
      assert.equal(evaluated, 0); assert.deepEqual(fs.readFileSync(path.join(f.dir, 'state.json')), before);
      await assert.rejects(graph.runtime.verifyPolicyLedger(f.root, { full: true, establishAnchor: true }));
      assert.deepEqual(fs.readFileSync(path.join(f.dir, 'state.json')), before, 'establish cannot erase a layout refusal');
    });
  }
  await test('same ledger metadata update keeps exact selected tail and bounded descriptor custody', async () => {
    const f = await seedLayout(temporary, graph, 5), tail = fs.readFileSync(path.join(f.epochDir, 'tail-0.json'));
    const opened = fs.openSync, closed = fs.closeSync, descriptors = new Set(); let peak = 0;
    fs.openSync = (...args) => { const fd = opened(...args); descriptors.add(fd); peak = Math.max(peak, descriptors.size); return fd; };
    fs.closeSync = fd => { descriptors.delete(fd); return closed(fd); }; syncBuiltinESMExports();
    try { await graph.runtime.setPolicyMode('observe', f.root); }
    finally { fs.openSync = opened; fs.closeSync = closed; syncBuiltinESMExports(); }
    assert.equal(descriptors.size, 0); assert(peak <= 8, 'peak descriptors: ' + peak);
    assert.deepEqual(fs.readFileSync(path.join(f.epochDir, 'tail-0.json')), tail);
    assert.equal(f.json('state.json').mode, 'observe'); assert((await graph.runtime.verifyPolicyLedger(f.root, { full: true })).valid);
  });
  await test('native full receipt audit still finds interior archive tampering', async () => {
    const f = await seedLayout(temporary, graph, 8), archive = path.join(f.dir, 'receipts.ledger.jsonl');
    const lines = fs.readFileSync(archive, 'utf8').trimEnd().split('\n'); assert(lines.length > 2);
    const value = JSON.parse(lines[0]); value.payload.request.identity.id = 'changed'; lines[0] = JSON.stringify(value);
    fs.writeFileSync(archive, lines.join('\n') + '\n');
    const result = await graph.runtime.verifyPolicyLedger(f.root, { full: true });
    assert.equal(result.valid, false); assert.match(result.error, /hash|archive|receipt/);
  });
  const races = ['entry', 'metadata'].flatMap(operation => ['state', 'anchor'].flatMap(phase =>
    ['manifest', 'base'].map(dependency => ({ operation, phase, dependency }))));
  races.push(...['base', 'proposed-tail'].map(dependency => ({ operation: 'entry', phase: 'manifest', dependency })),
    ...['entry', 'metadata'].map(operation => ({ operation, phase: 'retry', dependency: 'manifest' })));
  for (const { operation, phase, dependency } of races) {
    await test('native ' + operation + ' rechecks ' + dependency + ' at ' + phase + ' publication', async () => {
      const f = await seedLayout(temporary, graph), stateFile = path.join(f.dir, 'state.json');
      const anchorFile = path.join(f.trust, 'state.anchor.json'), manifestFile = path.join(f.dir, 'ledger-anchors.json');
      const before = new Map([stateFile, anchorFile, manifestFile].map(file => [file, fs.readFileSync(file)]));
      const target = phase === 'anchor' ? anchorFile : phase === 'manifest' ? manifestFile : stateFile;
      const change = dependency === 'manifest' ? manifestFile : path.join(f.epochDir,
        dependency === 'base' ? 'base-v1.json' : 'tail-1.json');
      const open = fs.openSync, close = fs.closeSync, sync = fs.fsyncSync, rename = fs.renameSync;
      const names = new Map(); let changed = false, targetRenames = 0;
      function exchange() {
        const temp = path.join(path.dirname(change), 'race-exchange');
        fs.writeFileSync(temp, fs.readFileSync(change), { mode: 0o600 }); rename(temp, change); changed = true;
      }
      fs.openSync = (...args) => { const fd = open(...args); names.set(fd, args[0]); return fd; };
      fs.closeSync = fd => { names.delete(fd); return close(fd); };
      fs.fsyncSync = fd => {
        sync(fd);
        const name = names.get(fd);
        if (!changed && phase !== 'retry' && typeof name === 'string'
            && path.basename(name).startsWith('rsp-layout-') && name.endsWith('.tmp')) {
          // Owned synthetic candidate bytes identify the native publication;
          // the reviewed writer deliberately uses non-destination temp names.
          const body = Buffer.alloc(fs.fstatSync(fd).size); fs.readSync(fd, body, 0, body.length, 0);
          const value = JSON.parse(body), actual = value.version === codec.STATE ? 'state'
            : value.version === codec.FORMAT && value.base && value.tail ? 'manifest'
              : path.dirname(name) === f.trust && value.authentication ? 'anchor' : undefined;
          if (actual === phase) exchange();
        }
      };
      fs.renameSync = (from, to) => {
        if (to === target) {
          targetRenames++;
          if (phase === 'retry' && !changed) { exchange(); throw Object.assign(Error('native transient rename'), { code: 'EBUSY' }); }
        }
        return rename(from, to);
      }; syncBuiltinESMExports();
      try {
        await assert.rejects(operation === 'entry' ? graph.runtime.evaluatePolicyRequest(request(), f.root)
          : graph.runtime.setPolicyMode('observe', f.root), /changed|source|identity/);
      } finally { fs.openSync = open; fs.closeSync = close; fs.fsyncSync = sync; fs.renameSync = rename; syncBuiltinESMExports(); }
      assert(changed); assert.equal(targetRenames, phase === 'retry' ? 1 : 0, 'dependency refusal precedes the next native rename');
      assert.deepEqual(fs.readFileSync(target), before.get(target));
      assert.deepEqual(fs.readFileSync(manifestFile), before.get(manifestFile));
      if (phase === 'state' || phase === 'retry') assert.deepEqual(fs.readFileSync(anchorFile), before.get(anchorFile));
      // A refused HMAC/M publication can follow an earlier state write. Those
      // uncertain effects are retained; the test never rolls back or replays.
    });
  }
  assert.equal(cases, 36);
  console.log('PASS native anchor layout: ' + cases + ' cases');
} finally {
  for (const key of Object.keys(process.env)) if (!(key in prior)) delete process.env[key];
  Object.assign(process.env, prior); fs.rmSync(temporary, { recursive: true, force: true });
}
