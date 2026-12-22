#!/usr/bin/env node
// Committed bytes -> one npm archive -> native framework publication/readback.
// No target reapply, scheduler changes, process control or automatic rollback.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const SELF = fileURLToPath(import.meta.url);
const NAME = '@sparkleideas/ruflo-source-patch';
const ROOTS = ['bin', 'lib', 'README.md', 'LICENSE', 'package.json'];
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const check = (ok, message) => { if (!ok) throw Error(message); };
const json = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const quoted = value => "'" + String(value).replaceAll("'", "'\\''") + "'";
const safeName = name => typeof name === 'string' && name.length && !path.isAbsolute(name)
  && !/[\0\r\n]/.test(name) && !name.split('/').some(p => !p || p === '.' || p === '..');
const runNative = (command, args, options = {}) => execFileSync(command, args,
  { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024, ...options });
const npmArgs = args => [fs.realpathSync(path.join(path.dirname(process.execPath), 'npm')), ...args];
const npm = (args, options, run = runNative) => run(process.execPath, npmArgs(args), options);
const save = (file, value) => fs.writeFileSync(file, JSON.stringify(value, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
const identity = st => Object.fromEntries(['dev', 'ino', 'uid', 'gid', 'mode', 'nlink', 'size', 'mtimeNs', 'ctimeNs'].map(k => [k, String(st[k])]));

function directory(dir, retained = false) {
  const s = fs.lstatSync(dir);
  check(s.isDirectory() && s.uid === process.getuid() && fs.realpathSync(dir) === dir
    && (retained || !(s.mode & 0o022)), 'Unsafe directory: ' + dir);
}
function digest(file) {
  const s = fs.lstatSync(file, { bigint: true });
  check(s.isFile() && s.nlink === 1n && s.uid === BigInt(process.getuid())
    && fs.realpathSync(file) === file, 'Unsafe file: ' + file);
  const fd = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
  try {
    const same = next => JSON.stringify(identity(next)) === JSON.stringify(identity(s));
    check(same(fs.fstatSync(fd, { bigint: true })), 'Opened file changed: ' + file);
    const bytes = fs.readFileSync(fd);
    check(same(fs.fstatSync(fd, { bigint: true })) && same(fs.lstatSync(file, { bigint: true })), 'File changed: ' + file);
    return { sha256: sha(bytes), size: bytes.length, mode: Number(s.mode & 0o777n) };
  } finally { fs.closeSync(fd); }
}
function names(root, allowed, retained = false) {
  const found = [];
  const walk = (dir, rel) => {
    directory(dir, retained);
    for (const name of fs.readdirSync(dir).sort()) {
      const relative = rel ? rel + '/' + name : name, file = path.join(dir, name), st = fs.lstatSync(file);
      check(!st.isSymbolicLink(), 'Unexpected alias: ' + file);
      if (st.isDirectory()) walk(file, relative); // Empty directories need no historical allowlist.
      else { check(allowed.has(relative), 'Unknown payload (not read): ' + file); found.push(relative); }
    }
  };
  walk(root, ''); return found.sort();
}
export function verifyTree(root, files) {
  const wanted = files.map(f => f.name).sort();
  check(JSON.stringify(names(root, new Set(wanted))) === JSON.stringify(wanted), 'Package membership differs');
  for (const f of files) check(JSON.stringify(digest(path.join(root, f.name)))
    === JSON.stringify({ sha256: f.sha256, size: f.size, mode: f.mode }), 'Member differs: ' + f.name);
}
// Early mirror of the existing native fixed-selector write boundary. Native
// sync remains the writer and rechecks it at each atomic selector replacement.
function writerPreflight(paths, entries) {
  const { STABLE_DIR: control, STABLE_LIB: lib } = paths, rows = [];
  for (const dir of [control, path.join(control, 'generations')]) {
    if (fs.existsSync(dir)) directory(dir);
  }
  if (!fs.existsSync(lib)) return { absent: lib, control: identity(fs.lstatSync(control, { bigint: true })) };
  const chain = [...new Set([control, lib, ...entries.map(n => path.dirname(path.join(lib, n)))])];
  for (const dir of chain) { directory(dir, true); rows.push({ path: dir, ...identity(fs.lstatSync(dir, { bigint: true })) }); }
  const mode = row => Number(row.mode) & 0o7777;
  if (rows.some(row => mode(row) & 0o022)) {
    check(mode(rows[0]) === 0o700, 'Selector chain needs private0700 control before npm');
    check(rows.every(row => (!(mode(row) & 0o022) || mode(row) === 0o775) && row.gid === rows[0].gid), 'Unsafe selector parent chain before npm');
  }
  for (const name of entries) {
    const file = path.join(lib, name), body = digest(file);
    check(!(body.mode & 0o022), 'Unsafe selector file before npm: ' + file);
    rows.push({ path: file, ...identity(fs.lstatSync(file, { bigint: true })), ...body });
  }
  return rows;
}
function manifestValid(m) {
  check(m?.schema === 1 && m.name === NAME && typeof m.version === 'string' && /^\d+\.\d+\.\d+$/.test(m.version)
    && /^[a-f0-9]{40}$/.test(m.commit) && /^[a-f0-9]{64}$/.test(m.archiveSha256)
    && Array.isArray(m.files) && m.files.length > 0, 'Invalid release manifest');
  check(new Set(m.files.map(f => f.name)).size === m.files.length, 'Duplicate release member');
  for (const f of m.files) check(safeName(f.name) && (ROOTS.includes(f.name) || /^(bin|lib)\//.test(f.name))
    && /^[a-f0-9]{64}$/.test(f.sha256) && [0o644, 0o755].includes(f.mode)
    && Number.isSafeInteger(f.size) && f.size >= 0, 'Invalid release member');
  return m;
}
function extract(archive, directory, m, run) {
  check(digest(archive).sha256 === m.archiveSha256, 'Archive digest differs');
  const allowed = new Set(['package', ...m.files.map(f => 'package/' + f.name)]);
  for (const name of [...allowed]) { let parent = path.posix.dirname(name); while (parent !== '.') { allowed.add(parent); parent = path.posix.dirname(parent); } }
  const listed = run('/usr/bin/tar', ['-tzf', archive]).trim().split('\n').map(n => n.replace(/\/$/, ''));
  check(listed.every(n => safeName(n) && allowed.has(n)) && new Set(listed).size === listed.length, 'Unqualified archive entry');
  run('/usr/bin/tar', ['-xzf', archive, '-C', directory]);
  const root = path.join(directory, 'package'); verifyTree(root, m.files); return root;
}

export function pack({ repo, ref = 'HEAD', output, run = runNative }) {
  repo = fs.realpathSync(repo);
  check(run('git', ['branch', '--show-current'], { cwd: repo }).trim() === 'main', 'Release from main only');
  check(/^(HEAD|[a-f0-9]{40}|v\d+\.\d+\.\d+)$/.test(ref), 'Use HEAD, an exact commit, or an immutable semver tag');
  const commit = run('git', ['rev-parse', '--verify', ref + '^{commit}'], { cwd: repo }).trim();
  run('git', ['merge-base', '--is-ancestor', commit, 'main'], { cwd: repo });
  const pkg = JSON.parse(run('git', ['show', commit + ':package.json'], { cwd: repo }));
  check(pkg.name === NAME && /^\d+\.\d+\.\d+$/.test(pkg.version), 'Invalid committed package identity');
  check(!Object.keys(pkg.dependencies || {}).length && !Object.keys(pkg.optionalDependencies || {}).length
    && !pkg.bundleDependencies?.length && !pkg.bundledDependencies?.length, 'Release must remain dependency-free');
  const tags = run('git', ['tag', '--points-at', commit], { cwd: repo }).trim().split('\n');
  const existing = run('git', ['tag', '--list', 'v' + pkg.version], { cwd: repo }).trim();
  check(!existing || tags.includes(existing), 'Version tag belongs to another commit');
  const listing = run('git', ['ls-tree', '-rz', commit, '--', ...ROOTS], { cwd: repo }).split('\0').filter(Boolean);
  const files = listing.map(line => {
    const match = /^(100644|100755) blob ([a-f0-9]{40})\t(.+)$/.exec(line);
    check(match && safeName(match[3]), 'Release contains a non-regular Git member');
    const bytes = run('git', ['cat-file', 'blob', match[2]], { cwd: repo, encoding: null });
    return { name: match[3], sha256: sha(bytes), size: bytes.length, mode: match[1] === '100755' ? 0o755 : 0o644 };
  });
  output = path.resolve(output || path.join(repo, '.local/releases', pkg.version + '-' + commit.slice(0, 12) + '-' + Date.now()));
  fs.mkdirSync(path.dirname(output), { recursive: true }); fs.mkdirSync(output, { mode: 0o700 });
  const temp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'rsp-release-pack-')));
  try {
    const source = path.join(temp, 'source'); fs.mkdirSync(source);
    run('git', ['archive', '--format=tar', '--output=' + temp + '/source.tar', commit, '--', ...ROOTS], { cwd: repo });
    run('/usr/bin/tar', ['-xf', temp + '/source.tar', '-C', source]); verifyTree(source, files);
    const packed = JSON.parse(npm(['pack', '--ignore-scripts', '--json', '--pack-destination', output], { cwd: source }, run));
    const result = Array.isArray(packed) ? packed : Object.values(packed);
    check(result.length === 1 && typeof result[0].filename === 'string'
      && path.basename(result[0].filename) === result[0].filename, 'Unexpected native npm pack result');
    const archive = path.join(output, result[0].filename), manifest = manifestValid({ schema: 1, name: NAME,
      version: pkg.version, commit, archiveSha256: digest(archive).sha256, files });
    extract(archive, temp, manifest, run);
    const manifestFile = path.join(output, 'release.json'); save(manifestFile, manifest);
    return { archive, manifestFile, manifest };
  } finally { fs.rmSync(temp, { recursive: true, force: true }); }
}

