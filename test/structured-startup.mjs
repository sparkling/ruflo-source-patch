// Exercise the registered hook against two complete, isolated publications.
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
const member = path.join(brainRoot, 'kb/forge-guard.mjs');
const source = fs.readFileSync(new URL('./fixtures/brain-forge-jsonl/forge-guard.mjs', import.meta.url), 'utf8');
const desired = patcher.patchSource(source);

const { stagePublicationCheckout } = await import('./fixtures.mjs');
const { syncLibFrom, publishedLibRoot } = await import('../lib/cwd/stable.mjs');
const { installHook } = await import('../lib/cwd/hooks.mjs');
const manifest = path.join(paths.STABLE_DIR, 'lib-source.json');
const saved = [member, health.HEALTH_PROOF, paths.PROBLEMS_PATH, paths.STATE_PATH];
const snapshot = () => saved.map(f => [fs.statSync(f, { bigint: true }).ctimeNs, fs.readFileSync(f)]);
const policy = { enabled: true, runtimeMode: 'shared-only', composeInstalled: true };
const config = path.join(paths.STABLE_DIR, 'package-maintenance.json');
const receipt = path.join(paths.STABLE_DIR, 'shared-runtime.json');

function run(overrides = {}, script = paths.SESSION_START_SCRIPT) {
  const child = spawnSync(process.execPath, [script], {
    cwd: isolatedHome, input: '{}', encoding: 'utf8',
    env: { ...process.env, HOME: isolatedHome, ORCA_STRUCTURED_SESSION: '1',
      ORCA_AGENT_SESSION_ID: 'fixture', RSP_PATCH_LOCK_TIMEOUT_MS: '1000', ...overrides },
  });
  assert.equal(child.status, 0, child.stderr);
  return child.stdout;
}

try {
  fs.mkdirSync(path.dirname(member), { recursive: true });
  fs.writeFileSync(member, desired.next);
  fs.writeFileSync(member + '.rsp-backup', source);
  fs.mkdirSync(path.dirname(paths.SETTINGS_PATH), { recursive: true });
  fs.writeFileSync(paths.SETTINGS_PATH, '{}');
  const input = stagePublicationCheckout(path.join(temporary, 'distributor'));
  const sample = path.join(input, 'cwd/fixture-generation.txt');
  fs.writeFileSync(sample, 'first');
  syncLibFrom(input);
  installHook();
  const settings = fs.readFileSync(paths.SETTINGS_PATH, 'utf8');
  assert.equal(JSON.parse(settings).hooks.SessionStart[0].hooks[0].command, 'node "' + paths.SESSION_START_SCRIPT + '"');
  const first = publishedLibRoot();
  const targets = { patchTargets: [], pluginTargets: [patcher.NAME], all: false };
  state.writeState(targets);
  const result = health.qualifyInstalledHealth(state.readState(), {
    extras: incremental.maintenanceChecks(state.readState(), { monitor: true }),
  });
  assert.equal(result.healthy, true, result.log.join('\n'));
  const unlock = state.acquirePatchMutationLock();
  try { health.publishInstalledHealth(result.proof); } finally { unlock(); }
  fs.writeFileSync(paths.PROBLEMS_PATH, JSON.stringify({ problems: ['keep'] }));
  fs.writeFileSync(config, JSON.stringify(policy));
  fs.writeFileSync(path.join(paths.STABLE_DIR, 'package-maintenance-receipt.json'), '{');
  fs.writeFileSync(receipt, JSON.stringify({ at: new Date().toISOString(), problems: ['fixture'] }));
  fs.writeFileSync(member, source);
  const before = snapshot();

  function checkLocked() {
    const release = state.acquirePatchMutationLock();
    try {
      const lock = fs.readFileSync(state.PATCH_MUTATION_LOCK_PATH, 'utf8');
      const output = run();
      assert.match(output, /Read-only startup\. Settled=false, healthy=/);
      assert.match(output, /Shared monitor.*1 finding/);
      assert.doesNotMatch(output, /timed out|re-apply failed|health unavailable|configuration unreadable/i);
      assert.equal(fs.readFileSync(state.PATCH_MUTATION_LOCK_PATH, 'utf8'), lock);
      assert.deepEqual(snapshot(), before);
    } finally { release(); }
  }
  checkLocked();
  fs.writeFileSync(sample, 'second');
  syncLibFrom(input);
  assert.notEqual(publishedLibRoot(), first);
  installHook();
  assert.equal(fs.readFileSync(paths.SETTINGS_PATH, 'utf8'), settings);
  checkLocked();
  console.log('PASS structured SessionStart retains lock, intent, pending warnings and proof across a release');

  const original = fs.readFileSync(manifest, 'utf8');
  for (const raw of ['{', JSON.stringify({ ...JSON.parse(original), phase: 'prepared' }),
    JSON.stringify({ ...JSON.parse(original), digest: '0'.repeat(64) })]) {
    fs.writeFileSync(manifest, raw);
    assert.match(run(), /publication unverified/i);
    assert.deepEqual(snapshot(), before);
  }
  fs.writeFileSync(manifest, original);
  assert.match(run({}, path.join(first, 'cwd/session-start.mjs')), /publication unverified/i);
  const probe = path.join(temporary, 'observer-fixture.mjs');
  const env = { NODE_OPTIONS: (process.env.NODE_OPTIONS || '') + ' --import=' + probe };
  fs.writeFileSync(probe, `import fs from 'node:fs';
    if (process.argv[2] === '--observe-structured') {
      const read = fs.readFileSync;
      fs.readFileSync = function(file, ...args) {
        const bytes = read.call(this, file, ...args);
        if (String(file) === ${JSON.stringify(receipt)}) fs.writeFileSync(${JSON.stringify(manifest)}, '{');
        return bytes;
      };
    }`);
  assert.match(run(env), /publication unverified/i);
  assert.equal(fs.readFileSync(manifest, 'utf8'), '{');
  fs.writeFileSync(manifest, original);
  fs.writeFileSync(probe, "if (process.argv[2] === '--observe-structured') Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 65000);");
  const t0 = Date.now();
  assert.match(run(env), /observation timed out.*health unverified/i);
  assert.ok(Date.now() - t0 < 60000);
  assert.deepEqual(snapshot(), before);
  console.log('PASS malformed, incomplete, stale, changing and stalled observations warn without reapply');

  fs.writeFileSync(receipt, '{');
  assert.match(run(), /Shared monitor result unavailable/);
  for (const value of ['{', 'null', '{"enabled":true,"runtimeMode":"unknown"}']) {
    fs.writeFileSync(config, value);
    assert.match(run(), /configuration unreadable/);
    assert.deepEqual(snapshot(), before);
  }
  for (const [settings, flags] of [[policy, { ORCA_AGENT_SESSION_ID: ' ' }],
    [policy, { ORCA_STRUCTURED_SESSION: '0' }], [{ ...policy, composeInstalled: false }, {}],
    [{ ...policy, enabled: false }, {}], [{ ...policy, runtimeMode: 'shared-and-normal' }, {}]]) {
    fs.writeFileSync(config, JSON.stringify(settings));
    fs.writeFileSync(member, source);
    assert.doesNotMatch(run(flags), /Read-only startup|unverified/);
    assert.equal(fs.readFileSync(member, 'utf8'), desired.next);
  }
  console.log('PASS ordinary repair unaffected by malformed prior receipt or a different maintenance scope');
} finally { fs.rmSync(temporary, { recursive: true, force: true }); }
