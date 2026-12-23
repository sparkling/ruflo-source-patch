import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';

const root = fs.mkdtempSync(path.join(process.argv[2] || os.tmpdir(), 'rsp-lease-identity-'));
const testHome = path.join(root, 'home');
process.env.RUFLO_SOURCE_PATCH_HOME = testHome;
process.env.RUFLO_NPX_ROOT = path.join(testHome, '.npm/_npx');
process.env.RUFLO_GLOBAL_ROOT = path.join(root, 'global');
process.env.RSP_RUVNET_BRAIN_HOME = path.join(testHome, '.cache/ruvnet-brain');
process.env.RSP_RUVNET_BRAIN_MARKETPLACE = path.join(testHome, '.claude/plugins/marketplaces/ruvnet-brain');
const patcher = await import('../lib/brain-plugin-lease-identity/patcher.mjs');
const source = fs.readFileSync(new URL('./fixtures/brain-plugin-lease-identity/native-prune.mjs', import.meta.url), 'utf8');
const write = (file, body) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, body); };
const load = async (name, body) => {
  const file = path.join(root, `${name}.mjs`); write(file, body);
  return import(pathToFileURL(file));
};
const native = await load('native', source);
const patched = patcher.patchSource(source);
assert.deepEqual(patched.missing, []);
assert(patcher.isPatched(patched.next));
assert.equal(patcher.reverseSource(patched.next), source);
assert.deepEqual(patcher.patchSource(patched.next), { next: patched.next, applied: [], missing: [] });
const fixed = await load('fixed', patched.next);
// This exact older native profile is installed too; its cleanup policy is not ours to change.
const modernGuard = `    if (!leaseCapable) {
      if (now() - orphanedAt < graceMs) continue;
      cleanupBlocked.push({ version: candidate.version, reason: 'legacy generation has no liveness lease; refusing destructive cleanup' });
      continue;
    }`;
const legacyGuard = '    if (!leaseCapable && now() - orphanedAt < graceMs) continue;';
assert.equal(source.split(modernGuard).length, 2);
const legacySource = source.replace(modernGuard, legacyGuard);
const legacyPatched = patcher.patchSource(legacySource);
assert.deepEqual(legacyPatched.missing, []);
assert(patcher.isPatched(legacyPatched.next));
assert.equal(patcher.reverseSource(legacyPatched.next), legacySource);
const legacyNative = await load('legacy-native', legacySource);
const legacyFixed = await load('legacy-fixed', legacyPatched.next);

// Execute the exact emitted reader, so template escaping and parsing errors are observable.
function reader(body, filesystem, proc, spawnCommand) {
  const start = body.indexOf('function pluginProcessIdentity(');
  const end = body.indexOf('/** Size of a directory tree', start);
  return new Function('fs', 'process', 'spawnSync', body.slice(start, end) + '\nreturn pluginProcessIdentity;')(
    filesystem, proc, spawnCommand);
}
const stat = (ticks = '123456789', comm = 'fixture (nested) name') =>
  `42 (${comm}) S ${Array(18).fill('0').join(' ')} ${ticks} 0\n`;
const error = code => Object.assign(new Error(code), { code });
function numericCase({ platform = 'linux', text = stat(), readError, killError, lease = '123456789' } = {}) {
  const calls = [];
  const fn = reader(patched.next, { readFileSync(file, encoding) {
    calls.push(file); assert.equal(file, '/proc/42/stat'); assert.equal(encoding, 'utf8');
    if (readError) throw error(readError); return text;
  } }, { platform, kill(pid, signal) { assert.equal(pid, 42); assert.equal(signal, 0); if (killError) throw error(killError); } },
  () => { throw new Error('numeric leases must not use a formatted ps date'); });
  return { result: fn({ pid: 42, procStart: lease }), calls };
}
assert.equal(numericCase().result, 'live');
assert.equal(numericCase({ text: stat('123456790') }).result, 'dead', 'PID reuse differs from the recorded incarnation');
assert.equal(numericCase({ text: stat('18446744073709551615'), lease: '18446744073709551615' }).result, 'live', 'compare strings without numeric precision loss');
assert.equal(numericCase({ lease: ' 123456789 ' }).result, 'live');
for (const readError of ['ENOENT', 'EACCES', 'EPERM', 'EIO'])
  assert.equal(numericCase({ readError }).result, 'unknown', readError);
