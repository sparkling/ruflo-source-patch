import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { checkPublicationExit } from './stable-publication-exit.mjs';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
assert.ok(!args.length || (args.length === 1 && path.isAbsolute(args[0]))
  || (args.length === 2 && args[0] === '--retained-lib' && path.isAbsolute(args[1])), 'invalid fixture arguments');
const oldLib = args[0] === '--retained-lib' ? fs.realpathSync(args[1]) : path.join(repo, 'lib');
const preload = 'hook-failure-log/runtime.cjs';
const currentBody = fs.readFileSync(path.join(repo, 'lib', preload)), oldBody = fs.readFileSync(path.join(oldLib, preload));
const upgrade = !currentBody.equals(oldBody);
const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'rsp-generation-publication-')));
const home = path.join(root, 'home'), control = path.join(home, '.ruflo-source-patch'), legacy = path.join(control, 'lib');
Object.assign(process.env, { RUFLO_SOURCE_PATCH_HOME: home, RUFLO_GLOBAL_ROOT: path.join(root, 'global'),
  RUFLO_NPX_ROOT: path.join(root, 'npx') });
const native = await import('../lib/cwd/stable.mjs');
const { stagePublicationCheckout } = await import('./fixtures.mjs');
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
const stamp = (file, directory = false) => Object.fromEntries((directory
  ? ['dev', 'ino', 'uid', 'gid', 'mode'] : ['dev', 'ino', 'uid', 'gid', 'mode', 'nlink', 'size', 'mtimeNs', 'ctimeNs'])
  .map(key => [key, String(fs.lstatSync(file, { bigint: true })[key])]));
