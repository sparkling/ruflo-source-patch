import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { createHash } from 'node:crypto';
import { FLUSH_VARIANTS } from '../lib/ruflo-learning-persistence/native.mjs';

const sandbox = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'rsp-learning-packages-')));
const roots = ['current', 'legacy', 'alias'].map(name => path.join(sandbox, name, 'node_modules'));
process.env.RUFLO_SOURCE_PATCH_HOME = path.join(sandbox, 'home');
process.env.RUFLO_GLOBAL_ROOT = roots.join(path.delimiter);
process.env.RUFLO_NPX_ROOT = path.join(sandbox, 'npx');
process.env.RSP_CODEX_HOME = path.join(sandbox, 'home/.codex');
process.env.RSP_RUVNET_BRAIN_HOME = path.join(sandbox, 'home/.cache/ruvnet-brain');
const { patchSource, reverse, isPatched, rspPatternFlushStatus, rspNativePatternFlushStatus, preflight, discover, NAME } = await import('../lib/ruflo-learning-persistence/patcher.mjs');
const { patchSource: patchSearch, reverse: reverseSearch } = await import('../lib/ruflo-pattern-search-result/patcher.mjs');

const read = name => fs.readFileSync(new URL(`./fixtures/ruflo-learning-persistence/${name}.js`, import.meta.url), 'utf8');
const native = read('intelligence');
const hooks = read('post-command') + '\n' + read('other-callers');
const bridge = read('bridge-pattern');
const sha = s => createHash('sha256').update(s).digest('hex');
assert.deepEqual(FLUSH_VARIANTS.map(sha), [
  'ad31848617b9d9c2c0300d43c513221b5097640b851cd515ed5038adcf26b9b1',
  '1be9bd1738ae8d568baf3e3f5a7ae7c19311aad96914c5b6b970402f3b67a7ad',
]);

// The actual native functions run in a VM with only an in-memory fake disk.
// No imports, package initialization, real filesystem, root resolver or timers.
function runtime(source, fail = true) {
  const disk = new Map([['/virtual/patterns.json', JSON.stringify([{ id: 'other', content: 'other writer' }])]]);
  const state = { fail, writes: 0, statsWrites: 0, locks: 0, logs: [], counters: {} };
  const box = vm.createContext({ Date, Math, Map, Set, Array,
    console: { error: (...a) => state.logs.push(a), warn: () => {} },
    getDataDir: () => '/virtual', getStatsPath: () => '/virtual/stats.json',
    ensureDataDir: () => '/virtual', getPatternsPath: () => '/virtual/patterns.json',
    writeFileSync: (file, value) => { state.writes++; if (state.fail) throw Object.assign(Error('private diagnostic'), { code: 'ENOSPC' }); disk.set(file, value); },
    readFileSync: file => disk.get(file), existsSync: file => disk.has(file),
    renameSync: (from, to) => { if (!disk.has(from)) throw Error('missing fake source'); disk.set(to, disk.get(from)); disk.delete(from); },
    withStatsFileLock: (file, fn) => { state.locks++; fn(file); },
    process: { pid: 123 },
    sonaCoordinator: { recordTrajectory() {}, addTrajectoryStep() {}, async endTrajectory() {}, async distillLearning() {} },
    globalStats: {}, loadRuvllmCoordinator: async () => null,
    bumpStat: key => { state.counters[key] = (state.counters[key] || 0) + 1; },
    savePersistedStats: () => { state.statsWrites++; },
  });
  vm.runInContext(source.replaceAll('export ', '') + '\nglobalThis.bank = new LocalReasoningBank();', box, { timeout: 1000 });
  Object.assign(box.bank, { persistenceEnabled: true, dirty: false, patterns: new Map(), patternList: [],
    dirtyIds: new Set(), deletedIds: new Set(), clearRequested: false,
    store(p) { this.patternList.push(p); this.patterns.set(p.id, p); this.dirtyIds.add(p.id); this.dirty = true; return true; },
    findSimilar() { return []; },
  });
  box.reasoningBank = box.bank;
  return { box, state, disk,
    record: () => box.recordTrajectory([{ type: 'action', content: 'isolated test', embedding: [0.1] }], 'success') };
}
const original = runtime(native);
assert.equal(await original.record(), true, 'reproduce native successful result despite ENOSPC');
assert.equal(original.box.bank.dirty, true);
assert.equal(original.state.counters.trajectoriesRecorded, 1);
assert.equal(original.state.logs.length, 1);