for (const text of ['', '42 no-parentheses', '42 (broken S 1 2', stat('bad'), stat().replace('42 (', '43 ('), '42 (short) S 0'])
  assert.equal(numericCase({ text }).result, 'unknown', 'malformed process identity is not evidence of death');
assert.deepEqual(numericCase({ killError: 'ESRCH' }), { result: 'dead', calls: [] });
assert.deepEqual(numericCase({ killError: 'EPERM' }), { result: 'unknown', calls: [] });
for (const platform of ['darwin', 'win32'])
  assert.deepEqual(numericCase({ platform }), { result: 'unknown', calls: [] });

// Preserve the original nonnumeric identity and Windows command behavior byte-for-byte.
const date = 'Sun Nov 29 20:54:58 2026';
for (const platform of ['linux', 'darwin', 'win32']) {
  const calls = [];
  const fn = reader(patched.next, { readFileSync() { throw Error('legacy dates must retain their existing probe'); } },
    { platform, env: { RETAINED: 'yes' }, kill() {} }, (command, args, options) => {
      calls.push({ command, args, options }); return { status: 0, stdout: date + '\n' };
    });
  assert.equal(fn({ pid: 42, procStart: date }), 'live');
  assert.equal(fn({ pid: 42, procStart: 'different incarnation' }), 'dead');
  assert.equal(calls[0].command, platform === 'win32' ? 'powershell.exe' : 'ps');
  if (platform !== 'win32') {
    assert.deepEqual(calls[0].args, ['-p', '42', '-o', 'lstart=']);
    assert.deepEqual(calls[0].options.env, { RETAINED: 'yes', TZ: 'UTC', LC_ALL: 'C', LANG: 'C' });
  } else assert.match(calls[0].args.at(-1), /Get-Process -Id 42/);
}
if (process.platform !== 'win32') {
  const actualDate = spawnSync('ps', ['-p', String(process.pid), '-o', 'lstart='], {
    encoding: 'utf8', env: { ...process.env, TZ: 'UTC', LC_ALL: 'C', LANG: 'C' },
  });
  assert.equal(actualDate.status, 0);
  const lease = { pid: process.pid, procStart: actualDate.stdout.trim() };
  assert.equal(native.pluginProcessIdentity(lease), 'live');
  assert.equal(fixed.pluginProcessIdentity(lease), 'live');
}

let sequence = 0;
function exercise(api, state, lease, options = {}) {
  const dir = path.join(root, `case-${sequence++}`), old = path.join(dir, 'old'), active = path.join(dir, 'current');
  for (const version of [old, active]) write(path.join(version, '.claude-plugin/plugin.json'), '{"name":"ruvnet-brain"}');
  const hook = path.join(old, 'frozen-hook.mjs'); write(hook, 'export const retained = true;\n');
  const registryPath = path.join(dir, 'installed_plugins.json');
  const registry = JSON.stringify({ plugins: { 'ruvnet-brain@ruvnet-brain': [{ installPath: active }] } });
  write(registryPath, registry);
  if (state !== 'missing') fs.mkdirSync(path.join(old, '.in_use'));
  if (state === 'invalid') write(path.join(old, '.in_use/broken'), '{');
  if (lease) write(path.join(old, '.in_use/owner'), JSON.stringify(lease));
  const result = api.prunePluginGenerations({ registryPath, apply: true, graceMs: 0, ...options });
  assert(fs.existsSync(active));
  assert.equal(fs.readFileSync(registryPath, 'utf8'), registry);
  return { retained: fs.existsSync(hook), result, old };
}
for (const api of [native, fixed, legacyNative, legacyFixed]) {
  assert.equal(exercise(api, 'empty').retained, false, 'normal empty-directory reclamation is preserved');
  assert.equal(exercise(api, 'invalid').retained, true);
}
for (const api of [native, fixed]) assert.equal(exercise(api, 'missing').retained, true);
for (const api of [legacyNative, legacyFixed]) {
  assert.equal(exercise(api, 'missing').retained, false, 'legacy expired missing-lease cleanup is unchanged');
  assert.equal(exercise(api, 'missing', null, { graceMs: 60000 }).retained, true, 'legacy grace remains effective');
}
for (const api of [fixed, legacyFixed]) for (const state of ['live', 'unknown', 'dead']) {
  const outcome = exercise(api, state, { pid: 42, procStart: '123' }, { processIdentity: () => state });
  assert.equal(outcome.retained, state !== 'dead');
}
const reportOnly = exercise(fixed, 'empty', null, { apply: false });
assert(reportOnly.retained && !fs.existsSync(path.join(reportOnly.old, '.orphaned_at')));

