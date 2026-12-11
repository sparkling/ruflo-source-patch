import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const sandbox = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'rsp-retirement-')));
const brain = path.join(sandbox, '.cache/ruvnet-brain');
Object.assign(process.env, {
  RUFLO_SOURCE_PATCH_HOME: sandbox, RUFLO_GLOBAL_ROOT: path.join(sandbox, 'global'),
  RUFLO_NPX_ROOT: path.join(sandbox, 'npx'), RSP_RUVNET_BRAIN_HOME: brain,
  RSP_CODEX_HOME: path.join(sandbox, '.codex'), RSP_NO_LAUNCHCTL: '1',
  RSP_NO_HOST_AUTO_UPDATE: '1', RSP_NO_STALE_WRITER_KILL: '1',
  RSP_RUVNET_BRAIN_RUNTIME: path.join(sandbox, '.claude/ruvnet-brain'),
  RSP_RUVNET_BRAIN_MARKETPLACE: path.join(sandbox, '.claude/plugins/marketplaces/ruvnet-brain'),
});
const state = await import('../lib/cwd/state.mjs');
const recurrence = await import('../lib/retirement-regression.mjs');
const input = await import('../lib/brain-codex-input/patcher.mjs');
const { runOnce, checkDrift } = await import('../lib/cwd/monitor.mjs');
const { reapply } = await import('../lib/cwd/commands.mjs');
const { installedStateHealthy } = await import('../lib/plugin-compose.mjs');
const broken = fs.readFileSync(new URL('./fixtures/brain-codex-input/native-4.7.28.mjs', import.meta.url), 'utf8');
const fixed = fs.readFileSync(new URL('./fixtures/brain-codex-input/native-5.4.1.mjs', import.meta.url), 'utf8');
const root = path.join(brain, 'versions/5.4.1');
const file = path.join(root, 'scripts/codex-hook-wrapper.mjs'), stable = path.join(brain, 'codex-hook.mjs');
const target = 'brain-codex-input';
const receipt = { at: '2026-11-30T10:20:06Z', reason: 'native proven', evidence: 'original proof', issue: '#525' };
const write = (file, value) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, value); };
write(path.join(root, '.claude-plugin/plugin.json'), JSON.stringify({ name: 'ruvnet-brain', version: '5.4.1' }));
for (const relative of ['scripts/hijack-ruvnet.sh', 'scripts/hook-shim.mjs', 'scripts/hook-input.mjs', 'mcp/server.mjs'])
  write(path.join(root, relative), '// inert unselected fixture member\n');
write(path.join(brain, 'active.json'), JSON.stringify({ version: '5.4.1', codeRoot: root }));
const sources = source => { write(file, source); write(stable, source); };
const seed = (all = true) => state.writeState({ all, patchTargets: [], pluginTargets: [],
  retired: { [target]: receipt, 'adr-index': receipt } });
