import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto, { createHash } from 'node:crypto';
import { isKnownComposition } from '../lib/composition-proof.mjs';

const root = fs.realpathSync(fs.mkdtempSync(path.join(process.argv[2] || os.tmpdir(), 'rsp-plugin-path-')));
const testHome = path.join(root, 'discovery-home');
process.env.RUFLO_SOURCE_PATCH_HOME = testHome;
process.env.RUFLO_NPX_ROOT = path.join(testHome, '.npm/_npx');
process.env.RUFLO_GLOBAL_ROOT = path.join(root, 'global');
process.env.RSP_RUVNET_BRAIN_HOME = path.join(testHome, '.cache/ruvnet-brain');
process.env.RSP_RUVNET_BRAIN_MARKETPLACE = path.join(testHome, '.claude/plugins/marketplaces/ruvnet-brain');
const patcher = await import('../lib/brain-plugin-path/patcher.mjs');
const statusSource = fs.readFileSync(new URL('./fixtures/brain-plugin-path/native-status.mjs', import.meta.url), 'utf8');
// Reuse the already-reviewed public ownership/history fixture; no second byte authority.
const ownershipSource = fs.readFileSync(new URL('./fixtures/brain-wrapper-ownership/native-4.7.14.mjs', import.meta.url), 'utf8');
const wrapperStart = 'function legacyBrainWrapperOwnership(', wrapperEnd = "\n// The bridge's previous bytes";
const source = statusSource + '\n' + ownershipSource + wrapperEnd + '\n';
const write = (file, body) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, body); };
const digest = value => createHash('sha256').update(value).digest('hex');
const start = 'export function claudePluginStatus(', end = '// #420 item 4:';
// Execute only the retained read-only function, never the installer's module or entrypoint.
const status = body => new Function('fs', 'os', 'path',
  body.slice(body.indexOf(start), body.indexOf(end)).replace(/^export /, '')
    + '\nreturn claudePluginStatus;')(fs, os, path);
