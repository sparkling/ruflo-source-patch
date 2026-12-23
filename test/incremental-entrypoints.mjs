// Exercise the normal entrypoints against an isolated installed fixture.
// No scheduler, native client, model, hook or managed store is started.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const temporary = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'rsp-entrypoints-')));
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
  RSP_NO_LAUNCHCTL: '1',
  RSP_NO_HOST_AUTO_UPDATE: '1',
});

// Environment isolation must precede every import of the implementation.
const patcher = await import('../lib/brain-forge-jsonl/patcher.mjs');
const state = await import('../lib/cwd/state.mjs');
const paths = await import('../lib/cwd/paths.mjs');
const health = await import('../lib/installed-source-health.mjs');
const incremental = await import('../lib/cwd/incremental-reapply.mjs');
const { runOnce, checkDrift } = await import('../lib/cwd/monitor.mjs');
const { reapply } = await import('../lib/cwd/commands.mjs');
const { observeEnvironment, sourceBoundProbe } = await import('../lib/composition-inputs.mjs');
const { pendingHealthRepair } = await import('../lib/incremental-health.mjs');

const member = path.join(brainRoot, 'kb/forge-guard.mjs');
const source = fs.readFileSync(new URL('./fixtures/brain-forge-jsonl/forge-guard.mjs', import.meta.url), 'utf8');
const desired = patcher.patchSource(source);
let failures = 0;
const check = (label, operation) => {
  try { operation(); console.log(`PASS ${label}`); }
  catch (error) { failures++; console.error(`FAIL ${label}: ${error.stack}`); }
};

function qualify() {
  const selected = state.readState();
  const result = health.qualifyInstalledHealth(selected, {
    extras: incremental.maintenanceChecks(selected, { monitor: true }),
  });
  assert.equal(result.settled, true, result.log.join('\n'));
  const release = state.acquirePatchMutationLock();
  try { health.publishInstalledHealth(result.proof); } finally { release(); }
  return result;
}

// A reusable proof must avoid deep descriptor callbacks. Monitor heartbeat and
// problem reporting remain permitted; source/proof and mutation-lock writes do not.
function observeUnchanged(operation) {
  const original = Object.fromEntries(['discover', 'preflight', 'patchSource']
    .map(key => [key, patcher.descriptor[key]]));
  const writes = [], writeFile = fs.writeFileSync, open = fs.openSync;
  const protectedPath = value => typeof value === 'string' &&
    (value === member || value === member + '.rsp-backup' || value === health.HEALTH_PROOF
      || value.startsWith(path.join(temporary, 'physical-stable', 'source-health.json'))
      || value.startsWith(state.PATCH_MUTATION_LOCK_PATH));
  for (const key of Object.keys(original)) patcher.descriptor[key] = () => {
    throw Error(`unchanged entrypoint invoked deep ${key}`);
  };
  fs.writeFileSync = function(file, ...args) {
    if (protectedPath(file)) writes.push(file);
    return writeFile.call(this, file, ...args);
  };
  fs.openSync = function(file, flags, ...args) {
    if (protectedPath(file) && (typeof flags === 'string' ? /[wa+]/.test(flags)
      : Boolean(flags & (fs.constants.O_WRONLY | fs.constants.O_RDWR | fs.constants.O_CREAT)))) writes.push(file);
    return open.call(this, file, flags, ...args);
  };
  try {
    const result = operation();
    assert.deepEqual(writes, [], 'unchanged source maintenance must not enter the source writer');
    return result;
  } finally {
    Object.assign(patcher.descriptor, original);
    fs.writeFileSync = writeFile; fs.openSync = open;
  }
}