export async function install({ archive, manifest, prefix, run = runNative }) {
  manifestValid(manifest); prefix = path.resolve(prefix); directory(prefix);
  const stage = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'rsp-release-install-')));
  const result = { status: 'REFUSED', version: manifest.version, commit: manifest.commit, archiveSha256: manifest.archiveSha256,
    phase: 'verify-archive', partialEffectsPossible: false, maintenanceExecuted: false, automaticRetryOrRollback: false };
  let release, state, claim;
  try {
    const source = extract(archive, stage, manifest, run);
    result.phase = 'native-import';
    const native = await import(pathToFileURL(source + '/lib/cwd/stable.mjs'));
    state = await import(pathToFileURL(source + '/lib/cwd/state.mjs'));
    const paths = await import(pathToFileURL(source + '/lib/cwd/paths.mjs'));
    check(typeof native.publishedLibRoot === 'function', 'Release lacks generation-consistent native publication');
    result.phase = 'native-lock'; release = state.acquirePatchMutationLock();
    check(typeof release === 'function', 'Native mutation lock not acquired');
    claim = json(state.PATCH_MUTATION_LOCK_PATH);
    check(claim.pid === process.pid && typeof claim.token === 'string', 'Native lock identity differs');
    result.phase = 'installed-preflight';
    const provenancePath = path.join(paths.STABLE_DIR, 'lib-source.json');
    const previous = fs.existsSync(provenancePath) ? json(provenancePath) : null;
    if (fs.existsSync(paths.STABLE_LIB)) {
      check(previous?.schema === 'rsp-stable-generation/v1', 'Legacy publisher migration needs its initial owner handoff');
      check(/^[a-f0-9]{64}$/.test(previous.digest)
        && previous.generation === path.join(paths.STABLE_DIR, 'generations', previous.digest)
        && [previous.legacy, previous.selectors, previous.members].every(rows => Array.isArray(rows)
          && rows.every(x => safeName(x.name))), 'Invalid existing generation footprint');
      const allowed = new Set([...previous.legacy.map(x => x.name), ...previous.selectors.map(x => x.name)]);
      names(paths.STABLE_LIB, allowed, true); // Metadata-only empty directories; unknown payloads stay unread.
      names(previous.generation, new Set(['package.json', ...previous.members.map(x => 'lib/' + x.name)]));
      native.publishedLibRoot();
    }
    const current = native.syncedVersion(), version = v => v.split('.').map(Number);
    if (current) { const old = version(current), next = version(manifest.version);
      const first = old.findIndex((v, i) => v !== next[i]); check(first < 0 || old[first] < next[first], 'Release downgrade refused'); }
    const packageRoot = path.join(prefix, 'lib/node_modules', NAME);
    if (current === manifest.version && fs.existsSync(packageRoot)) verifyTree(packageRoot, manifest.files);
    const preserve = [paths.STATE_PATH, path.join(paths.STABLE_DIR, 'source-health.json')];
    const before = preserve.map(f => fs.existsSync(f) ? digest(f) : null);
    const writers = writerPreflight(paths, native.STABLE_ENTRYPOINTS);
    result.phase = 'npm-install'; result.partialEffectsPossible = true;
    npm(['install', '-g', '--prefix', prefix, '--ignore-scripts', '--no-audit', '--no-fund', archive],
      { stdio: ['ignore', 2, 2] }, run);
    result.phase = 'package-readback'; verifyTree(packageRoot, manifest.files);
    const bin = path.join(prefix, 'bin/ruflo-source-patch');
    check(fs.lstatSync(bin).isSymbolicLink() && fs.realpathSync(bin) === packageRoot + '/bin/cli.mjs', 'Installed executable differs');
    result.phase = 'native-precheck';
    check(JSON.stringify(writerPreflight(paths, native.STABLE_ENTRYPOINTS)) === JSON.stringify(writers), 'Selector inputs changed during package install');
    result.phase = 'native-sync'; result.memberChanges = native.syncLibFrom(packageRoot + '/lib');
    result.phase = 'native-readback'; const published = native.publishedLibRoot();
    verifyTree(path.dirname(published), manifest.files.filter(f => f.name === 'package.json' || f.name.startsWith('lib/')));
    verifyTree(packageRoot, manifest.files);
    const provenance = json(provenancePath);
    check(provenance.phase === 'complete' && provenance.version === manifest.version
      && provenance.root === packageRoot + '/lib', 'Incomplete/wrong native provenance');
    check(JSON.stringify(preserve.map(f => fs.existsSync(f) ? digest(f) : null)) === JSON.stringify(before), 'State/proof changed');
    Object.assign(result, { status: 'FRAMEWORK_PUBLISHED_ONLY', publishedLibRoot: published,
      packageMembers: manifest.files.length, generationDigest: provenance.digest, desiredStateAndProofUnchanged: true });
  } catch (error) { result.error = String(error.message); }
  finally {
    if (release) { try {
      release();
      const after = fs.existsSync(state.PATCH_MUTATION_LOCK_PATH) ? json(state.PATCH_MUTATION_LOCK_PATH) : null;
      check(!after || (typeof after.token === 'string' && after.token !== claim?.token), 'Owned native lock remains');
      result.nativeLockReleased = true;
      result.locksAfter = { mutation: after ? 'different-owner' : 'absent',
        recovery: fs.existsSync(state.PATCH_MUTATION_RECOVERY_PATH) ? 'present' : 'absent' };
    }
      catch (error) { result.status = 'REFUSED'; result.releaseError = error.message; } }
    try { fs.rmSync(stage, { recursive: true, force: true }); }
    catch (error) { result.status = 'REFUSED'; result.cleanupError = error.message; }
  }
  return result;
}

