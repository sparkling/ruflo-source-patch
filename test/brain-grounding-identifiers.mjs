import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'rsp-grounding-identifiers-')));
for (const [key, folder] of Object.entries({ HOME: 'home', RUFLO_SOURCE_PATCH_HOME: 'home', RUFLO_NPX_ROOT: 'npx',
  RUFLO_GLOBAL_ROOT: 'global', CODEX_HOME: 'codex', RSP_CODEX_HOME: 'codex', RSP_RUVNET_BRAIN_HOME: 'brain',
  RSP_RUVNET_BRAIN_MARKETPLACE: 'marketplace', RSP_RUVNET_BRAIN_RUNTIME: 'runtime', CLAUDE_PLUGIN_ROOT: 'plugin' }))
  process.env[key] = path.join(root, folder);
fs.mkdirSync(process.env.HOME);
const patcher = await import('../lib/brain-grounding-identifiers/patcher.mjs');
const { patchSource, reverse, isPatched, NAME, RELATIVE, EDITS, MATCHER, PATCH_MARKER } = patcher;
const native = await import('../lib/brain-grounding-code/native.mjs');
const input = await import('../lib/brain-policy-input/patcher.mjs');
const readFixture = name => fs.readFileSync(new URL('./fixtures/brain-grounding-code/' + name, import.meta.url), 'utf8');
const legacy = readFixture('native-4.5.9.sh'), modern = readFixture('native-5.5.2.sh');
const current = readFixture('native-5.5.7.sh');
const helper = readFixture('projection-native-4.7.28.mjs'), entrypoint = readFixture('entrypoint-native-4.7.28.mjs');
const write = (file, body) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, body); };
let assertions = 0;
try {
  assert.equal(createHash('sha256').update(modern).digest('hex'), '53e787148a4c1e129a8e205108b4e0f92f35845601f7cd68f523cb3f1d8db6b0');
  for (const source of [legacy, input.patchSource(legacy).next, modern, current]) {
    const edits = source === current ? patcher.NATIVE_EDITS : EDITS;
    const result = patchSource(source); assert.deepEqual(result.missing, []); assert(isPatched(result.next));
    assert.equal(reverse(result.next), source, 'every unchanged native input/evidence/substance byte is preserved');
    assert.deepEqual(patchSource(result.next), { next: result.next, applied: [], missing: [] });
    assert(native.nativeSatisfied(result.next), 'validated sibling is removed only for native replacement proof');
    if (source === current) {
      const changed = source.replace("RVF_RE='", "RVF_RE='.*");
      assert(patchSource(changed).missing.length, 'native regex policy is an exact dependency');
      assert.equal(patchSource(changed).next, changed);
    }
    for (const bad of [source + source, source.replace(edits[0][0], ''), source.replace(edits[1][0], ''),
      result.next.replace('rsp_matched=1', 'rsp_matched=0'), result.next + '\n' + PATCH_MARKER]) {
      assert(patchSource(bad).missing.length); assert.equal(patchSource(bad).next, bad);
      assert(!native.nativeSatisfied(bad), 'unknown or altered overlay cannot prove native retirement');
    }
    assert(!native.nativeSatisfied(result.next + '\n# unrelated unknown source'));
    const syntax = spawnSync('/bin/bash', ['-n'], { input: result.next, encoding: 'utf8' });
    assert.equal(syntax.status, 0, syntax.stderr); assertions++;
  }
  const patched = patchSource(modern).next;
  const samples = [
    ['srvfdw', false], ['pg_foreign_server.srvfdw', false], ['SRVFDW', false], ['unrelated_srvfdw_column', false],
    ['SELECT c.srvfdw FROM pg_foreign_server c', false], ['service', false],
    ['rvf', true], ['RVF', true], ['RvF', true], ['@ruvector/rvf-wasm', true], ['rvf-node', true],
    ['./model.rvf', true], ['/formats/rvf/store', true], ['rvf::open', true], ['mcp__rvf__query', true],
    ['rvf_store', true], ['RVFStore', true], ['RvfStore', true], ['rvfStore', true], ['myRvfStore', true],
    ['readRVF', true], ['rvf2', true], ['Rvf2', true], ['myRVF2', true],
    ['\\nrvf', true], ['\\trvf', true], ['\\u0020rvf', true], ['\\u0061rvfOpaque', true],
    ['rvf ←', true], ['πrvf', true], ['srvfdw; rvf', true], ['srvfdw; RVFStore', true],
  ];
  const shell = `${MATCHER}\nshopt -s nocasematch\nrsp_grounding_term_present "$1" "$2"; r=$?\nshopt -q nocasematch || exit 90\nprintf '%s' "$r"\n`;
  function match(text, term = 'rvf') {
    const run = spawnSync('/bin/bash', ['--noprofile', '--norc', '-c', shell, 'inert-fixture', text, term], {
      encoding: 'utf8', env: { HOME: process.env.HOME, PATH: '/usr/bin:/bin', LC_ALL: 'C' } });
    assert.equal(run.status, 0, run.stderr); assert.equal(run.stderr, ''); assertions++;
    return run.stdout === '0';
  }
  for (const [text, expected] of samples) assert.equal(match(text), expected, text);
  for (const term of ['agentdb', 'metaharness', 'ruvector', 'aidefence', 'agentic-flow', 'agentic-qe', 'ruv-swarm', 'ruflo']) {
    assert(match('prefix' + term.toUpperCase() + 'suffix', term), 'other native product substring policy changed');
    assert(!match('ordinary', term));
  }
  // Exercise BOTH exact call sites, not only the helper. Simulated projection failure
  // leaves raw matches; projection success may remove only terms absent in its output.
  const rawLoop = patched.slice(patched.indexOf('MISSING=""'), patched.indexOf('\n  SEEN="$SEEN$t "')) + '\n  SEEN="$SEEN$t "\ndone';
  const projectedLoop = patched.slice(patched.indexOf('    PROJECTED_MISSING=""'), patched.indexOf('\n    MISSING="$PROJECTED_MISSING"'));
  const scans = `${MATCHER}\nshopt -s nocasematch\nINPUT=$1\nPROJECTED=$2\n${rawLoop}\nMISSING=$SEEN\nif [ "$3" = 0 ] && [ -n "$PROJECTED" ]; then\n${projectedLoop}\nSEEN=$PROJECTED_SEEN\nfi\nprintf '%s' "$SEEN"\n`;
  for (const [raw, projected, status, expected] of [
    ['srvfdw', '', '1', ''], ['rvf', '', '1', 'rvf '], ['rvf srvfdw', 'srvfdw', '0', ''],
    ['rvf srvfdw', 'RVFStore', '0', 'rvf '], ['agentdb srvfdw', '', '1', 'agentdb '],
    ['rvf', '', '0', 'rvf '], ['\\nrvf', '', '1', 'rvf '],
  ]) {
    const result = spawnSync('/bin/bash', ['--noprofile', '--norc', '-c', scans, 'inert-scans', raw, projected, status], {
      env: { HOME: process.env.HOME, PATH: '/usr/bin:/bin', LC_ALL: 'C' }, encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr); assert.equal(result.stdout, expected); assertions++;
  }
  // Keep every native 5.5.7 positive while retaining prior camel/version and
  // escaped-boundary protection in BOTH scans. Missing projection stays conservative.
  const currentPatched = patchSource(current).next;
  const nativeRegex = current.split('\n').find(line => line.startsWith('RVF_RE='));
  for (const [text, expected] of [...samples, ['rvfstore', true], ['rvfdatabase', true], ['rvfquery', true]]) {
    const run = spawnSync('/bin/bash', ['--noprofile', '--norc', '-c',
      nativeRegex + '\n' + patcher.NATIVE_MATCHER + '\nshopt -s nocasematch\nrsp_grounding_term_present "$1" rvf', 'native-identifiers', text],
    { encoding: 'utf8', env: { HOME: process.env.HOME, PATH: '/usr/bin:/bin', LC_ALL: 'C' } });
    assert.equal(run.status, expected ? 0 : 1, text); assert.equal(run.stderr, ''); assertions++;
  }
  const currentRaw = currentPatched.slice(currentPatched.indexOf('for t in agentdb'), currentPatched.indexOf('  SEEN="$SEEN$t "')) + '  SEEN="$SEEN$t "\ndone';
  const currentProjected = currentPatched.slice(currentPatched.indexOf('    PROJECTED_MISSING=""'), currentPatched.indexOf('\n    MISSING="$PROJECTED_MISSING"'));
  for (const [raw, projected, success, expected] of [
    ['srvfdw', '', false, ''], ['myRvfStore', '', false, 'rvf '], ['readRVF', '', false, 'rvf '],
    ['rvf2', '', false, 'rvf '], ['rvfstore', '', false, 'rvf '],
    ['rvf', 'srvfdw', true, ''], ['rvf', 'myRvfStore', true, 'rvf '], ['rvf', 'rvfstore', true, 'rvf '],
  ]) {
    const body = nativeRegex + '\n' + patcher.NATIVE_MATCHER + '\nshopt -s nocasematch\nINPUT=$1; PROJECTED=$2; SEEN=""; MISSING=""\n'
      + currentRaw + '\n' + (success ? currentProjected + '\nSEEN=$PROJECTED_SEEN\n' : '') + 'printf %s "$SEEN"';
    const run = spawnSync('/bin/bash', ['--noprofile', '--norc', '-c', body, 'native-scans', raw, projected],
      { encoding: 'utf8', env: { HOME: process.env.HOME, PATH: '/usr/bin:/bin', LC_ALL: 'C' } });
    assert.equal(run.status, 0, run.stderr); assert.equal(run.stdout, expected); assertions++;
  }
  const { fixtureSources, VENDOR_SPECS } = await import('../lib/brain-managed-memory-boundary/transforms.mjs');
  const fixtures = fixtureSources();
  const roots = [path.join(process.env.RSP_RUVNET_BRAIN_HOME, 'versions/5.5.2'),
    path.join(process.env.RSP_CODEX_HOME, 'plugins/cache/ruvnet-brain/ruvnet-brain/5.5.2')];
  const oldRoot = path.join(process.env.RSP_RUVNET_BRAIN_HOME, 'versions/4.7.14');
  const unowned = path.join(process.env.RSP_RUVNET_BRAIN_HOME, 'versions/4.7.13');
  const envelope = await import('../lib/brain-adr-envelope/patcher.mjs');
  const policyFixtures = JSON.parse(fs.readFileSync(new URL('./fixtures/brain-policy-input/native-5.4.1.json', import.meta.url)));
  function seed(folder, version, source) {
    write(path.join(folder, '.claude-plugin/plugin.json'), JSON.stringify({ name: 'ruvnet-brain', version }));
    for (const spec of VENDOR_SPECS) write(path.join(folder, spec.relative), spec.id === 'shim'
      ? fixtures.nativeShim.replace('};', envelope.SPECS[0].edits[0][0] + '\n};')
      : spec.id === 'hijack' ? fixtures.nativeHijack : fixtures.mcp4310);
    write(path.join(folder, 'scripts/hook-input.mjs'), 'export function readStdinBounded(){}');
    write(path.join(folder, 'scripts/decision-gate.mjs'), envelope.SPECS[1].edits.map(([from]) => from).join('\n'));
    write(path.join(folder, RELATIVE), source);
    write(path.join(folder, 'scripts/grounding-code-projection.mjs'), helper);
    write(path.join(folder, 'scripts/entrypoint.mjs'), entrypoint);
    for (const [name, body] of Object.entries(policyFixtures)) write(path.join(folder, 'scripts', name), body);
  }
  roots.forEach(folder => seed(folder, '5.5.2', modern)); seed(oldRoot, '4.7.14', patchSource(legacy).next); seed(unowned, '4.7.13', legacy);
  const active = path.join(process.env.RSP_RUVNET_BRAIN_HOME, 'active.json');
  const activeBytes = JSON.stringify({ version: '5.5.2', codeRoot: 'versions/5.5.2' }); write(active, activeBytes);
  const files = [...roots, oldRoot].map(folder => path.join(folder, RELATIVE));
  assert.deepEqual(patcher.discover().sort(), [...files].sort()); assert(patcher.preflight().ok);
  const compose = await import('../lib/plugin-compose.mjs'), state = await import('../lib/cwd/state.mjs');
  const { PLUGIN_TARGETS } = await import('../lib/plugin-registry.mjs');
  const { PATCH_TARGETS } = await import('../lib/cwd/patch-library.mjs');
  const retirement = { reason: 'native inert-text contract', evidence: 'retained fixture', issue: 'https://github.com/stuinfla/ruvnet-brain/issues/373' };
  state.writeState({ patchTargets: PATCH_TARGETS, pluginTargets: PLUGIN_TARGETS.filter(name => ![NAME, 'brain-grounding-code'].includes(name)),
    retired: { 'brain-grounding-code': retirement }, retirementHistory: {}, all: true });
  assert.deepEqual(state.missingAllTargets(), [NAME]);
  state.withPatchMutationLock(() => state.addPluginTargets([NAME]));
  const desired = state.readState(); assert.equal(desired.all, true); assert.deepEqual(state.missingAllTargets(), []);
  const invoke = () => state.withPatchMutationLock(() => compose.applyComposed(desired.pluginTargets, { files, cliTargets: desired.patchTargets }));
  const missing = files[1]; fs.unlinkSync(missing); assert.equal(patcher.discover().length, 3); assert(!patcher.preflight().ok);
  const unrelated = compose.applyComposed([envelope.NAME], { files: roots.map(folder => path.join(folder, 'scripts/hook-shim.mjs')) });
  assert.equal(unrelated.errors, 0, unrelated.log.join('\n')); assert.equal(unrelated.incomplete, 0);
  assert(invoke().incomplete > 0); assert(files.every(file => !fs.existsSync(file + '.rsp-backup'))); write(missing, modern);
  const foreign = path.join(root, 'outside.sh'); write(foreign, modern);
  for (const kind of ['symlink', 'hardlink', 'unknown', 'partial']) {
    fs.unlinkSync(missing);
    if (kind === 'symlink') fs.symlinkSync(foreign, missing);
    else if (kind === 'hardlink') fs.linkSync(foreign, missing);
    else write(missing, kind === 'partial' ? patched.replace('rsp_matched=1', 'rsp_matched=0') : 'unknown');
    assert(!patcher.preflight().ok, kind); fs.unlinkSync(missing); write(missing, modern);
  }
  const originalLstat = fs.lstatSync;
  try {
    fs.lstatSync = (file, ...args) => { const stat = originalLstat(file, ...args); return file === missing
      ? new Proxy(stat, { get: (target, key) => key === 'uid' ? target.uid + 1 : Reflect.get(target, key) }) : stat; };
    assert(!patcher.preflight().ok, 'foreign source owner refuses');
  } finally { fs.lstatSync = originalLstat; }
  const dir = path.dirname(missing), moved = path.join(root, 'outside-scripts');
  fs.renameSync(dir, moved); fs.symlinkSync(moved, dir); assert(!patcher.preflight().ok); fs.unlinkSync(dir); fs.renameSync(moved, dir);
  fs.unlinkSync(active); assert.equal(patcher.discover().length, 0); assert(!patcher.preflight().ok); write(active, activeBytes);
  const installed = invoke(); assert.equal(installed.errors, 0, installed.log.join('\n')); assert.equal(installed.incomplete, 0, installed.log.join('\n'));
  assert.equal(installed.patched, 2); assert.equal(installed.unchanged, 1); assert.equal(invoke().unchanged, 3);
  for (const [index, file] of files.entries()) {
    const source = index < 2 ? modern : legacy;
    assert.equal(fs.readFileSync(file, 'utf8'), patchSource(source).next);
    assert.equal(compose.composeSource(source, desired.pluginTargets, { file }), patchSource(source).next);
    assert.equal(native.readNativeGroundingBundle(file).guard, source, 'retirement proves exact pristine guard');
    if (index < 2) assert.equal(fs.readFileSync(file + '.rsp-backup', 'utf8'), source);
  }
  assert.deepEqual(state.readState().retired['brain-grounding-code'], retirement);
  assert.deepEqual(compose.statusComposed([NAME])[NAME], { files: 3, patched: 3 });
  const { runPluginCommand } = await import('../lib/plugin-command.mjs'); assert(runPluginCommand(NAME, 'status'));
  const removed = compose.reconcile(desired.pluginTargets.filter(name => name !== NAME), [NAME]);
  assert.equal(removed.errors, 0, removed.log.join('\n')); assert.equal(removed.incomplete, 0, removed.log.join('\n'));
  files.forEach((file, index) => assert.equal(fs.readFileSync(file, 'utf8'), index < 2 ? modern : legacy));
  assert.equal(fs.readFileSync(path.join(unowned, RELATIVE), 'utf8'), legacy);
  write(files[0], current);
  const latest = compose.applyComposed(desired.pluginTargets, { files: [files[0]], cliTargets: desired.patchTargets });
  assert.equal(latest.errors + latest.incomplete, 0, latest.log.join('\n'));
  assert.equal(fs.readFileSync(files[0], 'utf8'), currentPatched);
  assert.equal(fs.readFileSync(files[0] + '.rsp-backup', 'utf8'), current);
  assert.equal(native.readNativeGroundingBundle(files[0]).guard, current);
  assert.equal(compose.applyComposed(desired.pluginTargets, { files: [files[0]], cliTargets: desired.patchTargets }).unchanged, 1);
  const latestRemoval = compose.reconcile(desired.pluginTargets.filter(name => name !== NAME), [NAME]);
  assert.equal(latestRemoval.errors + latestRemoval.incomplete, 0, latestRemoval.log.join('\n'));
  assert.equal(fs.readFileSync(files[0], 'utf8'), current); assertions++;
  console.log(JSON.stringify({ passed: true, predicateCases: samples.length * 2 + 19, scanCases: 15, nativeFamilies: 4,
    assertions, selectedFiles: files.length, oldRetirementPreserved: true, productionOperations: 0,
    limit: 'ASCII token/CamelCase heuristic; arbitrary collapsed identifiers or semantic use are not proved. Escaped uncertain boundaries retain refusal.' }, null, 2));
} finally { fs.rmSync(root, { recursive: true, force: true }); }
