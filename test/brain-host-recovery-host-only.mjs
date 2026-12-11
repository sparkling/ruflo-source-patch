import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import { patchHostOnly, hostOnlyPatched, restoreHostOnly } from '../lib/brain-host-recovery/host-only.mjs';
import { patchSource, preflight } from '../lib/brain-host-recovery/patcher.mjs';
const dir = path.join(path.dirname(new URL(import.meta.url).pathname), 'fixtures/brain-host-recovery');
const pristine = fs.readFileSync(path.join(dir, 'host-only-native-5.5.7.mjs'), 'utf8');
const qualified = patchHostOnly('const FLAG_HOST_SYNC_ONLY = true;\n' + pristine);
assert.deepEqual(qualified.missing, []);
const source = qualified.next;
assert(hostOnlyPatched(source));
assert.equal(patchHostOnly(source).next, source);
assert.equal(restoreHostOnly(source), 'const FLAG_HOST_SYNC_ONLY = true;\n' + pristine);
assert(patchHostOnly(source.replace('hostSyncOnly = false', 'hostSyncOnly = true')).missing.length);
assert(patchHostOnly('const FLAG_HOST_SYNC_ONLY = true;\n' + pristine + pristine).missing.length);
assert(patchHostOnly('const FLAG_HOST_SYNC_ONLY = true;\n' + pristine.replace('const okApplied =', 'let okApplied =')).missing.length);
const section = (start, end) => source.slice(source.indexOf(start), source.indexOf(end, source.indexOf(start)));
const wire = section('function wirePlugin(', '// ── step: wire the Codex host');
const sync = section('export function syncHostsAfterUpdate(', '/**\n * The ONE host-convergence entry').replace('export ', '');
const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'brain-host-only-proof-'));
let cases = 0;
function run(options = {}) {
  const home = fs.mkdtempSync(path.join(sandbox, 'home-'));
  const activePath = path.join(home, 'active.json');
  fs.writeFileSync(activePath, JSON.stringify({ version: options.version || '5.5.7', generation: 66 }));
  fs.mkdirSync(path.join(home, 'plugin/scripts'), { recursive: true });
  fs.writeFileSync(path.join(home, 'plugin/scripts/update-apply.mjs'), 'fixture');
  const events = [], native = [];
  const plugin = { installed: true, managed: true, installPath: '/fixture/plugin', version: options.claudeVersion || '5.5.7' };
  const transaction = { identity: { version: '5.5.7' }, entry: '/fixture/console',
    activate() { events.push('activate'); if (options.changeAtActivate) fs.writeFileSync(activePath, '{"version":"5.5.8"}'); },
    rollback() { events.push('rollback'); }, commit() { events.push('commit'); } };
  const context = {
    fs, path, os, process: { execPath: '/fixture/node', env: {} }, PACKAGE_VERSION: '5.5.7', REPO_ROOT: home,
    resolvedKbDir: () => home, step() {}, info() {}, warn() {}, ok() {},
    c: { bold: x => x, green: x => x, dim: x => x }, shippedHookHandlerCounts: () => ({ claude: 13 }),
    waitForHostCli: () => ({ present: true }), claudePluginStatus: () => ({ ...plugin }),
    inspectPluginShellBoundary: () => ({ known: true, changed: false, paths: [], restartRequired: false }),
    tryHostCli(name, args) { native.push([name, args]); return true; },
    claudeInstalledHookRetirementStatus: () => ({ ok: !options.staleHooks, registrations: [] }),
    versionSatisfies: (a, b) => a >= b, claudeProjectInstalls: () => [],
    acquireHostConvergenceLock() { events.push('lock'); return { acquired: !options.lockBusy, error: 'busy', release() { events.push('release'); } }; },
    beginConsoleRuntimeTransaction() { events.push('stage'); return transaction; },
    retireManagedHookRegistrations() { events.push('retire'); return {}; },
    wireCodexHost() { events.push('codex-host'); return { host: true, action: 'unchanged' }; },
    wireCodexPlugin() { events.push('codex-plugin'); return { action: options.codexFailure ? 'failed' : 'unchanged', version: '5.5.7' }; },
    spawnSync(bin, args) {
      native.push([bin, args]);
      if (options.changeAtDoctor) fs.writeFileSync(activePath, '{"version":"5.5.8"}');
      return { status: options.doctorStatus ?? 0 };
    },
    prunePluginGenerations() { events.push('prune'); return { removed: [], retired: [] }; },
    consoleRestartState: () => ({ state: 'ready' }),
    classifyHostConvergence: () => ({ healthy: true }), hostRestartIsOnlyGap: () => false,
    hostFailureReason: () => 'native host failed', replaceStaleConsoles() { throw Error('unexpected Console replacement'); },
  };
  const result = vm.runInNewContext(wire + '\n' + sync + '\nsyncHostsAfterUpdate(REPO_ROOT, { brainHome: REPO_ROOT, sourceRoot: REPO_ROOT, hostSyncOnly: ' + (options.hostOnly !== false) + ' })', context);
  const receiptPath = path.join(home, 'host-convergence.json');
  cases++;
  return { result, events, native, receipt: fs.existsSync(receiptPath) ? JSON.parse(fs.readFileSync(receiptPath)) : null };
}
try {
  // Full host producer plus native doctor/boot boundaries uses one exact helper closure.
  const closure = fs.mkdtempSync(path.join(sandbox, 'closure-'));
  const installer = path.join(closure, 'bin/install.mjs');
  fs.mkdirSync(path.dirname(installer)); fs.mkdirSync(path.join(closure, 'scripts'));
  fs.mkdirSync(path.join(closure, 'plugin/scripts'), { recursive: true });
  fs.writeFileSync(installer, source + fs.readFileSync(path.join(dir, 'native-4.7.22/installer.mjs'), 'utf8'));
  const helpers = {
    'scripts/codex-fresh-host-proof.mjs': 'fresh-proof-native-4.5.8.mjs',
    'scripts/codex-hook-trust.mjs': 'native-4.7.21/scripts/codex-hook-trust.mjs',
    'scripts/codex-hook-trust-reconcile.mjs': 'native-4.7.21/scripts/codex-hook-trust-reconcile.mjs',
    'scripts/codex-boot-surface-proof.mjs': 'native-4.7.22/scripts/codex-boot-surface-proof.mjs',
    'plugin/scripts/entrypoint.mjs': 'native-4.7.21/plugin/scripts/entrypoint.mjs',
    'plugin/scripts/host-shell-boundary.mjs': 'native-4.7.22/plugin/scripts/host-shell-boundary.mjs',
  };
  for (const [relative, fixture] of Object.entries(helpers)) {
    const body = fs.readFileSync(path.join(dir, fixture), 'utf8');
    fs.writeFileSync(path.join(closure, relative), relative.endsWith('codex-fresh-host-proof.mjs') ? patchSource(body).next : body);
  }
  assert.equal(preflight([installer]).ok, true, 'previous boot helper closure remains supported');
  const shell = path.join(closure, 'plugin/scripts/host-shell-boundary.mjs');
  fs.writeFileSync(shell, fs.readFileSync(path.join(dir, 'host-shell-native-5.5.7.mjs')));
  assert.equal(preflight([installer]).ok, true, 'exact current native boot helper closure is qualified');
  fs.appendFileSync(shell, '\n// unknown drift');
  assert.equal(preflight([installer]).ok, false, 'unknown native helper drift remains refused');
  fs.rmSync(closure, { recursive: true });
  const good = run();
  assert.equal(good.result.ok, true);
  assert.deepEqual(good.events, ['lock', 'stage', 'codex-host', 'codex-plugin', 'activate', 'commit', 'release']);
  assert.deepEqual(good.native.map(x => Array.from(x[1])), [[path.join(sandbox, fs.readdirSync(sandbox)[0], 'plugin/scripts/update-apply.mjs'), '--doctor']]);
  assert.equal(good.receipt.hosts.claude.state, 'ready');
  assert.equal(good.receipt.hosts.codex.state, 'ready');
  assert.equal(good.receipt.desiredVersion, '5.5.7');
  const normal = run({ hostOnly: false });
  assert.equal(normal.result.ok, true);
  assert(normal.events.includes('prune') && normal.events.includes('retire'));
  assert.deepEqual(Array.from(normal.native.at(-1)[1]).slice(1), ['--auto', '--expected-version', '5.5.7']);
  assert(normal.native.some(([name, args]) => name === 'claude' && args.includes('marketplace')));
  for (const version of ['5.5.6', '5.5.8', '']) {
    const r = run({ version: version || 'unknown' });
    assert.equal(r.result.ok, false); assert.equal(r.receipt, null);
    assert.deepEqual(r.events, ['lock', 'release']); assert.equal(r.native.length, 0);
  }
  const busy = run({ lockBusy: true });
  assert.equal(busy.result.ok, false); assert.deepEqual(busy.events, ['lock']);
  for (const options of [{ doctorStatus: 1 }, { changeAtDoctor: true }, { changeAtActivate: true }]) {
    const r = run(options); assert.equal(r.result.ok, false); assert.equal(r.receipt, null);
    assert(r.events.includes('rollback') && r.events.at(-1) === 'release');
    assert(!r.events.includes('prune')); assert(!r.native.some(([name]) => name === 'claude'));
  }
  for (const options of [{ claudeVersion: '5.5.6' }, { claudeVersion: '5.5.8' }, { staleHooks: true }, { codexFailure: true }]) {
    const r = run(options); assert.equal(r.result.ok, false);
    if (options.claudeVersion) assert.equal(r.result.results.claude.action, 'verification-failed');
    assert.equal(r.receipt.hosts[options.codexFailure ? 'codex' : 'claude'].state, 'failed');
    assert.equal(r.events.at(-1), 'release');
    assert(!r.native.some(([name]) => name === 'claude'));
  }
  // Execute the exact CLI branch with hostile catalog/UI functions: it may only call native convergence.
  const start = source.indexOf('  if (FLAG_HOST_SYNC_ONLY) {');
  const branch = source.slice(start, source.indexOf('\n  }', start) + 4);
  for (const success of [true, false]) {
    const seen = [];
    const ctx = { FLAG_HOST_SYNC_ONLY: true, kbDir: '/existing', c: { dim: x => x }, info() {}, warn() {}, process: {},
      convergeHostsAfterUpdate: async (dir, options) => { seen.push([dir, options.hostSyncOnly]); return { ok: success, error: 'fixture refusal' }; },
      applyManagedCatalogUpdate() { throw Error('catalog changed'); }, refreshManagedRouterDefault() { throw Error('router changed'); },
      offerLaunchConsole() { throw Error('UI opened'); } };
    await vm.runInNewContext('(async () => {' + branch + '})()', ctx);
    assert.deepEqual(seen, [['/existing', true]]); assert.equal(ctx.process.exitCode, success ? 0 : 1); cases++;
  }
  console.log(JSON.stringify({ cases, passed: true, scope: 'Actual native producer bodies in disposable fixture; no installed or runtime operation' }));
} finally { fs.rmSync(sandbox, { recursive: true, force: true }); }