try {
  assert.deepEqual(desired.missing, []);
  fs.mkdirSync(path.dirname(member), { recursive: true });
  fs.writeFileSync(member, desired.next);
  fs.writeFileSync(member + '.rsp-backup', source);
  const physicalStable = path.join(temporary, 'physical-stable');
  fs.mkdirSync(physicalStable, { mode: 0o700 });
  fs.chmodSync(physicalStable, 0o775); // Existing guest group-managed storage is preserved.
  fs.symlinkSync(physicalStable, paths.STABLE_DIR);
  state.writeState({ patchTargets: [], pluginTargets: [patcher.NAME], all: false });
  const initial = qualify();
  assert.equal(initial.healthy, true, initial.log.join('\n'));
  assert.equal(fs.lstatSync(paths.STABLE_DIR).isSymbolicLink(), true);
  assert.equal(fs.statSync(paths.STABLE_DIR).mode & 0o777, 0o775);
  assert.equal(fs.statSync(health.HEALTH_PROOF).mode & 0o777, 0o600);

  check('normal monitor reuses unchanged installed proof without source mutation', () => {
    const result = observeUnchanged(runOnce);
    assert.equal(result.observed, true);
    assert.equal(result.incomplete, 0);
    assert.equal(result.errors, 0);
    assert.equal(fs.readFileSync(member, 'utf8'), desired.next);
  });
  check('normal SessionStart reapply reuses unchanged installed proof', () => {
    const result = observeUnchanged(() => reapply({ observe: true }));
    assert.equal(result.observed, true);
    assert.equal(result.incomplete, 0);
  });
  check('normal read-only drift check retains the healthy source outcome', () => {
    const result = observeUnchanged(checkDrift);
    assert.deepEqual(result.drifting, []);
    assert.deepEqual(result.uncovered, []);
  });
  check('unrelated native PATH changes preserve the unchanged entrypoint proof', () => {
    const before = process.env.PATH;
    try {
      process.env.PATH = `${path.join(temporary, 'unused-bin')}${path.delimiter}${before}`;
      const result = observeUnchanged(() => reapply({ observe: true }));
      assert.equal(result.observed, true);
      assert.equal(result.healthy, true);
    } finally { process.env.PATH = before; }
  });

  check('fresh shim and direct processes keep distinct npm discovery orders without rotating the proof', () => {
    const dirs = ['system', 'user'].map(prefix => path.join(temporary, prefix, 'bin'));
    for (const dir of dirs) {
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, 'npm'), '#!/bin/sh\nexit 1\n', { mode: 0o700 });
    }
    const shim = path.join(temporary, 'node-shim'), proof = path.join(temporary, 'orders.json');
    fs.writeFileSync(shim, '#!/bin/sh\nexec "$NODE_EXECUTABLE" "$@"\n', { mode: 0o700 });
    const child = `
      import { healthSelection } from './lib/installed-source-health.mjs';
      import { observeEnvironment } from './lib/composition-inputs.mjs';
      import { healthPass, inspectHealthProof, readHealthProof, writeHealthProof } from './lib/incremental-health.mjs';
      const selection = healthSelection({ patchTargets: [], pluginTargets: [] });
      const file = process.argv[1], previous = readHealthProof(file), roots = selection.context.globalRoots;
      const check = inspectHealthProof(previous, selection);
      if (!check.settled) {
        const pass = healthPass({ previous, selection });
        pass.qualify('discovery', { selection: selection.context }, () => {
          observeEnvironment('PATH');
          return { roots };
        });
        writeHealthProof(file, pass.finish());
      }
      console.log(JSON.stringify({ roots, hit: check.settled, selected: check.units?.discovery.value.roots }));
    `;
    let stamp;
    for (let i = 0; i < 6; i++) {
      const order = i % 2 ? [...dirs].reverse() : dirs;
      const env = { ...process.env, PATH: order.join(path.delimiter), NODE_EXECUTABLE: process.execPath };
      delete env.RUFLO_GLOBAL_ROOT;
      const result = spawnSync(i % 2 ? process.execPath : shim, ['--input-type=module', '-e', child, proof],
        { cwd: new URL('../', import.meta.url), encoding: 'utf8', env });
      assert.equal(result.status, 0, result.stderr);
      const { roots, hit, selected } = JSON.parse(result.stdout);
      assert.deepEqual(roots.slice(1, 3), order.map(dir => path.join(dir, '../lib/node_modules')));
      assert.equal(hit, i >= 2);
      if (i === 1) stamp = fs.statSync(proof, { bigint: true });
      if (hit) {
        assert.deepEqual(selected, roots);
        assert.equal(fs.statSync(proof, { bigint: true }).ctimeNs, stamp.ctimeNs);
      }
    }
  });

  check('alternating actual entrypoints retain each exact selector qualification and refusal', () => {
    const originalPath = process.env.PATH, preflight = patcher.descriptor.preflight;
    const originalRoots = paths.GLOBAL_ROOTS.slice();
    const user = path.join(temporary, 'user-prefix'), system = path.join(temporary, 'system-prefix');
    const visit = index => {
      process.env.PATH = bins[index];
      const order = index === 1 ? [system, user] : [user, system];
      paths.GLOBAL_ROOTS.splice(0, paths.GLOBAL_ROOTS.length, ...originalRoots, ...order);
    };
    const bins = ['context-a', 'context-b', 'context-c'].map(name => path.join(temporary, name));
    const children = [];
    for (const [i, bin] of bins.entries()) {
      fs.mkdirSync(bin);
      fs.writeFileSync(path.join(bin, 'probe.mjs'), `console.log(${JSON.stringify(i === 1 ? 'refused' : 'qualified')});`);
    }
    patcher.descriptor.preflight = (...args) => {
      const native = preflight?.(...args);
      if (native?.ok === false) return native;
      observeEnvironment('PATH');
      const binary = process.env.PATH.split(path.delimiter).map(dir => path.join(dir, 'probe.mjs'))
        .find(file => fs.existsSync(file));
      const source = fs.readFileSync(binary, 'utf8');
      const child = sourceBoundProbe([process.execPath], () => spawnSync(process.execPath, ['-e', source],
        { encoding: 'utf8', env: { ...process.env, HOME: isolatedHome }, timeout: 5000 }));
      assert.equal(child.status, 0, child.stderr); children.push(binary);
      return { ok: child.stdout.trim() === 'qualified', errors: child.stdout.trim() === 'qualified' ? [] : ['context fixture refused'] };
    };
    try {
      fs.unlinkSync(health.HEALTH_PROOF);
      visit(0); assert.equal(qualify().healthy, true);
      visit(1); assert.ok(runOnce().incomplete > 0);
      visit(2); assert.equal(reapply({ observe: true }).errors, 0);
      assert.equal(health.inspectInstalledHealth(state.readState()).healthy, true);
      assert.ok(bins.every(bin => children.some(file => file.startsWith(bin))));
      const qualifiedChildren = children.length;
      const qualifiedProof = fs.readFileSync(health.HEALTH_PROOF, 'utf8');
      for (let i = 0; i < 2; i++) {
        visit(0);
        const start = observeUnchanged(() => reapply({ observe: true }));
        assert.equal(start.observed, true); assert.equal(start.healthy, true);
        visit(1);
        const monitor = observeUnchanged(runOnce);
        assert.equal(monitor.observed, true); assert.equal(monitor.healthy, false);
        assert.ok(monitor.log.some(line => line.includes('context fixture refused')));
        assert.ok(observeUnchanged(checkDrift).drifting.some(line => line.includes('context fixture refused')));
        visit(2);
        assert.equal(observeUnchanged(() => reapply({ observe: true })).healthy, true);
        assert.equal(observeUnchanged(runOnce).healthy, true);
      }
      assert.equal(children.length, qualifiedChildren, 'alternation must not replay either qualified child');
      assert.equal(fs.readFileSync(health.HEALTH_PROOF, 'utf8'), qualifiedProof,
        'matching contexts do not rotate or rewrite the shared proof');
      visit(0);
      fs.appendFileSync(path.join(bins[0], 'probe.mjs'), '\n// actual source replacement\n');
      assert.equal(reapply({ observe: true }).errors, 0);
      assert.equal(children.length, qualifiedChildren + 1, 'the changed selected executable still requires qualification');
      visit(1); assert.equal(observeUnchanged(runOnce).healthy, false);
    } finally {
      paths.GLOBAL_ROOTS.splice(0, paths.GLOBAL_ROOTS.length, ...originalRoots);
      process.env.PATH = originalPath; patcher.descriptor.preflight = preflight;
      fs.rmSync(health.HEALTH_PROOF, { force: true }); qualify();
    }
  });

  // Unknown native bytes are a real qualification refusal. Cache and report it;
  // neither a cached check nor a second identical tick may relabel it healthy.
  const unqualified = '// unknown native source\n';
  fs.writeFileSync(member, unqualified);
  const refused = qualify();
  assert.equal(refused.healthy, false);
  check('cached refusal remains visible through monitor, reapply and drift check', () => {
    for (const operation of [runOnce, () => reapply({ observe: true })]) {
      const result = observeUnchanged(operation);
      assert.equal(result.observed, true);
      assert.ok(result.incomplete > 0);
      assert.ok(result.log.some(line => /INCOMPLETE/.test(line)));
    }
    const result = observeUnchanged(checkDrift);
    assert.ok(result.drifting.length > 0);
    assert.equal(fs.readFileSync(member, 'utf8'), unqualified);
    assert.ok(JSON.parse(fs.readFileSync(paths.PROBLEMS_PATH, 'utf8')).problems.length > 0);
  });
  check('transient source rename failure retries only the pending repair', () => {
    fs.writeFileSync(member, source);
    const rename = fs.renameSync; let attempts = 0;
    fs.renameSync = function(from, to) {
      if (to === member && attempts++ === 0) throw Object.assign(Error('fixture busy'), { code: 'EBUSY' });
      return rename.call(this, from, to);
    };
    let failed;
    try { failed = reapply({ observe: true }); } finally { fs.renameSync = rename; }
    assert.ok(failed.errors > 0);
    assert.equal(health.inspectInstalledHealth(state.readState()).settled, false);
    const recovered = reapply({ observe: true });
    assert.equal(recovered.errors, 0, recovered.log.join('\n'));
    assert.equal(fs.readFileSync(member, 'utf8'), desired.next);
    assert.equal(health.inspectInstalledHealth(state.readState()).settled, true);
  });
  check('changed SessionStart retains prior monitor maintenance scope and freshness', () => {
    const proof = JSON.parse(fs.readFileSync(health.HEALTH_PROOF, 'utf8'));
    assert.ok(proof.units['maintenance:stable'], 'SessionStart dropped the stable-library proof');
    assert.ok(proof.units['maintenance:uncovered'], 'SessionStart dropped uncovered-build proof');
    const result = observeUnchanged(runOnce);
    assert.equal(result.observed, true);
    assert.equal(result.healthy, true);
    fs.mkdirSync(paths.NPX_ROOT, { recursive: true });
    try {
      assert.equal(incremental.incrementalObservation(state.readState(), { monitor: true }).settled, false,
        'retained uncovered-build inputs must still invalidate on new inventory');
    } finally { fs.rmdirSync(paths.NPX_ROOT); }
  });
  check('SessionStart defers stable healing to the monitor without consuming its action', () => {
    const packageRoot = path.join(temporary, 'immutable-package'), libRoot = path.join(packageRoot, 'lib');
    const stableMember = path.join(paths.STABLE_LIB, 'fixture.mjs');
    fs.mkdirSync(libRoot, { recursive: true }); fs.mkdirSync(paths.STABLE_LIB, { recursive: true });
    fs.writeFileSync(path.join(packageRoot, 'package.json'), '{"version":"1.0.0"}');
    fs.writeFileSync(path.join(libRoot, 'fixture.mjs'), 'export const fixture = 1;');
    fs.writeFileSync(stableMember, 'export const fixture = 1;');
    fs.writeFileSync(path.join(paths.STABLE_DIR, 'lib-source.json'), JSON.stringify({ root: libRoot, version: '1.0.0' }));
    assert.equal(qualify().healthy, true);
    fs.writeFileSync(path.join(libRoot, 'fixture.mjs'), 'export const fixture = 2;');
    const first = reapply({ observe: true });
    assert.equal(fs.readFileSync(stableMember, 'utf8'), 'export const fixture = 1;', 'SessionStart must not heal');
    assert.ok(first.incomplete > 0);
    const pending = JSON.parse(fs.readFileSync(health.HEALTH_PROOF));
    assert.deepEqual(pending.pending?.maintenance, ['stable']);
    assert.equal(observeUnchanged(() => reapply({ observe: true })).observed, true,
      'unchanged SessionStart must report the pending monitor action without replay');
    // Existing alias/group-managed storage still supports observation/proofs.
    // It is not a new authority to publish executable graphs through that alias.
    assert.throws(runOnce, /unsafe directory/);
    assert.equal(fs.lstatSync(paths.STABLE_DIR).isSymbolicLink(), true);
    assert.equal(fs.statSync(paths.STABLE_DIR).mode & 0o777, 0o775);
    assert.equal(fs.readFileSync(stableMember, 'utf8'), 'export const fixture = 1;');
    assert.deepEqual(JSON.parse(fs.readFileSync(health.HEALTH_PROOF)).pending?.maintenance, ['stable']);
    // Separate owned-fixture handoff to a canonical private publication root.
    // Production aliases require the corresponding explicit owner decision.
    fs.unlinkSync(paths.STABLE_DIR); fs.renameSync(physicalStable, paths.STABLE_DIR); fs.chmodSync(paths.STABLE_DIR, 0o700);
    const rebound = qualify();
    assert.equal(rebound.healthy, false, 'the canonical fixture still requires the pending stable publication');
    // Preserve the ACTUAL pending action while requalifying this fixture's new
    // physical root. Publishing only a negative verdict would consume its retry.
    state.withPatchMutationLock(() => health.publishInstalledHealth(pendingHealthRepair(rebound.proof, pending.pending)));
    const original = Object.fromEntries(['discover', 'preflight', 'patchSource'].map(k => [k, patcher.descriptor[k]]));
    try {
      for (const k of Object.keys(original)) patcher.descriptor[k] = () => { throw Error('independent Forge reran'); };
      const healed = runOnce();
      assert.ok(healed.log.some(line => line.includes('SELF-UPDATE stable library refreshed 1')));
      assert.equal(fs.readFileSync(stableMember, 'utf8'), 'export const fixture = 1;', 'retained readers must keep their dependency');
      const publication = JSON.parse(fs.readFileSync(path.join(paths.STABLE_DIR, 'lib-source.json')));
      assert.equal(publication.phase, 'complete');
      assert.equal(fs.readFileSync(path.join(publication.generation, 'lib/fixture.mjs'), 'utf8'), 'export const fixture = 2;');
      const next = runOnce();
      assert.ok(!next.log.some(line => line.includes('SELF-UPDATE')));
      assert.equal(JSON.parse(fs.readFileSync(health.HEALTH_PROOF)).pending, undefined);
      assert.equal(observeUnchanged(runOnce).observed, true);
    } finally { Object.assign(patcher.descriptor, original); }
  });

  check('all-mode catalogue gaps remain visible on warm monitor and check', () => {
    state.writeState({ patchTargets: [], pluginTargets: [patcher.NAME], all: true });
    assert.equal(qualify().healthy, false);
    const result = observeUnchanged(runOnce);
    assert.ok(result.log.some(line => line.includes('all-mode adoption incomplete')));
    assert.ok(observeUnchanged(checkDrift).drifting.some(line => line.includes('all-mode adoption incomplete')));
  });
  check('selected CLI target with no discovered members is incomplete', () => {
    state.writeState({ patchTargets: ['cwd'], pluginTargets: [], all: false });
    const result = qualify();
    assert.equal(result.healthy, false);
    assert.ok(result.log.some(line => line.includes('target:cli:cwd') && line.includes('no installed target files')));
    assert.ok(observeUnchanged(checkDrift).drifting.length > 0);
  });
  check('absent optional plugin retains its not-applicable report', () => {
    fs.rmSync(brainRoot, { recursive: true, force: true });
    state.writeState({ patchTargets: [], pluginTargets: [patcher.NAME], all: false });
    assert.equal(qualify().healthy, true);
    const result = observeUnchanged(checkDrift);
    assert.ok(result.notApplicable.some(row => row.target === patcher.NAME && row.reason));
  });
  const { default: child } = await import('node:child_process');
  const { syncBuiltinESMExports } = await import('node:module');
  check('live Codex holds one qualified bundle, reuses the refusal and repairs on idle', () => {
    const name = 'ruflo-metaharness', version = '0.5.6';
    const sample = JSON.parse(fs.readFileSync(new URL('./fixtures/ruflo-codex-mod-exports/source-profiles.json', import.meta.url)))[name];
    const profile = JSON.parse(fs.readFileSync(new URL('../lib/ruflo-codex-mod-exports/native-profiles.json', import.meta.url)))[name]
      .alternatives.find(row => row.version === version);
    const root = path.join(process.env.RSP_CODEX_HOME, 'plugins/cache/ruflo', name, version);
    for (const [file, source] of Object.entries({ ...sample.files, ...profile.artifacts })) {
      const target = path.join(root, file);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, file === '.claude-plugin/plugin.json' ? source.replace(sample.version, version) : source);
    }
    const executable = path.join(root, 'hooks/codex-hook.cjs');
    fs.writeFileSync(path.join(paths.STABLE_DIR, 'package-maintenance.json'),
      JSON.stringify({ enabled: true, codexMarketplace: { revision: 'a'.repeat(40) } }));
    state.writeState({ patchTargets: [], pluginTargets: ['ruflo-codex-mod-exports'], all: false });
    const original = child.execFileSync;
    let running = true;
    try {
      child.execFileSync = (exe, ...args) => exe === '/bin/ps' ? (running ? 'S codex\n' : 'S node\n') : original(exe, ...args);
      syncBuiltinESMExports();
      const initial = reapply({ observe: true });
      assert.equal(initial.errors, 1, initial.log.join('\n'));
      assert.match(initial.log.join(' '), /Codex still running/);
      assert.equal(fs.existsSync(executable), false);
      const held = observeUnchanged(() => reapply({ observe: true }));
      assert(held.observed && held.incomplete > 0 && !held.healthy);
      assert.equal(health.inspectInstalledHealth(state.readState()).proof.pending, undefined);
      running = false;
      const resumed = reapply({ observe: true });
      assert.equal(resumed.errors, 0, resumed.log.join('\n'));
      assert(fs.existsSync(executable));
      assert.equal(observeUnchanged(() => reapply({ observe: true })).healthy, true);
    } finally { child.execFileSync = original; syncBuiltinESMExports(); }
  });
} finally {
  fs.rmSync(temporary, { recursive: true, force: true });
}
if (failures) process.exitCode = 1;