for (const flush of FLUSH_VARIANTS) {
  const source = native.replace(FLUSH_VARIANTS[0], flush);
  const fixed = patchSource(source);
  assert.deepEqual(fixed.missing, []);
  assert(isPatched(fixed.next));
  assert.equal(reverse(fixed.next), source);
  assert.equal(patchSource(fixed.next).next, fixed.next);
  const run = runtime(fixed.next);
  const before = run.disk.get('/virtual/patterns.json');
  assert.equal(await run.record(), false, 'failed flush must not acknowledge trajectory persistence');
  assert.equal(run.box.bank.dirty, true);
  assert.equal(run.box.bank.patternList.length, 1, 'unsaved learning stays in the owner');
  assert.equal(run.state.counters.trajectoriesRecorded || 0, 0);
  assert.equal(run.state.statsWrites, 0);
  assert.equal(run.disk.get('/virtual/patterns.json'), before);
  assert.equal(run.box.bank.rspPatternFlush.success, false);
  assert.equal(run.box.bank.rspPatternFlush.code, 'ENOSPC');
  assert.equal(run.box.bank.flushToDisk(), false, 'timer-style invocation does not throw');
  const status = rspPatternFlushStatus(run.box.bank);
  assert(status.dirty); assert.equal(status.lastFlush.code, 'ENOSPC');
  assert(!JSON.stringify(status).includes('private diagnostic'));
  status.lastFlush.code = 'CHANGED';
  assert.equal(run.box.bank.rspPatternFlush.code, 'ENOSPC', 'status does not expose a mutable internal receipt');
  run.state.fail = false;
  assert.equal(run.box.bank.flushToDisk(), true, 'same in-memory owner can flush through native path');
  assert.equal(run.box.bank.dirty, false);
  assert.equal(run.box.bank.rspPatternFlush.success, true);
  assert.equal(run.box.bank.rspPatternFlush.code, null);
  const written = JSON.parse(run.disk.get('/virtual/patterns.json'));
  assert(written.some(p => p.content === 'isolated test'));
  if (flush === FLUSH_VARIANTS[1]) {
    assert(written.some(p => p.id === 'other'), 'preserve native locked merge');
    assert(run.state.locks > 0);
  }
  const writes = run.state.writes;
  assert.equal(run.box.bank.flushToDisk(), true);
  assert.equal(run.state.writes, writes, 'clean native bank does not write again');
  run.box.bank.persistenceEnabled = false;
  assert.equal(run.box.bank.flushToDisk(), false, 'disabled persistence is not confirmed');
  for (const damaged of [fixed.next + fixed.next, fixed.next.replace('return false;', 'return true;'),
    source.replace('writeFileSync(', 'unqualifiedWriter(')]) {
    assert(patchSource(damaged).missing.length);
    assert.equal(patchSource(damaged).next, damaged);
  }
}
assert.equal(rspPatternFlushStatus(null).dirty, null, 'fresh process does not prove older owner clean');

// Published 3.75 fixture: exercise its own lock/merge and status implementation.
const native375 = read('intelligence-3.75.0');
assert.equal(sha(native375), '0eb65e5a415947acca9b69de64069853493bbb66ce62add862dd153408c32a4f');
const original375 = runtime(native375);
assert.equal(await original375.record(), false, 'native failure boolean is already fixed');
assert.equal(original375.state.counters.trajectoriesRecorded, 1, 'native counter still acknowledges failed flush');
const fixed375 = patchSource(native375);
assert.deepEqual(fixed375.missing, []);
assert(isPatched(fixed375.next));
assert.equal(reverse(fixed375.next), native375);
assert.equal(patchSource(fixed375.next).next, fixed375.next);
const flush375 = native375.slice(native375.indexOf('    flushToDisk() {'), native375.indexOf('    /**'));
assert(fixed375.next.includes(flush375.replace('return true;', 'return this.persistenceEnabled === true;')),
  'native flush implementation preserved except disabled acknowledgment');