export function deployRemote({ host, node, prefix, archive, manifestFile, run = runNative }) {
  check(/^[a-zA-Z0-9_.@-]+$/.test(host) && !host.startsWith('-'), 'Invalid SSH destination');
  check(path.isAbsolute(node) && path.isAbsolute(prefix), 'Remote Node and prefix must be explicit absolute paths');
  const prepare = 'umask 077; base="$HOME/.rsp"; mkdir -p "$base" && test -O "$base" && '
    + 'test "$(cd "$base" && pwd -P)" = "$base" && test "$(stat -c %a "$base")" = 700 && '
    + 'df -P "$base" | grep -q "^/dev/" && mktemp -d "$base/rsp-release.XXXXXXXX"';
  const remote = run('ssh', ['--', host, prepare]).trim();
  check(/^\/home\/[a-z_][a-z0-9_-]*\/\.rsp\/rsp-release\.[a-zA-Z0-9]{8}$/.test(remote), 'Unexpected native remote temporary path');
  const scriptSha = digest(SELF).sha256, manifestSha = digest(manifestFile).sha256;
  run('scp', ['-q', '--', archive, manifestFile, SELF, host + ':' + remote + '/']);
  // The shell gate precedes Node/preloads. The builtin bootstrap checks the exact
  // transferred reusable script before importing it; no per-release controller.
  const bootstrap = "import fs from 'node:fs';import{createHash}from'node:crypto';import{pathToFileURL}from'node:url';"
    + "if(createHash('sha256').update(fs.readFileSync(process.argv[1])).digest('hex')!==process.argv[2])throw Error('Release script differs');process.argv.splice(2,1);await import(pathToFileURL(process.argv[1]));";
  const command = '[ -z "${NODE_OPTIONS+x}${NODE_PATH+x}" ] || exit 65; '
    + `umask 022; export TMPDIR=${quoted(remote)} TMP=${quoted(remote)} TEMP=${quoted(remote)}; `
    + [node, '--input-type=module', '-e', bootstrap, remote + '/release.mjs', scriptSha, '--install',
      remote + '/' + path.basename(archive), remote + '/release.json', manifestSha, prefix].map(quoted).join(' ');
  try { return JSON.parse(run('ssh', ['--', host, command])); }
  catch (error) { if (error.stdout) { try {
    const result = JSON.parse(String(error.stdout));
    return result.status === 'FRAMEWORK_PUBLISHED_ONLY'
      ? { ...result, status: 'OUTCOME_UNKNOWN', transportError: 'SSH did not settle successfully after the reported publication; do not replay.' } : result;
  } catch {} }
    throw Error('SSH publication outcome unknown; do not retry automatically. Staged files: ' + remote, { cause: error }); }
}

