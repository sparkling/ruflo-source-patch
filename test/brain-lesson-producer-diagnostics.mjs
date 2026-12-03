import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const self = fileURLToPath(import.meta.url), root = path.dirname(path.dirname(self));
const fixtures = path.join(root, 'test/fixtures/brain-lesson-producer-diagnostics');
const profiles = JSON.parse(fs.readFileSync(path.join(fixtures, 'sources.json'), 'utf8'));
const profileIndex = process.argv.indexOf('--profile');
if (profileIndex < 0) {
  // The normal runner supplies a sandbox argument, not a profile selector.
  for (const { family } of profiles) {
    const run = spawnSync(process.execPath, ['--import', path.join(root, 'test/guard-real-runtime.mjs'),
      self, '--profile', family], { encoding: 'utf8', env: process.env });
    assert.equal(run.status, 0, run.stderr + run.stdout); assert.equal(run.signal, null);
    process.stdout.write(run.stdout);
  }
  process.exit(0);
}
const profile = profiles.find(row => row.family === process.argv[profileIndex + 1]);
assert(profile, 'explicit fixture family is required');
const temp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'rsp-lesson-result-')));
for (const [key, folder] of Object.entries({ RUFLO_SOURCE_PATCH_HOME: 'user-home', RUFLO_NPX_ROOT: 'npx',
  RUFLO_GLOBAL_ROOT: 'global', RSP_CODEX_HOME: 'codex', RSP_RUVNET_BRAIN_HOME: 'brain-selector',
  RSP_RUVNET_BRAIN_MARKETPLACE: 'marketplace', RSP_RUVNET_BRAIN_RUNTIME: 'brain-runtime', CLAUDE_PLUGIN_ROOT: 'plugin' }))
  process.env[key] = path.join(temp, folder);
process.env.CODEX_HOME = process.env.RSP_CODEX_HOME;
fs.mkdirSync(process.env.RUFLO_SOURCE_PATCH_HOME);
const patcher = await import('../lib/brain-lesson-producer-diagnostics/patcher.mjs');
const { patchSource, isPatched, reverse, EDITS, NAME, RELATIVE } = patcher;
const source = fs.readFileSync(path.join(fixtures, profile.producerFixture), 'utf8');
const nativeWriter = fs.readFileSync(path.join(fixtures, profile.loggerFixture), 'utf8');
const sha = text => createHash('sha256').update(text).digest('hex');
assert.equal(sha(source), profile.producerFixtureSha256); assert.equal(sha(nativeWriter), profile.loggerSha256);
const result = patchSource(source); assert.deepEqual(result.missing, []);
const patched = result.next; assert.ok(isPatched(patched)); assert.equal(reverse(patched), source);
assert.equal(patchSource(patched).next, patched);
for (const broken of [source.replace(EDITS[0][0], ''), source + EDITS[0][0],
  patched.replace('lessonProducerFailures.push', 'foreignPush'), source.replace(/timeout: (remaining|producerTimeout),/, 'timeout: unknownBudget,')])
  assert.ok(patchSource(broken).missing.length);
