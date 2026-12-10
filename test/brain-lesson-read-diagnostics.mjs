import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const fixtures = fileURLToPath(new URL('./fixtures/brain-lesson-read-diagnostics/', import.meta.url));
// The repository runner passes its sandbox as argv[2]. Only an explicit profile
// selects one family; the ordinary runner invocation must exercise both.
const profileIndex = process.argv.indexOf('--profile');
const profile = profileIndex < 0 ? '5.5.2' : process.argv[profileIndex + 1];
assert(['5.5.2', '4.7.14'].includes(profile));
const guard = fileURLToPath(new URL('./guard-real-runtime.mjs', import.meta.url));
const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'rsp-lesson-read-')));
const cwd = path.join(dir, 'project'), home = path.join(dir, 'home');
const config = path.join(home, '.config/ruvnet-brain'), store = path.join(config, 'lessons.json');
const optIn = path.join(config, 'blocking-optin.json'), gateState = path.join(config, 'lesson-gate-state.json');
const sha = value => createHash('sha256').update(value).digest('hex');
const native = path.join(dir, 'native'), patched = path.join(dir, 'patched');
const oldStore = path.join(dir, 'old-store'), oldGate = path.join(dir, 'old-gate');
const modules = fs.readdirSync(fixtures).filter(name => name.endsWith('.mjs')
  && (profile !== '4.7.14' || !['lesson-scope.mjs', 'project-store-resolver.mjs'].includes(name))).sort();
const env = { HOME: home, PATH: '/usr/bin:/bin', RUVNET_CONFIG_ROOT: config,
  RUVNET_LESSON_STORE: store, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null',
  RUFLO_SOURCE_PATCH_HOME: home, RSP_RUVNET_BRAIN_HOME: path.join(home, '.cache/ruvnet-brain'),
  RSP_CODEX_HOME: path.join(home, '.codex'), RUFLO_GLOBAL_ROOT: path.join(home, 'global'),
  RUFLO_NPX_ROOT: path.join(home, 'npx') };
const savedEnvironment = Object.fromEntries(Object.keys(env).map(key => [key, process.env[key]]));
const lesson = { id: 'fixture-valid', statement: 'Verify exact fixture evidence before making a claim.',
  trigger: 'assert-fact', enforcement: 'review', evidence: ['synthetic fixture'],
  origin: 'user-stated', status: 'active', projects: [] };
const triggers = ['assert-fact', 'recommend-architecture', 'report-status', 'claim-done',
  'choose-work', 'relay-number', 'finish', 'write-code'];