let linuxChildProof = false;
if (process.platform === 'linux') {
  const child = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], { stdio: 'ignore' });
  const closed = once(child, 'close');
  try {
    await once(child, 'spawn');
    const raw = fs.readFileSync(`/proc/${child.pid}/stat`, 'utf8');
    const ticks = raw.slice(raw.lastIndexOf(')') + 1).trim().split(/\s+/)[19];
    const lease = { pid: child.pid, procStart: ticks };
    assert.match(ticks, /^\d+$/);
    for (const api of [native, legacyNative]) {
      assert.equal(api.pluginProcessIdentity(lease), 'dead', 'reproduce native schema mismatch on an actual owned Linux child');
      assert.equal(exercise(api, 'live', lease).retained, false, 'unpatched collector removes only the disposable fixture');
    }
    for (const api of [fixed, legacyFixed]) {
      assert.equal(api.pluginProcessIdentity(lease), 'live');
      assert.equal(exercise(api, 'live', lease).retained, true, 'patched reader protects the same live child');
      assert.equal(exercise(api, 'reused', { ...lease, procStart: String(BigInt(ticks) + 1n) }).retained, false);
    }
    linuxChildProof = true;
  } finally { child.kill('SIGTERM'); await closed; }
}

for (const bad of [source + source, source.replace('if (!safeToReap) continue;', 'if (false) continue;'),
  source.replace('procStart.trim()', 'String(pid)'), patched.next.replace('[19]', '[18]'),
  patched.next + `\n// ${patcher.PATCH_MARKER}`]) {
  const result = patcher.patchSource(bad);
  assert.equal(result.next, bad); assert.equal(result.missing.length, 1); assert(!patcher.isPatched(bad));
}
const packageRoot = path.join(testHome, '.npm/_npx/current/node_modules/ruvnet-brain');
write(path.join(packageRoot, 'package.json'), '{"name":"ruvnet-brain","version":"5.0.0"}');
const installer = path.join(packageRoot, 'bin/install.mjs'); write(installer, source);
write(path.join(process.env.RSP_RUVNET_BRAIN_MARKETPLACE, 'package.json'), '{"name":"ruvnet-brain","version":"5.5.0"}');
const marketplace = path.join(process.env.RSP_RUVNET_BRAIN_MARKETPLACE, 'bin/install.mjs'); write(marketplace, source);
assert.deepEqual(new Set(patcher.discover()), new Set([installer, marketplace]), 'both installed versions qualify independently');
assert(patcher.preflight().ok);
write(installer, source.replace('if (!safeToReap) continue;', 'if (false) continue;'));
assert.equal(patcher.preflight().ok, false); write(installer, source);
fs.rmSync(process.env.RSP_RUVNET_BRAIN_MARKETPLACE, { recursive: true });

