import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';

const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'rsp-swarm-lifetime-')));
process.env.RUFLO_SOURCE_PATCH_HOME = path.join(root, 'patch-home');
process.env.RUFLO_GLOBAL_ROOT = path.join(root, 'global');
process.env.RUFLO_NPX_ROOT = path.join(root, 'npx');
process.env.RSP_CODEX_HOME = path.join(root, '.codex');
process.env.RSP_RUVNET_BRAIN_HOME = path.join(root, 'absent-brain');
const patch = await import('../lib/ruflo-swarm-lifetime/patcher.mjs');
const compose = await import('../lib/plugin-compose.mjs');

const native = fs.readFileSync(new URL('./fixtures/ruflo-swarm-lifetime.js', import.meta.url), 'utf8');
const legacy = fs.readFileSync(new URL('./fixtures/ruflo-swarm-lifetime-legacy.js', import.meta.url), 'utf8');
const records = fs.readFileSync(new URL('./fixtures/ruflo-native-record-store.js', import.meta.url), 'utf8');
const identifier = fs.readFileSync(new URL('./fixtures/ruflo-native-identifier.js', import.meta.url), 'utf8');
const dispatcher = fs.readFileSync(new URL('./fixtures/ruflo-swarm-native-dispatch.js', import.meta.url), 'utf8');
const fixed = patch.patchSource(native);
assert.deepEqual(fixed.missing, []); assert(patch.isPatched(fixed.next));
assert.equal(patch.reverse(fixed.next), native); assert.equal(patch.patchSource(fixed.next).next, fixed.next);
const legacyFixed = patch.patchSource(legacy);
assert.deepEqual(legacyFixed.missing, []); assert(patch.isPatched(legacyFixed.next));
assert.equal(patch.reverse(legacyFixed.next), legacy); assert.equal(patch.patchSource(legacyFixed.next).next, legacyFixed.next);
assert.equal(patch.nativeRecoverySupported(native), true); assert.equal(patch.nativeRecoverySupported(legacy), false);
// Exact released 3.85.6 reconciliation, independent of our prevention overlay.
const nativePrevention = `function reconcileOrphanSwarms(store) {
    let reconciled = 0;
    const nowIso = new Date().toISOString();
    for (const swarm of Object.values(store.swarms)) {
        if (swarm.status !== 'running')
            continue;
        let orphanReason = null;
        if (typeof swarm.pid === 'number' && !isPidAlive(swarm.pid)) {
            orphanReason = \`host process \${swarm.pid} exited\`;
        }
        if (orphanReason) {
            swarm.status = 'terminated';
            swarm.terminationReason = orphanReason;
            swarm.updatedAt = nowIso;
            reconciled++;
        }
    }
    return reconciled;
}`;
const modern = process.env.RSP_SWARM_FIXTURE_SOURCE
  ? fs.readFileSync(process.env.RSP_SWARM_FIXTURE_SOURCE, 'utf8')
  : native.replace(/function reconcileOrphanSwarms\(store\) \{[\s\S]*?\n\}/, nativePrevention);