const run375 = runtime(fixed375.next);
run375.box.bank.lastFlushAt = null;
assert.equal(rspNativePatternFlushStatus(run375.box.bank).lastFlush, null);
assert.equal(rspNativePatternFlushStatus(null).dirty, null);
run375.box.bank.deletedIds.add('deleted');
run375.box.bank.clearRequested = true;
assert.equal(await run375.record(), false);
assert.equal(run375.state.counters.trajectoriesRecorded || 0, 0);
assert.equal(run375.state.statsWrites, 0);
assert(run375.box.bank.dirtyIds.size > 0);
assert(run375.box.bank.deletedIds.has('deleted'));
assert.equal(run375.box.bank.clearRequested, true);
let nativeStatus = run375.box.getPersistenceStatus().patternPersistence;
assert.equal(nativeStatus.lastFlush.success, false);
assert.equal(nativeStatus.lastFlush.code, 'PERSISTENCE_FAILED');
assert(!JSON.stringify(nativeStatus).includes('private diagnostic'));
assert.equal(run375.box.bank.flushToDisk(), false, 'native timer failure does not throw');
run375.box.bank.clearRequested = false;
run375.state.fail = false;
assert.equal(await run375.record(), true);
assert.equal(run375.state.counters.trajectoriesRecorded, 1);
assert.equal(run375.state.statsWrites, 1);
assert(JSON.parse(run375.disk.get('/virtual/patterns.json')).some(p => p.id === 'other'));
assert.equal(run375.box.bank.dirtyIds.size, 0);
assert.equal(run375.box.bank.deletedIds.size, 0);
assert.equal(run375.box.getPersistenceStatus().patternPersistence.lastFlush.success, true);
run375.box.bank.persistenceEnabled = false;
assert.equal(await run375.record(), false);
assert.equal(run375.state.counters.trajectoriesRecorded, 1);
assert.equal(run375.box.bank.flushToDisk(), false);
assert.equal(run375.box.getPersistenceStatus().patternPersistence.enabled, false);
for (const damaged of [native375 + native375, fixed375.next.replace('if (!reasoningBank || reasoningBank.flushToDisk() !== true) return false;', 'if (!reasoningBank || reasoningBank.flushToDisk() !== true) return true;')])
  assert(patchSource(damaged).missing.length);

async function command(source, intel) {
  const box = vm.createContext({ Date, Math, Number, process: { env: {} },
    validateText: () => ({ valid: true }), recordCommandOutcome() {}, commandRecordingDisabled: () => false,
    getProjectCwd: () => '/virtual', redactCommandForStorage: x => x,
    bridge: { bridgeStoreEntry: async () => ({ success: true }) }, intel,
  });
  const safe = source.replaceAll('export ', '')
    .replaceAll("await import('../memory/memory-bridge.js')", 'bridge')
    .replaceAll("await import('../memory/intelligence.js')", 'intel');
  // Alias dependencies before handler-local variables use the same names.
  const body = safe.replace('const bridge = bridge;', 'const bridge = globalThis.bridge;')
    .replaceAll('const intel = intel;', 'const intel = globalThis.intel;');
  vm.runInContext(body + '\nglobalThis.command = hooksPostCommand.handler;', box, { timeout: 1000 });
  return box.command({ command: 'inert', exitCode: 0 });
}
const fixedHooks = patchSource(hooks);
assert.deepEqual(fixedHooks.missing, []);
assert(isPatched(fixedHooks.next));
assert.equal(reverse(fixedHooks.next), hooks);
let count = 0;
const falseIntel = { recordTrajectory: async () => { count++; return false; }, getIntelligenceStats: () => ({ trajectoriesRecorded: count }) };
assert.equal((await command(hooks, falseIntel)).learningPath, 'trajectory-pipeline', 'native caller ignores false');
assert.equal((await command(fixedHooks.next, falseIntel)).learningPath, 'recorded-only');
const trueIntel = { recordTrajectory: async () => { count++; return true; }, getIntelligenceStats: () => ({ trajectoriesRecorded: count }) };
assert.equal((await command(fixedHooks.next, trueIntel)).learningPath, 'trajectory-pipeline', 'helper must call native method, not recurse');
assert.equal((await command(fixedHooks.next, falseIntel)).recorded, true, 'independent command storage remains successful');

