import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const sandbox = fs.realpathSync(process.argv[2]);
const taskHome = path.join(sandbox, 'home');
process.env.RUFLO_SOURCE_PATCH_HOME = taskHome;
process.env.RUFLO_NPX_ROOT = path.join(sandbox, 'npx');
process.env.RUFLO_GLOBAL_ROOT = path.join(sandbox, 'global');
process.env.RSP_NO_LAUNCHCTL = '1';
delete process.env.RSP_NO_SELF_UPDATE;

// Every installer/fetch is injected. No native scheduler, network or package action runs.
const { PATCH_TARGETS } = await import('../lib/cwd/patch-library.mjs');
const { PLUGIN_TARGETS } = await import('../lib/plugin-registry.mjs');
const { writeState, readState } = await import('../lib/cwd/state.mjs');
const { syncLibFrom } = await import('../lib/cwd/stable.mjs');
const { currentVersion, selfUpdate } = await import('../lib/cwd/update-check.mjs');
const { checkDrift, runOnce } = await import('../lib/cwd/monitor.mjs');
const repo = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const source = path.join(sandbox, 'package');
fs.mkdirSync(path.join(source, 'lib'), { recursive: true });
fs.writeFileSync(path.join(source, 'lib', 'fixture.mjs'), 'export const version = 1;\n');
// A named framework package must carry the complete external entrypoint set.
for (const name of ['session-start', 'monitor-run', 'notify', 'memory-fence-recovery']) {
  fs.mkdirSync(path.join(source, 'lib/cwd'), { recursive: true });
  fs.writeFileSync(path.join(source, 'lib/cwd', name + '.mjs'), 'export const inert = true;\n');
}
const packageVersion = version => fs.writeFileSync(path.join(source, 'package.json'),
  JSON.stringify({ name: '@sparkleideas/ruflo-source-patch', version }));
const full = { all: true, patchTargets: PATCH_TARGETS, pluginTargets: PLUGIN_TARGETS, retired: {} };
packageVersion('4.40.7');
syncLibFrom(path.join(source, 'lib'));
const tags = async () => [{ name: 'v4.40.7' }];
const checks = [];
async function check(name, run) {
  try { await run(); checks.push({ name, pass: true }); }
  catch (error) { checks.push({ name, pass: false, error: error.message }); }
}

await check('same release repairs incomplete all-mode using the exact immutable tag', async () => {
  writeState({ ...full, pluginTargets: PLUGIN_TARGETS.slice(1) });
  const calls = [];
  const result = await selfUpdate({ fetchJson: tags, run: (spec, argv) => {
    calls.push({ spec, argv }); writeState(full);
  } });
  assert.deepEqual(calls, [{ spec: 'github:sparkling/ruflo-source-patch#v4.40.7', argv: ['all', 'install'] }]);
  assert.equal(result.reconciled, true);
  assert.equal(result.updated, false);
});

await check('complete and explicitly curated same-release installations do not reinstall', async () => {
  for (const state of [full, { ...full, all: false, pluginTargets: [] }]) {
    writeState(state);
    const result = await selfUpdate({ fetchJson: tags, run: () => assert.fail('unexpected installer') });
    assert.equal(result.updated, false);
    assert.ok(!result.reconciled);
  }
});

await check('retired targets count as resolved and never resurrect', async () => {
  writeState({ ...full, pluginTargets: PLUGIN_TARGETS.slice(1),
    retired: { [PLUGIN_TARGETS[0]]: { reason: 'native replacement proven', at: '2026-11-30' } } });
  await selfUpdate({ fetchJson: tags, run: () => assert.fail('retirement was ignored') });
});

await check('null and false retirement entries do not suppress adoption', async () => {
  for (const value of [null, false]) {
    writeState({ ...full, pluginTargets: PLUGIN_TARGETS.slice(1), retired: { [PLUGIN_TARGETS[0]]: value } });
    let installed = false;
    await selfUpdate({ fetchJson: tags, run: () => { installed = true; writeState(full); } });
    assert.equal(installed, true);
  }
});

await check('failed or ineffective reconciliation stays incomplete and reports failure', async () => {
  writeState({ ...full, pluginTargets: PLUGIN_TARGETS.slice(1) });
  const failed = await selfUpdate({ fetchJson: tags, run: () => { throw new Error('fixture install failed'); } });
  assert.match(failed.error || '', /fixture install failed/);
  assert.ok(!failed.updated && !failed.reconciled);
  const ineffective = await selfUpdate({ fetchJson: tags, run: () => {} });
  assert.match(ineffective.error || '', /incomplete/i);
  assert.ok(!ineffective.updated && !ineffective.reconciled);
  assert.equal(readState().pluginTargets.includes(PLUGIN_TARGETS[0]), false);
});