const bytes = () => fs.readFileSync(state.STATE_PATH, 'utf8');
try {
  seed(); let absent = bytes();
  assert.equal(recurrence.codexInputRegression().state, 'absent');
  assert.equal(recurrence.reconsiderRetired().errors, 0);
  assert.equal(bytes(), absent, 'optional absent wrappers do not block unrelated installs');
  sources(fixed); seed();
  let before = bytes();
  assert.equal(recurrence.codexInputRegression().state, 'native');
  assert(recurrence.retirementsHealthy(state.readState()));
  assert.equal(recurrence.reconsiderRetired().reactivated, 0);
  assert.equal(bytes(), before, 'native retirement stays quiet and byte-identical');

  sources(broken.replace('250)', '251)'));
  assert.equal(recurrence.codexInputRegression().state, 'unknown');
  assert.equal(recurrence.reconsiderRetired().errors, 1);
  assert.equal(bytes(), before, 'unknown source cannot resurrect a target');
  assert(checkDrift().drifting.some(line => line.includes('retired proof unknown')));
  assert.equal(bytes(), before, 'monitor check is read-only');

  sources(broken); seed(false); before = bytes();
  assert.equal(recurrence.reconsiderRetired().reactivated, 0);
  assert.equal(bytes(), before, 'curated opt-out is preserved');
  assert.equal(recurrence.reconsiderRetired({ requested: [target] }).reactivated, 1);
  let current = state.readState();
  assert.equal(current.all, false, 'explicit opt-in does not enable all-mode');
  assert.deepEqual(current.pluginTargets, [target]);
  assert.deepEqual(current.retired, { 'adr-index': receipt });
  assert.deepEqual(current.retirementHistory[target][0].retirement, receipt);
  assert.equal(current.retirementHistory[target][0].evidence.evidence.length, 2);
  before = bytes();
  assert.equal(recurrence.reconsiderRetired({ requested: [target] }).reactivated, 0);
  assert.equal(bytes(), before, 'reconsideration happens once');

  sources(fixed);
  state.retireTarget(target, { reason: 'native replacement qualified again', evidence: 'later proof', issue: '#525' });
  assert.deepEqual(state.readState().retirementHistory, current.retirementHistory,
    'later native retirement preserves the recurrence audit');

  sources(broken); seed();
  const proof = recurrence.codexInputRegression();
  assert.throws(() => state.reactivateTarget(target, {}), /mutation lock/);
  state.withPatchMutationLock(() => {
    state.setAllMode(false);
    assert.equal(state.reactivateTarget(target, { retirement: receipt, evidence: proof, verify: () => true }), false,
      'a newer opt-out wins');
    state.setAllMode(true);
    state.retireTarget(target, { reason: 'newer receipt', evidence: 'new', issue: '#525' });
    assert.equal(state.reactivateTarget(target, { retirement: receipt, evidence: proof, verify: () => true }), false,
      'a newer retirement wins');
  });
  seed();
  state.withPatchMutationLock(() => assert.equal(state.reactivateTarget(target,
    { retirement: receipt, evidence: proof, verify: () => false }), false, 'changed source proof refuses'));
  assert.deepEqual(state.readState().retired[target], receipt);

  for (const run of [() => runOnce(), () => reapply({ observe: true })]) {
    sources(broken); seed();
    assert.equal(state.isEmpty(), true, 'retired-only fixture has no active selection');
    assert.equal(recurrence.retirementsHealthy(state.readState()), false);
    const result = run();
    assert.equal(result.errors, 0, JSON.stringify(result));
    assert(state.readState().pluginTargets.includes(target), 'repair reaches retired-only state');
    assert(input.hasPatch(fs.readFileSync(stable, 'utf8')), 'normal composer repairs proven recurrence');
    assert.deepEqual(state.readState().retirementHistory[target][0].retirement, receipt);
  }
  // The existing selected set can be healthy while a retired physical producer regresses.
  // Without the added callback these two paths would take their read-only success shortcut.
  for (const run of [() => runOnce(), () => reapply({ observe: true })]) {
    sources(broken); seed(); state.addPluginTargets(['metaharness-codex-hooks']);
    assert.equal(installedStateHealthy(), true, 'unrelated optional package is correctly not applicable');
    assert.equal(installedStateHealthy(recurrence.retirementsHealthy), false);
    const result = run();
    assert.equal(result.errors, 0, JSON.stringify(result));
    assert(!result.observed, 'retired recurrence cannot take a false healthy shortcut');
    assert(state.readState().pluginTargets.includes(target));
  }
  const host = await import('../lib/brain-host-recovery/patcher.mjs');
  const hostTarget = host.NAME, hostReceipt = { ...receipt, issue: '#391' };
  const hostSeed = (all = true) => state.writeState({ all, patchTargets: [], pluginTargets: [],
    retired: { [hostTarget]: hostReceipt, 'adr-index': receipt } });
  hostSeed(); before = bytes();
  assert.equal(recurrence.hostRecoveryRegression().state, 'absent');
  assert.equal(recurrence.reconsiderRetired().reactivated, 0);
  assert.equal(bytes(), before);
  const hostRoot = path.join(sandbox, 'npx/current/node_modules/ruvnet-brain');
  const hostInstaller = path.join(hostRoot, 'bin/install.mjs');
  const fixture = name => fs.readFileSync(new URL('./fixtures/brain-host-recovery/' + name, import.meta.url), 'utf8');
  write(path.join(root, '.claude-plugin/plugin.json'), JSON.stringify({ name: 'ruvnet-brain', version: '5.5.7' }));
  write(path.join(brain, 'active.json'), JSON.stringify({ version: '5.5.7', codeRoot: root }));
  write(path.join(hostRoot, 'package.json'), JSON.stringify({ name: 'ruvnet-brain', version: '5.5.7' }));
  const hostSource = 'const FLAG_HOST_SYNC_ONLY = true;\n' + fixture('host-only-native-5.5.7.mjs')
    + fixture('native-4.7.22/installer.mjs');
  write(hostInstaller, hostSource);
  const helperFixtures = {
    'scripts/codex-fresh-host-proof.mjs': 'fresh-proof-native-4.5.8.mjs',
    'scripts/codex-hook-trust.mjs': 'native-4.7.21/scripts/codex-hook-trust.mjs',
    'scripts/codex-hook-trust-reconcile.mjs': 'native-4.7.21/scripts/codex-hook-trust-reconcile.mjs',
    'scripts/codex-boot-surface-proof.mjs': 'native-4.7.22/scripts/codex-boot-surface-proof.mjs',
    'plugin/scripts/entrypoint.mjs': 'native-4.7.21/plugin/scripts/entrypoint.mjs',
    'plugin/scripts/host-shell-boundary.mjs': 'host-shell-native-5.5.7.mjs',
  };
  for (const [relative, name] of Object.entries(helperFixtures)) write(path.join(hostRoot, relative), fixture(name));
  write(path.join(hostRoot, 'plugin/scripts/nightly-scheduler.mjs'), fixture('scheduler-native-4.5.7.mjs').trimEnd() + '\n\nfunction sameExecutable() {}');
  const hostProof = recurrence.hostRecoveryRegression();
  assert.equal(hostProof.state, 'regressed', JSON.stringify(hostProof));
  assert.equal(hostProof.evidence.length, 3, 'installer, scheduler and binary helper all bound');
  hostSeed(false); before = bytes();
  assert.equal(recurrence.reconsiderRetired().reactivated, 0);
  assert.equal(bytes(), before, 'host curated opt-out is preserved');
  const shell = path.join(hostRoot, 'plugin/scripts/host-shell-boundary.mjs');
  fs.appendFileSync(shell, '\n// unreviewed helper');
  assert.equal(recurrence.reconsiderRetired({ requested: [hostTarget] }).errors, 1);
  assert.equal(bytes(), before, 'unreviewed host closure cannot reactivate');
  write(shell, fixture('host-shell-native-5.5.7.mjs'));
  write(hostInstaller, hostSource.replace('const okApplied =', 'let okApplied ='));
  assert.equal(recurrence.reconsiderRetired({ requested: [hostTarget] }).errors, 1);
  assert.equal(bytes(), before, 'unreviewed producer cannot reactivate');
  write(hostInstaller, hostSource);
  assert.throws(() => state.reactivateTarget(hostTarget, {}), /mutation lock/);
  state.withPatchMutationLock(() => {
    assert.equal(state.reactivateTarget(hostTarget, { retirement: hostReceipt, requested: true,
      evidence: hostProof, verify: () => false }), false, 'host changed proof refuses');
    assert.equal(state.reactivateTarget(hostTarget, { retirement: { ...hostReceipt, at: 'different' }, requested: true,
      evidence: hostProof, verify: () => true }), false, 'host changed retirement refuses');
  });
  assert.equal(bytes(), before);
  assert.equal(recurrence.reconsiderRetired({ requested: [hostTarget] }).reactivated, 1);
  assert.deepEqual(state.readState().retirementHistory[hostTarget][0].retirement, hostReceipt);
  assert.deepEqual(state.readState().retired, { 'adr-index': receipt });
  assert.equal(state.readState().all, false);
  assert.equal(fs.readFileSync(hostInstaller, 'utf8'), hostSource, 'reactivation alone never patches sources');
  before = bytes(); assert.equal(recurrence.reconsiderRetired().reactivated, 0); assert.equal(bytes(), before);
  // Already-composed current source must still retain the target, not retire it again.
  for (const member of host.discover()) write(member, host.patchSource(fs.readFileSync(member, 'utf8')).next);
  assert.equal(recurrence.hostRecoveryRegression().state, 'regressed');
  console.log('host retirement: exact current source/closure, opt-out, unknown drift, history and lock guards pass');
  console.log('retirement regression: native/unknown/recurrence, intent, history, lock and both repair paths pass');
} finally { fs.rmSync(sandbox, { recursive: true, force: true }); }
