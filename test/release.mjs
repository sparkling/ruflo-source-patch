// Real Git/npm pack and native publication, confined to owned disposable files.
// npm installation and SSH are injected transport boundaries, never live actions.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { pack, install, deployRemote, verifyTree } from '../scripts/release.mjs';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'rsp-release-test-')));
const source = root + '/source', home = root + '/home', prefix = root + '/prefix';
const packageRoot = prefix + '/lib/node_modules/@sparkleideas/ruflo-source-patch';
const stableRoot = home + '/.ruflo-source-patch/lib';
const nativeRun = (cmd, args, options = {}) => execFileSync(cmd, args,
  { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024, ...options });
let packs = 0, installs = 0, first, second, failures = 0;
const checkedRun = (cmd, args, options) => {
  if (cmd === process.execPath && args.includes('pack')) packs++;
  assert.ok(!(cmd === process.execPath && args.includes('install')), 'No live npm install in fixture');
  assert.ok(!['ssh', 'scp'].includes(cmd), 'No live SSH in fixture');
  return nativeRun(cmd, args, options);
};
const test = async (name, fn) => { try { await fn(); console.log('PASS ' + name); }
  catch (error) { failures++; console.error('FAIL ' + name + '\n' + error.stack); } };
const put = (file, bytes) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, bytes); };
const git = args => nativeRun('git', ['-c', 'core.hooksPath=/dev/null', '-c', 'commit.gpgsign=false',
  '-c', 'user.name=Release fixture', '-c', 'user.email=fixture@example.invalid', ...args], { cwd: source });
const pkg = version => ({ name: '@sparkleideas/ruflo-source-patch', version, type: 'module',
  bin: { 'ruflo-source-patch': 'bin/cli.mjs' }, files: ['lib/', 'bin/', 'README.md', 'LICENSE'],
  scripts: { prepack: 'node -e "process.exit(99)"' } });