await check('read-only drift check exposes missing adoption without recording targets', () => {
  writeState({ ...full, patchTargets: [], pluginTargets: [] });
  const before = fs.readFileSync(path.join(taskHome, '.ruflo-source-patch', 'state.json'));
  const result = checkDrift();
  assert.ok(result.drifting.some(line => /all.mode/i.test(line) && line.includes(PLUGIN_TARGETS[0])));
  assert.deepEqual(fs.readFileSync(path.join(taskHome, '.ruflo-source-patch', 'state.json')), before);
  runOnce();
  assert.match(fs.readFileSync(path.join(taskHome, '.ruflo-source-patch', 'problems.json'), 'utf8'), /all-mode adoption incomplete/);
});

await check('automatic child respects an uninstall that completed before its lock', () => {
  writeState({ ...full, all: false, patchTargets: [], pluginTargets: [] });
  const stateFile = path.join(taskHome, '.ruflo-source-patch', 'state.json');
  const before = fs.readFileSync(stateFile);
  const result = spawnSync(process.execPath, [path.join(repo, 'bin', 'cli.mjs'), 'all', 'install'],
    { env: { ...process.env, RSP_SELF_UPDATE: '1' }, encoding: 'utf8', timeout: 10000 });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /installation is now curated/);
  assert.deepEqual(fs.readFileSync(stateFile), before);
});

await check('automatic child cannot overwrite a newer concurrently synced release', async () => {
  writeState(full);
  const manifest = path.join(taskHome, '.ruflo-source-patch', 'lib-source.json');
  const before = fs.readFileSync(manifest);
  const advanced = JSON.stringify({ root: path.join(source, 'lib'), version: '999.0.0' });
  fs.writeFileSync(manifest, advanced);
  for (const target of ['all', 'monitor']) {
    const result = spawnSync(process.execPath, [path.join(repo, 'bin', 'cli.mjs'), target, 'install'],
      { env: { ...process.env, RSP_SELF_UPDATE: '1' }, encoding: 'utf8', timeout: 10000 });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /newer release is already synced/);
    assert.equal(fs.readFileSync(manifest, 'utf8'), advanced);
  }
  fs.writeFileSync(manifest, before);
  let called = false;
  await selfUpdate({ fetchJson: async () => {
    fs.writeFileSync(manifest, advanced); return [{ name: 'v4.40.8' }];
  }, run: () => { called = true; } });
  assert.equal(called, false);
  fs.writeFileSync(manifest, before);
});

await check('failed copy cannot publish a new synced release identity', () => {
  const broken = path.join(sandbox, 'broken');
  fs.mkdirSync(path.join(broken, 'lib'), { recursive: true });
  fs.writeFileSync(path.join(broken, 'package.json'), '{"version":"4.40.8"}');
  fs.symlinkSync(path.join(broken, 'absent'), path.join(broken, 'lib', 'unreadable.mjs'));
  assert.throws(() => syncLibFrom(path.join(broken, 'lib')), /unsafe file/);
  assert.equal(currentVersion(), '4.40.7');
  assert.throws(() => syncLibFrom(path.join(broken, 'absent')), /ENOENT/);
  assert.equal(currentVersion(), '4.40.7');
});

await check('installed package replacement does not relabel the running stable copy', () => {
  packageVersion('4.40.8');
  assert.equal(currentVersion(), '4.40.7');
});

await check('npx cache removal preserves the copied release identity and forward update', async () => {
  fs.rmSync(source, { recursive: true });
  assert.equal(currentVersion(), '4.40.7');
  writeState(full);
  const calls = [];
  const result = await selfUpdate({ fetchJson: async () => [{ name: 'v4.40.8' }],
    run: (spec, argv) => calls.push({ spec, argv }) });
  assert.equal(result.updated, true);
  assert.deepEqual(calls, [{ spec: 'github:sparkling/ruflo-source-patch#v4.40.8', argv: ['all', 'install'] }]);
});

