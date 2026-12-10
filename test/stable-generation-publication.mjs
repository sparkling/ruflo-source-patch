import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'rsp-generation-publication-')));
const home = path.join(root, 'home'), control = path.join(home, '.ruflo-source-patch'), legacy = path.join(control, 'lib');
Object.assign(process.env, { RUFLO_SOURCE_PATCH_HOME: home, RUFLO_GLOBAL_ROOT: path.join(root, 'global'),
  RUFLO_NPX_ROOT: path.join(root, 'npx') });
const native = await import('../lib/cwd/stable.mjs');
const state = await import('../lib/cwd/state.mjs');
const { currentVersion } = await import('../lib/cwd/update-check.mjs');
const { syncLibFrom, publishedLibRoot, syncedFrom, syncedVersion, stableLibDrift, healStableLib, pruneStaleModules } = native;
const manifest = path.join(control, 'lib-source.json'), checks = [];
const write = (file, body) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, body); };
const readManifest = () => JSON.parse(fs.readFileSync(manifest, 'utf8'));
function fixture(name = 'package', version = '1.0.0') {
  const pkg = path.join(root, name), lib = path.join(pkg, 'lib');
  write(path.join(pkg, 'package.json'), JSON.stringify({ name: '@sparkleideas/ruflo-source-patch', version, type: 'module' }));
  for (const entry of native.STABLE_ENTRYPOINTS) write(path.join(lib, entry), "export {version} from './dependency.mjs';\n");
  write(path.join(lib, 'cwd/dependency.mjs'), `export const version=${JSON.stringify(version)};\n`);
  write(path.join(lib, 'cwd/asset.txt'), 'complete asset ' + version);
  write(path.join(lib, 'cwd/native.cjs'), 'module.exports=42;\n');
  return { pkg, lib };
}
function reset() { fs.rmSync(control, { recursive: true, force: true }); }
function sameLegacy(before, names) { for (const name of names) assert.equal(fs.readFileSync(path.join(legacy, name), 'utf8'), before[name]); }
function check(name, fn) { reset(); fn(); checks.push(name); console.log('✓ ' + name); }
try {
  check('complete generation, all assets, fixed selectors and truthful no-op provenance', () => {
    const source = fixture(); fs.mkdirSync(path.join(source.lib, 'empty-asset'), { mode: 0o750 });
    assert.equal(syncLibFrom(source.lib), 7);
    const current = publishedLibRoot(), record = fs.readFileSync(manifest, 'utf8');
    assert.notEqual(current, legacy); assert.equal(syncedFrom(), source.lib); assert.equal(syncedVersion(), '1.0.0');
    assert.equal(fs.readFileSync(path.join(current, 'cwd/asset.txt'), 'utf8'), 'complete asset 1.0.0');
    assert.equal(fs.statSync(path.join(current, 'empty-asset')).mode & 0o777, 0o750);
    assert.ok(fs.readFileSync(path.join(legacy, 'cwd/session-start.mjs'), 'utf8').includes(current));
    assert.deepEqual(stableLibDrift(), []); assert.equal(syncLibFrom(source.lib), 0);
    assert.equal(fs.readFileSync(manifest, 'utf8'), record);
    assert.equal(syncLibFrom(current), 0, 'loaded graph must retain original distributor');
    assert.equal(syncedFrom(), source.lib);
  });
  check('new publication and prune retain old dependencies, removed assets and previous generation', () => {
    const a = fixture('a'), b = fixture('b', '2.0.0'); syncLibFrom(a.lib);
    const first = publishedLibRoot(), names = ['cwd/dependency.mjs', 'cwd/asset.txt', 'cwd/native.cjs'];
    const old = Object.fromEntries(names.map(name => [name, fs.readFileSync(path.join(legacy, name), 'utf8')]));
    fs.unlinkSync(path.join(b.lib, 'cwd/native.cjs'));
    assert.equal(syncLibFrom(b.lib), 3); const second = publishedLibRoot(); assert.notEqual(first, second);
    assert.deepEqual(pruneStaleModules(b.lib), []); sameLegacy(old, names);
    assert.ok(fs.existsSync(path.join(first, 'cwd/native.cjs'))); assert.ok(!fs.existsSync(path.join(second, 'cwd/native.cjs')));
    assert.equal(syncedVersion(), '2.0.0'); assert.deepEqual(stableLibDrift(), []);
    const published = fs.readFileSync(manifest, 'utf8');
    assert.throws(() => syncLibFrom(first), /retained generation is not the current distributor/);
    assert.equal(fs.readFileSync(manifest, 'utf8'), published); assert.equal(publishedLibRoot(), second);
  });
  check('source aliases, hardlinks, unsafe modes and incomplete entrypoints refuse before selectors', () => {
    const source = fixture('unsafe'); fs.symlinkSync(path.join(source.lib, 'cwd/asset.txt'), path.join(source.lib, 'alias'));
    assert.throws(() => syncLibFrom(source.lib), /unsafe file/); assert.ok(!fs.existsSync(legacy)); fs.unlinkSync(path.join(source.lib, 'alias'));
    fs.linkSync(path.join(source.lib, 'cwd/asset.txt'), path.join(source.lib, 'hard'));
    assert.throws(() => syncLibFrom(source.lib), /unsafe file/); fs.unlinkSync(path.join(source.lib, 'hard'));
    fs.chmodSync(path.join(source.lib, 'cwd/asset.txt'), 0o664); assert.throws(() => syncLibFrom(source.lib), /unsafe file/);
    fs.chmodSync(path.join(source.lib, 'cwd/asset.txt'), 0o644);
    fs.unlinkSync(path.join(source.lib, 'cwd/notify.mjs')); assert.throws(() => syncLibFrom(source.lib), /incomplete runtime entrypoint/);
    assert.ok(!fs.existsSync(manifest));
  });
  check('internal selector dependency refuses the compatibility cut', () => {
    const source = fixture('internal'); write(path.join(source.lib, 'crossing.mjs'), "export * from './cwd/notify.mjs';\n");
    assert.throws(() => syncLibFrom(source.lib), /internal selector dependency/); assert.ok(!fs.existsSync(manifest));
    fs.unlinkSync(path.join(source.lib, 'crossing.mjs')); fs.cpSync(source.lib, legacy, { recursive: true });
    write(path.join(legacy, 'old-crossing.mjs'), "export * from './cwd/notify.mjs';\n");
    assert.throws(() => syncLibFrom(source.lib), /internal selector dependency old-crossing/);
    assert.ok(!fs.existsSync(manifest));
  });
  check('package-only drift is not hidden by equal library bytes', () => {
    const source = fixture('package-drift'); syncLibFrom(source.lib);
    write(path.join(source.pkg, 'package.json'), JSON.stringify({ name: '@sparkleideas/ruflo-source-patch', version: '1.0.1', type: 'module' }));
    assert.deepEqual(stableLibDrift(), ['publication:package']);
    syncLibFrom(source.lib); assert.equal(syncedVersion(), '1.0.1'); assert.deepEqual(stableLibDrift(), []);
    const first = publishedLibRoot(); fs.chmodSync(path.join(source.pkg, 'package.json'), 0o444);
    assert.deepEqual(stableLibDrift(), ['publication:package']); syncLibFrom(source.lib);
    assert.notEqual(publishedLibRoot(), first);
    assert.equal(fs.statSync(path.join(publishedLibRoot(), '../package.json')).mode & 0o777, 0o444);
    assert.deepEqual(stableLibDrift(), []);
    fs.chmodSync(path.join(publishedLibRoot(), '../package.json'), 0o644);
    assert.throws(publishedLibRoot, /generation package metadata changed/);
  });
  check('malformed provenance and incomplete selector membership refuse without publication', () => {
    const source = fixture('bad-record'); syncLibFrom(source.lib); const saved = fs.readFileSync(manifest, 'utf8');
    for (const mutate of [r => r.selectors.pop(), r => r.selectors.push(r.selectors[0]),
      r => r.members[0].name = '../escape', r => r.members.push(r.members[0]),
      r => r.directories = [], r => r.packageMode = 0o666, r => r.phase = 'invented',
      r => r.version = ['1.0.0'], r => r.version = 100, r => r.version = '1.0',
      r => r.memberChanges = -1, r => r.memberChanges = 0.5, r => r.memberChanges = '1']) {
      const bad = JSON.parse(saved); mutate(bad); const bytes = JSON.stringify(bad); fs.writeFileSync(manifest, bytes);
      assert.throws(() => syncLibFrom(source.lib), /invalid generation provenance/);
      assert.equal(fs.readFileSync(manifest, 'utf8'), bytes);
    }
    fs.writeFileSync(manifest, saved); assert.equal(syncedVersion(), '1.0.0');
    fs.writeFileSync(manifest, JSON.stringify({ root: source.lib, version: ['1.0.0'] }));
    assert.equal(syncedVersion(), null, 'legacy release identity must also be a string');
  });
  check('unselected external roots stay exact and changed or missing members refuse before selectors', () => {
    const source = fixture('external');
    const names = ['hook-failure-log/runtime.cjs', 'codex-hooks/codex-hook-adapter.mjs'];
    for (const name of names) write(path.join(source.lib, name), fs.readFileSync(path.join(repo, 'lib', name)));
    syncLibFrom(source.lib); const saved = fs.readFileSync(manifest, 'utf8');
    for (const name of names) {
      const file = path.join(source.lib, name), original = fs.readFileSync(file);
      fs.appendFileSync(file, '\n// unqualified change');
      assert.throws(() => syncLibFrom(source.lib), /unselected external entry requires qualification/);
      fs.writeFileSync(file, original); fs.chmodSync(file, 0o444);
      assert.throws(() => syncLibFrom(source.lib), /unselected external entry requires qualification/);
      fs.chmodSync(file, 0o644); fs.unlinkSync(file);
      assert.throws(() => syncLibFrom(source.lib), /unselected external entry requires qualification/);
      fs.writeFileSync(file, original);
      assert.equal(fs.readFileSync(manifest, 'utf8'), saved);
      assert.equal(fs.readFileSync(path.join(legacy, name), 'utf8'), original.toString());
    }
    assert.equal(syncLibFrom(source.lib), 0);
  });
  check('first transition preserves exact retained 0664 legacy members while staging strict new source', () => {
    const source = fixture('retained-modes'), name = 'codex-hooks/codex-hook-adapter.mjs';
    write(path.join(source.lib, name), fs.readFileSync(path.join(repo, 'lib', name)));
    fs.cpSync(source.lib, legacy, { recursive: true });
    const preserved = [path.join(legacy, name), path.join(legacy, 'cwd/asset.txt')];
    const stamp = file => Object.fromEntries(['dev', 'ino', 'uid', 'gid', 'mode', 'nlink', 'size', 'mtimeNs', 'ctimeNs']
      .map(key => [key, String(fs.statSync(file, { bigint: true })[key])]));
    for (const file of preserved) fs.chmodSync(file, 0o664);
    const before = preserved.map(stamp); syncLibFrom(source.lib); pruneStaleModules();
    assert.deepEqual(preserved.map(stamp), before);
    assert.equal(fs.statSync(path.join(publishedLibRoot(), name)).mode & 0o777, 0o644);
    assert.deepEqual(stableLibDrift(), []);
    fs.chmodSync(preserved[0], 0o644); assert.throws(publishedLibRoot, /retained legacy graph changed/);
    reset(); fs.cpSync(source.lib, legacy, { recursive: true });
    const selector = path.join(legacy, 'cwd/session-start.mjs'); fs.chmodSync(selector, 0o664);
    const identity = stamp(selector); assert.throws(() => syncLibFrom(source.lib), /unsafe file/);
    assert.deepEqual(stamp(selector), identity); assert.ok(!fs.existsSync(manifest));
  });
  check('captured source replacement or growth is rejected before a staged graph is selected', () => {
    const source = fixture('changed'), victim = path.join(source.lib, 'cwd/asset.txt'), originalRead = fs.readSync;
    let changed = false;
    fs.readSync = (fd, ...args) => {
      const n = originalRead(fd, ...args);
      if (!changed && fs.fstatSync(fd).ino === fs.statSync(victim).ino) { changed = true; fs.appendFileSync(victim, 'growth'); }
      return n;
    };
    try { assert.throws(() => syncLibFrom(source.lib), /file changed/); } finally { fs.readSync = originalRead; }
    assert.ok(changed); assert.ok(!fs.existsSync(manifest));
  });
  check('partial selector publication is durable incomplete, automatic heal refuses, exact explicit completion works', () => {
    const a = fixture('partial-a'), b = fixture('partial-b', '2.1.0'); syncLibFrom(a.lib);
    const old = publishedLibRoot(), rename = fs.renameSync; let failed = false;
    fs.renameSync = (from, to) => { if (!failed && to === path.join(legacy, 'cwd/session-start.mjs')) { failed = true; throw Error('injected selector failure'); } return rename(from, to); };
    try { assert.throws(() => syncLibFrom(b.lib), /injected selector failure/); } finally { fs.renameSync = rename; }
    assert.ok(failed); assert.equal(readManifest().phase, 'prepared'); assert.throws(syncedVersion, /publication is incomplete/);
    assert.throws(currentVersion, /publication is incomplete/, 'native updater must not fall back to pending distributor version');
    assert.throws(publishedLibRoot, /incomplete/); assert.deepEqual(stableLibDrift(), ['publication:incomplete']);
    assert.throws(healStableLib, /explicit exact-source reconciliation/); assert.ok(fs.existsSync(old));
    assert.ok(!fs.existsSync(state.PATCH_MUTATION_LOCK_PATH));
    assert.throws(() => syncLibFrom(fixture('different', '3.0.0').lib), /another publication remains incomplete/);
    assert.ok(syncLibFrom(b.lib) > 0); assert.equal(readManifest().phase, 'complete'); assert.equal(syncedVersion(), '2.1.0');
    assert.deepEqual(stableLibDrift(), []);
  });
  check('unknown selector, legacy dependency and immutable generation drift stay explicit refusals', () => {
    const source = fixture('drift'); syncLibFrom(source.lib); const selected = path.join(legacy, 'cwd/notify.mjs');
    fs.writeFileSync(selected, '// foreign'); assert.throws(() => syncLibFrom(source.lib), /selector changed/);
    reset(); syncLibFrom(source.lib); fs.appendFileSync(path.join(legacy, 'cwd/asset.txt'), 'changed');
    assert.throws(() => syncLibFrom(source.lib), /retained legacy graph changed/);
    reset(); syncLibFrom(source.lib); fs.appendFileSync(path.join(publishedLibRoot(), 'cwd/asset.txt'), 'changed');
    assert.throws(() => syncLibFrom(source.lib), /generation content changed/);
  });
  check('publication reuses the actual native reentrant lock and leaves it settled', () => {
    const source = fixture('lock');
    state.withPatchMutationLock(() => {
      assert.ok(fs.existsSync(state.PATCH_MUTATION_LOCK_PATH)); syncLibFrom(source.lib);
      assert.ok(fs.existsSync(state.PATCH_MUTATION_LOCK_PATH));
    });
    assert.ok(!fs.existsSync(state.PATCH_MUTATION_LOCK_PATH)); assert.deepEqual(stableLibDrift(), []);
  });
  check('common CLI refresh failure is nonzero for a target outside the old filtered lock predicate', () => {
    fs.mkdirSync(control, { recursive: true });
    write(path.join(control, 'state.json'), JSON.stringify({ patchTargets: ['cwd'], pluginTargets: [] }));
    write(manifest, '{bad JSON');
    const run = spawnSync(process.execPath, [path.join(repo, 'bin/cli.mjs'), 'plugin-only', 'run', root, '--dry-run'], { env: process.env, encoding: 'utf8' });
    assert.equal(run.status, 1); assert.match(run.stderr, /stable publication failed:.*invalid provenance JSON/);
    assert.ok(!fs.existsSync(state.PATCH_MUTATION_LOCK_PATH)); assert.equal(fs.readFileSync(manifest, 'utf8'), '{bad JSON');
  });
  console.log(JSON.stringify({ suite: 'stable-generation-publication', passed: checks.length }));
} finally { fs.rmSync(root, { recursive: true, force: true }); }