// The Linux transport may select the reader fixture; report that narrower scope explicitly.
const compositionProof = process.env.RSP_LEASE_IDENTITY_READER_ONLY !== '1';
if (compositionProof) {
  write(path.join(testHome, '.cache/ruvnet-brain/kb/.console-runtime/package.json'), '{"name":"ruvnet-brain","version":"5.0.0"}');
  const lifecycle = await import('../lib/brain-console-lifecycle/patcher.mjs');
  const withdrawn = await import('../lib/brain-gemini-generations/patcher.mjs');
  const compose = await import('../lib/plugin-compose.mjs');
  assert(compose.COMPOSE_TARGETS.includes(patcher.NAME));
  // The local CLI builds a complete library. A busy disk can outlast a
  // wall-clock cutoff, leaving the fixture without a real installer result.
  const cli = (action, launch = spawnSync) => {
    const child = launch(process.execPath, [path.resolve('bin/cli.mjs'), patcher.NAME, action], {
      encoding: 'utf8', env: { ...process.env, RSP_NO_SELF_UPDATE: '1',
        RSP_NO_HOST_AUTO_UPDATE: '1', RSP_NO_LAUNCHCTL: '1', RSP_NO_MONITOR_RECOVER: '1' },
    });
    assert.ifError(child.error);
    assert.equal(child.signal, null, `${action} interrupted by ${child.signal}`);
    assert.equal(child.status, 0, `${action} exited ${child.status}\n${child.stdout}${child.stderr}`);
  };
  cli('install', (_, args, options) => {
    assert.deepEqual(args.slice(1), [patcher.NAME, 'install']);
    assert.equal(options.timeout, undefined);
    return { status: 0, signal: null };
  });
  assert.throws(() => cli('install', () => ({ error: new Error('spawn failed') })), /spawn failed/);
  assert.throws(() => cli('status', () => ({ status: null, signal: 'SIGTERM' })), /status interrupted by SIGTERM/);
  assert.throws(() => cli('uninstall', () => ({ status: 2, signal: null, stdout: '', stderr: 'failed' })), /uninstall exited 2\nfailed/);
  for (const profile of [source, legacySource]) {
  const combined = profile + '\n' + lifecycle.fixtureSource().installer;
  write(installer, combined);
  const owners = [lifecycle.descriptor.name, patcher.NAME, withdrawn.NAME];
  const applied = compose.applyComposed(owners, { cliTargets: [] });
  assert.equal(applied.errors, 0, applied.log.join('\n'));
  assert.equal(applied.incomplete, 0, applied.log.join('\n'));
  assert.equal(applied.patched, 1);
  const installed = fs.readFileSync(installer, 'utf8');
  assert(patcher.isPatched(installed) && lifecycle.isPatched(installed));
  assert(withdrawn.descriptor.isPatched(installed), 'withdrawn vendor overlay recognizes only the proven sibling contribution');
  assert.equal(withdrawn.descriptor.patchSource(installed).next, installed);
  assert(!withdrawn.hasPatch(installed));
  assert.equal(fs.readFileSync(installer + '.rsp-backup', 'utf8'), combined);
  assert.equal(compose.applyComposed(owners, { cliTargets: [] }).patched, 0);
  assert.equal(compose.statusComposed([patcher.NAME])[patcher.NAME].patched, 1);
  assert.equal(compose.statusComposed([withdrawn.NAME])[withdrawn.NAME].patched, 1);
  const withoutLease = compose.reconcile([lifecycle.descriptor.name, withdrawn.NAME], [patcher.NAME]);
  assert.equal(withoutLease.errors, 0, withoutLease.log.join('\n'));
  assert.equal(fs.readFileSync(installer, 'utf8'), lifecycle.patchSource(combined).next);
  const withoutDoctor = compose.reconcile([], [lifecycle.descriptor.name, withdrawn.NAME]);
  assert.equal(withoutDoctor.errors, 0, withoutDoctor.log.join('\n'));
  assert.equal(fs.readFileSync(installer, 'utf8'), combined);
  const foreign = installed.replace('[19]', '[18]');
  assert(!withdrawn.descriptor.isPatched(foreign), 'inverse recognition cannot hide foreign predicate changes');
  write(path.join(testHome, '.claude/settings.json'), '{}\n');
  cli('install');
  const stateFile = path.join(testHome, '.ruflo-source-patch/state.json');
  assert(JSON.parse(fs.readFileSync(stateFile)).pluginTargets.includes(patcher.NAME));
  assert(patcher.isPatched(fs.readFileSync(installer, 'utf8')));
  cli('status');
  cli('uninstall');
  assert(!JSON.parse(fs.readFileSync(stateFile)).pluginTargets.includes(patcher.NAME));
  assert.equal(fs.readFileSync(installer, 'utf8'), combined);
  }
}
console.log(JSON.stringify({ result: 'pass', linuxChildProof, compositionProof, collectorScope: 'disposable fixtures only',
  contract: 'native ticks, PID reuse, unknown identity, legacy dates, normal empty/dead cleanup, exact reversal' }));
