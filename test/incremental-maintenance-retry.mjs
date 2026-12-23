// Actual incremental entrypoint, disposable state, and a failing retirement seam.
// No installed runtime, scheduler, native client, hook or managed store is used.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import child from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';

const temporary = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'rsp-maintenance-retry-')));
const isolatedHome = path.join(temporary, 'account');
const brainRoot = path.join(isolatedHome, '.cache/ruvnet-brain');
Object.assign(process.env, {
  RUFLO_SOURCE_PATCH_HOME: isolatedHome,
  RUFLO_NPX_ROOT: path.join(temporary, 'npx'),
  RUFLO_GLOBAL_ROOT: path.join(temporary, 'global'),
  RSP_CODEX_HOME: path.join(isolatedHome, '.codex'),
  RSP_RUVNET_BRAIN_HOME: brainRoot,
  RSP_RUVNET_BRAIN_RUNTIME: path.join(isolatedHome, '.claude/ruvnet-brain'),
  RSP_RUVNET_BRAIN_MARKETPLACE: path.join(isolatedHome, '.claude/plugins/marketplaces/ruvnet-brain'),
  RSP_NO_LAUNCHCTL: '1', RSP_NO_HOST_AUTO_UPDATE: '1',
});

const patcher = await import('../lib/brain-forge-jsonl/patcher.mjs');
const state = await import('../lib/cwd/state.mjs');
const health = await import('../lib/installed-source-health.mjs');
const { maintenanceChecks, incrementalObservation, incrementalReapply, unchangedResult } = await import('../lib/cwd/incremental-reapply.mjs');
const { readHealthProof, healthPass } = await import('../lib/incremental-health.mjs');
const { SUPERSEDED_BY } = await import('../lib/supersede.mjs');
const { probeGroundingCodeReplacement } = await import('../lib/brain-grounding-code/probe.mjs');
const member = path.join(brainRoot, 'kb/forge-guard.mjs');
const marker = path.join(temporary, 'replacement-proof.txt');
const source = fs.readFileSync(new URL('./fixtures/brain-forge-jsonl/forge-guard.mjs', import.meta.url), 'utf8');
const desired = patcher.patchSource(source);
const originalEntry = SUPERSEDED_BY.daemon;
const originalDescriptor = Object.fromEntries(['discover', 'preflight', 'patchSource']
  .map(key => [key, patcher.descriptor[key]]));
let retirementCalls = 0;

function tick() {
  const release = state.acquirePatchMutationLock();
  try { return incrementalReapply(); } finally { release(); }
}