await check('legacy missing provenance reports unavailable updates through the actual tick', () => {
  const isolatedHome = path.join(sandbox, 'unknown-home');
  const stable = path.join(isolatedHome, '.ruflo-source-patch');
  fs.mkdirSync(stable, { recursive: true });
  fs.cpSync(path.join(repo, 'lib'), path.join(stable, 'lib'), { recursive: true });
  fs.writeFileSync(path.join(stable, 'lib-source.json'), JSON.stringify({ root: path.join(source, 'absent') }));
  fs.writeFileSync(path.join(stable, 'state.json'), JSON.stringify({ all: true, patchTargets: [], pluginTargets: [] }));
  const cwd = path.join(stable, 'lib', 'cwd');
  const feed = path.join(stable, 'problems.json'), logfile = path.join(stable, 'monitor.log');
  const tick = (name, failed, updates) => {
    const coverage = fs.mkdtempSync(path.join(sandbox, 'tick-'));
    // Neither stale diagnostics nor coverage from a nested child count.
    for (const file of [feed, logfile]) if (fs.existsSync(file)) fs.renameSync(file, path.join(coverage, path.basename(file)));
    // Wait for this disposable tick and its V8 receipt. A fixed wall-clock
    // cutoff could kill a valid run inside the fixture's mutation lock.
    const result = spawnSync(process.execPath, [path.join(cwd, 'monitor-run.mjs')], {
      env: { ...process.env, HOME: isolatedHome, CODEX_HOME: path.join(isolatedHome, '.codex'),
        RSP_CODEX_BIN: '/usr/bin/false', RUFLO_SOURCE_PATCH_HOME: isolatedHome, RSP_NO_SELF_UPDATE: updates ? '' : '1',
        RSP_NO_STALE_WRITER_KILL: '1', NODE_V8_COVERAGE: coverage },
      encoding: 'utf8',
    });
    assert.ifError(result.error);
    assert.equal(result.signal, null);
    assert.equal(result.status, failed ? 1 : 0, result.stderr);
    const files = fs.readdirSync(coverage).filter(f => f.startsWith('coverage-' + result.pid + '-') && f.endsWith('-0.json'));
    assert.equal(files.length, 1);
    const scripts = JSON.parse(fs.readFileSync(path.join(coverage, files[0]), 'utf8')).result;
    const calls = {};
    for (const [file, fn] of [['monitor', 'scheduledComposition'], ['stale-writer', 'recoverStaleWriters'],
      ['package-maintenance', 'runPackageMaintenance'], ['update-check', 'selfUpdate']]) {
      const script = scripts.find(s => s.url === pathToFileURL(path.join(cwd, file + '.mjs')).href);
      calls[fn] = script?.functions.find(f => f.functionName === fn)?.ranges[0].count;
      assert.equal(calls[fn], 1, fn);
    }
    const log = fs.readFileSync(logfile, 'utf8');
    const problems = fs.existsSync(feed) ? fs.readFileSync(feed, 'utf8') : '';
    assert.doesNotMatch(log, /staying on|ERROR monitor tick failed|WARN (?:stale-writer recovery|package maintenance) failed/);
    assert.equal(/all-mode adoption incomplete/.test(problems), failed);
    assert.equal(/synced release identity is unavailable/.test(problems), updates);
    const rows = log.match(/PATCH-COMPOSE .*/g);
    assert.equal(rows?.length, 1);
    assert.match(rows[0], failed ? /incomplete=[1-9]\d* errors=0 / : /patched=0 incomplete=0 errors=0 /);
    if (failed) assert.ok(rows[0].endsWith('observed=' + (name === 'unchanged')), rows[0]);
    console.log(JSON.stringify({ name, pid: result.pid, status: result.status, calls, composition: rows[0], updates }));
  };
  tick('missing', true, true);
  tick('unchanged', true, true);
  fs.writeFileSync(path.join(stable, 'state.json'), JSON.stringify({ all: false, patchTargets: [], pluginTargets: [] }));
  tick('clean', false, false);
  tick('clean-without-release-identity', false, true);
});

await check('no downgrade, branch execution or install while disabled/offline', async () => {
  writeState({ ...full, pluginTargets: [] });
  const neverRun = () => assert.fail('unexpected installer');
  for (const fetchJson of [async () => [{ name: 'v4.40.6' }],
    async () => [{ name: 'main' }], async () => { throw new Error('offline'); }]) {
    const result = await selfUpdate({ fetchJson, run: neverRun });
    assert.ok(!result.updated && !result.reconciled);
  }
  process.env.RSP_NO_SELF_UPDATE = '1';
  await selfUpdate({ fetchJson: tags, run: neverRun });
});

for (const result of checks) console.log(`${result.pass ? 'PASS' : 'FAIL'} ${result.name}${result.error ? `: ${result.error}` : ''}`);
assert.equal(checks.filter(result => !result.pass).length, 0, 'all-mode adoption regression(s)');