const modernFixed = patch.patchSource(modern);
assert.deepEqual(modernFixed.missing, []); assert(patch.nativeRecoverySupported(modern));
assert(patch.isPatched(modernFixed.next)); assert.equal(patch.reverse(modernFixed.next), modern);
assert.equal(patch.patchSource(modernFixed.next).next, modernFixed.next);
assert(modernFixed.next.includes(nativePrevention), 'native prevention remains byte-identical');
assert(patch.patchSource(modern.replace('typeof swarm.pid === \'number\' && !isPidAlive(swarm.pid)', 'true')).missing.length);
assert(!legacyFixed.next.includes('swarm_recover'), 'no recovery on legacy read-error-as-empty store');
assert(patch.patchSource(legacy.replace('return e.code === \'EPERM\';', 'return false;')).missing.length);
for (const source of [native + native, native.replace('pid: config.trackHostProcess === true', 'pid: config.unknown === true'),
  fixed.next.replace('writeCompleted = true;', 'writeCompleted = false;')]) {
  assert(patch.patchSource(source).missing.length); assert.equal(patch.reverse(source), source);
}
const normalize = x => JSON.parse(JSON.stringify(x));
let serial = 0;
function context(source = process.env.RSP_SWARM_FIXTURE_SOURCE ? modernFixed.next : fixed.next) {
  const dir = path.join(root, String(serial++)); fs.mkdirSync(path.join(dir, '.claude-flow/swarm'), { recursive: true });
  const file = path.join(dir, '.claude-flow/swarm/swarm-state.json');
  const calls = { reads: 0, writes: 0, renames: 0, pid: [], agents: 0 }; let fault;
  const io = { ...fs,
    readFileSync(...args) {
      calls.reads++;
      if (fault === 'read' || fault === 'readback' && calls.renames)
        throw Object.assign(Error('injected read failure'), { code: 'EACCES' });
      return fs.readFileSync(...args);
    },
    writeFileSync(...args) {
      calls.writes++;
      if (fault === 'write') throw Object.assign(Error('injected write failure'), { code: 'ENOSPC' });
      return fs.writeFileSync(...args);
    },
    renameSync(...args) {
      if (fault === 'rename') throw Object.assign(Error('injected rename failure'), { code: 'EIO' });
      fs.renameSync(...args); calls.renames++;
      if (fault === 'readback-drift') {
        const value = JSON.parse(fs.readFileSync(file, 'utf8')); value.concurrent = 'foreign change';
        fs.writeFileSync(file, JSON.stringify(value));
      }
    },
    openSync(...args) {
      if (fault === 'lock') throw Object.assign(Error('injected lock refusal'), { code: 'EACCES' });
      return fs.openSync(...args);
    },
  };
  const box = vm.createContext({ ...io, ...path, createHash, Buffer, Date, Math, Int32Array, SharedArrayBuffer, Atomics,
    process: { pid: process.pid, kill(pid, signal) {
      assert.equal(signal, 0); calls.pid.push(pid);
      if (pid === 42) return;
      throw Object.assign(Error('synthetic PID'), { code: pid === 43 ? 'EPERM' : 'ESRCH' });
    } },
    getProjectCwd: () => dir, noteFirstAgentRun() {},
    fixtureAgents: { getLiveAgentIds: () => [], agentTools: [{ name: 'agent_terminate', handler() { calls.agents++; throw Error('no author calls'); } }] },
  });
  const declarations = text => text.replace(/^import .*\n/gm, '').replaceAll('export ', '');
  vm.runInContext(declarations(records) + '\n' + declarations(identifier) + '\n' + declarations(source)
    .replaceAll("await import('./agent-tools.js')", 'fixtureAgents')
    + '\nglobalThis.native = {loadSwarmStore,saveSwarmStore,reconcileOrphanSwarms,swarmTools};', box);
  return { file, calls, native: box.native, setFault(value) { fault = value; },
    seed(value) { fs.writeFileSync(file, typeof value === 'string' ? value : JSON.stringify(value)); },
    read() { return JSON.parse(fs.readFileSync(file, 'utf8')); },
    recover(input) { return box.native.swarmTools.find(x => x.name === 'swarm_recover').handler(input); },
  };
}
const oldTime = () => new Date(Date.now() - 25 * 3600000).toISOString();
const running = id => ({ swarmId: id, status: 'running', agents: ['original-agent'], tasks: ['original-task'],
  createdAt: '2026-01-01T00:00:00.000Z', updatedAt: oldTime(), config: { arbitrary: { keep: true } }, unknown: ['unchanged', { value: 'λ' }] });
const eligible = id => ({ ...running(id), status: 'terminated', terminationReason: 'no pid recorded and heartbeat is 25h stale' });
const store = (record, other = {}) => ({ version: '3.0.0', unknownTop: { preserve: 7 }, swarms: { [record.swarmId]: record, ...other } });
const applyArgs = preview => ({ swarmId: preview.swarmId, dryRun: false,
  expectedUpdatedAt: preview.updatedAt, expectedRecordSha256: preview.recordSha256 });