try {
  const savedPath = process.env.PATH;
  try {
    const targets = ['brain-grounding-code', 'brain-grounding-multifile', 'daemon'];
    const selection = { patchTargets: ['daemon'], pluginTargets: targets.slice(0, 2), retired: {}, all: false };
    const calls = Object.fromEntries(targets.map(target => [target, 0]));
    const observe = previous => {
      const pass = healthPass({ previous });
      for (const check of maintenanceChecks(selection).filter(check => check.key.startsWith('retirement:')))
        pass.qualify(check.key, { selection: check.selection }, () => {
          const target = check.key.slice('retirement:'.length); calls[target]++;
          if (target !== 'daemon') probeGroundingCodeReplacement({ files: [], multiFile: target.endsWith('multifile') });
          return { ok: true };
        });
      return pass.finish();
    };
    process.env.PATH = path.join(temporary, 'first-bin');
    const first = observe(null);
    process.env.PATH = path.join(temporary, 'second-bin');
    const changed = observe(first);
    assert.deepEqual(changed.changed.sort(), ['retirement:brain-grounding-code', 'retirement:brain-grounding-multifile']);
    assert.deepEqual(calls, { 'brain-grounding-code': 2, 'brain-grounding-multifile': 2, daemon: 1 });
    assert.deepEqual(observe(changed).changed, []);
    console.log('PASS both grounding retirement probes bind PATH without invalidating independent retirement');
  } finally {
    if (savedPath === undefined) delete process.env.PATH; else process.env.PATH = savedPath;
  }
  assert.deepEqual(desired.missing, []);
  fs.mkdirSync(path.dirname(member), { recursive: true });
  fs.writeFileSync(member, desired.next);
  fs.writeFileSync(member + '.rsp-backup', source);
  fs.writeFileSync(marker, 'live');
  // The real daemon target has no fixture CLI members. Its source refusal stays
  // visible; only its retirement predicate/action is replaced by these seams.
  state.writeState({ patchTargets: ['daemon'], pluginTargets: [patcher.NAME], all: false });
  SUPERSEDED_BY.daemon = {
    issue: originalEntry.issue, replacement: 'disposable native replacement',
    check: () => ({ state: fs.readFileSync(marker, 'utf8'), evidence: 'exact disposable replacement marker' }),
    retire: () => {
      if (++retirementCalls === 1) throw Object.assign(Error('fixture retirement busy'), { code: 'EBUSY' });
      return { errors: 0, incomplete: 0, log: [] };
    },
  };
  const selected = state.readState();
  const initial = health.qualifyInstalledHealth(selected, { extras: maintenanceChecks(selected) });
  assert.equal(initial.settled, true, initial.log.join('\n'));
  assert.ok(initial.log.some(line => line.includes('target:cli:daemon') && line.includes('no installed target files')));
  const release = state.acquirePatchMutationLock();
  try { health.publishInstalledHealth(initial.proof); } finally { release(); }

  // A changed replacement proof should invoke retirement, never deep work on
  // the independent, already-qualified Brain target.
  for (const key of Object.keys(originalDescriptor)) patcher.descriptor[key] = () => {
    throw Error(`independent target invoked ${key}`);
  };
  fs.writeFileSync(marker, 'superseded');
  const failed = tick();
  assert.equal(retirementCalls, 1);
  assert.equal(failed.errors, 1);
  assert.ok(failed.log.some(line => line.includes('error retiring daemon') && line.includes('fixture retirement busy')));
  assert.deepEqual(state.readState().patchTargets, ['daemon']);
  const pending = readHealthProof(health.HEALTH_PROOF);
  assert.deepEqual(pending.pending.maintenance, ['retirement:daemon']);
  assert.deepEqual(pending.pending.files, []);
  assert.deepEqual(pending.pending.owners, []);
  assert.equal(health.inspectInstalledHealth(state.readState()).settled, false);
  assert.equal(fs.readFileSync(member, 'utf8'), desired.next);
  console.log('PASS failed retirement stays visible and pending without independent target work');

  // No source, marker, desired-state or implementation change occurs here.
  const recovered = tick();
  assert.equal(retirementCalls, 2);
  assert.equal(recovered.errors, 0, recovered.log.join('\n'));
  assert.equal(recovered.retired, 1);
  assert.equal(recovered.incomplete, 0, recovered.log.join('\n'));
  assert.deepEqual(state.readState().patchTargets, []);
  assert.deepEqual(state.readState().pluginTargets, [patcher.NAME]);
  assert.ok(state.readState().retired.daemon);
  assert.equal(readHealthProof(health.HEALTH_PROOF).pending, undefined);
  assert.equal(health.inspectInstalledHealth(state.readState()).healthy, true);
  assert.equal(fs.readFileSync(member, 'utf8'), desired.next);
  console.log('PASS unchanged next tick retries only the failed retirement and preserves independent source');

  const warm = tick();
  assert.equal(retirementCalls, 2);
  assert.equal(warm.errors, 0, warm.log.join('\n'));
  assert.equal(warm.retired, 0);
  assert.equal(warm.incomplete, 0, warm.log.join('\n'));
  console.log('PASS completed retirement is not replayed on a later unchanged tick');

  // A first cold pass inspects both the independent Brain source and a real
  // logger manifest. Only the cache member refused by the writer needs retry.
  Object.assign(patcher.descriptor, originalDescriptor);
  const file = path.join(isolatedHome, '.codex/plugins/cache/ruflo/ruflo-ddd/0.3.6/hooks/codex-hooks.json');
  const declaration = JSON.stringify({ hooks: { PreToolUse: [{ hooks: [{ type: 'command', command: 'node guard.cjs' }] }] } });
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, declaration);
  fs.writeFileSync(path.join(isolatedHome, '.ruflo-source-patch/package-maintenance.json'),
    JSON.stringify({ enabled: true, codexMarketplace: { revision: 'a'.repeat(40) } }));
  state.writeState({ patchTargets: [], pluginTargets: [patcher.NAME, 'hook-failure-log'], all: false });
  fs.unlinkSync(health.HEALTH_PROOF);
  const exec = child.execFileSync;
  let liveReader = true;
  child.execFileSync = (bin, ...args) => {
    if (bin !== '/bin/ps') return exec(bin, ...args);
    if (!args[0].includes('stat=,comm=')) return 'node\ncodex\n';
    return 'S node\nZs codex\n' + (liveReader ? 'Sl+ codex\n' : '');
  };
  syncBuiltinESMExports();
  try {
    const refused = tick();
    assert.equal(refused.errors, 1, refused.log.join('\n'));
    const queue = readHealthProof(health.HEALTH_PROOF).pending;
    assert.deepEqual(queue.files, [file]);
    assert.deepEqual(queue.owners, ['hook-failure-log']);
    const observation = () => incrementalObservation(state.readState());
    const busy = observation();
    assert.equal(busy.settled, true, busy.changed.join('\n'));
    assert.equal(busy.healthy, false);
    assert(busy.log.some(s => s.includes('Codex still running')));
    assert.equal(unchangedResult(busy).incomplete, 1, busy.log.join('\n'));
    assert.equal(fs.readFileSync(file, 'utf8'), declaration);
    assert(!fs.existsSync(file + '.rsp-backup'));
    fs.appendFileSync(member, '\n');
    assert.equal(observation().settled, false, 'other drift must remain eligible');
    fs.writeFileSync(member, desired.next);
    assert.equal(tick().errors, 1);
    liveReader = false;
    assert.equal(observation().settled, false, 'idle should release only the actual retry');
    const applied = tick();
    assert.equal(applied.errors, 0, applied.log.join('\n'));
    assert.equal(fs.readFileSync(file + '.rsp-backup', 'utf8'), declaration);
    assert.match(fs.readFileSync(file, 'utf8'), /hook-failure-log/);
    assert.equal(observation().healthy, true);
    assert.equal(readHealthProof(health.HEALTH_PROOF).pending, undefined);
  } finally { child.execFileSync = exec; syncBuiltinESMExports(); }
  console.log('PASS Codex reader keeps only the rejected file pending and rechecks before repair');
} finally {
  SUPERSEDED_BY.daemon = originalEntry;
  Object.assign(patcher.descriptor, originalDescriptor);
  fs.rmSync(temporary, { recursive: true, force: true });
}
