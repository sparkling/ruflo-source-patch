import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { materializeNative, request, hash } from './fixtures/ruflo-policy-anchor-layout/native-graph.mjs';
const temporary = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'rsp-layout-framework-')));
const previous = { ...process.env };
Object.assign(process.env, { RUFLO_SOURCE_PATCH_HOME: temporary, HOME: temporary,
  XDG_CONFIG_HOME: path.join(temporary, 'config'), RUFLO_GLOBAL_ROOT: path.join(temporary, 'global'),
  RUFLO_NPX_ROOT: path.join(temporary, 'npx'), RSP_NO_SELF_UPDATE: '1', RSP_NO_LAUNCHCTL: '1',
  RSP_NO_STALE_WRITER_KILL: '1', CLAUDE_FLOW_POLICY_LEDGER_RETENTION: '2' });
delete process.env.CLAUDE_PLUGIN_ROOT; delete process.env.CLAUDE_FLOW_POLICY_SIGNING_KEY;
delete process.env.CLAUDE_FLOW_POLICY_KEY_ID;
let cases = 0;
async function test(name, action) { await action(); cases++; console.log('PASS ' + name); }
try {
  const patcher = await import('../lib/ruflo-policy-anchor-copy/patcher.mjs');
  const { ANCHOR_MEMBERS, qualifyAnchorPackage } = await import('../lib/ruflo-policy-anchor-copy/layout-profile.mjs');
  const { patchSource: ownerPatch, reverse: ownerReverse } = await import('../lib/ruflo-memory-owner/patcher.mjs');
  const { nativePolicyRuntimeSatisfied } = await import('../lib/policy-native-proof.mjs');
  const state = await import('../lib/cwd/state.mjs');
  const { createAnchorAdoption } = await import('../lib/ruflo-policy-anchor-copy/layout-adoption.mjs');
  const compose = await import('../lib/plugin-compose.mjs');
  const root = path.join(temporary, 'global/@claude-flow/cli'); materializeNative(root);
  const ownerFixture = JSON.parse(fs.readFileSync(new URL('./fixtures/ruflo-policy-anchor-layout/native-owner-3.82.1.json', import.meta.url)));
  for (const [name, row] of Object.entries(ownerFixture.files)) {
    assert.equal(hash(row.source), row.sha256);
    const file = path.join(root, name); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, row.source);
  }
  const members = ANCHOR_MEMBERS.map(name => path.join(root, 'dist/src', name));
  const native = members.map(file => fs.readFileSync(file, 'utf8'));
  const selected = [patcher.NAME], scope = { files: new Set(members) };
  const snapshot = () => members.map(file => ({ body: fs.readFileSync(file, 'utf8'),
    backup: fs.existsSync(file + '.rsp-backup') ? fs.readFileSync(file + '.rsp-backup', 'utf8') : null }));
  const clean = result => assert.equal(result.errors + result.incomplete, 0, JSON.stringify(result));
  await test('all four exact native members compose and invert with owner runtime/reader', () => {
    for (let i = 0; i < members.length; i++) {
      const supportsOwner = i === 0 || i === 2;
      for (const source of supportsOwner ? [native[i], ownerPatch(native[i]).next] : [native[i]]) {
        const result = patcher.patchSource(source); assert.deepEqual(result.missing, []);
        assert(patcher.isPatched(result.next)); assert.equal(patcher.reverse(result.next), source);
        assert.equal(patcher.patchSource(result.next).next, result.next);
        if (i === 2) assert(nativePolicyRuntimeSatisfied(result.next));
        const altered = result.next.replace('bounded-anchor-layout-v1', 'bounded-anchor-layout-foreign');
        assert(patcher.patchSource(altered).missing.length);
        if (i === 2) assert(!nativePolicyRuntimeSatisfied(altered));
      }
    }
  });
  for (const member of members) {
    await test('single-member selection closes the native bundle: ' + path.basename(member), () => {
      state.addPluginTargets(selected); const saved = fs.readFileSync(state.STATE_PATH);
      assert.deepEqual(snapshot(), native.map(body => ({ body, backup: null })));
      const result = compose.applyComposed(selected, { files: new Set([member]) }); clean(result);
      assert.equal(result.patched, 4);
      assert.deepEqual(snapshot(), native.map(body => ({ body: patcher.patchSource(body).next, backup: body })));
      assert.deepEqual(fs.readFileSync(state.STATE_PATH), saved);
      clean(compose.reconcile([], selected));
      assert.deepEqual(snapshot(), native.map(body => ({ body, backup: null })));
    });
  }
  await test('single-member closure stays within its physical CLI package', () => {
    const other = path.join(temporary, 'npx/other/node_modules/@claude-flow/cli'); materializeNative(other);
    const otherMembers = ANCHOR_MEMBERS.map(name => path.join(other, 'dist/src', name));
    const before = otherMembers.map(file => fs.readFileSync(file));
    try {
      clean(compose.applyComposed(selected, { files: new Set([members[2]]) }));
      assert(snapshot().every(row => patcher.isPatched(row.body)));
      for (let i = 0; i < otherMembers.length; i++) {
        assert.deepEqual(fs.readFileSync(otherMembers[i]), before[i]);
        assert(!fs.existsSync(otherMembers[i] + '.rsp-backup'));
      }
      clean(compose.reconcile([], selected));
    } finally { fs.rmSync(other, { recursive: true, force: true }); }
  });
  for (const member of [null, ...members]) {
    await test('failed selected shared owner protects all four members: ' + (member ? path.basename(member) : 'full scope'), () => {
      const both = ['ruflo-memory-owner', patcher.NAME]; state.addPluginTargets(both);
      const file = path.join(root, 'bin/cli.js'), original = fs.readFileSync(file);
      fs.writeFileSync(file, 'foreign owner-only native surface\n');
      const before = snapshot(), saved = fs.readFileSync(state.STATE_PATH);
      try {
        const result = compose.applyComposed(both, { files: new Set(member ? [member] : members) });
        assert(result.incomplete || result.errors, JSON.stringify(result)); assert.equal(result.patched, 0);
        assert(result.log.some(line => line.includes('ruflo-memory-owner') && line.includes('preflight')));
        assert.deepEqual(snapshot(), before); assert.deepEqual(fs.readFileSync(state.STATE_PATH), saved);
      } finally { fs.writeFileSync(file, original); }
      state.removePluginTargets(['ruflo-memory-owner']);
    });
  }
  for (const failure of ['missing-companion', 'foreign-companion', 'missing-selected-member']) {
    await test('single-member selection refuses ' + failure + ' without source, backup or state writes', () => {
      const file = members[3], original = fs.readFileSync(file);
      if (failure.startsWith('missing-')) fs.renameSync(file, file + '.held');
      else fs.writeFileSync(file, Buffer.concat([original, Buffer.from('\n// foreign companion\n')]));
      const observed = () => members.map(name => [name, fs.existsSync(name) ? fs.readFileSync(name) : null,
        fs.existsSync(name + '.rsp-backup') ? fs.readFileSync(name + '.rsp-backup') : null]);
      const before = observed(), saved = fs.readFileSync(state.STATE_PATH);
      try {
        const result = compose.applyComposed(selected, { files: new Set([members[failure === 'missing-selected-member' ? 3 : 2]]) });
        assert(result.incomplete || result.errors, JSON.stringify(result)); assert.equal(result.patched, 0);
        assert.deepEqual(observed(), before); assert.deepEqual(fs.readFileSync(state.STATE_PATH), saved);
      } finally {
        if (failure.startsWith('missing-')) fs.renameSync(file + '.held', file); else fs.writeFileSync(file, original);
      }
    });
  }
  for (const narrow of [true, false]) {
    await test('removed anchor owner retains shared refusal custody during ' + (narrow ? 'single orphan selection' : 'reconcile'), () => {
      const both = ['ruflo-memory-owner', patcher.NAME]; state.addPluginTargets(both);
      clean(compose.applyComposed(both, scope));
      const file = path.join(root, 'bin/cli.js'), original = fs.readFileSync(file);
      fs.writeFileSync(file, 'foreign owner-only native surface\n');
      const before = snapshot(), saved = fs.readFileSync(state.STATE_PATH);
      try {
        const result = narrow ? compose.applyComposed(['ruflo-memory-owner'], {
          files: new Set([members[1]]), removed: selected }) : compose.reconcile(['ruflo-memory-owner'], selected);
        assert(result.incomplete || result.errors, JSON.stringify(result));
        assert.equal(result.patched + result.restored, 0);
        assert.deepEqual(snapshot(), before); assert.deepEqual(fs.readFileSync(state.STATE_PATH), saved);
      } finally { fs.writeFileSync(file, original); }
      clean(compose.reconcile(['ruflo-memory-owner'], selected));
      clean(compose.reconcile([], ['ruflo-memory-owner'])); state.removePluginTargets(['ruflo-memory-owner']);
      assert.deepEqual(snapshot(), native.map(body => ({ body, backup: null })));
    });
  }
  await test('actual framework installs four members with pristine backups and no data conversion', () => {
    state.addPluginTargets(selected); clean(compose.applyComposed(selected, scope));
    assert.deepEqual(snapshot().map(row => row.backup), native);
    assert(snapshot().every(row => patcher.isPatched(row.body)));
    assert.equal(state.readState().dataFormatRequirements, undefined);
    assert.equal(compose.applyComposed(selected, scope).patched, 0);
  });
  await test('exact prior current/149/summary contribution upgrades without losing pristine', () => {
    for (const historical of [patcher.patchAuthenticatedCopy, patcher.historicalPatchSource, patcher.historicalSummaryPatchSource]) {
      for (let i = 0; i < 2; i++) fs.writeFileSync(members[i], historical(native[i]).next);
      clean(compose.applyComposed(selected, scope));
      assert.deepEqual(snapshot().map(row => row.backup), native);
    }
  });
  for (const firstRemoved of ['ruflo-memory-owner', patcher.NAME]) {
    await test('actual combined composition and ' + firstRemoved + ' removal preserve the surviving owner', () => {
      const both = ['ruflo-memory-owner', patcher.NAME]; state.addPluginTargets(both);
      clean(compose.applyComposed(both, scope));
      for (const i of [0, 2]) assert.equal(snapshot()[i].body, patcher.patchSource(ownerPatch(native[i]).next).next);
      assert.equal(compose.applyComposed(both, scope).patched, 0);
      const remaining = both.filter(name => name !== firstRemoved);
      clean(compose.reconcile(remaining, [firstRemoved]));
      if (firstRemoved === patcher.NAME) for (const i of [0, 2]) assert.equal(snapshot()[i].body, ownerPatch(native[i]).next);
      else assert(snapshot().every(row => patcher.isPatched(row.body)));
      clean(compose.reconcile([], remaining));
      assert.deepEqual(snapshot().map(row => row.body), native);
      state.removePluginTargets(['ruflo-memory-owner']); state.addPluginTargets(selected);
      clean(compose.applyComposed(selected, scope));
    });
  }
  for (const failure of ['unknown-runtime', 'partial-runtime', 'missing-command', 'missing-manifest', 'changed-engine', 'poisoned-backup', 'old-runtime']) {
    await test('whole bundle refuses ' + failure + ' without sibling writes', () => {
      const file = failure === 'changed-engine' ? path.join(root, 'node_modules/@claude-flow/security/dist/policy/engine.js')
        : failure === 'missing-command' ? members[3] : failure === 'missing-manifest' ? path.join(root, 'package.json')
          : failure === 'poisoned-backup' ? members[0] + '.rsp-backup' : members[2];
      const original = fs.readFileSync(file);
      if (failure.startsWith('missing-')) fs.renameSync(file, file + '.held');
      else fs.writeFileSync(file, failure === 'poisoned-backup' ? 'foreign pristine'
        : failure === 'old-runtime' ? JSON.parse(fs.readFileSync(new URL('./fixtures/ruflo-policy-ledger/3.56.3.json', import.meta.url))).files['policy-runtime.js']
          : failure === 'partial-runtime' ? original.toString().replace('rspLayoutLease?.check();', '') : Buffer.concat([original, Buffer.from('\n// foreign\n')]));
      const before = members.filter(name => fs.existsSync(name)).map(name => [name, fs.readFileSync(name)]);
      const result = compose.applyComposed(selected, scope); assert(result.incomplete || result.errors, JSON.stringify(result));
      for (const [name, body] of before) assert.deepEqual(fs.readFileSync(name), body);
      if (failure.startsWith('missing-')) fs.renameSync(file + '.held', file); else fs.writeFileSync(file, original);
    });
  }
  await test('real reconcile removes old-format source and preserves unrelated selection', () => {
    state.addPluginTargets(['brain-turn-status']); clean(compose.reconcile(['brain-turn-status'], selected));
    assert.deepEqual(snapshot().map(row => row.body), native);
    assert(state.readState().pluginTargets.includes('brain-turn-status'));
    clean(compose.applyComposed(selected, scope));
  });
  const runtime = await import(pathToFileURL(members[2]));
  const ledger = await import(pathToFileURL(members[1]));
  const project = fs.mkdtempSync(path.join(temporary, 'project-'));
  await runtime.setPolicyMode('enforce', project); await runtime.evaluatePolicyRequest(request(), project);
  const source = qualifyAnchorPackage(root, { nativeSource: patcher.nativeAnchorSource, installedSource: (_, text) => patcher.isPatched(text) });
  const verifySources = () => assert.deepEqual(qualifyAnchorPackage(root, {
    nativeSource: patcher.nativeAnchorSource, installedSource: (_, text) => patcher.isPatched(text) }), source);
  const adoptionForCurrent = async () => createAnchorAdoption({ root: project, trustRoot: fs.realpathSync(ledger.policyTrustRoot()), source,
    verifySources, expectedStatus: await runtime.rspPolicyAnchorLayout(project) });
  const expectedInput = await runtime.rspPolicyAnchorLayout(project), sourceInput = structuredClone(source);
  const originalExpected = structuredClone(expectedInput);
  const adoption = createAnchorAdoption({ root: project, trustRoot: fs.realpathSync(ledger.policyTrustRoot()), source: sourceInput,
    verifySources, expectedStatus: expectedInput });
  await test('adoption snapshots caller-owned source and native status expectations', () => {
    sourceInput[0].sha256 = 'a'.repeat(64); expectedInput.stateDigest = 'a'.repeat(64);
    adoption.verifyBefore(originalExpected);
    assert.throws(() => adoption.verifyBefore(expectedInput), /native-status-changed/);
  });
  await test('real framework adoption refuses mutation without its outer native lock', async () => {
    await assert.rejects(runtime.rspPolicyAnchorLayout(project, 'convert', adoption), /owned patch mutation lock/);
    assert.equal(state.readState().dataFormatRequirements, undefined);
    assert.equal(runtime.loadPolicyState(project).version, 2);
  });
  const release = state.acquirePatchMutationLock();
  try {
    await test('real durable prepared adoption precedes conversion and preserves unrelated state', async () => {
      const result = await runtime.rspPolicyAnchorLayout(project, 'convert', adoption); assert.equal(result.status, 'active');
      const s = state.readState(); assert.equal(s.dataFormatRequirements[patcher.NAME].adoptions[0].status, 'active');
      assert.deepEqual(s.dataFormatRequirements[patcher.NAME].adoptions[0].source, source);
      assert(s.pluginTargets.includes('brain-turn-status')); assert.equal((await runtime.verifyPolicyLedger(project, { full: true })).valid, true);
    });
    for (const action of ['reconcile', 'remove-selection', 'retire', 'drop-field', 'forge-reversal']) {
      await test('active adoption guards ' + action + ' and retains exact source/selection', () => {
        const before = snapshot(), saved = fs.readFileSync(state.STATE_PATH), s = state.readState();
        if (action === 'reconcile') { const result = compose.reconcile([], selected); assert(result.errors); }
        if (action === 'remove-selection') assert.throws(() => state.removePluginTargets(selected), /requires-source-capability/);
        if (action === 'retire') assert.throws(() => state.retireTarget(patcher.NAME, { reason: 'unproved' }), /requires-source-capability/);
        if (action === 'drop-field') { delete s.dataFormatRequirements; state.writeState(s); assert(state.readState().dataFormatRequirements); }
        if (action === 'forge-reversal') {
          s.dataFormatRequirements[patcher.NAME].adoptions[0].status = 'reversed';
          assert.throws(() => state.writeState(s), /invalid-anchor|owned-adoption/);
        }
        assert.deepEqual(snapshot(), before);
        if (action !== 'drop-field') assert.deepEqual(fs.readFileSync(state.STATE_PATH), saved);
      });
    }
    await test('explicit real reversal permits exact source inverse and retains adoption evidence', async () => {
      const result = await runtime.rspPolicyAnchorLayout(project, 'reverse', await adoptionForCurrent()); assert.equal(result.status, 'reversed');
      assert.equal(state.readState().dataFormatRequirements[patcher.NAME].adoptions[0].status, 'reversed');
      clean(compose.reconcile(['brain-turn-status'], selected)); state.removePluginTargets(selected);
      assert.deepEqual(snapshot().map(row => row.body), native);
      assert.equal((await runtime.rspPolicyAnchorLayout(project)).requiresCapability, false);
    });
  } finally { release(); }
  console.log('PASS anchor layout framework: ' + cases + ' cases');
} finally {
  for (const key of Object.keys(process.env)) if (!(key in previous)) delete process.env[key];
  Object.assign(process.env, previous); fs.rmSync(temporary, { recursive: true, force: true });
}