async function storePattern(source, flush) {
  let stores = 0;
  const bank = { store: () => { stores++; }, findSimilar() {}, flushToDisk: flush };
  const box = vm.createContext({ operationContext: { getStore: () => ({ active: true }) },
    getRegistry: async () => new Map([['reasoningBank', bank]]), generateId: () => 'test-pattern',
    initializer: { generateEmbedding: async () => ({ embedding: [0.2] }) },
  });
  vm.runInContext(source.replaceAll('export ', '').replace("await import('./memory-initializer.js')", 'initializer'), box);
  const result = await box.bridgeStorePattern({ pattern: 'inert', type: 'test', confidence: 0.8 });
  return { result, stores };
}
const fixedBridge = patchSource(bridge);
assert.deepEqual(fixedBridge.missing, []); assert(isPatched(fixedBridge.next));
assert.equal(reverse(fixedBridge.next), bridge);
assert.equal((await storePattern(bridge, () => false)).result.success, true, 'native bridge ignores flush failure');
const failedBridge = await storePattern(fixedBridge.next, () => false);
assert.equal(failedBridge.result.success, false); assert.equal(failedBridge.stores, 1);
assert.equal((await storePattern(fixedBridge.next, () => true)).result.success, true);
assert.equal((await storePattern(fixedBridge.next, () => undefined)).result.success, true, 'unmodified external controller contract retained');
console.log('PASS native learning persistence: failure propagation, dirty state, timer safety, native merge, caller/bridge guards, exact reversal');

// Both overlays share memory-bridge.js and must commute, restore exactly, and
// retain native 3.75 search failures without replacing their implementation.
const store375 = read('bridge-pattern-3.75.0');
assert.equal(sha(store375), 'f46d7e0af7fdc8d4cd28ad3cd1234f9937bcd6995f672005850363c6d6d31de7');
const search375 = fs.readFileSync(new URL('./fixtures/pattern-search/native-bridge-3.75.0.mjs', import.meta.url), 'utf8');
const combined375 = store375 + '\n' + search375;
const learningThenSearch = patchSearch(patchSource(combined375).next);
const searchThenLearning = patchSource(patchSearch(combined375).next);
assert.deepEqual(learningThenSearch.missing, []);
assert.deepEqual(searchThenLearning.missing, []);
assert.equal(learningThenSearch.next, searchThenLearning.next);
assert.equal(reverseSearch(reverse(learningThenSearch.next)), combined375);
assert.equal(reverse(reverseSearch(learningThenSearch.next)), combined375);
assert.equal((await storePattern(patchSource(store375).next, () => false)).result.success, false);
assert.equal((await storePattern(patchSource(store375).next, () => true)).result.success, true);
console.log('PASS published 3.75 learning persistence: native flush/counters/status, bridge guards and pattern-search composition');

// Package versions identify independent owners, never qualify their source.
// These synthetic packages reuse the reviewed native function fixtures above;
// the legacy copy deliberately lacks one required native anchor.
const members = ['memory/intelligence.js', 'memory/memory-bridge.js', 'mcp-tools/hooks-tools.js'];
const sources = [native375, store375, hooks];
const packages = roots.slice(0, 2).map(root => path.join(root, '@claude-flow/cli'));
const memberFiles = root => members.map(relative => path.join(root, 'dist/src', relative));
const write = (file, source) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, source); };
const snapshot = files => files.flatMap(file => [file, file + '.rsp-backup'])
  .map(file => [file, fs.existsSync(file) ? sha(fs.readFileSync(file)) : null]);
