import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';

const root = fs.mkdtempSync(path.join(process.argv[2] || os.tmpdir(), 'rsp-plugin-path-'));
const testHome = path.join(root, 'discovery-home');
process.env.RUFLO_SOURCE_PATCH_HOME = testHome;
process.env.RUFLO_NPX_ROOT = path.join(testHome, '.npm/_npx');
process.env.RUFLO_GLOBAL_ROOT = path.join(root, 'global');
process.env.RSP_RUVNET_BRAIN_HOME = path.join(testHome, '.cache/ruvnet-brain');
process.env.RSP_RUVNET_BRAIN_MARKETPLACE = path.join(testHome, '.claude/plugins/marketplaces/ruvnet-brain');
const patcher = await import('../lib/brain-plugin-path/patcher.mjs');
const source = fs.readFileSync(new URL('./fixtures/brain-plugin-path/native-status.mjs', import.meta.url), 'utf8');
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
  assert.deepEqual(patched.applied, ['canonical-claude-cache-root']);
  assert(patcher.isPatched(patched.next));
  assert.equal(patcher.reverseSource(patched.next), source);
  assert.equal(patcher.reverseSource(source), source);
  assert.deepEqual(patcher.patchSource(patched.next), { next: patched.next, applied: [], missing: [] });
  const fixed = status(patched.next);
  const legacyEnd = '// A plugin version can change without changing anything a running host freezes at boot. Compare';
  const legacy = source.replace(source.slice(source.indexOf(end)).trimEnd(), legacyEnd);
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

  for (const bad of [source + source, source.replace(end, '// changed boundary'),
    source.replace('!realInstall.startsWith', 'realInstall.startsWith'),
    source.replace('fs.lstatSync(manifestPath).isSymbolicLink()', 'false'),
    source.replace("import fs from 'node:fs';", ''),
    patched.next.replace('fs.realpathSync(path.join(realHome', 'path.resolve(path.join(realHome'),
    patched.next + '\n// ' + patcher.PATCH_MARKER]) {
    const result = patcher.patchSource(bad);
    assert.equal(result.next, bad); assert.equal(result.missing.length, 1);
    assert.equal(patcher.isPatched(bad), false);
    assert.equal(patcher.reverseSource(bad), bad, 'unproven source must not be reversed');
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
  console.log('brain-plugin-path: PASS (' + cases + ' disposable layouts; native repro, containment, payload safety, reversal and discovery)');
} finally {
  fs.rmSync(root, { recursive: true, force: true });
}
