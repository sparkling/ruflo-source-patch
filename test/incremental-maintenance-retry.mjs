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
    assert.equal(refused.deferred, true, 'the initial Codex reader refusal is classified as deferred');
    const queue = readHealthProof(health.HEALTH_PROOF).pending;
    assert.deepEqual(queue.files, [file]);
    assert.deepEqual(queue.owners, ['hook-failure-log']);
    const observation = () => incrementalObservation(state.readState());
    const busy = observation();
    assert.equal(busy.settled, true, busy.changed.join('\n'));
    assert.equal(busy.healthy, false);
    assert(busy.log.some(s => s.includes('Codex still running')));
    assert.equal(unchangedResult(busy).incomplete, 1, busy.log.join('\n'));
    assert.equal(unchangedResult(busy).deferred, true, 'a pure Codex reader hold is an expected deferral');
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

    // The same Core hook and manifest occur in both Codex trees. Refusing
    // only the versioned cache would let an active reader see a split update.
    const { pristine } = JSON.parse(fs.readFileSync(new URL('./fixtures/ruflo-core-codex-edit/inputs.json', import.meta.url)));
    const copies = ['.tmp/marketplaces/ruflo/plugins/ruflo-core', 'plugins/cache/ruflo/ruflo-core/0.3.1']
      .map(suffix => path.join(isolatedHome, '.codex', suffix));
    const pair = new Map();
    for (const dir of copies) {
      for (const sub of ['.claude-plugin', 'scripts', 'hooks']) fs.mkdirSync(path.join(dir, sub), { recursive: true });
      fs.writeFileSync(path.join(dir, '.claude-plugin/plugin.json'), JSON.stringify({ name: 'ruflo-core', version: '0.3.1' }));
      pair.set(path.join(dir, 'scripts/ruflo-hook.cjs'), pristine);
      pair.set(path.join(dir, 'hooks/hooks.json'), declaration);
    }
    for (const [name, bytes] of pair) fs.writeFileSync(name, bytes);
    const owners = ['ruflo-gemini-outcomes', 'ruflo-wrapper-guard', 'hook-failure-log'];
    state.writeState({ patchTargets: [], pluginTargets: [patcher.NAME, ...owners], all: false });
    liveReader = true;
    const first = tick();
    assert.equal(first.errors, pair.size, first.log.join('\n'));
    const held = readHealthProof(health.HEALTH_PROOF).pending;
    assert.deepEqual(new Set(held.files), new Set(pair.keys()));
    assert.deepEqual(new Set(held.owners), new Set(owners));
    assert.equal(held.codexCache, true);
    const current = observation();
    assert.equal(current.settled, true);
    assert.equal(unchangedResult(current).incomplete, pair.size);
    for (const [name, bytes] of pair) {
      assert.equal(fs.readFileSync(name, 'utf8'), bytes);
      assert(!fs.existsSync(name + '.rsp-backup'));
    }
    liveReader = false;
    assert.equal(observation().settled, false);
    const idle = tick();
    assert.equal(idle.errors + idle.incomplete, 0, idle.log.join('\n'));
    assert.equal(idle.patched, pair.size);
    for (const [name, bytes] of pair) {
      assert.equal(fs.readFileSync(name + '.rsp-backup', 'utf8'), bytes);
      const content = fs.readFileSync(name, 'utf8');
      assert.notEqual(content, bytes);
      assert.equal(content, fs.readFileSync(name.replace(copies[0], copies[1]), 'utf8'));
    }
    assert.equal(readHealthProof(health.HEALTH_PROOF).pending, undefined);
    assert.equal(observation().healthy, true);
    console.log('PASS active Codex blocks both Core copies until the next idle repair');

    // A new reader can still arrive between publications. Preserve the
    // published file, report the split and repair only the remainder on idle.
    const targets = new Map([...pair.keys()].map(f => [f, fs.readFileSync(f, 'utf8')]));
    for (const [name, bytes] of pair) fs.writeFileSync(name, bytes);
    const rename = fs.renameSync;
    let published, interrupted;
    fs.renameSync = (from, to) => {
      rename(from, to);
      if (!published && pair.has(to)) { published = to; liveReader = true; }
    };
    try { interrupted = tick(); } finally { fs.renameSync = rename; }
    assert.ok(published);
    assert.equal(interrupted.patched, 1);
    assert.equal(interrupted.errors, pair.size - 1, interrupted.log.join('\n'));
    const pending = readHealthProof(health.HEALTH_PROOF).pending;
    assert.deepEqual(new Set(pending.files), new Set([...pair.keys()].filter(f => f !== published)));
    const split = observation();
    assert.ok(split.settled && !split.healthy);
    assert.equal(unchangedResult(split).incomplete, pair.size - 1);
    for (const [name, bytes] of pair) {
      assert.equal(fs.readFileSync(name, 'utf8'), published === name ? targets.get(name) : bytes);
      assert.equal(fs.readFileSync(name + '.rsp-backup', 'utf8'), bytes);
    }
    liveReader = false;
    const resumed = tick();
    assert.equal(resumed.errors + resumed.incomplete, 0, resumed.log.join('\n'));
    assert.equal(resumed.patched, pair.size - 1);
    for (const [name, bytes] of targets) assert.equal(fs.readFileSync(name, 'utf8'), bytes);
    assert.equal(readHealthProof(health.HEALTH_PROOF).pending, undefined);
    assert.equal(observation().healthy, true);
    console.log('PASS a reader arriving after one publication holds the remaining three writes until idle');

    // Losing a known directory must remain visible after discovery has
    // refreshed. A subsequent repair cannot silently become single-copy.
    const { runOnce, scheduledComposition, checkDrift } = await import('../lib/cwd/monitor.mjs');
    const scheduled = () => scheduledComposition({ runtimeMode: 'shared-only', composeInstalled: true }, { problems: [] });
    assert.equal(scheduled(), 0);
    const fresh = () => JSON.parse(exec(process.execPath, ['--input-type=module', '-e', `
      import { fileURLToPath } from 'node:url';
      import { reapply } from ${JSON.stringify(new URL('../lib/cwd/commands.mjs', import.meta.url).href)};
      import { captureSourceWrite } from ${JSON.stringify(new URL('../lib/protected-source-maintenance.mjs', import.meta.url).href)};
      const guard = fileURLToPath(${JSON.stringify(new URL('./guard-real-runtime.mjs', import.meta.url).href)});
      const nodePreloads = process.env.NODE_OPTIONS ? [captureSourceWrite(guard)] : [];
      const result = reapply({ observe: true, protection: { writableSources: [], nodePreloads } });
      console.log(JSON.stringify(result));
    `], { encoding: 'utf8' }));
    const losses = [];
    for (const missing of copies) {
      const absent = path.join(temporary, 'withdrawn-core');
      const survivor = [...pair.keys()].filter(name => !name.startsWith(missing + path.sep));
      fs.renameSync(missing, absent);
      try {
        const first = runOnce(), quiet = observation();
        const again = runOnce();
        assert.equal(scheduled(), 1);
        assert.ok(checkDrift().drifting.some(line => line.includes('previously paired Codex Core')));
        const cold = fresh();
        assert.ok(cold.observed && cold.incomplete && !cold.patched, JSON.stringify(cold));
        assert.ok(cold.log.some(line => line.includes('previously paired Codex Core 0.3.1 is incomplete')));
        for (const name of survivor) fs.writeFileSync(name, pair.get(name));
        fs.writeFileSync(file, declaration);
        const changed = runOnce();
        const overwritten = survivor.filter(name => fs.readFileSync(name, 'utf8') !== pair.get(name));
        const independent = fs.readFileSync(file, 'utf8').includes('hook-failure-log');
        if (!first.incomplete || quiet.healthy || !again.incomplete || !changed.incomplete ||
            overwritten.length || !independent || observation().healthy)
          losses.push({ missing: path.basename(missing), first: first.incomplete, quiet: quiet.healthy,
            again: again.incomplete, changed: changed.incomplete, overwritten: overwritten.length, independent });
      } finally { fs.renameSync(absent, missing); }
      const returned = runOnce();
      assert.equal(returned.errors + returned.incomplete, 0, returned.log.join('\n'));
      assert.equal(returned.patched, survivor.length);
      assert.equal(scheduled(), 0);
      assert.equal(observation().healthy, true);
      for (const [name, bytes] of targets) assert.equal(fs.readFileSync(name, 'utf8'), bytes);
    }
    assert.deepEqual(losses, []);
    console.log('PASS previously observed Core pairs survive disappearance, independent repair and exact restoration');

    // A catalogue revision is insufficient on its own. A complete new
    // pair supersedes the earlier expectation, including across processes.
    const metadata = dir => path.join(dir, '.claude-plugin/plugin.json');
    const upgraded = path.join(path.dirname(copies[1]), '0.3.2');
    const identity = JSON.stringify({ name: 'ruflo-core', version: '0.3.2' });
    const hooks = dir => ['scripts/ruflo-hook.cjs', 'hooks/hooks.json'].map(name => path.join(dir, name));
    const contents = dirs => dirs.flatMap(dir => [metadata(dir), ...hooks(dir).flatMap(f => [f, f + '.rsp-backup'])])
      .map(name => fs.readFileSync(name, 'utf8'));
    const reset = dir => {
      const [shim, manifest] = hooks(dir);
      fs.writeFileSync(shim, pristine);
      fs.writeFileSync(manifest, declaration);
    };
    fs.writeFileSync(metadata(copies[0]), identity);
    assert.ok(tick().incomplete);
    assert.ok(fresh().incomplete);
    fs.cpSync(copies[1], upgraded, { recursive: true });
    const disputed = [...copies, upgraded];
    for (const dir of disputed) reset(dir);
    const beforeUpgrade = contents(disputed);
    fs.writeFileSync(file, declaration);
    const conflict = runOnce();
    assert.ok(conflict.incomplete);
    assert.ok(fs.readFileSync(file, 'utf8').includes('hook-failure-log'));
    const changes = contents(disputed).flatMap((bytes, i) => bytes === beforeUpgrade[i] ? [] : [i]);
    assert.deepEqual(changes, [], 'pending upgrade altered a Core member');
    assert.equal(scheduled(), 1);
    const cold = fresh();
    assert.ok(cold.incomplete && !cold.patched, JSON.stringify(cold));
    assert.deepEqual(contents(disputed), beforeUpgrade);
    // Even without prior membership, the conflicting declarations are
    // present on disk. A new process must leave both cache versions alone.
    fs.writeFileSync(health.HEALTH_PROOF, '{invalid');
    assert.equal(readHealthProof(health.HEALTH_PROOF), null);
    const unbound = fresh();
    assert.ok(unbound.incomplete && !unbound.patched, JSON.stringify(unbound));
    assert.deepEqual(contents(disputed), beforeUpgrade);
    fs.writeFileSync(metadata(upgraded), identity);
    const upgrade = tick();
    assert.equal(upgrade.errors + upgrade.incomplete, 0, upgrade.log.join('\n'));
    for (const dir of disputed) for (const [index, name] of hooks(dir).entries())
      assert.equal(fs.readFileSync(name, 'utf8'), targets.get(hooks(copies[0])[index]));
    assert.equal(fresh().healthy, true);
    fs.renameSync(copies[1], path.join(temporary, 'old-cache'));
    fs.renameSync(upgraded, copies[1]);
    assert.ok(tick().incomplete);
    assert.ok(fresh().log.some(line => line.includes('previously paired Codex Core 0.3.2 is incomplete')));
    console.log('PASS Core upgrade holds both cache versions through conflicting declarations and repairs all after agreement');
  } finally { child.execFileSync = exec; syncBuiltinESMExports(); }
  console.log('PASS Codex reader keeps only the rejected file pending and rechecks before repair');
} finally {
  SUPERSEDED_BY.daemon = originalEntry;
  Object.assign(patcher.descriptor, originalDescriptor);
  fs.rmSync(temporary, { recursive: true, force: true });
}