function retainedLayout(source, libMode = 0o775, cwdMode = 0o775) {
  fs.cpSync(source, legacy, { recursive: true });
  fs.chmodSync(control, 0o700); fs.chmodSync(legacy, libMode); fs.chmodSync(path.join(legacy, 'cwd'), cwdMode);
}
function sameLegacy(before, names) { for (const name of names) assert.equal(fs.readFileSync(path.join(legacy, name), 'utf8'), before[name]); }
function check(name, fn) { reset(); fn(); checks.push(name); console.log('✓ ' + name); }
try {
  check('reporting checkout keeps retained entry permissions under both runner masks', () => {
    for (const mask of [0o077, 0o022]) {
      const dir = path.join(root, 'reporting-' + mask.toString(8));
      const previous = process.umask(mask);
      let lib;
      try { lib = stagePublicationCheckout(dir); } finally { process.umask(previous); }
      assert.throws(() => stagePublicationCheckout(dir), { code: 'EEXIST' });
      for (const name of ['hook-failure-log/runtime.cjs', 'codex-hooks/codex-hook-adapter.mjs']) {
        const source = path.join(repo, 'lib', name), copy = path.join(lib, name);
        assert.equal(fs.statSync(copy).mode, fs.statSync(source).mode);
        assert.deepEqual(fs.readFileSync(copy), fs.readFileSync(source));
      }
    }
  });
  check('complete generation, all assets, fixed selectors and truthful no-op provenance', () => {
    const source = fixture(), empty = path.join(source.lib, 'empty-asset');
    fs.mkdirSync(empty);
    fs.chmodSync(empty, 0o750); // A private runner's umask can strip the requested group bits.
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
  check('full retained graph publishes four selectors and preserves unrelated legacy identities and modes', () => {
    const pkg = path.join(root, 'full-retained'), lib = path.join(pkg, 'lib');
    fs.cpSync(path.join(repo, 'lib'), lib, { recursive: true });
    write(path.join(pkg, 'package.json'), JSON.stringify({ name: '@sparkleideas/ruflo-source-patch', version: '2.0.0', type: 'module' }));
    retainedLayout(oldLib);
    for (const name of native.STABLE_ENTRYPOINTS) {
      const selector = path.join(legacy, name);
      assert.equal(fs.realpathSync(selector), selector);
      fs.chmodSync(selector, 0o644);
    }
    fs.chmodSync(path.join(legacy, 'codex-hooks/codex-hook-adapter.mjs'), 0o664);
    const historical = ['dual/codex-skills', ...['ruflo-memory-search', 'ruflo-memory-store', 'ruflo-swarm-init', 'search-ruvnet']
      .map(name => 'dual/codex-skills/' + name)];
    for (const name of historical) {
      const dir = path.join(legacy, name);
      fs.mkdirSync(dir, { recursive: true });
      assert.equal(fs.realpathSync(dir), dir);
      fs.chmodSync(dir, 0o775);
    }
    const directories = [control, legacy, path.join(legacy, 'cwd'), ...historical.map(n => path.join(legacy, n))];
    const before = directories.map(d => stamp(d, true));
    const files = fs.readdirSync(legacy, { recursive: true, withFileTypes: true }).filter(d => d.isFile())
      .map(d => path.join(d.parentPath, d.name)).filter(f => !native.STABLE_ENTRYPOINTS.includes(path.relative(legacy, f)));
    const retained = files.map(file => ({ file, identity: stamp(file), sha256: createHash('sha256').update(fs.readFileSync(file)).digest('hex') }));
    syncLibFrom(lib); const published = publishedLibRoot(); assert.notEqual(published, legacy);
    const codexSupport = [
      'ruflo-edit-consumer/index.mjs',
      'ruflo-edit-consumer/check.mjs',
      'ruflo-lesson-delivery/delivery.mjs',
      'ruflo-lesson-delivery/registration.mjs',
      'ruflo-project-guidance/bound-route.mjs',
    ];
    for (const name of codexSupport) {
      assert.equal(fs.readFileSync(path.join(published, name), 'utf8'),
        fs.readFileSync(path.join(lib, name), 'utf8'));
    }
    const supportFile = path.join(lib, codexSupport[0]);
    const supportBytes = fs.readFileSync(supportFile);
    fs.appendFileSync(supportFile, '\n');
    assert.ok(stableLibDrift().includes(codexSupport[0]));
    fs.writeFileSync(supportFile, supportBytes);
    assert.deepEqual(directories.map(d => stamp(d, true)), before);
    for (const row of retained) {
      if (upgrade && row.file === path.join(legacy, preload)) {
        assert.deepEqual(fs.readFileSync(row.file), currentBody);
        assert.equal(stamp(row.file).mode, row.identity.mode);
        continue;
      }
      assert.deepEqual(stamp(row.file), row.identity);
      assert.equal(createHash('sha256').update(fs.readFileSync(row.file)).digest('hex'), row.sha256);
    }
    for (const name of native.STABLE_ENTRYPOINTS) {
      assert.ok(fs.readFileSync(path.join(legacy, name), 'utf8').includes(published));
      assert.equal(fs.statSync(path.join(legacy, name)).mode & 0o777, 0o644);
    }
    assert.equal(readManifest().phase, 'complete'); assert.deepEqual(stableLibDrift(), []);
    assert.equal(syncLibFrom(lib), 0); assert.deepEqual(pruneStaleModules(), []);
    assert.ok(!fs.existsSync(state.PATCH_MUTATION_LOCK_PATH));
  });
  check('compatibility qualifies every fixed-chain component, including0775 lib above strict0755 cwd', () => {
    for (const [libMode, cwdMode] of [[0o775, 0o755], [0o755, 0o775], [0o775, 0o775]]) {
      reset(); const source = fixture('chain-' + libMode + '-' + cwdMode); retainedLayout(source.lib, libMode, cwdMode);
      const before = [control, legacy, path.join(legacy, 'cwd')].map(d => stamp(d, true));
      syncLibFrom(source.lib); assert.equal(readManifest().phase, 'complete');
      assert.deepEqual([control, legacy, path.join(legacy, 'cwd')].map(d => stamp(d, true)), before);
    }
    reset(); const source = fixture('strict-chain'); retainedLayout(source.lib, 0o755, 0o755); fs.chmodSync(control, 0o755);
    syncLibFrom(source.lib); assert.equal(readManifest().phase, 'complete', 'genuinely strict ordinary behavior remains supported');
  });
  check('unprotected chain, unsupported group/world modes and aliases refuse before generation or provenance writes', () => {
    for (const [label, rootMode, libMode, cwdMode] of [
      ['lib-above-strict-cwd', 0o755, 0o775, 0o755], ['readable-root', 0o750, 0o755, 0o775],
      ['group-root', 0o770, 0o775, 0o775], ['world-lib', 0o700, 0o777, 0o755],
      ['world-cwd', 0o700, 0o755, 0o777], ['other-group-mode', 0o700, 0o775, 0o770],
    ]) {
      reset(); const source = fixture('bad-chain-' + label); retainedLayout(source.lib, libMode, cwdMode); fs.chmodSync(control, rootMode);
      const selector = path.join(legacy, 'cwd/session-start.mjs'), before = stamp(selector);
      assert.throws(() => syncLibFrom(source.lib), /unsafe directory|private 0700|unsafe selector parent chain/);
      assert.deepEqual(stamp(selector), before); assert.ok(!fs.existsSync(path.join(control, 'generations')));
      assert.ok(!fs.existsSync(manifest)); assert.ok(!fs.existsSync(state.PATCH_MUTATION_LOCK_PATH));
    }
    for (const name of ['lib', 'cwd']) {
      reset(); const source = fixture('alias-chain-' + name); retainedLayout(source.lib);
      const original = name === 'lib' ? legacy : path.join(legacy, 'cwd'), moved = path.join(root, 'alias-moved-chain-' + name);
      fs.renameSync(original, moved); fs.symlinkSync(moved, original);
      assert.throws(() => syncLibFrom(source.lib), /unsafe directory/);
      assert.ok(!fs.existsSync(path.join(control, 'generations'))); assert.ok(!fs.existsSync(manifest));
      assert.ok(!fs.existsSync(state.PATCH_MUTATION_LOCK_PATH));
    }
  });
  check('injected foreign owner/group metadata and writable selector hardlinks retain strict refusals', () => {
    for (const field of ['uid', 'gid']) {
      reset(); const source = fixture('foreign-' + field); retainedLayout(source.lib);
      const cwd = path.join(legacy, 'cwd'), lstat = fs.lstatSync; let observations = 0;
      // Exact metadata injection, not an OS chown or proof with a second account.
      fs.lstatSync = (file, ...args) => {
        const st = lstat(file, ...args); if (file !== cwd) return st;
        observations++; return Object.assign(Object.create(Object.getPrototypeOf(st)), st,
          { [field]: st[field] + (typeof st[field] === 'bigint' ? 1n : 1) });
      };
      try { assert.throws(() => syncLibFrom(source.lib), /unsafe directory|unsafe selector parent chain/); }
      finally { fs.lstatSync = lstat; }
      assert.ok(observations); assert.ok(!fs.existsSync(path.join(control, 'generations')));
      assert.ok(!fs.existsSync(manifest)); assert.ok(!fs.existsSync(state.PATCH_MUTATION_LOCK_PATH));
    }
    for (const kind of ['mode', 'hardlink']) {
      reset(); const source = fixture('selector-' + kind); retainedLayout(source.lib);
      const file = path.join(legacy, 'cwd/session-start.mjs');
      if (kind === 'mode') fs.chmodSync(file, 0o664); else fs.linkSync(file, path.join(root, 'selector-hardlink-alias'));
      const before = stamp(file); assert.throws(() => syncLibFrom(source.lib), /unsafe file/);
      assert.deepEqual(stamp(file), before); assert.ok(!fs.existsSync(path.join(control, 'generations')));
      assert.ok(!fs.existsSync(manifest)); assert.ok(!fs.existsSync(state.PATCH_MUTATION_LOCK_PATH));
    }
  });
  check('interphase root/parent replacement or mode drift cannot publish prepared provenance or selectors', () => {
    for (const kind of ['control', 'lib', 'cwd', 'mode']) {
      reset(); const source = fixture('interphase-' + kind); retainedLayout(source.lib);
      const mkdtemp = fs.mkdtempSync; let injected = false;
      const before = native.STABLE_ENTRYPOINTS.map(n => fs.readFileSync(path.join(legacy, n), 'utf8'));
      fs.mkdtempSync = (prefix, ...args) => {
        if (!injected && String(prefix).startsWith(path.join(control, 'generations/.stage-'))) {
          injected = true;
          const victim = kind === 'control' ? control : kind === 'lib' ? legacy : path.join(legacy, 'cwd');
          if (kind === 'mode') fs.chmodSync(victim, 0o755);
          else {
            const moved = path.join(root, 'interphase-old-' + kind); fs.renameSync(victim, moved);
            const oldLock = path.join(moved, path.basename(state.PATCH_MUTATION_LOCK_PATH));
            fs.cpSync(moved, victim, { recursive: true, filter: file => kind !== 'control' || file !== oldLock });
            // Move only this fixture's actual native claim back to its declared
            // path; native release remains responsible for settling it.
            if (kind === 'control') fs.renameSync(oldLock, state.PATCH_MUTATION_LOCK_PATH);
          }
        }
        return mkdtemp(prefix, ...args);
      };
      try { assert.throws(() => syncLibFrom(source.lib), /selector parent changed/); }
      finally { fs.mkdtempSync = mkdtemp; }
      assert.ok(injected); assert.ok(!fs.existsSync(manifest));
      assert.deepEqual(native.STABLE_ENTRYPOINTS.map(n => fs.readFileSync(path.join(legacy, n), 'utf8')), before);
      assert.ok(!fs.existsSync(state.PATCH_MUTATION_LOCK_PATH));
      // The injected change occurs after initial qualification. A complete
      // staged generation may remain; this is not a zero-effects assertion.
      assert.ok(fs.readdirSync(path.join(control, 'generations')).some(n => /^[a-f0-9]{64}$/.test(n)));
    }
  });
  check('the first admitted selector identity and bytes survive staging without rebaselining', () => {
    for (const kind of ['same-bytes-replacement', 'body-change']) {
      reset(); const source = fixture('selector-preimage-' + kind); retainedLayout(source.lib);
      const file = path.join(legacy, 'cwd/session-start.mjs'), bytes = fs.readFileSync(file), mkdtemp = fs.mkdtempSync;
      let injected = false, afterInjection;
      fs.mkdtempSync = (prefix, ...args) => {
        if (!injected && String(prefix).startsWith(path.join(control, 'generations/.stage-'))) {
          injected = true;
          if (kind === 'same-bytes-replacement') { const replacement = path.join(root, 'new-selector'); fs.writeFileSync(replacement, bytes); fs.renameSync(replacement, file); }
          else fs.appendFileSync(file, '\n// injected writer');
          afterInjection = stamp(file);
        }
        return mkdtemp(prefix, ...args);
      };
      try { assert.throws(() => syncLibFrom(source.lib), /selector preimage changed before publication/); }
      finally { fs.mkdtempSync = mkdtemp; }
      assert.ok(injected); assert.deepEqual(stamp(file), afterInjection);
      assert.ok(!fs.existsSync(manifest)); assert.ok(!fs.existsSync(state.PATCH_MUTATION_LOCK_PATH));
    }
  });
  check('private ancestor is rechecked at every selector write; later loss remains honestly prepared', () => {
    const source = fixture('atomic-parent'); retainedLayout(source.lib);
    const rename = fs.renameSync; let selected = 0;
    fs.renameSync = (from, to) => {
      const value = rename(from, to);
      if (native.STABLE_ENTRYPOINTS.some(n => to === path.join(legacy, n))) {
        selected++; if (selected === 1) fs.chmodSync(control, 0o755);
      }
      return value;
    };
    try { assert.throws(() => syncLibFrom(source.lib), /private 0700|selector parent changed/); }
    finally { fs.renameSync = rename; }
    assert.equal(selected, 1); assert.equal(readManifest().phase, 'prepared');
    assert.throws(publishedLibRoot, /incomplete/); assert.throws(healStableLib, /explicit exact-source reconciliation/);
    assert.ok(!fs.existsSync(state.PATCH_MUTATION_LOCK_PATH));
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
  check('foreign preload and internal dependencies refuse without replacing an external hook', () => {
    const source = fixture('foreign-preload'), file = path.join(legacy, preload);
    write(path.join(source.lib, preload), currentBody);
    retainedLayout(source.lib); fs.appendFileSync(file, '\n// unknown');
    const before = stamp(file);
    assert.throws(() => syncLibFrom(source.lib), /external entry requires qualification/);
    assert.deepEqual(stamp(file), before); assert.ok(!fs.existsSync(manifest));
    fs.writeFileSync(file, currentBody);
    fs.appendFileSync(path.join(source.lib, 'cwd/dependency.mjs'), "import '../hook-failure-log/runtime.cjs';\n");
    assert.throws(() => syncLibFrom(source.lib), /internal selector dependency/);
    assert.ok(!fs.existsSync(manifest));
  });
  checkPublicationExit({check, fixture, retainedLayout, legacy, repo, stamp, readManifest,
    write, preload, oldBody, currentBody, upgrade, native});
  if (upgrade) check('reviewed preload migration reconciles interruptions on either side of the atomic rename', () => {
    for (const side of ['before', 'after']) {
      reset();
      const source = fixture('preload-' + side), file = path.join(legacy, preload);
      write(path.join(source.lib, preload), currentBody);
      retainedLayout(source.lib); fs.writeFileSync(file, oldBody); fs.chmodSync(file, 0o640);
      fs.chmodSync(path.dirname(file), 0o775);
      const original = fs.openSync(file, 'r'), rename = fs.renameSync;
      fs.renameSync = (from, to) => {
        if (to !== file) return rename(from, to);
        if (side === 'after') rename(from, to);
        throw Error('injected preload failure');
      };
      try { assert.throws(() => syncLibFrom(source.lib), /injected preload failure/); }
      finally { fs.renameSync = rename; }
      assert.deepEqual(fs.readFileSync(file), side === 'after' ? currentBody : oldBody);
      assert.equal(readManifest().phase, 'prepared'); assert.throws(publishedLibRoot, /incomplete/);
      assert.ok(syncLibFrom(source.lib) > 0); assert.equal(readManifest().phase, 'complete');
      assert.deepEqual(fs.readFileSync(original), oldBody); fs.closeSync(original);
      assert.deepEqual(fs.readFileSync(file), currentBody); assert.equal(fs.statSync(file).mode & 0o777, 0o640);
      const installed = stamp(file); assert.equal(syncLibFrom(source.lib), 0);
      assert.deepEqual(stamp(file), installed); assert.deepEqual(stableLibDrift(), []);
      assert.equal(readManifest().selectors.length, 4);
      assert.deepEqual(readManifest().legacy.find(row => row.name === preload).identity, installed);
      fs.writeFileSync(path.join(source.lib, preload), oldBody);
      assert.throws(() => syncLibFrom(source.lib), /external entry requires qualification/);
      assert.deepEqual(stamp(file), installed);
    }
  });
  if (upgrade) check('preload refuses unsafe modes and replacement even with the exact destination bytes', () => {
    const source = fixture('disputed-preload'), file = path.join(legacy, preload);
    write(path.join(source.lib, preload), currentBody);
    retainedLayout(source.lib); fs.writeFileSync(file, oldBody); fs.chmodSync(file, 0o664);
    assert.throws(() => syncLibFrom(source.lib), /unsafe file/);
    assert.deepEqual(fs.readFileSync(file), oldBody); assert.ok(!fs.existsSync(manifest));
    fs.chmodSync(file, 0o644);
    const rename = fs.renameSync;
    let replacement;
    fs.renameSync = (from, to) => {
      const result = rename(from, to);
      if (to === path.join(legacy, 'cwd/monitor-run.mjs')) {
        const incoming = path.join(root, 'unsolicited');
        fs.writeFileSync(incoming, currentBody); fs.chmodSync(incoming, 0o644);
        rename(incoming, file); replacement = stamp(file);
      }
      return result;
    };
    try { assert.throws(() => syncLibFrom(source.lib), /preload preimage changed|retained legacy graph changed/); }
    finally { fs.renameSync = rename; }
    assert.deepEqual(stamp(file), replacement); assert.equal(readManifest().phase, 'prepared');
    assert.throws(publishedLibRoot, /incomplete/);
    const pending = stamp(manifest);
    assert.throws(() => syncLibFrom(source.lib), /selector changed|preload custody/);
    assert.deepEqual(stamp(manifest), pending); assert.deepEqual(stamp(file), replacement);
  });
  if (upgrade) check('recovery requires the exact staged preload even after every selector landed', () => {
    const source = fixture('replaced-after-rename'), file = path.join(legacy, preload);
    write(path.join(source.lib, preload), currentBody);
    retainedLayout(source.lib); fs.writeFileSync(file, oldBody); fs.chmodSync(file, 0o640);
    const rename = fs.renameSync;
    fs.renameSync = (from, to) => {
      rename(from, to);
      if (to === file) throw Error('interrupted after preload rename');
    };
    try { assert.throws(() => syncLibFrom(source.lib), /interrupted after preload rename/); }
    finally { fs.renameSync = rename; }
    const pending = stamp(manifest), incoming = path.join(root, 'substitute');
    fs.writeFileSync(incoming, currentBody); fs.chmodSync(incoming, 0o640); rename(incoming, file);
    const disputed = stamp(file);
    assert.throws(() => syncLibFrom(source.lib), /preload custody/);
    assert.deepEqual(stamp(manifest), pending); assert.deepEqual(stamp(file), disputed);
    assert.throws(publishedLibRoot, /incomplete/);
  });
  check('unqualified external changes or missing members refuse before selectors', () => {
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
  check('only a uniform Darwin device renumbering of a complete retained graph is admissible', () => {
    const source = fixture('remount');
    retainedLayout(source.lib); syncLibFrom(source.lib);
    const original = readManifest(), before = publishedLibRoot();
    const oldDev = String(BigInt(original.legacy[0].identity.dev) + 1n);
    const old = structuredClone(original);
    for (const row of [...old.legacy, ...old.legacyDirectories]) row.identity.dev = oldDev;
    write(manifest, JSON.stringify(old));
    if (process.platform === 'darwin') assert.equal(publishedLibRoot(), before);
    else assert.throws(publishedLibRoot, /retained legacy graph changed/);
    for (const mutate of [r => r.legacy[0].identity.dev = original.legacy[0].identity.dev,
      r => r.legacy[0].identity.ino = '0', r => r.legacy[0].sha256 = '0'.repeat(64),
      r => r.legacyDirectories[0].identity.mode = '0', r => r.phase = 'prepared']) {
      const bad = structuredClone(old); mutate(bad); write(manifest, JSON.stringify(bad));
      assert.throws(() => syncLibFrom(source.lib), /retained legacy graph changed/);
    }
  });
  check('first transition preserves exact retained 0664 legacy members while staging strict new source', () => {
    const source = fixture('retained-modes'), name = 'codex-hooks/codex-hook-adapter.mjs';
    write(path.join(source.lib, name), fs.readFileSync(path.join(repo, 'lib', name)));
    fs.chmodSync(path.join(source.lib, name), 0o644);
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