const { applyComposed, reconcile, statusComposed } = await import('../lib/plugin-compose.mjs');
const { writeState } = await import('../lib/cwd/state.mjs');
const apply = () => applyComposed([NAME], { cliTargets: [] });
function reset({ bad = false, alias = false } = {}) {
  for (const root of roots) fs.rmSync(path.dirname(root), { recursive: true, force: true });
  for (const [index, root] of packages.entries()) {
    write(path.join(root, 'package.json'), JSON.stringify({ name: '@claude-flow/cli', version: index ? '3.57.0' : '3.80.12' }));
    for (const [i, file] of memberFiles(root).entries()) write(file,
      bad && index === 1 && i === 0 ? sources[i].replace('export async function recordTrajectory(', 'export async function legacyTrajectory(') : sources[i]);
  }
  if (alias) {
    fs.mkdirSync(path.dirname(roots[2]), { recursive: true });
    fs.symlinkSync(roots[0], roots[2]);
  }
  writeState({ patchTargets: [], pluginTargets: [] });
}
try {
  reset({ bad: true });
  const good = memberFiles(packages[0]), bad = memberFiles(packages[1]);
  const badBefore = snapshot(bad), proof = preflight();
  assert.equal(proof.ok, false);
  const mixed = apply();
  assert.equal(mixed.errors, 0); assert(mixed.incomplete > 0);
  assert.equal(mixed.patched, 3, 'an unrelated legacy package cannot block the qualified current owner');
  assert.equal(mixed.skipped, 3);
  assert.deepEqual(new Set(proof.blockedFiles), new Set(bad), 'refuse the entire bad package, not every installed version');
  assert.deepEqual(snapshot(bad), badBefore, 'bad package source and backups remain untouched');
  good.forEach(file => assert(isPatched(fs.readFileSync(file, 'utf8'))));
  const currentBefore = snapshot(good);
  assert.equal(apply().patched, 0); assert.deepEqual(snapshot(good), currentBefore);
  const restored = reconcile([], [NAME]);
  assert.equal(restored.errors, 0); assert(restored.restored >= 3);
  good.forEach((file, index) => assert.equal(fs.readFileSync(file, 'utf8'), sources[index]));
  assert.deepEqual(snapshot(bad), badBefore, 'restoration preserves untouched native legacy files');
  assert.equal(apply().patched, 3, 'exact restoration can reapply while unrelated legacy remains refused');

  for (const damage of ['missing', 'foreign-family', 'foreign-link', 'foreign-directory', 'wrong-package']) {
    reset();
    const files = memberFiles(packages[1]);
    if (damage === 'missing') fs.unlinkSync(files[2]);
    if (damage === 'foreign-family') write(files[0], hooks);
    if (damage === 'foreign-link') {
      const foreign = path.join(sandbox, 'foreign-intelligence.js'); write(foreign, sources[0]);
      fs.unlinkSync(files[0]); fs.symlinkSync(foreign, files[0]);
    }
    if (damage === 'foreign-directory') {
      const foreign = path.join(sandbox, 'foreign-memory');
      fs.renameSync(path.dirname(files[0]), foreign); fs.symlinkSync(foreign, path.dirname(files[0]));
    }
    if (damage === 'wrong-package') write(path.join(packages[1], 'package.json'), '{"name":"foreign-package"}');
    const before = snapshot(files), discoveredBad = discover().filter(file => file.startsWith(packages[1] + path.sep));
    const failed = preflight();
    assert.equal(failed.ok, false, damage);
    assert.deepEqual(new Set(failed.blockedFiles), new Set(discoveredBad), damage + ' protects the complete discovered owner');
    const result = apply();
    assert.equal(result.errors, 0, result.log.join('\n'));
    assert(result.incomplete > 0); assert.equal(result.patched, 3, damage + ' leaves the independent good package eligible');
    assert.deepEqual(snapshot(files), before, damage + ' preserves all failed-owner bytes');
    if (damage === 'missing') assert.equal(statusComposed([NAME])[NAME].files, 6,
      'status retains the missing member in its denominator');
    fs.rmSync(path.join(sandbox, 'foreign-memory'), { recursive: true, force: true });
  }
  reset({ alias: true });
  assert.equal(preflight().ok, true, 'two lexical aliases of one physical package are one bundle');
  const aliased = apply();
  assert.equal(aliased.errors, 0); assert.equal(aliased.incomplete, 0); assert.equal(aliased.patched, 6);
  assert.equal(apply().patched, 0);
  assert.equal(reconcile([], [NAME]).restored, 6);
  packages.forEach(root => memberFiles(root).forEach((file, index) => assert.equal(fs.readFileSync(file, 'utf8'), sources[index])));
  console.log('PASS learning persistence package scope: mixed versions, complete atomic bundles, missing/foreign members, aliases, exact restore/reapply');
} finally { fs.rmSync(sandbox, { recursive: true, force: true }); }