let checks = 0;
function snapshot(root) {
  return fs.readdirSync(root, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))
    .flatMap(entry => {
      const file = path.join(root, entry.name);
      return entry.isDirectory() ? snapshot(file) : [{ file: path.relative(dir, file), sha256: sha(fs.readFileSync(file)) }];
    });
}
function run(root, args = ['--json'], extraEnv = {}) {
  const before = snapshot(dir);
  const result = spawnSync(process.execPath, ['--import', guard, path.join(root, 'lesson-gate.mjs'),
    ...triggers.flatMap(trigger => ['--trigger', trigger]), ...args], {
    cwd, env: { ...env, ...extraEnv }, encoding: 'utf8', input: '', timeout: 5000,
  });
  assert.equal(result.error, undefined);
  assert.equal(result.signal, null);
  assert.deepEqual(snapshot(dir), before, 'read-only diagnostic must not write any fixture file');
  return result;
}
function put(input) {
  fs.rmSync(store, { recursive: true, force: true });
  if (input !== undefined) fs.writeFileSync(store, typeof input === 'string' ? input : JSON.stringify(input));
}
function parity(args, extraEnv) {
  const before = run(native, args, extraEnv), after = run(patched, args, extraEnv);
  assert.equal(after.status, before.status);
  assert.equal(after.stderr, before.stderr, 'existing native warning text is unchanged');
  if (args?.includes('--json') || args === undefined) {
    const output = JSON.parse(after.stdout), { storeRead, ...existing } = output;
    assert.deepEqual(existing, JSON.parse(before.stdout), 'all existing gate fields remain exact');
    return { output, status: after.status, stderr: after.stderr };
  }
  assert.equal(after.stdout, before.stdout);
  return { status: after.status };
}
try {
  for (const root of [cwd, config, native, patched, oldStore, oldGate]) fs.mkdirSync(root, { recursive: true });
  Object.assign(process.env, env);
  const patcher = await import('../lib/brain-lesson-read-diagnostics/patcher.mjs');
  for (const name of modules) {
    const legacy = path.join(fixtures, '4.7.14', name);
    const source = fs.readFileSync(profile === '4.7.14' && fs.existsSync(legacy) ? legacy : path.join(fixtures, name), 'utf8');
    const spec = patcher.SPECS.find(candidate => candidate.relative === 'scripts/' + name);
    let next = source;
    if (spec) {
      assert(spec.pristine.includes(sha(source)));
      const result = patcher.patchSource(source);
      assert.deepEqual(result.missing, []);
      next = result.next;
      assert(patcher.isPatched(next));
      assert.equal(patcher.reverseSource(next), source);
      assert.equal(patcher.patchSource(next).next, next);
      assert(patcher.patchSource(source + '\n// foreign').missing.length);
      assert(!patcher.isPatched(next + '\n// foreign'));
      assert(patcher.patchSource(next.replace(spec.edits[0][2], spec.edits[0][1])).missing.length);
      checks++;
    }
    for (const [root, content] of [[native, source], [patched, next],
      [oldStore, name === 'lesson-store.mjs' ? source : next],
      [oldGate, name === 'lesson-gate.mjs' ? source : next]]) fs.writeFileSync(path.join(root, name), content);
  }
  const cases = [
    ['valid-empty', { lessons: [] }, 'complete', true, 0, 0, 0],
    ['malformed-json', '{"lessons":[', 'invalid-json', false, null, null, 0],
    ['missing-store', undefined, 'missing', false, null, null, 0],
    ['wrong-container', { unrelated: [] }, 'invalid-shape', false, null, null, 0],
    ['wrong-lessons-type', { lessons: {} }, 'invalid-shape', false, null, null, 0],
    ['null-container', 'null', 'read-error', false, null, null, 0],
    ['nonapplicable', { lessons: [{ ...lesson, trigger: 'ship' }] }, 'complete', true, 1, 0, 0],
    ['invalid-row', { lessons: [{ id: 'invalid' }] }, 'partial', false, 0, 1, 0],
    ['mixed-rows', { lessons: [lesson, { id: 'invalid' }] }, 'partial', false, 1, 1, 1],
    ['valid-control', { lessons: [lesson] }, 'complete', true, 1, 0, 1],
    ['unratified', { lessons: [{ ...lesson, status: 'candidate' }] }, 'complete', true, 1, 0, 0],
    ['other-project', { lessons: [{ ...lesson, projects: ['unrelated-area'] }] }, 'complete', true, 1, 0, 0],
    ['demoted', { lessons: [{ ...lesson, demoted: true }] }, 'complete', true, 1, 0, 0],
  ];
  for (const [name, input, status, complete, loadedCount, rejectedCount, inForce] of cases) {
    put(input);
    const { output, status: exit } = parity();
    assert.equal(exit, 0, name);
    assert.deepEqual({ ...output.storeRead, errorCode: undefined },
      { status, complete, loadedCount, rejectedCount, errorCode: undefined }, name);
    assert.equal(output.inForce.length, inForce, name);
    assert(!JSON.stringify(output.storeRead).includes(dir), 'new metadata contains no private paths');
    assert(!JSON.stringify(output.storeRead).includes(lesson.statement), 'new metadata contains no lesson payload');
    parity([]); // The ordinary CLI/legacy stream contract stays byte-identical.
    checks++;
  }
  put({ lessons: [lesson] });
  let original = run(native), mixed = run(oldStore);
  const { storeRead, ...mixedFields } = JSON.parse(mixed.stdout);
  assert.deepEqual(mixedFields, JSON.parse(original.stdout));
  assert.deepEqual(storeRead, { status: 'unavailable', complete: false, loadedCount: null, rejectedCount: null });
  assert.equal(mixed.stderr, original.stderr);
  assert.equal(mixed.status, original.status);
  mixed = run(oldGate);
  assert.equal(mixed.stdout, original.stdout);
  assert.equal(mixed.stderr, original.stderr);
  assert.equal(mixed.status, original.status);
  checks += 2;

  // Native JSON observation uses existing cap state without incrementing it.
  fs.writeFileSync(gateState, JSON.stringify({ sessions: { fixture: { shown: { [lesson.id]: 1 } } } }));
  const capped = parity(['--json', '--event', 'Stop', '--session', 'fixture']);
  assert.equal(capped.output.inForce.length, 0);
  assert.equal(capped.output.storeRead.complete, true);
  const blocking = { ...lesson, trigger: 'write-code', enforcement: 'block', check: 'exact fixture guard' };
  put({ lessons: [blocking] });
  assert.equal(parity().status, 0, 'block-capable lesson without opt-in remains advisory');
  fs.writeFileSync(optIn, JSON.stringify({ blocking: [blocking.id] }));
  const opted = parity(['--json', '--event', 'PreToolUse', '--session', 'fixture']);
  assert.equal(opted.status, 2, 'real native opt-in refusal remains a refusal even after cap');
  assert.deepEqual(opted.output.blocking, [blocking.id]);
  checks += 3;

  const oldApi = await import(pathToFileURL(path.join(native, 'lesson-store.mjs')));
  const newApi = await import(pathToFileURL(path.join(patched, 'lesson-store.mjs')));
  put({ lessons: [lesson] });
  assert.deepEqual(newApi.loadLessons(store), oldApi.loadLessons(store));
  let reads = 0, callbacks = 0, diagnostic;
  const readFileSync = fs.readFileSync;
  try {
    fs.readFileSync = function (file, ...args) {
      if (String(file) === store) reads++;
      return readFileSync.call(this, file, ...args);
    };
    assert.deepEqual(newApi.loadLessons(store, value => { callbacks++; diagnostic = value; }), [oldApi.makeLesson(lesson)]);
    assert.equal(reads, 1);
    assert.equal(callbacks, 1);
    assert.equal(diagnostic.complete, true);
    assert.deepEqual(newApi.loadLessons(store, () => { throw Error('consumer failure'); }), oldApi.loadLessons(store),
      'diagnostic consumer cannot discard valid lessons or change legacy reader policy');
  } finally { fs.readFileSync = readFileSync; }
  checks++;
  for (const code of ['ENOENT', 'EACCES', 'EPERM', 'EISDIR', 'ELOOP', 'EMFILE', 'ENFILE', 'EIO', 'PRIVATE-CANARY']) {
    try {
      fs.readFileSync = function (file, ...args) {
        if (String(file) === store) throw Object.assign(Error('PRIVATE-PATH-AND-PAYLOAD'), { code });
        return readFileSync.call(this, file, ...args);
      };
      let calls = 0;
      assert.deepEqual(newApi.loadLessons(store, value => { diagnostic = value; calls++; }), []);
      assert.deepEqual(oldApi.loadLessons(store), []);
      assert.equal(calls, 1);
      assert.equal(diagnostic.complete, false);
      assert.equal(diagnostic.loadedCount, null);
      assert.equal(diagnostic.rejectedCount, null);
      assert.equal(diagnostic.errorCode, code === 'PRIVATE-CANARY' ? 'READ_FAILED' : code);
      assert(!JSON.stringify(diagnostic).includes('PRIVATE'));
      checks++;
    } finally { fs.readFileSync = readFileSync; }
  }
  // No writer, lock, ratification or persistence implementation is changed.
  const nativeStore = fs.readFileSync(path.join(native, 'lesson-store.mjs'), 'utf8');
  const patchedStore = fs.readFileSync(path.join(patched, 'lesson-store.mjs'), 'utf8');
  assert.equal(patchedStore.slice(patchedStore.indexOf('function acquireLock(lock)')),
    nativeStore.slice(nativeStore.indexOf('function acquireLock(lock)')));
  checks++;

  assert.deepEqual(patcher.discover(), [], 'absent Brain is not selected');
  assert(!patcher.preflight().ok, 'a selected diagnostic target cannot claim success without a native owner');
  checks++;
  const brain = env.RSP_RUVNET_BRAIN_HOME;
  const activeRoot = path.join(brain, 'versions', profile);
  const cacheRoot = path.join(env.RSP_CODEX_HOME, 'plugins/cache/ruvnet-brain/ruvnet-brain', profile);
  const unrelatedRoot = path.join(brain, 'versions/4.0.0');
  function makeSurface(root, version) {
    fs.mkdirSync(path.join(root, '.claude-plugin'), { recursive: true });
    fs.mkdirSync(path.join(root, 'scripts'));
    fs.writeFileSync(path.join(root, '.claude-plugin/plugin.json'), JSON.stringify({ name: 'ruvnet-brain', version }));
    for (const spec of patcher.SPECS) fs.copyFileSync(path.join(native, path.basename(spec.relative)), path.join(root, spec.relative));
  }
  for (const root of [activeRoot, cacheRoot]) makeSurface(root, profile);
  makeSurface(unrelatedRoot, '4.0.0');
  fs.writeFileSync(path.join(brain, 'active.json'), JSON.stringify({ version: profile, codeRoot: 'versions/' + profile }));
  const members = root => patcher.SPECS.map(spec => path.join(root, spec.relative));
  assert.deepEqual(new Set(patcher.discover()), new Set([...members(activeRoot), ...members(cacheRoot)]));
  assert(patcher.preflight().ok);
  assert.deepEqual(patcher.bundles([members(activeRoot)[1]]), [{ root: activeRoot, files: members(activeRoot) }]);
  assert.throws(() => patcher.bundles([path.join(activeRoot, 'scripts/unrelated.mjs')]), /outside/);
  assert(patcher.preflight([members(activeRoot)[1]]).ok, 'narrow gate scope still proves its store sibling');
  const activeStore = members(activeRoot)[0], source = fs.readFileSync(activeStore, 'utf8');
  fs.writeFileSync(activeStore, source + '\n// foreign source');
  let refusal = patcher.preflight([members(activeRoot)[1]]);
  assert(!refusal.ok);
  assert.deepEqual(refusal.blockedFiles, members(activeRoot));
  assert(patcher.preflight(members(cacheRoot)).ok, 'independent selected owner remains qualified');
  fs.writeFileSync(activeStore, source);
  const otherStore = fs.readFileSync(path.join(fixtures, profile === '4.7.14' ? '' : '4.7.14', 'lesson-store.mjs'), 'utf8');
  fs.writeFileSync(activeStore, otherStore);
  refusal = patcher.preflight([members(activeRoot)[1]]);
  assert(!refusal.ok && refusal.errors.some(error => error.includes('pair family')));
  assert.deepEqual(refusal.blockedFiles, members(activeRoot));
  assert(patcher.preflight(members(cacheRoot)).ok, 'other owner is independent of mixed-family refusal');
  fs.writeFileSync(activeStore, patcher.patchSource(otherStore).next);
  assert(!patcher.preflight(members(activeRoot)).ok, 'local marker cannot admit a cross-family native pair');
  fs.writeFileSync(activeStore, source);
  fs.linkSync(activeStore, path.join(dir, 'hardlink'));
  assert(!patcher.preflight(members(activeRoot)).ok, 'shared inode is not a writable source member');
  fs.unlinkSync(path.join(dir, 'hardlink'));
  assert(!patcher.preflight(members(unrelatedRoot)).ok, 'arbitrary inactive native root is unselected');
  fs.writeFileSync(activeStore, patcher.patchSource(source).next);
  assert(patcher.preflight(members(activeRoot)).ok, 'verified existing half is admitted for complete repair');
  fs.unlinkSync(activeStore);
  fs.symlinkSync(members(cacheRoot)[0], activeStore);
  assert(!patcher.preflight(members(activeRoot)).ok, 'selected native member cannot be a symlink');
  fs.unlinkSync(activeStore);
  fs.writeFileSync(activeStore, source);
  fs.writeFileSync(path.join(brain, 'active.json'), JSON.stringify({ version: profile, codeRoot: cacheRoot }));
  assert.throws(() => patcher.discover(), /escapes/, 'active selector cannot escape the native versions owner');
  fs.writeFileSync(path.join(brain, 'active.json'), JSON.stringify({ version: profile, codeRoot: 'versions/' + profile }));

  const compose = await import('../lib/plugin-compose.mjs');
  assert(compose.COMPOSE_TARGETS.includes(patcher.NAME));
  assert.deepEqual(compose.compositionBundles(patcher.descriptor, [members(activeRoot)[1]]), [members(activeRoot)]);
  // A partial native generation is also inspected while composing OTHER targets.
  // Retain expected lesson members for selected refusal without making global
  // historical-claimant discovery require this target's files to exist.
  const { VENDOR_SPECS } = await import('../lib/brain-managed-memory-boundary/transforms.mjs');
  for (const root of [activeRoot, cacheRoot]) for (const relative of [
    ...VENDOR_SPECS.map(spec => spec.relative), 'scripts/hook-input.mjs',
  ]) {
    const file = path.join(root, relative);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, '// inert existing native discovery member\n');
  }
  const forge = await import('../lib/brain-forge-jsonl/patcher.mjs');
  const forgeFile = path.join(brain, 'kb/forge-guard.mjs');
  fs.mkdirSync(path.dirname(forgeFile), { recursive: true });
  fs.copyFileSync(new URL('./fixtures/brain-forge-jsonl/forge-guard.mjs', import.meta.url), forgeFile);
  const activePair = members(activeRoot).map(file => fs.readFileSync(file, 'utf8'));
  for (const file of members(activeRoot)) fs.unlinkSync(file);
  assert(members(activeRoot).every(file => patcher.discover().includes(file)), 'missing expected members remain claimed');
  assert.deepEqual([...compose.sharedCliFiles([forgeFile], [forge.NAME])], [forgeFile]);
  const unrelated = compose.applyComposed([forge.NAME], { files: [forgeFile], cliTargets: [] });
  assert.equal(unrelated.errors + unrelated.incomplete, 0, JSON.stringify(unrelated));
  assert.equal(unrelated.patched, 1);
  assert(members(activeRoot).every(file => !fs.existsSync(file)), 'unrelated composition does not create lessons');
  let unchanged = snapshot(dir);
  const absentPair = compose.applyComposed([patcher.NAME], { files: members(activeRoot), cliTargets: [] });
  assert(absentPair.incomplete > 0 && absentPair.patched === 0 && absentPair.skipped === 2);
  assert.deepEqual(snapshot(dir), unchanged, 'selected missing pair refuses without any write');
  fs.writeFileSync(members(activeRoot)[1], activePair[1]);
  unchanged = snapshot(dir);
  const absentStore = compose.applyComposed([patcher.NAME], { files: [members(activeRoot)[1]], cliTargets: [] });
  assert(absentStore.incomplete > 0 && absentStore.patched === 0 && absentStore.skipped === 2);
  assert.deepEqual(snapshot(dir), unchanged, 'selected missing store protects its existing gate');
  fs.writeFileSync(activeStore, activePair[0]);
  checks += 4;
  let applied = compose.applyComposed([patcher.NAME], { files: [members(activeRoot)[1]], cliTargets: [] });
  assert.equal(applied.errors + applied.incomplete, 0, JSON.stringify(applied));
  for (const file of members(activeRoot)) assert(patcher.isPatched(fs.readFileSync(file, 'utf8')));
  for (const file of members(cacheRoot)) assert(!patcher.hasPatch(fs.readFileSync(file, 'utf8')), 'unselected sibling owner stays pristine');
  const cacheStore = members(cacheRoot)[0];
  fs.appendFileSync(cacheStore, '\n// foreign');
  assert(compose.descriptorPreflight(patcher.descriptor, members(activeRoot), [patcher.NAME]).ok);
  applied = compose.applyComposed([patcher.NAME], { cliTargets: [] });
  assert(applied.incomplete > 0);
  assert(!patcher.hasPatch(fs.readFileSync(members(cacheRoot)[1], 'utf8')), 'refused store protects its gate sibling');
  assert.equal(fs.readFileSync(members(activeRoot)[1], 'utf8'), patcher.patchSource(fs.readFileSync(path.join(native, 'lesson-gate.mjs'), 'utf8')).next);
  fs.writeFileSync(cacheStore, source);
  applied = compose.applyComposed([patcher.NAME], { cliTargets: [] });
  assert.equal(applied.errors + applied.incomplete, 0, JSON.stringify(applied));
  assert.equal(compose.statusComposed([patcher.NAME])[patcher.NAME].patched, 4);
  const status = spawnSync(process.execPath, ['--import', guard,
    fileURLToPath(new URL('../bin/cli.mjs', import.meta.url)), patcher.NAME, 'status'], {
    cwd, env, encoding: 'utf8', input: '', timeout: 10000,
  });
  assert.equal(status.error, undefined);
  assert.equal(status.signal, null);
  assert.equal(status.status, 0, status.stderr + status.stdout);
  assert(status.stdout.includes(patcher.NAME));
  assert(!/unknown target/i.test(status.stdout + status.stderr));
  const restored = compose.reconcile([], [patcher.NAME]);
  assert.equal((restored.errors || 0) + (restored.incomplete || 0), 0, JSON.stringify(restored));
  for (const root of [activeRoot, cacheRoot]) for (const file of members(root)) {
    assert.equal(fs.readFileSync(file, 'utf8'), fs.readFileSync(path.join(native, path.basename(file)), 'utf8'));
  }
  checks += 5;
  fs.writeFileSync(members(unrelatedRoot)[0], patcher.patchSource(source).next);
  assert(patcher.discover().includes(members(unrelatedRoot)[1]), 'marked prior generation retains its complete diagnostic pair');
  assert(patcher.preflight(members(unrelatedRoot)).ok);
  // The existing native active selector resolves an account cache ancestor alias
  // to its physical generation. Individual member aliases remain refused above.
  const cache = path.join(home, '.cache'), physicalCache = path.join(home, 'persistent-cache');
  fs.renameSync(cache, physicalCache);
  fs.symlinkSync(physicalCache, cache, 'dir');
  const physicalActive = fs.realpathSync(activeRoot);
  assert(patcher.discover().includes(members(physicalActive)[0]));
  assert(patcher.preflight(members(physicalActive)).ok, 'physical native generation remains owned through account ancestor alias');
  fs.unlinkSync(cache);
  fs.renameSync(physicalCache, cache);
  checks += 12;
  console.log(`PASS lesson read diagnostics ${profile}: ${checks} cases; single native read, legacy/mixed pairs, private metadata, scope/ratification/cap/consent and no diagnostic writes`);
} finally {
  for (const [key, value] of Object.entries(savedEnvironment)) {
    if (value === undefined) delete process.env[key]; else process.env[key] = value;
  }
  fs.rmSync(dir, { recursive: true, force: true });
}
if (profileIndex < 0) {
  const legacy = spawnSync(process.execPath, ['--import', guard, fileURLToPath(import.meta.url), '--profile', '4.7.14'],
    { encoding: 'utf8', timeout: 30000 });
  assert.equal(legacy.error, undefined);
  assert.equal(legacy.signal, null);
  assert.equal(legacy.status, 0, legacy.stderr + legacy.stdout);
  process.stdout.write(legacy.stdout);
}

if (profileIndex < 0) {
  const current = spawnSync(process.execPath, ['--import', guard,
    fileURLToPath(new URL('./brain-lesson-read-native.mjs', import.meta.url))], { encoding: 'utf8' });
  assert.equal(current.error, undefined); assert.equal(current.signal, null);
  assert.equal(current.status, 0, current.stderr + current.stdout); process.stdout.write(current.stdout);
}