const native = status(source);
let cases = 0;
try {
  const patched = patcher.patchSource(source);
  assert.deepEqual(patched.missing, []);
  assert.deepEqual(patched.applied, ['canonical-claude-cache-root', 'canonical-codex-namespace']);
  assert(patcher.isPatched(patched.next));
  assert.equal(patcher.reverseSource(patched.next), source);
  assert.equal(patcher.reverseSource(source), source);
  assert.deepEqual(patcher.patchSource(patched.next), { next: patched.next, applied: [], missing: [] });
  const fixed = status(patched.next);
  const legacyEnd = '// A plugin version can change without changing anything a running host freezes at boot. Compare';
  const legacy = source.replace(source.slice(source.indexOf(end), source.indexOf('\n', source.indexOf(end))), legacyEnd);
  assert.equal(digest(legacy.slice(legacy.indexOf(start), legacy.indexOf(legacyEnd))),
    '9ca814bd730fe376318ba681e51c7ac3ff159bdd04063b53e38d94c320592254');
  const legacyPatched = patcher.patchSource(legacy);
  assert.deepEqual(legacyPatched.missing, []);
  assert(patcher.isPatched(legacyPatched.next));
  assert.equal(patcher.reverseSource(legacyPatched.next), legacy);
  assert.deepEqual(patcher.patchSource(legacyPatched.next), { next: legacyPatched.next, applied: [], missing: [] });
  const legacyDrift = legacyPatched.next.replace('fs.lstatSync(manifestPath).isSymbolicLink()', 'false');
  assert.equal(patcher.isPatched(legacyDrift), false);
  assert.equal(patcher.reverseSource(legacyDrift), legacyDrift);
  assert.equal(patcher.patchSource(legacyDrift).missing.length, 1);
  const priorRevision = source.replace(patcher.ANCHOR, patcher.REPLACEMENT);
  assert.equal(patcher.isPatched(priorRevision), false, 'ff09188 is a verified predecessor, not the expanded target');
  assert.equal(patcher.verifiedPredecessor(priorRevision), source);
  assert.equal(patcher.patchSource(priorRevision).next, patched.next);
  assert.equal(patcher.reverseSource(priorRevision), source);
  assert.equal(patcher.historicalPatchSource(source, priorRevision).next, priorRevision);
  for (const current of [priorRevision, patched.next]) {
    const recovery = patcher.recover(current);
    assert.equal(recovery.candidate, source);
    assert.equal(recovery.verify(recovery.candidate), current);
    assert(isKnownComposition(source, current, [patcher.descriptor], 'bin/install.mjs'));
  }

  const payload = dir => {
    write(path.join(dir, '.claude-plugin/plugin.json'), '{"name":"ruvnet-brain","version":"5.0.0"}');
    write(path.join(dir, 'commands/rvbc.md'), '# Native command fixture\n');
  };
  const register = (layout, installPath = layout.installPath) => write(layout.registry,
    JSON.stringify({ plugins: { 'ruvnet-brain@ruvnet-brain': [{ scope: 'user', installPath, version: '5.0.0' }] } }));
  function layout({ homeLink = false, configLink = false } = {}) {
    const dir = path.join(root, 'case-' + cases++);
    const actualHome = path.join(dir, 'real-home');
    const home = homeLink ? path.join(dir, 'home-link') : actualHome;
    fs.mkdirSync(actualHome, { recursive: true });
    if (homeLink) fs.symlinkSync(actualHome, home, 'dir');
    const config = configLink ? path.join(dir, 'native-config') : path.join(actualHome, '.claude');
    fs.mkdirSync(config, { recursive: true });
    if (configLink) fs.symlinkSync(config, path.join(actualHome, '.claude'), 'dir');
    const cache = path.join(config, 'plugins/cache/ruvnet-brain/ruvnet-brain');
    const installPath = path.join(home, '.claude/plugins/cache/ruvnet-brain/ruvnet-brain/5.0.0');
    payload(installPath);
    const value = { dir, actualHome, home, config, cache, installPath,
      registry: path.join(home, '.claude/plugins/installed_plugins.json') };
    register(value);
    return value;
  }
  function snapshot(dir) {
    const rows = [];
    const walk = current => {
      for (const name of fs.readdirSync(current).sort()) {
        const file = path.join(current, name), stat = fs.lstatSync(file);
        const relative = path.relative(dir, file);
        if (stat.isSymbolicLink()) rows.push([relative, 'link', fs.readlinkSync(file)]);
        else if (stat.isDirectory()) { rows.push([relative, 'directory', stat.mode]); walk(file); }
        else rows.push([relative, 'file', stat.mode, digest(fs.readFileSync(file))]);
      }
    };
    walk(dir); return rows;
  }
  function inspect(fn, value) {
    const before = snapshot(value.dir);
    const result = fn({ home: value.home });
    assert.deepEqual(snapshot(value.dir), before, 'native status must leave fixture files and links unchanged');
    return result;
  }
  for (const homeLink of [false, true]) for (const configLink of [false, true]) {
    const value = layout({ homeLink, configLink });
    const prior = inspect(native, value), current = inspect(fixed, value);
    assert.equal(prior.installed, !configLink, 'native reproduces the symlinked config false negative');
    if (configLink) assert.equal(prior.error, 'user plugin installPath escapes the managed cache');
    assert.equal(current.managed, true);
    assert.equal(current.installed, true);
    assert.equal(current.version, '5.0.0');
    assert.equal(current.installPath, fs.realpathSync(value.installPath));
  }
  {
    const value = layout(), actualCache = path.join(value.dir, 'native-cache');
    fs.renameSync(value.cache, actualCache);
    fs.symlinkSync(actualCache, value.cache, 'dir');
    assert.equal(inspect(native, value).installed, false);
    assert.equal(inspect(fixed, value).installed, true, 'canonical cache root may itself be an alias');
  }
  for (const configLink of [false, true]) for (const kind of ['sibling-prefix', 'outside', 'version-symlink']) {
    const value = layout({ configLink });
    const outside = kind === 'sibling-prefix' ? value.cache + '-other/5.0.0' : path.join(value.dir, 'outside/5.0.0');
    payload(outside);
    if (kind === 'version-symlink') {
      const link = path.join(value.cache, 'escaping-version');
      fs.symlinkSync(outside, link, 'dir'); register(value, link);
    } else register(value, outside);
    for (const fn of [native, fixed]) {
      const result = inspect(fn, value);
      assert.equal(result.installed, false, kind);
      assert.equal(result.error, 'user plugin installPath escapes the managed cache', kind);
    }
  }
  const refused = {
    'missing registry': value => fs.unlinkSync(value.registry),
    'malformed registry': value => write(value.registry, '{'),
    'no user row': value => write(value.registry, JSON.stringify({ plugins: {
      'ruvnet-brain@ruvnet-brain': [{ scope: 'project', installPath: value.installPath }] } })),
    'missing manifest': value => fs.unlinkSync(path.join(value.installPath, '.claude-plugin/plugin.json')),
    'malformed manifest': value => write(path.join(value.installPath, '.claude-plugin/plugin.json'), '{'),
    'missing command': value => fs.unlinkSync(path.join(value.installPath, 'commands/rvbc.md')),
    'manifest symlink': value => {
      const file = path.join(value.installPath, '.claude-plugin/plugin.json'), target = path.join(value.dir, 'manifest.json');
      fs.renameSync(file, target); fs.symlinkSync(target, file);
    },
    'command symlink': value => {
      const file = path.join(value.installPath, 'commands/rvbc.md'), target = path.join(value.dir, 'command.md');
      fs.renameSync(file, target); fs.symlinkSync(target, file);
    },
    'manifest directory': value => {
      const file = path.join(value.installPath, '.claude-plugin/plugin.json'); fs.unlinkSync(file); fs.mkdirSync(file);
    },
    'dangling home': value => {
      const alias = path.join(value.dir, 'missing-home'); fs.symlinkSync(path.join(value.dir, 'absent'), alias, 'dir');
      value.home = alias;
    },
    'dangling config root': value => {
      fs.rmSync(value.config, { recursive: true }); fs.symlinkSync(path.join(value.dir, 'absent'), value.config, 'dir');
    },
    'dangling cache root': value => {
      fs.rmSync(value.cache, { recursive: true }); fs.symlinkSync(path.join(value.dir, 'absent'), value.cache, 'dir');
    },
  };
  for (const [name, alter] of Object.entries(refused)) {
    const value = layout(); alter(value);
    const before = inspect(native, value), after = inspect(fixed, value);
    assert.equal(after.installed, false, name);
    assert.deepEqual(after, before, name + ': preserve native failure classification');
  }

  // Only the extracted read-only ownership function and native provenance helpers execute.
  const ownership = (text, value, adapter = fs, proc = process) => new Function('fs', 'path', 'crypto', 'process', 'REPO_ROOT',
    text.slice(text.indexOf(wrapperStart), text.indexOf(wrapperEnd)) + '\nreturn legacyBrainWrapperOwnership;')(
    adapter, path, crypto, proc, value.repo)(value.wrapper, value.home);
  let wrapperCases = 0;
  function wrapperLayout({ cacheLink = false, brainLink = false, relative = false, homeLink = false } = {}) {
    const dir = path.join(root, 'wrapper-' + wrapperCases++), actualHome = path.join(dir, 'home');
    fs.mkdirSync(actualHome, { recursive: true });
    const home = homeLink ? path.join(dir, 'home-alias') : actualHome;
    if (homeLink) fs.symlinkSync(actualHome, home, 'dir');
    const cache = path.join(home, '.cache'), physicalCache = cacheLink ? path.join(dir, 'persistent-cache') : cache;
    fs.mkdirSync(physicalCache);
    if (cacheLink) fs.symlinkSync(relative ? path.relative(actualHome, physicalCache) : physicalCache, cache, 'dir');
    const brain = path.join(cache, 'ruvnet-brain'), physicalBrain = brainLink ? path.join(dir, 'persistent-brain') : brain;
    fs.mkdirSync(physicalBrain);
    if (brainLink) fs.symlinkSync(relative ? path.relative(fs.realpathSync(cache), physicalBrain) : physicalBrain, brain, 'dir');
    const repo = path.join(dir, 'package'), wrapper = path.join(brain, 'codex-hook.mjs');
    write(path.join(repo, 'plugin/scripts/codex-hook-wrapper.mjs'), 'current native wrapper fixture');
    write(wrapper, 'current native wrapper fixture');
    return { dir, home, cache, brain, physicalCache: fs.realpathSync(cache), physicalBrain: fs.realpathSync(brain), repo, wrapper };
  }
  function inspectWrapper(text, value, adapter, proc) {
    const before = snapshot(value.dir), result = ownership(text, value, adapter, proc);
    assert.deepEqual(snapshot(value.dir), before, 'ownership proof must not alter files or links');
    return result;
  }
  for (const cacheLink of [false, true]) for (const brainLink of [false, true]) for (const relative of [false, true]) {
    const value = wrapperLayout({ cacheLink, brainLink, relative, homeLink: relative });
    assert.equal(inspectWrapper(source, value).state, cacheLink || brainLink ? 'conflict' : 'verified');
    assert.equal(inspectWrapper(patched.next, value).state, 'verified', 'same-owner direct/absolute/relative namespace');
    fs.unlinkSync(value.wrapper);
    assert.equal(inspectWrapper(patched.next, value).state, 'absent', 'missing wrapper inside verified namespace');
    write(value.wrapper, 'native retained wrapper');
    const retained = path.join(value.brain, 'versions/5.0.0/scripts/codex-hook-wrapper.mjs');
    write(retained, 'native retained wrapper');
    assert.equal(inspectWrapper(patched.next, value).state, 'prior-generation');
    fs.unlinkSync(retained);
    const history = { schemaVersion: 1, kind: 'ruvnet-brain-codex-hook-wrapper-history', wrappers: [{
      sha256: digest('native retained wrapper'), bytes: Buffer.byteLength('native retained wrapper'), tags: ['v5.0.0'],
    }] };
    write(path.join(value.repo, 'data/codex-hook-wrapper-history.json'), JSON.stringify(history));
    assert.equal(inspectWrapper(patched.next, value).state, 'prior-release');
    history.wrappers[0].bytes++;
    write(path.join(value.repo, 'data/codex-hook-wrapper-history.json'), JSON.stringify(history));
    assert.equal(inspectWrapper(patched.next, value).state, 'conflict', 'native history proof is unchanged');
  }
  for (const [name, alter] of Object.entries({
    'outside lexical namespace': value => { value.wrapper = path.join(value.dir, 'outside.mjs'); write(value.wrapper, 'current native wrapper fixture'); },
    'sibling-prefix namespace': value => { value.wrapper = value.brain + '-other/codex-hook.mjs'; write(value.wrapper, 'current native wrapper fixture'); },
    'edited wrapper': value => fs.appendFileSync(value.wrapper, ' changed'),
    'wrapper hard link': value => fs.linkSync(value.wrapper, path.join(value.dir, 'second-link')),
    'wrapper symlink': value => { fs.unlinkSync(value.wrapper); fs.symlinkSync(path.join(value.repo, 'plugin/scripts/codex-hook-wrapper.mjs'), value.wrapper); },
    'wrapper directory': value => { fs.unlinkSync(value.wrapper); fs.mkdirSync(value.wrapper); },
    'dangling cache': value => { fs.unlinkSync(value.cache); fs.symlinkSync(path.join(value.dir, 'absent'), value.cache); },
    'dangling Brain root': value => { fs.unlinkSync(value.brain); fs.symlinkSync(path.join(value.dir, 'absent'), value.brain); },
    'unproved alias chain': value => { const link = path.join(value.dir, 'indirect'); fs.symlinkSync(value.physicalCache, link); fs.unlinkSync(value.cache); fs.symlinkSync(link, value.cache); },
    'linked retained version': value => {
      write(value.wrapper, 'retained'); const target = path.join(value.dir, 'retained-generation');
      write(path.join(target, 'scripts/codex-hook-wrapper.mjs'), 'retained');
      fs.mkdirSync(path.join(value.brain, 'versions')); fs.symlinkSync(target, path.join(value.brain, 'versions/5.0.0'));
    },
  })) {
    const value = wrapperLayout({ cacheLink: true, brainLink: true }); alter(value);
    assert.equal(inspectWrapper(patched.next, value).state, 'conflict', name);
  }
  const uid = process.geteuid?.() ?? process.getuid?.();
  for (const member of ['cache', 'brain', 'physicalCache', 'physicalBrain', 'wrapper']) {
    const value = wrapperLayout({ cacheLink: true, brainLink: true });
    const adapter = Object.assign(Object.create(fs), { lstatSync(file, ...args) {
      const stat = fs.lstatSync(file, ...args);
      return file === value[member] ? Object.assign(Object.create(Object.getPrototypeOf(stat)), stat, { uid: uid + 1 }) : stat;
    } });
    assert.equal(inspectWrapper(patched.next, value, adapter).state, 'conflict', 'foreign ' + member);
  }
  for (const method of ['lstatSync', 'realpathSync', 'readlinkSync', 'readFileSync']) {
    const value = wrapperLayout({ cacheLink: true, brainLink: true });
    const adapter = Object.assign(Object.create(fs), { [method]() { throw Object.assign(Error('fixture unreadable'), { code: 'EACCES' }); } });
    assert.equal(inspectWrapper(patched.next, value, adapter).state, 'conflict', 'unreadable ' + method);
  }
  {
    const value = wrapperLayout({ cacheLink: true });
    assert.equal(inspectWrapper(patched.next, value, fs, { env: {} }).state, 'conflict', 'alias owner cannot be proved without an effective UID');
    assert.equal(inspectWrapper(patched.next, value, fs, { env: {}, getuid: () => uid + 1, geteuid: () => uid }).state,
      'conflict', 'never substitute host/real UID for different effective authority');
    const adapter = Object.assign(Object.create(fs), { realpathSync(file, ...args) {
      return file === value.wrapper ? path.join(value.dir, 'outside.mjs') : fs.realpathSync(file, ...args);
    } });
    assert.equal(inspectWrapper(patched.next, value, adapter).state, 'conflict', 'changed canonical wrapper containment');
  }

  for (const bad of [source + source, source.replace(end, '// changed boundary'),
    source.replace('!realInstall.startsWith', 'realInstall.startsWith'),
    source.replace('fs.lstatSync(manifestPath).isSymbolicLink()', 'false'),
    source.replace("import fs from 'node:fs';", ''),
    patched.next.replace('fs.realpathSync(path.join(realHome', 'path.resolve(path.join(realHome'),
    patched.next.replace('canonical !== expected', 'false'),
    patched.next.replace('stat.nlink !== 1', 'false'),
    patched.next.replace('row.bytes === bytes.length', 'true'),
    patched.next.replace('    if (!canonicalWrapper || fs.realpathSync(wrapperPath) !== canonicalWrapper) {', '    if (false) {'),
    patched.next.replace(patcher.REPLACEMENT, patcher.ANCHOR),
    priorRevision.replace('stat.nlink !== 1', 'false'),
    patched.next + '\n// ' + patcher.PATCH_MARKER]) {
    const result = patcher.patchSource(bad);
    assert.equal(result.next, bad); assert.equal(result.missing.length, 1);
    assert.equal(patcher.isPatched(bad), false);
    assert.equal(patcher.reverseSource(bad), bad, 'unproven source must not be reversed');
    assert.equal(patcher.verifiedPredecessor(bad), null);
    assert.equal(patcher.recover(bad), null);
  }
  const neighboringOwner = '\n// independent installed owner: preserve these bytes\n'
    + '// #420 item 4: another upstream section uses the same issue prefix\n';
  const combined = source + neighboringOwner;
  assert.equal(patcher.reverseSource(patcher.patchSource(combined).next), combined);

  const owners = [
    path.join(process.env.RUFLO_NPX_ROOT, 'current/node_modules/ruvnet-brain'),
    process.env.RSP_RUVNET_BRAIN_MARKETPLACE,
    path.join(process.env.RSP_RUVNET_BRAIN_HOME, 'kb/.console-runtime'),
  ];
  const installers = owners.map((owner, index) => {
    write(path.join(owner, 'package.json'), JSON.stringify({ name: 'ruvnet-brain', version: index === 1 ? '5.5.2' : '5.0.0' }));
    const file = path.join(owner, 'bin/install.mjs'); write(file, source); return file;
  });
  assert.deepEqual(new Set(patcher.discover()), new Set(installers), 'reuse native installer discovery across current owners');
  assert.deepEqual(patcher.preflight(), { ok: true, errors: [] });
  write(installers[0], patched.next); assert(patcher.preflight().ok);
  write(installers[0], source.replace('sawUserRecord = true;', 'sawUserRecord = false;'));
  assert.equal(patcher.preflight().ok, false);
  const empty = path.join(root, 'empty.mjs'); write(empty, '');
  const link = path.join(root, 'installer-link.mjs'); fs.symlinkSync(installers[1], link);
  for (const file of [empty, link, path.join(root, 'absent.mjs')]) assert.equal(patcher.preflight([file]).ok, false);

  // Exact modern upstream Claude status remains byte-for-byte native; Codex retains its separate guard.
  const modernStatus = fs.readFileSync(new URL('./fixtures/brain-plugin-path/native-status-5.5.7.mjs', import.meta.url), 'utf8');
  const modernSource = modernStatus + '\n' + ownershipSource + wrapperEnd + '\n';
  const modern = patcher.patchSource(modernSource);
  assert.deepEqual(modern.missing, []);
  assert.deepEqual(modern.applied, ['canonical-codex-namespace']);
  assert.equal(modern.next.slice(modern.next.indexOf(start), modern.next.indexOf(end)),
    modernSource.slice(modernSource.indexOf(start), modernSource.indexOf(end)));
  assert(patcher.isPatched(modern.next));
  assert.equal(patcher.reverseSource(modern.next), modernSource);
  assert.deepEqual(patcher.patchSource(modern.next), { next: modern.next, applied: [], missing: [] });
  assert.equal(patcher.recover(modern.next).candidate, modernSource);
  assert.equal(patcher.recover(modern.next).verify(modernSource), modern.next);
  assert(isKnownComposition(modernSource, modern.next, [patcher.descriptor], 'bin/install.mjs'));
  for (const homeLink of [false, true]) for (const configLink of [false, true]) {
    const value = layout({ homeLink, configLink });
    assert.deepEqual(inspect(status(modernSource), value), inspect(status(modern.next), value));
    assert.equal(inspect(status(modern.next), value).installed, true);
  }
  for (const cacheLink of [false, true]) for (const brainLink of [false, true]) {
    const value = wrapperLayout({ cacheLink, brainLink });
    assert.equal(inspectWrapper(modernSource, value).state, cacheLink || brainLink ? 'conflict' : 'verified');
    assert.equal(inspectWrapper(modern.next, value).state, 'verified');
    fs.appendFileSync(value.wrapper, ' foreign edit');
    assert.equal(inspectWrapper(modern.next, value).state, 'conflict');
  }
  for (const bad of [modernSource + modernSource,
    modernSource.replace('fs.realpathSync(rawCacheRoot)', 'path.resolve(rawCacheRoot)'),
    modern.next.replace('canonical !== expected', 'false'),
    modern.next.replace('fs.lstatSync(manifestPath).isSymbolicLink()', 'false')]) {
    assert.equal(patcher.patchSource(bad).missing.length, 1);
    assert.equal(patcher.reverseSource(bad), bad);
    assert.equal(patcher.recover(bad), null);
  }
  write(installers[0], modernSource); write(installers[1], source);
  assert(patcher.preflight(installers).ok);
  console.log('brain-plugin-path: PASS (' + cases + ' Claude and ' + wrapperCases + ' Codex disposable layouts; alias/owner/provenance guards, historical inverse and discovery)');
} finally {
  fs.rmSync(root, { recursive: true, force: true });
}
