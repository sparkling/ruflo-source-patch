import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import { materializeNative, request } from './fixtures/ruflo-policy-anchor-layout/native-graph.mjs';
const temporary = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'rsp-layout-maintenance-'))), prior = { ...process.env };
Object.assign(process.env, { RUFLO_SOURCE_PATCH_HOME: temporary, HOME: temporary, XDG_CONFIG_HOME: path.join(temporary, 'config'),
  RUFLO_GLOBAL_ROOT: path.join(temporary, 'global'), RUFLO_NPX_ROOT: path.join(temporary, 'npx'), RSP_NO_SELF_UPDATE: '1',
  RSP_NO_LAUNCHCTL: '1', RSP_NO_STALE_WRITER_KILL: '1', CLAUDE_FLOW_POLICY_LEDGER_RETENTION: '2' });
delete process.env.CLAUDE_PLUGIN_ROOT; delete process.env.CLAUDE_FLOW_POLICY_SIGNING_KEY; delete process.env.CLAUDE_FLOW_POLICY_KEY_ID;
const sha = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
let cases = 0;
async function test(name, action) { await action(); cases++; console.log('PASS ' + name); }
const put = (file, value) => fs.writeFileSync(file, JSON.stringify(value, null, 2) + '\n', { mode: 0o600 });
try {
  const patcher = await import('../lib/ruflo-policy-anchor-copy/patcher.mjs');
  const { ANCHOR_MEMBERS } = await import('../lib/ruflo-policy-anchor-copy/layout-profile.mjs');
  const state = await import('../lib/cwd/state.mjs'), composition = await import('../lib/plugin-compose.mjs');
  const api = await import('../lib/ruflo-policy-anchor-copy/layout-maintenance.mjs');
  const packageRoot = path.join(temporary, 'global/@claude-flow/cli'); materializeNative(packageRoot);
  const members = ANCHOR_MEMBERS.map(member => path.join(packageRoot, 'dist/src', member));
  state.addPluginTargets([patcher.NAME]);
  const installed = composition.applyComposed([patcher.NAME], { files: new Set(members) });
  assert.equal(installed.errors + installed.incomplete, 0, JSON.stringify(installed));
  const runtime = await import(pathToFileURL(members[2])), root = fs.mkdtempSync(path.join(temporary, 'owner-'));
  await runtime.setPolicyMode('enforce', root); await runtime.evaluatePolicyRequest(request(), root);
  const statePath = path.join(root, '.claude-flow/policy/state.json'), logPath = path.join(root, '.claude-flow/policy/ledger-anchors.json');
  const original = [fs.readFileSync(statePath), fs.readFileSync(logPath)];
  let inspection;
  await test('native format inspection binds source and owner under locks without format mutation', async () => {
    inspection = await api.inspectAnchorLayout(packageRoot, root);
    assert.equal(inspection.status.format, 'native-v1'); assert.equal(inspection.source.length, 1);
    assert.equal(inspection.source[0].files.length, 18);
    assert.deepEqual([fs.readFileSync(statePath), fs.readFileSync(logPath)], original);
    assert.equal(state.readState().dataFormatRequirements, undefined);
  });
  async function expected(action, mutate = () => {}) {
    const observed = await api.inspectAnchorLayout(packageRoot, root);
    const receipt = path.join(temporary, crypto.randomUUID() + '.json');
    put(receipt, { schema: 'rsp-anchor-layout-custody/v1', action, root,
      packageRoots: observed.source.map(row => row.root), affectedCallsSettled: true,
      unresolvedPolicyEffects: false, maintenanceWindowHeld: true });
    const value = { ...observed, schema: 'rsp-anchor-layout-maintenance/v1', action,
      custody: { path: receipt, sha256: sha(fs.readFileSync(receipt)) } };
    mutate(value, receipt); const file = path.join(temporary, crypto.randomUUID() + '.json'); put(file, value); return file;
  }
  const noFormatEffects = () => {
    assert.deepEqual([fs.readFileSync(statePath), fs.readFileSync(logPath)], original);
    assert(!fs.readdirSync(path.dirname(statePath)).some(name => name.startsWith('anchor-epoch-')));
    assert.equal(state.readState().dataFormatRequirements, undefined);
  };
  for (const failure of ['schema', 'action', 'root', 'trust', 'source-hash', 'source-identity', 'status', 'custody-hash', 'calls-live', 'effects-unknown', 'window-closed']) {
    await test('maintenance refuses ' + failure + ' before adoption or data effects', async () => {
      const file = await expected('convert', (e, receipt) => {
        if (failure === 'schema') e.schema = 'other';
        if (failure === 'action') e.action = 'reverse';
        if (failure === 'root') e.rootIdentity += 'changed';
        if (failure === 'trust') e.trustIdentity += 'changed';
        if (failure === 'source-hash') e.source[0].files[0].sha256 = 'a'.repeat(64);
        if (failure === 'source-identity') e.source[0].files[0].identity += 'changed';
        if (failure === 'status') e.status.stateDigest = 'a'.repeat(64);
        if (failure === 'custody-hash') e.custody.sha256 = 'a'.repeat(64);
        if (['calls-live', 'effects-unknown', 'window-closed'].includes(failure)) {
          const c = JSON.parse(fs.readFileSync(receipt));
          if (failure === 'calls-live') c.affectedCallsSettled = false;
          if (failure === 'effects-unknown') c.unresolvedPolicyEffects = true;
          if (failure === 'window-closed') c.maintenanceWindowHeld = false;
          put(receipt, c); e.custody.sha256 = sha(fs.readFileSync(receipt));
        }
      });
      await assert.rejects(api.maintainAnchorLayout('convert', file)); noFormatEffects();
    });
  }
  await test('capacity is checked before prepared adoption and before a base copy', async () => {
    const file = await expected('convert'), originalStatfs = fs.statfsSync;
    fs.statfsSync = () => ({ bavail: 0n, bsize: 4096n });
    try { await assert.rejects(api.maintainAnchorLayout('convert', file), /insufficient-capacity/); }
    finally { fs.statfsSync = originalStatfs; }
    noFormatEffects();
  });
  await test('expectation file replacement during import is refused', async () => {
    const file = await expected('convert'), originalRead = fs.readFileSync; let replaced = false;
    fs.readFileSync = (...args) => {
      const value = originalRead(...args);
      if (!replaced && typeof args[0] === 'number' && Buffer.isBuffer(value) && value.includes(Buffer.from('rsp-anchor-layout-maintenance/v1'))) {
        replaced = true; fs.writeFileSync(file + '.new', value, { mode: 0o600 }); fs.renameSync(file + '.new', file);
      }
      return value;
    };
    try { await assert.rejects(api.maintainAnchorLayout('convert', file), /changed-anchor-source|expectation-changed/); }
    finally { fs.readFileSync = originalRead; }
    assert(replaced); noFormatEffects();
  });
  const cli = new URL('../bin/cli.mjs', import.meta.url);
  const invoke = (action, file) => spawnSync(process.execPath, [cli.pathname, patcher.NAME, action, file], {
    encoding: 'utf8', env: process.env, maxBuffer: 1024 * 1024 });
  await test('actual named CLI converts only the explicit reviewed owner and keeps source bytes', async () => {
    const file = await expected('convert'), source = members.map(member => sha(fs.readFileSync(member)));
    const result = invoke('convert', file); assert.equal(result.status, 0, result.stderr + result.stdout);
    assert.equal(JSON.parse(result.stdout).result.status, 'active');
    assert.deepEqual(members.map(member => sha(fs.readFileSync(member))), source);
    assert.equal(state.readState().dataFormatRequirements[patcher.NAME].adoptions[0].status, 'active');
    assert.equal((await runtime.verifyPolicyLedger(root, { full: true })).valid, true);
  });
  await test('actual named CLI reverses with fresh exact native inspection and leaves history valid', async () => {
    const file = await expected('reverse'), result = invoke('reverse', file);
    assert.equal(result.status, 0, result.stderr + result.stdout);
    assert.equal(JSON.parse(result.stdout).result.status, 'reversed');
    assert.equal(state.readState().dataFormatRequirements[patcher.NAME].adoptions[0].status, 'reversed');
    assert.equal((await runtime.verifyPolicyLedger(root, { full: true })).valid, true);
  });
  await test('reversed native state advancing requires fresh native confirmation before removal', async () => {
    assert.equal(patcher.preflightOnRemove(state.readState()).ok, true);
    await runtime.evaluatePolicyRequest(request(), root);
    assert.equal(patcher.preflightOnRemove(state.readState()).ok, false);
    const selectedBefore = fs.readFileSync(state.STATE_PATH);
    assert.throws(() => state.removePluginTargets([patcher.NAME]), /fresh-native-confirmation/);
    assert.throws(() => state.retireTarget(patcher.NAME, { reason: 'unproved' }), /fresh-native-confirmation/);
    assert.deepEqual(fs.readFileSync(state.STATE_PATH), selectedBefore);
    const source = members.map(member => sha(fs.readFileSync(member))), stateBefore = fs.readFileSync(statePath), logBefore = fs.readFileSync(logPath);
    const file = await expected('confirm-reversal'), result = invoke('confirm-reversal', file);
    assert.equal(result.status, 0, result.stderr + result.stdout);
    assert.equal(patcher.preflightOnRemove(state.readState()).ok, true);
    assert.deepEqual(fs.readFileSync(statePath), stateBefore); assert.deepEqual(fs.readFileSync(logPath), logBefore);
    assert.deepEqual(members.map(member => sha(fs.readFileSync(member))), source);
  });
  for (const name of ['state.json', 'ledger-anchors.json']) await test('removal refuses a changed reversed ' + name, async () => {
    const file = path.join(root, '.claude-flow/policy', name), bytes = fs.readFileSync(file);
    fs.writeFileSync(file, Buffer.concat([bytes, Buffer.from('\n')]));
    assert.equal(patcher.preflightOnRemove(state.readState()).ok, false);
    fs.writeFileSync(file, bytes);
    assert.equal(patcher.preflightOnRemove(state.readState()).ok, true);
  });
  await test('malformed named CLI action refuses without installer/update effects', () => {
    const stateBefore = fs.readFileSync(state.STATE_PATH), source = members.map(member => sha(fs.readFileSync(member)));
    const result = invoke('convert', path.join(temporary, 'missing.json'));
    assert.equal(result.status, 1); assert.deepEqual(fs.readFileSync(state.STATE_PATH), stateBefore);
    assert.deepEqual(members.map(member => sha(fs.readFileSync(member))), source);
  });
  console.log('PASS anchor layout maintenance: ' + cases + ' cases');
} finally {
  for (const key of Object.keys(process.env)) if (!(key in prior)) delete process.env[key];
  Object.assign(process.env, prior); fs.rmSync(temporary, { recursive: true, force: true });
}