async function main() {
  const args = process.argv.slice(2);
  if (args[0] === '--install') {
    check(args.length === 5, 'Invalid internal install invocation');
    check(digest(args[2]).sha256 === args[3], 'Transferred release manifest differs');
    const result = await install({ archive: args[1], manifest: json(args[2]), prefix: args[4] });
    console.log(JSON.stringify(result)); if (result.status !== 'FRAMEWORK_PUBLISHED_ONLY') process.exitCode = 1; return;
  }
  const options = { repo: process.cwd() }; let packOnly = false;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--pack-only') { packOnly = true; continue; }
    check(['--ref', '--out', '--host', '--node', '--prefix'].includes(args[i]) && args[i + 1], 'Usage: release.mjs [--pack-only] [--ref HEAD|SHA|vX.Y.Z] [--out DIR] [--host USER@HOST --node /node --prefix /prefix]');
    options[args[i].slice(2) === 'out' ? 'output' : args[i].slice(2)] = args[++i];
  }
  check(!options.host || (options.node && options.prefix), 'Remote release requires --node and --prefix');
  const built = pack(options);
  if (packOnly) { console.log(JSON.stringify({ status: 'PACKED_COMMITTED_ARTIFACT', ...built, manifest: undefined })); return; }
  let result;
  try { result = options.host ? deployRemote({ ...options, ...built }) : await install({ ...built,
    prefix: options.prefix || npm(['prefix', '-g']).trim() }); }
  catch (error) { result = { status: 'OUTCOME_UNKNOWN', error: error.message, automaticRetryOrRollback: false }; }
  save(path.join(path.dirname(built.manifestFile), 'outcome.json'), result);
  console.log(JSON.stringify({ ...result, archive: built.archive, manifest: built.manifestFile }));
  if (result.status !== 'FRAMEWORK_PUBLISHED_ONLY') process.exitCode = 1;
}
if (process.argv[1] && path.resolve(process.argv[1]) === SELF)
  main().catch(error => { console.error('RELEASE_REFUSED: ' + error.message); process.exitCode = 1; });