try {
  for (const source of [modern, modernFixed.next]) {
    const c = context(source); c.seed(store(running('native-untracked')));
    assert.equal(c.native.loadSwarmStore().swarms['native-untracked'].status, 'running');
    assert.equal(c.calls.writes, 0); assert.deepEqual(c.calls.pid, []);
  }
  const modernRecovery = context(modernFixed.next);
  modernRecovery.seed(store(eligible('old-ttl')));
  const modernPreview = modernRecovery.recover({ swarmId: 'old-ttl' });
  assert(modernPreview.eligible && modernPreview.dryRun);
  assert(modernRecovery.recover(applyArgs(modernPreview)).applied);
  assert.equal(modernRecovery.read().swarms['old-ttl'].status, 'running');
  assert.equal(modernRecovery.calls.writes, 1); assert.equal(modernRecovery.calls.agents, 0);
  const original = context(native), current = context();
  original.seed(store(running('swarm-a'))); current.seed(store(running('swarm-a')));
  assert.equal(original.native.loadSwarmStore().swarms['swarm-a'].status, 'terminated', 'native false expiry reproduced');
  assert.equal(current.native.loadSwarmStore().swarms['swarm-a'].status, 'running');
  assert.equal(current.calls.writes, 0, 'old untracked lifetime is not mutated by read');
  const old = context(legacy), correctedOld = context(legacyFixed.next);
  old.seed(store(running('legacy'))); correctedOld.seed(store(running('legacy')));
  assert.equal(old.native.loadSwarmStore().swarms.legacy.status, 'terminated');
  assert.equal(correctedOld.native.loadSwarmStore().swarms.legacy.status, 'running');
  assert.equal(correctedOld.calls.writes, 0);
  assert(!correctedOld.native.swarmTools.some(x => x.name === 'swarm_recover'));
  const tracked = context(); tracked.seed(store(running('untracked'), {
    live: { ...running('live'), pid: 42 }, permission: { ...running('permission'), pid: 43 }, dead: { ...running('dead'), pid: 44 },
  }));
  const reconciled = tracked.native.loadSwarmStore();
  assert.equal(reconciled.swarms.dead.status, 'terminated');
  assert.equal(reconciled.swarms.dead.terminationReason, 'host process 44 exited');
  for (const id of ['untracked', 'live', 'permission']) assert.equal(reconciled.swarms[id].status, 'running');
  const nativeTracked = context(process.env.RSP_SWARM_FIXTURE_SOURCE ? modern : native);
  nativeTracked.seed(store(running('untracked'), {
    live: { ...running('live'), pid: 42 }, permission: { ...running('permission'), pid: 43 }, dead: { ...running('dead'), pid: 44 },
  }));
  nativeTracked.native.loadSwarmStore();
  assert.deepEqual(tracked.calls.pid, nativeTracked.calls.pid, 'retain native tracked-PID recheck/lock sequence');
  const initialized = context();
  const init = await initialized.native.swarmTools.find(x => x.name === 'swarm_init').handler({});
  assert(init.success); assert(!Object.hasOwn(initialized.read().swarms[init.swarmId], 'pid'));

  const ctx = context(), originalRecord = eligible('swarm-original');
  const other = { ...running('other'), pid: 44 }; ctx.seed(store(originalRecord, { other }));
  const frozen = fs.readFileSync(ctx.file), preview = ctx.recover({ swarmId: 'swarm-original' });
  assert(preview.success && preview.eligible && preview.dryRun && !preview.applied);
  assert.equal(preview.recordSha256, createHash('sha256').update(JSON.stringify(originalRecord)).digest('hex'));
  assert.deepEqual(fs.readFileSync(ctx.file), frozen); assert.equal(ctx.calls.writes, 0); assert.deepEqual(ctx.calls.pid, []);
  const recovered = ctx.recover(applyArgs(preview));
  assert(recovered.success && recovered.applied); assert.equal(typeof recovered?.then, 'undefined', 'no await in recovery');
  const after = ctx.read(), changed = after.swarms['swarm-original'];
  assert.equal(changed.status, 'running'); assert.equal(changed.terminationReason, undefined);
  assert.equal(changed.ttlRecovery.terminationReason, originalRecord.terminationReason);
  assert.equal(changed.ttlRecovery.terminatedAt, originalRecord.updatedAt);
  assert.equal(changed.ttlRecovery.previousRecordSha256, preview.recordSha256);
  assert.equal(changed.ttlRecovery.recoveredAt, changed.updatedAt);
  const preserved = value => { const out = normalize(value); for (const k of ['status','updatedAt','terminationReason','ttlRecovery']) delete out[k]; return out; };
  assert.deepEqual(preserved(changed), preserved(originalRecord)); assert.deepEqual(after.swarms.other, other);
  assert.deepEqual(after.unknownTop, { preserve: 7 }); assert.equal(ctx.calls.writes, 1); assert.deepEqual(ctx.calls.pid, []);
  assert.equal(ctx.recover(applyArgs(preview)).success, false); assert.equal(ctx.calls.writes, 1);
  const shutdown = await ctx.native.swarmTools.find(x => x.name === 'swarm_shutdown').handler({ swarmId: 'swarm-original' });
  assert(shutdown.success); assert.equal(ctx.read().swarms['swarm-original'].terminationReason, undefined);
  assert.equal(ctx.recover({ swarmId: 'swarm-original' }).success, false, 'subsequent explicit shutdown is never revived');
  assert.equal(ctx.calls.agents, 0);

  for (const change of [{ status: 'running' }, { terminationReason: 'explicit shutdown' }, { terminationReason: 'host process 44 exited' },
    { pid: null }, { pid: 0 }, { pid: 42 }, { ttlRecovery: null }, { ttlRecovery: {} },
    { updatedAt: 'invalid' }, { terminationReason: 'no pid recorded and heartbeat is 23h stale' }]) {
    const c = context(); c.seed(store({ ...eligible('swarm-x'), ...change }));
    const before = fs.readFileSync(c.file); assert.equal(c.recover({ swarmId: 'swarm-x' }).success, false);
    assert.deepEqual(fs.readFileSync(c.file), before); assert.equal(c.calls.writes, 0);
  }
  for (const input of [undefined, {}, { swarmId: '' }, { swarmId: '../other' }, { swarmId: 'x;exit' },
    { swarmId: 'x', dryRun: 'false' }, { swarmId: 'x', force: true }, { swarmId: 'x', status: 'running' },
    { swarmId: 'x', agents: [] }, { swarmId: 'x', dryRun: false },
    { swarmId: 'x', dryRun: false, expectedUpdatedAt: 'x', expectedRecordSha256: 'invalid' }]) {
    const c = context(); assert.equal(c.recover(input).success, false); assert.equal(c.calls.reads + c.calls.writes, 0);
  }
  for (const record of [null, [], { ...eligible('swarm-y'), swarmId: 'different' }]) {
    const c = context(); c.seed({ swarms: { 'swarm-y': record } });
    assert.equal(c.recover({ swarmId: 'swarm-y' }).success, false); assert.equal(c.calls.writes, 0);
  }
  const missing = context(); assert.equal(missing.recover({ swarmId: 'missing' }).success, false); assert(!fs.existsSync(missing.file));
  for (const change of [{ expectedUpdatedAt: '2026-01-01T00:00:00Z' }, { expectedRecordSha256: '0'.repeat(64) }]) {
    const c = context(); c.seed(store(eligible('swarm-x'))); const p = c.recover({ swarmId: 'swarm-x' });
    assert.equal(c.recover({ ...applyArgs(p), ...change }).success, false); assert.equal(c.calls.writes, 0);
  }
  const stale = context(); stale.seed(store(eligible('swarm-x'))); const p = stale.recover({ swarmId: 'swarm-x' });
  const edited = stale.read(); edited.swarms['swarm-x'].unknown.push('new'); stale.seed(edited);
  assert.equal(stale.recover(applyArgs(p)).success, false); assert.deepEqual(stale.read(), edited);

  for (const fault of ['read', 'lock', 'write', 'rename', 'readback', 'readback-drift']) {
    const c = context(); c.seed(store(eligible('swarm-x'))); const before = fs.readFileSync(c.file), p = c.recover({ swarmId: 'swarm-x' });
    c.setFault(fault); const r = c.recover(applyArgs(p)); assert.equal(r.success, false);
    if (['write','rename','readback','readback-drift'].includes(fault)) {
      assert.equal(r.applied, null); assert(r.writeAttempted); assert.match(r.error, /outcome unknown/); assert.equal(c.calls.writes, 1);
      assert.equal(r.writeCompleted, ['readback','readback-drift'].includes(fault));
    } else { assert.equal(r.applied, false); assert.equal(c.calls.writes, 0); }
    if (!['readback','readback-drift'].includes(fault)) assert.deepEqual(fs.readFileSync(c.file), before);
  }
  const corrupt = context(); corrupt.seed('{invalid json');
  assert.equal(corrupt.recover({ swarmId: 'swarm-x' }).success, false);
  assert.equal(fs.readFileSync(corrupt.file, 'utf8'), '{invalid json');
  assert.equal(fs.readdirSync(path.dirname(corrupt.file)).filter(x => x.includes('.corrupt-')).length, 1);
  assert.equal(corrupt.calls.writes, 0, 'native corruption preservation is retained');
  const schema = ctx.native.swarmTools.find(x => x.name === 'swarm_recover').inputSchema;
  assert.equal(schema.additionalProperties, false); assert.deepEqual(normalize(schema.required), ['swarmId']);
  // Native registry/dispatch keeps the tool behind existing owner and policy authority.
  for (const mode of ['forwarded', 'owner', 'denied', 'local']) {
    const c = context(); c.seed(store(eligible('swarm-dispatch'))); const calls = [];
    const box = vm.createContext({
      MCPClientError: Error, swarmTools: c.native.swarmTools,
      rspMemoryOwner: {
        policyContext: x => x,
        async tryForward(name, input) { calls.push(['tryForward', name]); return { forwarded: mode === 'forwarded', result: { owner: true } }; },
        policyEvaluator() { return undefined; }, configured: () => mode === 'owner',
        async call(name, input) { calls.push(['owner', name]); return { owner: true }; },
      },
      async authorizeMcpTool(name, input, context, classification) {
        calls.push(['policy', name, classification.actionType]);
        return { enforcedOutcome: mode === 'denied' ? 'denied' : 'allowed', reason: 'fixture', receiptId: 'fixture-receipt' };
      },
      applyContentBoundaryGuardrail: (name, result) => result,
    });
    vm.runInContext(dispatcher.replaceAll('export ', '')
      + '\nregisterTools(swarmTools); globalThis.invoke=callMCPTool;', box);
    if (mode === 'denied') await assert.rejects(box.invoke('swarm_recover', { swarmId: 'swarm-dispatch' }), /policy-denied/);
    else {
      const result = await box.invoke('swarm_recover', { swarmId: 'swarm-dispatch' });
      assert(mode === 'local' ? result.eligible : result.owner);
    }
    assert.equal(c.calls.writes, 0);
    assert.equal(c.calls.reads, mode === 'local' ? 1 : 0, 'forwarding/denial never invokes local store');
    assert.equal(calls.some(row => row[0] === 'policy'), mode !== 'forwarded');
    if (mode !== 'forwarded') assert(calls.some(row => row[2] === 'mcp.tool.call'));
    await assert.rejects(box.invoke('swarm_unknown', {}), /not found/);
  }
  const file = path.join(root, 'syntax.mjs'); fs.writeFileSync(file, fixed.next);
  const syntax = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' }); assert.equal(syntax.status, 0, syntax.stderr);
  const installed = path.join(process.env.RUFLO_GLOBAL_ROOT, '@claude-flow/cli/dist/src/mcp-tools/swarm-tools.js');
  fs.mkdirSync(path.dirname(installed), { recursive: true }); fs.writeFileSync(installed, native);
  assert(patch.preflight([installed]).ok);
  const applied = compose.applyComposed([patch.NAME]);
  assert.equal(applied.errors, 0, JSON.stringify(applied)); assert.equal(applied.incomplete, 0, JSON.stringify(applied));
  assert.equal(fs.readFileSync(installed, 'utf8'), fixed.next);
  assert.equal(fs.readFileSync(installed + '.rsp-backup', 'utf8'), native);
  assert.equal(compose.applyComposed([patch.NAME]).patched, 0);
  assert.equal(compose.statusComposed([patch.NAME])[patch.NAME].patched, 1);
  assert.equal(compose.reconcile([], [patch.NAME]).errors, 0);
  assert.equal(fs.readFileSync(installed, 'utf8'), native);
  const unsafe = path.join(process.env.RUFLO_NPX_ROOT, 'fixture/node_modules/@claude-flow/cli/dist/src/mcp-tools/swarm-tools.js');
  fs.mkdirSync(path.dirname(unsafe), { recursive: true }); fs.writeFileSync(unsafe, native.replace('readPreservedJsonStore', 'unknownReader'));
  const refused = compose.applyComposed([patch.NAME]);
  assert(refused.incomplete > 0); assert.equal(fs.readFileSync(installed, 'utf8'), native, 'atomic preflight protects every selected claimant');
} finally { fs.rmSync(root, { recursive: true, force: true }); }
console.log('ruflo-swarm-lifetime: native false expiry, guarded existing-ID recovery, preservation and failure boundaries passed');