const start = 'const rawLines = [];';
const end = '// ── Parse candidates.';
const fragment = text => text.slice(text.indexOf(start), text.indexOf(end));
let count = 0;
const results = [];
try {
  function run(text, fixture, mode = 'native', home = path.join(temp, 'home-' + count)) {
    const dir = path.join(temp, 'case-' + count++); fs.mkdirSync(dir);
    const helpers = { native: nativeWriter, old: 'export const historical = true;',
      malformed: 'export function recordHookFailure(', throwing: 'export function recordHookFailure(){throw Error("PRIVATE_LOGGER");}' };
    if (helpers[mode]) fs.writeFileSync(path.join(dir, 'hook-failures.mjs'), helpers[mode]);
    const prefix = `import crypto from 'node:crypto';
const fixture=${JSON.stringify(fixture)};
const calls=[];
const Date={now:()=>1000};
const payload=Buffer.from('PRIVATE_INPUT_'+'x'.repeat(fixture.inputSize||151482));
const EVENT='PreToolUse-write',event={hook_event_name:'PreToolUse'};
const PRODUCER_TIMEOUT_MS=2000,MAX_BUFFER=1<<20;
const producers=Array.from({length:fixture.producers||1},()=>({argv:['native-bash','selected/lesson-hooks.sh','PreToolUse-write'],channels:fixture.channels||['lesson'],feedStdin:true}));
const spawnSync=(executable,argv,options)=>{
 calls.push({executable,argv,timeout:options.timeout,maxBuffer:options.maxBuffer,inputBytes:options.input.length,inputSha256:crypto.createHash('sha256').update(options.input).digest('hex'),emit:options.env.RUVNET_EMIT_CANDIDATES});
 if(fixture.throwSpawn)throw Error('PRIVATE_SPAWN');
 return {pid:1234,status:fixture.status,signal:fixture.signal??null,error:fixture.error??undefined,
 stdout:fixture.stdout===null?null:Buffer.from(fixture.stdout||''),stderr:fixture.stderr===null?null:Buffer.from(fixture.stderr||'')};
};
`;
    const script = path.join(dir, 'exercise.mjs');
    fs.writeFileSync(script, prefix + fragment(text) + '\nconsole.log(JSON.stringify({rawLines,calls}));\n');
    const env = { ...process.env, HOME: path.join(temp, 'user-home'), CODEX_HOME: path.join(temp, 'codex'),
      CLAUDE_PLUGIN_ROOT: dir, RUFLO_SOURCE_PATCH_HOME: path.join(temp, 'rsp-home'),
      RSP_RUVNET_BRAIN_HOME: path.join(temp, 'brain-selector'), RSP_RUVNET_BRAIN_RUNTIME: path.join(temp, 'brain-runtime'),
      RUVNET_BRAIN_HOME: home, NODE_OPTIONS: '--import=' + path.join(root, 'test/guard-real-runtime.mjs') };
    const run = spawnSync(process.execPath, [script], { env, encoding: 'utf8' });
    assert.equal(run.status, 0, run.stderr); assert.equal(run.stderr, '');
    const ledger = path.join(home, 'hook-failures.jsonl');
    const rows = fs.existsSync(ledger) ? fs.readFileSync(ledger, 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse) : [];
    return { output: JSON.parse(run.stdout), rows, home };
  }
  const cases = [
    ['healthy', { status: 0, stderr: '' }, false],
    ['healthy-candidate', { status: 0, stdout: '{\"channel\":\"lesson\",\"copy\":\"fixture\"}' }, false],
    ['non-lesson-failure', { status: 1, stderr: 'PRIVATE_STDERR', channels: ['advocacy'] }, false],
    ['thrown-spawn', { status: 1, throwSpawn: true }, false],
    ['stderr-only', { status: 0, stderr: 'PRIVATE_STDERR' }, true],
    ['nonzero', { status: 1, stderr: '', stdout: 'PRIVATE_PARTIAL_OUTPUT' }, true],
    ['signal', { status: null, signal: 'SIGTERM', stdout: null, stderr: null }, true],
    ['spawn-error', { status: null, error: { code: 'ETIMEDOUT', message: 'PRIVATE_EXCEPTION' }, stderr: null }, true],
    ['unknown-codes', { status: null, signal: 'PRIVATE_SIGNAL', error: { code: 'PRIVATE_CODE' }, stderr: 'PRIVATE_STDERR' }, true],
    ['multiple-producers', { status: 1, stderr: 'PRIVATE_STDERR', producers: 2 }, true],
    ['native-cap-sized-input', { status: 0, stderr: 'PRIVATE_STDERR', inputSize: 900000 }, true],
  ];
  for (const [name, fixture, shouldRecord] of cases) {
    const before = run(source, fixture), after = run(patched, fixture);
    assert.deepEqual(after.output, before.output, name + ' native output/invocation changed');
    assert.equal(after.rows.length, shouldRecord ? (profile.family === 'legacy' ? fixture.producers || 1 : 1) : 0, name);
    if (shouldRecord) {
      const row = after.rows[0]; assert.equal(row.status, fixture.status);
      assert.equal(row.childPid, 1234); assert.equal(row.budgetMs, after.output.calls[0].timeout);
      assert.equal(row.stdin.bytes, after.output.calls[0].inputBytes);
      assert.equal(row.stdin.sha256, after.output.calls[0].inputSha256);
      assert.equal(row.stderr.bytes, fixture.stderr === null ? null : Buffer.byteLength(fixture.stderr || ''));
      assert.equal(row.errorPresent, Boolean(fixture.error));
      assert.ok(!JSON.stringify(row).includes('PRIVATE_'));
      if (name === 'unknown-codes') { assert.equal(row.signal, 'unknown'); assert.equal(row.errorCode, 'unknown'); }
    }
    results.push({ name, outputAndProducerCallsUnchanged: true, records: after.rows.length });
  }
  for (const mode of ['missing', 'old', 'malformed', 'throwing']) {
    const fixture = { status: 0, stderr: 'PRIVATE_STDERR' };
    const before = run(source, fixture), after = run(patched, fixture, mode);
    assert.deepEqual(after.output, before.output); assert.equal(after.rows.length, 0);
    results.push({ name: mode + '-helper', advisoryUnchanged: true, records: 0 });
  }
  const unavailable = path.join(temp, 'not-a-directory'); fs.writeFileSync(unavailable, 'fixture');
  const failed = run(patched, { status: 1 }, 'native', unavailable);
  assert.equal(failed.output.rawLines.length, 1); assert.equal(failed.rows.length, 0);
  results.push({ name: 'native-writer-unavailable', advisoryUnchanged: true, records: 0 });
  const shared = path.join(temp, 'repeat-home');
  run(patched, { status: 1 }, 'native', shared);
  const second = run(patched, { status: 1 }, 'native', shared);
  assert.equal(second.rows.length, profile.family === 'legacy' ? 2 : 1);
  if (profile.family !== 'legacy') assert.equal(Object.values(JSON.parse(fs.readFileSync(path.join(shared, 'hook-failures.window.json'))))[0].count, 2);
  results.push({ name: 'native-repeat-behavior', records: second.rows.length, occurrences: 2, individualSecondTupleNotClaimed: profile.family !== 'legacy' });
  const rotate = path.join(temp, 'rotate-home');fs.mkdirSync(rotate);
  fs.writeFileSync(path.join(rotate, 'hook-failures.jsonl'), 'x'.repeat(262145));
  const rotated = run(patched, { status: 1 }, 'native', rotate);
  assert.equal(rotated.rows.length, 1);assert.equal(fs.statSync(path.join(rotate, 'hook-failures.jsonl.1')).size, 262145);
  results.push({ name: 'native-rotation', oldBytesRetained: 262145, records: 1 });
  // Actual normal descriptor/composer/all-mode seam, isolated from every inherited selector.
  const write = (file, body) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, body); };
  const { fixtureSources, VENDOR_SPECS } = await import('../lib/brain-managed-memory-boundary/transforms.mjs');
  const envelope = await import('../lib/brain-adr-envelope/patcher.mjs');
  const native = fixtureSources();
  const roots = [path.join(process.env.RSP_RUVNET_BRAIN_HOME, 'versions/5.5.2'),
    path.join(process.env.RSP_CODEX_HOME, 'plugins/cache/ruvnet-brain/ruvnet-brain/5.5.2')];
  const retained = path.join(process.env.RSP_RUVNET_BRAIN_HOME, 'versions/4.7.14');
  const absent = path.join(process.env.RSP_RUVNET_BRAIN_HOME, 'versions/4.7.13');
  const seed = (folder, version, owned = false) => {
    write(path.join(folder, '.claude-plugin/plugin.json'), JSON.stringify({ name: 'ruvnet-brain', version }));
    for (const spec of VENDOR_SPECS) write(path.join(folder, spec.relative), spec.id === 'shim'
      ? native.nativeShim.replace('};', envelope.SPECS[0].edits[0][0] + '\n};')
      : spec.id === 'hijack' ? native.nativeHijack : native.mcp4310);
    write(path.join(folder, 'scripts/hook-input.mjs'), 'export function readStdinBounded(){}');
    write(path.join(folder, 'scripts/decision-gate.mjs'), envelope.SPECS[1].edits.map(([from]) => from).join('\n'));
    write(path.join(folder, RELATIVE), owned ? patched : source);
    write(path.join(folder, 'scripts/hook-failures.mjs'), nativeWriter);
  };
  roots.forEach(folder => seed(folder, '5.5.2')); seed(retained, '4.7.14', true); seed(absent, '4.7.13');
  const active = path.join(process.env.RSP_RUVNET_BRAIN_HOME, 'active.json');
  const activeBytes = JSON.stringify({ version: '5.5.2', codeRoot: 'versions/5.5.2' }); write(active, activeBytes);
  const files = [...roots, retained].map(folder => path.join(folder, RELATIVE));
  assert.deepEqual([...patcher.discover()].sort(), [...files].sort()); assert(patcher.preflight().ok);
  const compose = await import('../lib/plugin-compose.mjs'), state = await import('../lib/cwd/state.mjs');
  const { PLUGIN_TARGETS } = await import('../lib/plugin-registry.mjs');
  const { PATCH_TARGETS } = await import('../lib/cwd/patch-library.mjs');
  state.writeState({ patchTargets: PATCH_TARGETS, pluginTargets: PLUGIN_TARGETS.filter(name => name !== NAME),
    retired: {}, retirementHistory: {}, all: true });
  assert.deepEqual(state.missingAllTargets(), [NAME]);
  const previous = state.readState(); state.withPatchMutationLock(() => state.addPluginTargets([NAME]));
  const desired = state.readState(); assert.equal(desired.all, true); assert.deepEqual(state.missingAllTargets(), []);
  assert.deepEqual({ ...desired, pluginTargets: previous.pluginTargets }, previous);
  const invoke = () => state.withPatchMutationLock(() => compose.applyComposed(
    desired.pluginTargets.filter(name => compose.COMPOSE_TARGETS.includes(name)), { files, cliTargets: desired.patchTargets }));
  const missing = files[1]; fs.unlinkSync(missing); assert.equal(patcher.discover().length, 3); assert(!patcher.preflight().ok);
  const unrelated = compose.applyComposed([envelope.NAME], { files: roots.map(folder => path.join(folder, 'scripts/hook-shim.mjs')) });
  assert.equal(unrelated.incomplete, 0, unrelated.log.join('\n')); assert.equal(unrelated.errors, 0);
  assert(invoke().incomplete > 0); assert(files.every(file => !fs.existsSync(file + '.rsp-backup')));
  write(missing, source);
  const helper = path.join(roots[1], 'scripts/hook-failures.mjs');
  fs.unlinkSync(helper); assert(!patcher.preflight().ok); assert(invoke().incomplete > 0); write(helper, 'export function recordHookFailure(){}');
  assert(!patcher.preflight().ok, 'unknown helper is not installation proof'); write(helper, nativeWriter);
  const other = path.join(temp, 'foreign.mjs'); write(other, source);
  for (const kind of ['symlink', 'hardlink', 'unknown', 'partial']) {
    fs.unlinkSync(missing);
    if (kind === 'symlink') fs.symlinkSync(other, missing);
    else if (kind === 'hardlink') fs.linkSync(other, missing);
    else write(missing, kind === 'partial' ? patched.replace('lessonProducerFailures.push', 'foreignPush') : 'unknown native source');
    assert(!patcher.preflight().ok, kind); fs.unlinkSync(missing); write(missing, source);
  }
  const realLstat = fs.lstatSync;
  try {
    fs.lstatSync = (file, ...args) => { const value = realLstat(file, ...args); return file === helper
      ? new Proxy(value, { get: (target, key) => key === 'uid' ? target.uid + 1 : Reflect.get(target, key) }) : value; };
    assert(!patcher.preflight().ok, 'foreign logger owner refuses');
  } finally { fs.lstatSync = realLstat; }
  const scripts = path.join(roots[1], 'scripts'), moved = path.join(temp, 'foreign-scripts');
  fs.renameSync(scripts, moved); fs.symlinkSync(moved, scripts); assert(!patcher.preflight().ok);
  fs.unlinkSync(scripts); fs.renameSync(moved, scripts);
  fs.unlinkSync(active); assert.equal(patcher.discover().length, 0); assert(!patcher.preflight().ok); write(active, activeBytes);
  const helpersBefore = [...roots, retained].map(folder => [path.join(folder, 'scripts/hook-failures.mjs'), nativeWriter]);
  const installed = invoke(); assert.equal(installed.errors, 0, installed.log.join('\n'));
  assert.equal(installed.incomplete, 0, installed.log.join('\n')); assert.equal(installed.patched, 2); assert.equal(installed.unchanged, 1);
  assert.deepEqual(compose.statusComposed([NAME])[NAME], { files: 3, patched: 3 });
  for (const file of files) { assert.equal(fs.readFileSync(file, 'utf8'), patched); assert.equal(compose.composeSource(source, desired.pluginTargets, { file }), patched); }
  for (const file of files.slice(0, 2)) assert.equal(fs.readFileSync(file + '.rsp-backup', 'utf8'), source);
  for (const [file, bytes] of helpersBefore) assert.equal(fs.readFileSync(file, 'utf8'), bytes, 'native logger is not a write target');
  assert.equal(invoke().unchanged, 3);
  const { runPluginCommand } = await import('../lib/plugin-command.mjs'); assert.equal(runPluginCommand(NAME, 'status'), true);
  const removal = compose.reconcile(desired.pluginTargets.filter(name => name !== NAME), [NAME]);
  assert.equal(removal.errors, 0, removal.log.join('\n')); assert.equal(removal.incomplete, 0, removal.log.join('\n'));
  files.forEach(file => assert.equal(fs.readFileSync(file, 'utf8'), source));
  assert.equal(fs.readFileSync(path.join(absent, RELATIVE), 'utf8'), source); assert.equal(fs.readFileSync(active, 'utf8'), activeBytes);
  results.push({ name: 'normal-composer-and-discovery', selected: 3, unrelatedPartialOwner: 'passed', nativeLoggerWrites: 0 });
  console.log(JSON.stringify({ family: profile.family, cases: results, nativeCases: cases.length, assertionsPassed: true,
    productionOperations: 0, sourceInvocation: 'Exact captured-producer block only, with inert spawn and disposable native failure writer' }, null, 2));
} finally { fs.rmSync(temp, { recursive: true, force: true }); }