const npmFixture = (cmd, args, options) => {
  if (cmd === process.execPath && args.includes('install')) {
    installs++; const temporary = root + '/npm-' + installs; fs.mkdirSync(temporary);
    nativeRun('/usr/bin/tar', ['-xzf', args.at(-1), '-C', temporary]);
    fs.rmSync(packageRoot, { recursive: true, force: true });
    fs.mkdirSync(path.dirname(packageRoot), { recursive: true });
    fs.cpSync(temporary + '/package', packageRoot, { recursive: true });
    fs.mkdirSync(prefix + '/bin', { recursive: true }); fs.rmSync(prefix + '/bin/ruflo-source-patch', { force: true });
    fs.symlinkSync('../lib/node_modules/@sparkleideas/ruflo-source-patch/bin/cli.mjs', prefix + '/bin/ruflo-source-patch');
    return '';
  }
  return checkedRun(cmd, args, options);
};
const deploy = (built, run = npmFixture) => install({ ...built, prefix, run });
// Keep the fixture private. Match the mode contract of the remote receiver
// inside this process so archive readback also exercises 0644 and 0755.
assert.equal(fs.statSync(root).mode & 0o077, 0);
const callerMask = process.umask(0o022);
try {
  fs.mkdirSync(source); fs.mkdirSync(prefix); fs.mkdirSync(home);
  fs.cpSync(repo + '/lib', source + '/lib', { recursive: true });
  put(source + '/bin/cli.mjs', '#!/usr/bin/env node\n// inert fixture executable\n');
  fs.chmodSync(source + '/bin/cli.mjs', 0o755);
  put(source + '/README.md', 'committed fixture\n'); put(source + '/LICENSE', 'fixture\n');
  put(source + '/package.json', JSON.stringify(pkg('0.0.1')) + '\n');
  git(['init', '--initial-branch=main']); git(['add', '.']); git(['commit', '-m', 'fixture: first release']);
  Object.assign(process.env, { RUFLO_SOURCE_PATCH_HOME: home,
    RUFLO_GLOBAL_ROOT: root + '/empty-global', RUFLO_NPX_ROOT: root + '/empty-npx' });
  // The first retained run correctly refused npm's real default cache/logs.
  // Native configuration now confines these effects and config reads to fixtures.
  put(root + '/npm-user.conf', ''); put(root + '/npm-global.conf', '');
  for (const [name, value] of Object.entries({ cache: root + '/npm-cache', logs_dir: root + '/npm-logs',
    userconfig: root + '/npm-user.conf', globalconfig: root + '/npm-global.conf' })) {
    process.env['npm_config_' + name] = value; process.env['NPM_CONFIG_' + name.toUpperCase()] = value;
  }

  await test('one native pack uses exact committed bytes, excludes dirty/untracked inputs and skips lifecycle scripts', () => {
    put(source + '/README.md', 'uncommitted content must not ship\n');
    put(source + '/lib/not-committed.mjs', '// untracked\n');
    first = pack({ repo: source, output: root + '/artifact-one', run: checkedRun });
    assert.equal(packs, 1); assert.equal(first.manifest.version, '0.0.1');
    assert.ok(!first.manifest.files.some(f => f.name === 'lib/not-committed.mjs'));
    assert.equal(first.manifest.commit, git(['rev-parse', 'HEAD']).trim());
    const dir = root + '/qualified-first'; fs.mkdirSync(dir);
    nativeRun('/usr/bin/tar', ['-xzf', first.archive, '-C', dir]);
    assert.equal(fs.readFileSync(dir + '/package/README.md', 'utf8'), 'committed fixture\n');
    verifyTree(dir + '/package', first.manifest.files);
  });
  await test('native existing generation and arbitrary empty legacy dirs survive publication with full readback', async () => {
    const qualified = root + '/qualified-first/package';
    fs.cpSync(qualified + '/lib', stableRoot, { recursive: true });
    fs.chmodSync(path.dirname(stableRoot), 0o700); fs.chmodSync(stableRoot, 0o775); fs.chmodSync(stableRoot + '/cwd', 0o775);
    fs.mkdirSync(stableRoot + '/unlisted-empty', { mode: 0o755 });
    fs.mkdirSync(stableRoot + '/unlisted-empty/nested'); fs.chmodSync(stableRoot + '/unlisted-empty/nested', 0o775);
    fs.chmodSync(stableRoot + '/codex-hooks/codex-hook-adapter.mjs', 0o664);
    put(home + '/.ruflo-source-patch/state.json', '{"fixture":"desired state retained"}\n');
    put(home + '/.ruflo-source-patch/source-health.json', '{"fixture":"proof retained"}\n');
    const native = await import(pathToFileURL(qualified + '/lib/cwd/stable.mjs'));
    native.syncLibFrom(qualified + '/lib'); // Existing-generation setup, never a fake success boolean.
    const before = fs.statSync(stableRoot + '/unlisted-empty/nested', { bigint: true });
    const result = await deploy(first);
    assert.equal(result.status, 'FRAMEWORK_PUBLISHED_ONLY', JSON.stringify(result));
    assert.equal(result.nativeLockReleased, true); assert.equal(result.desiredStateAndProofUnchanged, true);
    assert.equal(result.packageMembers, first.manifest.files.length);
    const after = fs.statSync(stableRoot + '/unlisted-empty/nested', { bigint: true });
    for (const field of ['dev', 'ino', 'uid', 'gid', 'mode']) assert.equal(after[field], before[field]);
    assert.equal(fs.existsSync(home + '/.ruflo-source-patch/state.json.mutation.lock'), false);
  });
  await test('next committed version deploys through the same command functions without release-specific pins', async () => {
    put(source + '/README.md', 'committed second fixture\n'); fs.rmSync(source + '/lib/not-committed.mjs');
    put(source + '/package.json', JSON.stringify(pkg('0.0.2')) + '\n');
    fs.appendFileSync(source + '/lib/README.md', '\nFixture second source version.\n');
    git(['add', '.']); git(['commit', '-m', 'fixture: second release']);
    second = pack({ repo: source, output: root + '/artifact-two', run: checkedRun });
    const result = await deploy(second);
    assert.equal(result.status, 'FRAMEWORK_PUBLISHED_ONLY', JSON.stringify(result));
    assert.equal(result.version, '0.0.2'); assert.equal(packs, 2);
  });
  await test('unknown file inside preserved empty directory is refused before payload read or install', async () => {
    const file = stableRoot + '/unlisted-empty/unqualified.dat'; put(file, 'inert unread fixture');
    const open = fs.openSync, read = fs.readFileSync; let reads = 0; const before = installs;
    fs.openSync = (f, ...args) => { if (f === file) { reads++; throw Error('unknown payload opened'); } return open(f, ...args); };
    fs.readFileSync = (f, ...args) => { if (f === file) { reads++; throw Error('unknown payload read'); } return read(f, ...args); };
    let result; try { result = await deploy(second); } finally { fs.openSync = open; fs.readFileSync = read; fs.unlinkSync(file); }
    assert.equal(result.status, 'REFUSED'); assert.match(result.error, /Unknown payload \(not read\)/);
    assert.equal(reads, 0); assert.equal(installs, before); assert.equal(result.partialEffectsPossible, false);
    assert.equal(result.nativeLockReleased, true);
  });
  await test('known selector ancestor and generation-parent write refusals precede npm despite a valid read graph', async () => {
    for (const kind of ['private-root', 'generation-parent']) {
      const dir = home + '/.ruflo-source-patch' + (kind === 'generation-parent' ? '/generations' : '');
      const before = fs.statSync(dir).mode & 0o777, count = installs;
      fs.chmodSync(dir, kind === 'private-root' ? 0o755 : 0o775);
      let result; try { result = await deploy(second); } finally { fs.chmodSync(dir, before); }
      assert.equal(result.status, 'REFUSED'); assert.equal(result.phase, 'installed-preflight');
      assert.match(result.error, /private0700|Unsafe directory/); assert.equal(installs, count);
      assert.equal(result.partialEffectsPossible, false); assert.equal(result.nativeLockReleased, true);
    }
  });
  await test('artifact corruption and downgrade refuse without npm; same-version package drift is not republished', async () => {
    const bad = root + '/corrupt.tgz'; fs.copyFileSync(second.archive, bad); fs.appendFileSync(bad, 'corrupt');
    const count = installs, broken = await deploy({ ...second, archive: bad });
    assert.match(broken.error, /Archive digest differs/); assert.equal(broken.partialEffectsPossible, false);
    const old = await deploy(first); assert.match(old.error, /downgrade/);
    const f = packageRoot + '/README.md', bytes = fs.readFileSync(f); fs.appendFileSync(f, 'changed');
    const drift = await deploy(second); fs.writeFileSync(f, bytes);
    assert.match(drift.error, /Member differs/); assert.equal(installs, count);
  });
  await test('npm failure after an owned copy reports partial effects, preserves provenance and releases native lock', async () => {
    const provenance = home + '/.ruflo-source-patch/lib-source.json', before = fs.readFileSync(provenance), count = installs;
    const result = await deploy(second, (cmd, args, options) => {
      const output = npmFixture(cmd, args, options);
      if (cmd === process.execPath && args.includes('install')) throw Error('inert npm exit17 after copy');
      return output;
    });
    assert.equal(result.status, 'REFUSED'); assert.equal(result.phase, 'npm-install');
    assert.equal(result.partialEffectsPossible, true); assert.equal(result.nativeLockReleased, true);
    assert.equal(installs, count + 1); assert.deepEqual(fs.readFileSync(provenance), before);
  });
  await test('native archive/alias/mode checks remain strict; changed version tag and branch selection refuse', () => {
    const f = packageRoot + '/README.md'; fs.chmodSync(f, 0o664);
    assert.throws(() => verifyTree(packageRoot, second.manifest.files), /Member differs/); fs.chmodSync(f, 0o644);
    fs.renameSync(f, root + '/held-readme'); fs.symlinkSync(root + '/held-readme', f);
    assert.throws(() => verifyTree(packageRoot, second.manifest.files), /alias/);
    fs.unlinkSync(f); fs.renameSync(root + '/held-readme', f);
    assert.throws(() => pack({ repo: source, ref: 'main', run: checkedRun }), /immutable/);
    git(['tag', 'v0.0.2', first.manifest.commit]);
    assert.throws(() => pack({ repo: source, run: checkedRun }), /Version tag belongs/);
  });
  await test('SSH receives one reusable script with quoted argv; nonzero or unknown transport never becomes success', () => {
    const calls = [], options = { host: 'fixture@host', node: '/native node/bin/node', prefix: '/owned prefix', ...second };
    const run = (cmd, args) => { calls.push({ cmd, args });
      return cmd === 'ssh' && calls.length === 1 ? '/home/fixture/.rsp/rsp-release.abcd1234\n'
        : cmd === 'scp' ? '' : JSON.stringify({ status: 'FRAMEWORK_PUBLISHED_ONLY' }); };
    assert.equal(deployRemote({ ...options, run }).status, 'FRAMEWORK_PUBLISHED_ONLY');
    assert.deepEqual(calls.map(x => x.cmd), ['ssh', 'scp', 'ssh']);
    assert.match(calls[0].args.at(-1), /df -P/);
    assert.match(calls[2].args.at(-1), /umask 022; export TMPDIR=/);
    for (const unsafe of ['/tmp/rsp-release.12345678', '/home/fixture/.rsp/../rsp-release.12345678']) {
      assert.throws(() => deployRemote({ ...options, run: () => unsafe }), /Unexpected native/);
    }
    assert.ok(calls[2].args.at(-1).includes("'/native node/bin/node'"));
    assert.ok(calls[2].args.at(-1).startsWith('[ -z "${NODE_OPTIONS+x}${NODE_PATH+x}" ]'));
    let counter = 0;
    const lost = deployRemote({ ...options, run: (cmd, args) => { if (++counter < 3) return counter === 1 ? '/home/fixture/.rsp/rsp-release.abcd1234\n' : '';
      const error = Error('native SSH exit255'); error.stdout = JSON.stringify({ status: 'FRAMEWORK_PUBLISHED_ONLY' }); throw error; } });
    assert.equal(lost.status, 'OUTCOME_UNKNOWN'); assert.equal(counter, 3);
    assert.throws(() => deployRemote({ ...options, host: '-oProxyCommand=bad', run }), /Invalid SSH/);
  });
  await test('Makefile release and pack use the reusable committed path without shell-expanded npm pack', () => {
    const makefile = fs.readFileSync(repo + '/Makefile', 'utf8');
    assert.ok(!makefile.includes('$(shell npm pack'));
    const dry = checkedRun('make', ['-n', 'release', 'HOST=fixture@host', 'PREFIX=/owned', 'NODE=/native/node'], { cwd: repo });
    assert.ok(dry.includes('node scripts/release.mjs --ref "HEAD" --host "fixture@host"'));
    assert.ok(dry.includes('--prefix "/owned"')); assert.ok(dry.includes('--node "/native/node"'));
  });
} finally {
  process.umask(callerMask);
  fs.rmSync(root, { recursive: true, force: true });
}
console.log(JSON.stringify({ failures, nativePackCalls: packs, inertInstallCopies: installs,
  actualNpmInstallCalls: 0, actualSSHCalls: 0, ownedFixtureRemoved: !fs.existsSync(root) }));
if (failures) process.exitCode = 1;
