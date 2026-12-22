// Current upstream shapes execute through the same owners; no managed databases.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { COUNTER_IMPORT_NATIVE, COUNTER_LOAD_NATIVE, COUNTER_SAVE_NATIVE, COUNTER_SUPPORT_NATIVE, COUNTER_SUPPORT_NATIVE_PREVIOUS } from '../lib/ruflo-learning-stats/native-counter.mjs';
import { COUNTER_IMPORT_NEW, COUNTER_IMPORT_PREVIOUS } from '../lib/ruflo-learning-stats/counter-writer.mjs';
import { UNIFIED_351, LEARNING_STATS_ENTRIES, COUNTER_HEALTH_PRIOR, COUNTER_HEALTH_CURRENT, COUNTER_HEALTH_V2 } from '../lib/ruflo-learning-stats/patcher.mjs';
const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'rsp-current-')));
process.env.RUFLO_SOURCE_PATCH_HOME = path.join(dir, 'home');
process.env.RUFLO_NPX_ROOT = path.join(dir, 'npx');
process.env.RUFLO_GLOBAL_ROOT = path.join(dir, 'global');
const { composeCliContribution, historicalCliContribution, cliClaimApplied, apply, ENTRIES, FRAGMENTS, ROOT_RESOLVER_PREVIOUS, INTEGRITY_GATE_PREVIOUS } = await import('../lib/cwd/patch-library.mjs');
const entries = LEARNING_STATS_ENTRIES.filter(e => e.suffix.at(-1) === 'intelligence.js');
const file = path.join(dir, 'stats.json');
const pristine = `${COUNTER_IMPORT_NATIVE}
const file = ${JSON.stringify(file)};
let globalStats = {trajectoriesRecorded:0,patternsLearned:0,signalsProcessed:0,lastAdaptation:null};
let pendingDelta = {trajectoriesRecorded:0,patternsLearned:0,signalsProcessed:0};
let persistedStatsLoaded = false;
const sonaCoordinator = null, reasoningBank = null, intelligenceInitialized = true;
function ensureDataDir() {}
function getStatsPath() { return file; }
function getPatternsPath() { return file + '.patterns'; }
function getIntelligenceStats() { return globalStats; }
${COUNTER_LOAD_NATIVE}
${COUNTER_SAVE_NATIVE}
export const load = loadPersistedStats;
export const save = savePersistedStats;
export function bump(n) { globalStats.signalsProcessed += n; pendingDelta.signalsProcessed += n; }
${UNIFIED_351}`;
try {
  const compiled = composeCliContribution(pristine, entries);
  assert.deepEqual(compiled.missing, []);
  const target = path.join(dir, 'counter.mjs'); fs.writeFileSync(target, compiled.next);
  const a = await import(pathToFileURL(target).href + '?a');
  const b = await import(pathToFileURL(target).href + '?b');
  fs.writeFileSync(file, JSON.stringify({trajectoriesRecorded:10,patternsLearned:20,signalsProcessed:30}));
  a.bump(2); a.load(); // Native late load must retain increments not yet saved.
  b.load(); b.bump(3);
  assert.equal(a.save(), true); assert.equal(b.save(), true);
  assert.equal(JSON.parse(fs.readFileSync(file)).signalsProcessed, 35);
  assert.equal(a.save(), true); assert.equal(JSON.parse(fs.readFileSync(file)).signalsProcessed, 35);
  fs.mkdirSync(file + '.lock'); b.bump(4);
  assert.equal(b.save(), false); fs.rmdirSync(file + '.lock');
  assert.equal(b.save(), true); assert.equal(JSON.parse(fs.readFileSync(file)).signalsProcessed, 39);
  const report = await b.getUnifiedLearningStats();
  assert.equal(report.counterWriter.contract, 'delta-lock-v1'); assert.equal(report.counterWriter.lastError, null);
  assert.equal(report.global.signalsProcessed, 39);
  // Changed counter anchors must produce a truthful degraded report, never ReferenceError.
  const drift = composeCliContribution(pristine.replace('function loadPersistedStats() {', 'function loadPersistedStats() { /* upstream drift */'), entries);
  assert.ok(drift.missing.length);
  const broken = path.join(dir, 'unknown.mjs'); fs.writeFileSync(broken, drift.next);
  const unavailable = await (await import(pathToFileURL(broken))).getUnifiedLearningStats();
  assert.equal(unavailable.counterWriter.contract, 'unavailable');
  assert.match(unavailable.counterWriter.lastError, /unavailable/);
  // The previous released health line remains an exactly reconstructible composition.
  const old = compiled.next.replace(COUNTER_HEALTH_CURRENT, COUNTER_HEALTH_PRIOR);
  assert.equal(historicalCliContribution(pristine, old, entries).next, old);
  const v2 = compiled.next.replace(COUNTER_HEALTH_CURRENT, COUNTER_HEALTH_V2)
    .replace(COUNTER_SUPPORT_NATIVE, COUNTER_SUPPORT_NATIVE_PREVIOUS).replace(COUNTER_IMPORT_NEW, COUNTER_IMPORT_PREVIOUS);
  assert.equal(historicalCliContribution(pristine, v2, entries).next, v2, 'published counter lock and health fragments remain exactly reconstructible');
  const partial = composeCliContribution(pristine, entries.filter(e => e.id.endsWith('/unified'))).next
    .replace(COUNTER_HEALTH_CURRENT, COUNTER_HEALTH_PRIOR);
  assert.equal(cliClaimApplied(partial, entries), true, 'previous partial patch is owned before backup classification');
  const pkg = path.join(dir, 'npx/cache/node_modules/@claude-flow/cli');
  const installed = path.join(pkg, 'dist/src/memory/intelligence.js');
  fs.mkdirSync(path.dirname(installed), { recursive: true });
  fs.writeFileSync(path.join(pkg, 'package.json'), '{"name":"@claude-flow/cli","version":"fixture"}');
  fs.writeFileSync(installed, partial); fs.writeFileSync(installed + '.rsp-backup', pristine);
  const upgrade = apply(['ruflo-learning-stats']);
  assert.equal(upgrade.errors, 0, upgrade.log.join('\n')); assert.equal(upgrade.incomplete, 0);
  assert.equal(fs.readFileSync(installed + '.rsp-backup', 'utf8'), pristine, 'upgrade must never adopt the partial patch as vendor source');
  assert.ok(fs.readFileSync(installed, 'utf8').includes(COUNTER_HEALTH_CURRENT));
  assert.equal(apply(['ruflo-learning-stats']).patched, 0);
  const cwdEntries = ENTRIES.filter(e => ['state/claims', 'state/neural-datadir'].includes(e.id));
  fs.mkdirSync(path.join(dir, '.git')); const nested = path.join(dir, 'docs'); fs.mkdirSync(nested);
  const claims = composeCliContribution("import { resolve } from 'node:path';\nconst CLAIMS_CONFIG_PATHS=['.claude-flow/claims.json','claude-flow.claims.json'];\nexport function claim() { return [resolve(CLAIMS_CONFIG_PATHS[0]),\nresolve(CLAIMS_CONFIG_PATHS[1]),]; }", [cwdEntries[0]]);
  assert.deepEqual(claims.missing, []);
  const claimFile = path.join(dir, 'claims.mjs'); fs.writeFileSync(claimFile, claims.next);
  const neural = composeCliContribution("import { join } from 'node:path';\nfunction getProjectCwd() { return process.cwd(); }\nfunction getDataDir() { const cwd = getProjectCwd(); return join(cwd,'.claude-flow','neural'); }\nexport {getDataDir};", [cwdEntries[1]]);
  assert.deepEqual(neural.missing, []);
  const neuralFile = path.join(dir, 'neural.mjs'); fs.writeFileSync(neuralFile, neural.next);
  const cwd = process.cwd(); try {
    process.chdir(nested);
    assert.deepEqual((await import(pathToFileURL(claimFile))).claim(), [path.join(dir,'.claude-flow/claims.json'),path.join(dir,'claude-flow.claims.json')]);
    assert.equal((await import(pathToFileURL(neuralFile))).getDataDir(), path.join(dir,'.claude-flow/neural'));
  } finally { process.chdir(cwd); }
  // Real cwd changes must produce distinct cache identities for the same relative argument.
  const sibling = path.join(dir, 'second-project'); fs.mkdirSync(sibling); fs.mkdirSync(path.join(sibling, '.git'));
  for (const [label, resolver] of [['released', ROOT_RESOLVER_PREVIOUS], ['fixed', FRAGMENTS.resolveRoot.src]]) {
    const runner = path.join(dir, label + '-root.mjs');
    fs.writeFileSync(runner, FRAGMENTS.req.src + '\n' + resolver + '\nexport { __rufloResolveRoot };');
    const { __rufloResolveRoot: resolveRoot } = await import(pathToFileURL(runner));
    try {
      process.chdir(dir); assert.equal(resolveRoot('.'), dir);
      process.chdir(sibling);
      assert.equal(resolveRoot('.'), label === 'released' ? dir : sibling, 'same relative argument after chdir');
    } finally { process.chdir(cwd); }
  }
  // Prior fragment composition must be recognized exactly, never adopted as vendor bytes.
  for (const [entry, prior, current] of [
    [cwdEntries[0], ROOT_RESOLVER_PREVIOUS, FRAGMENTS.resolveRoot.src],
    [ENTRIES.find(e => e.id === 'memory/wal-sidecar-refusal'), INTEGRITY_GATE_PREVIOUS, FRAGMENTS.integrityGate.src],
  ]) {
    const vendor = entry.edits.map(e => e.find).join('\n');
    const next = composeCliContribution(vendor, [entry]).next;
    const old = next.replace(current, prior);
    assert.notEqual(old, next);
    assert.equal(historicalCliContribution(vendor, old, [entry]).next, old);
    assert.notEqual(historicalCliContribution(vendor, old + '\n// foreign', [entry]).next, old + '\n// foreign');
  }
  // Execute native vault and fs-secure functions on isolated synthetic files only.
  const { findVendorRootWith, pristineBytes } = await import('./fixtures.mjs');
  const vendorRoot = findVendorRootWith('dist/src/fs-secure.js', ['export function writeDbImagePreservingFormat']);
  const nativeRoot = path.join(vendorRoot, '@claude-flow/cli/dist/src');
  const fsSource = pristineBytes(path.join(nativeRoot, 'fs-secure.js')).toString();
  const vaultSource = pristineBytes(path.join(nativeRoot, 'encryption/vault.js')).toString();
  const nativeDir = path.join(dir, 'encrypted'); fs.mkdirSync(path.join(nativeDir, 'encryption'), { recursive: true });
  fs.writeFileSync(path.join(nativeDir, 'package.json'), '{"type":"module"}');
  fs.writeFileSync(path.join(nativeDir, 'encryption/vault.js'), vaultSource);
  if (vaultSource.includes("from './kdf.js'"))
    fs.writeFileSync(path.join(nativeDir, 'encryption/kdf.js'), pristineBytes(path.join(nativeRoot, 'encryption/kdf.js')));
  const patched = composeCliContribution(fsSource, [ENTRIES.find(e => e.id === 'memory/wal-sidecar-refusal')]);
  assert.deepEqual(patched.missing, []);
  for (const [label, bytes] of [['native', fsSource], ['released', patched.next.replace(FRAGMENTS.integrityGate.src, INTEGRITY_GATE_PREVIOUS)], ['fixed', patched.next]])
    fs.writeFileSync(path.join(nativeDir, label + '.js'), bytes);
  const vault = await import(pathToFileURL(path.join(nativeDir, 'encryption/vault.js')));
  const native = await import(pathToFileURL(path.join(nativeDir, 'native.js')));
  const released = await import(pathToFileURL(path.join(nativeDir, 'released.js')));
  const fixed = await import(pathToFileURL(path.join(nativeDir, 'fixed.js')));
  const key = Buffer.alloc(32, 42), blob = vault.encryptBuffer(Buffer.from('old synthetic payload'), key);
  const testDb = path.join(nativeDir, 'synthetic.db');
  const priorKey = process.env.CLAUDE_FLOW_ENCRYPTION_KEY, priorFlag = process.env.CLAUDE_FLOW_ENCRYPT_AT_REST;
  try {
    process.env.CLAUDE_FLOW_ENCRYPTION_KEY = key.toString('hex'); process.env.CLAUDE_FLOW_ENCRYPT_AT_REST = '1';
    for (const owner of [native, fixed]) {
      fs.writeFileSync(testDb, blob); owner.writeDbImagePreservingFormat(testDb, Buffer.from('updated synthetic payload'));
      assert(vault.isEncryptedBlob(fs.readFileSync(testDb)));
      assert.equal(owner.readFileMaybeEncrypted(testDb), 'updated synthetic payload');
    }
    fs.writeFileSync(testDb, blob);
    assert.throws(() => released.writeDbImagePreservingFormat(testDb, Buffer.from('replacement')), { code: 'RSP_UNSAFE_DB_IMAGE' });
    assert.deepEqual(fs.readFileSync(testDb), blob);
    fs.writeFileSync(testDb + '-wal', Buffer.alloc(0));
    assert.throws(() => fixed.writeDbImagePreservingFormat(testDb, Buffer.from('replacement')), { code: 'RSP_UNSAFE_WAL_SIDECARS' });
    assert.deepEqual(fs.readFileSync(testDb), blob); assert(fs.existsSync(testDb + '-wal'));
    fs.unlinkSync(testDb + '-wal');
    const damaged = Buffer.from(blob); damaged[damaged.length - 1] ^= 1; fs.writeFileSync(testDb, damaged);
    assert.throws(() => fixed.readFileMaybeEncrypted(testDb), /authenticate|auth/);
    const corruptPlain = Buffer.alloc(200); fs.writeFileSync(testDb, corruptPlain);
    assert.throws(() => fixed.writeDbImagePreservingFormat(testDb, Buffer.from('replacement')), { code: 'RSP_UNSAFE_DB_IMAGE' });
    assert.deepEqual(fs.readFileSync(testDb), corruptPlain);
  } finally {
    if (priorKey === undefined) delete process.env.CLAUDE_FLOW_ENCRYPTION_KEY; else process.env.CLAUDE_FLOW_ENCRYPTION_KEY = priorKey;
    if (priorFlag === undefined) delete process.env.CLAUDE_FLOW_ENCRYPT_AT_REST; else process.env.CLAUDE_FLOW_ENCRYPT_AT_REST = priorFlag;
  }
  console.log('Current compatibility: native counters, root cache across chdir, exact historical ownership, native encrypted writes/authentication, WAL and corrupt-plain refusal passed.');
} finally { fs.rmSync(dir, { recursive: true, force: true }); }
