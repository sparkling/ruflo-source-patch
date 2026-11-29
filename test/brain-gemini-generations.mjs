import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { brainGeminiGenerations } from '../lib/brain-gemini-generations/runtime.mjs';
import { historicalPatchSource as patchSource, reverse, historicalIsPatched as isPatched, discover, boundary, MARKER,
  REGISTRY_START, REGISTRY_END, PRUNER_START, PRUNER_END } from '../lib/brain-gemini-generations/patcher.mjs';

const repo = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const published = path.join(repo, '.local/upgrade-audit-20261129');
const candidates = discover();
const brainFile = process.env.RSP_GEMINI_GENERATIONS_BRAIN
  || [path.join(published, 'brain/package-5.4.1/package/bin/install.mjs'), ...candidates.filter(f => f.endsWith('/bin/install.mjs'))]
    .find(f => fs.existsSync(f) && !patchSource(fs.readFileSync(f, 'utf8')).missing.length);
const geminiFile = process.env.RSP_GEMINI_GENERATIONS_HOST
  || [path.join(published, 'gemini/package/bundle/chunk-OGIQ2DJJ.js'), ...candidates.filter(f => f.endsWith('.js'))]
    .find(f => fs.existsSync(f) && !patchSource(fs.readFileSync(f, 'utf8')).missing.length);
assert(brainFile && geminiFile, 'reviewed native Brain and Gemini installed source required');
const brain = reverse(fs.readFileSync(brainFile, 'utf8'));
const gemini = reverse(fs.readFileSync(geminiFile, 'utf8'));
const patchedBrain = patchSource(brain), patchedGemini = patchSource(gemini);
const legacyGuard = '    if (!leaseCapable && now() - orphanedAt < graceMs) continue;';
const modernGuard = `    if (!leaseCapable) {
      if (now() - orphanedAt < graceMs) continue;
      cleanupBlocked.push({ version: candidate.version, reason: 'legacy generation has no liveness lease; refusing destructive cleanup' });
      continue;
    }`;
assert(brain.includes(modernGuard) !== brain.includes(legacyGuard), 'one reviewed legacy-retention profile');
const peerBrain = brain.includes(modernGuard) ? brain.replace(modernGuard, legacyGuard) : brain.replace(legacyGuard, modernGuard);
for (const [label, source, result] of [['Brain', brain, patchedBrain],
  ['Brain reviewed peer', peerBrain, patchSource(peerBrain)], ['Gemini', gemini, patchedGemini]]) {
  assert.deepEqual(result.missing, [], label);
  assert(isPatched(result.next), label);
  assert.equal(patchSource(result.next).next, result.next, label + ' idempotent');
  assert.equal(reverse(result.next), source, label + ' exact reversal');
}
assert(patchSource(brain.replace("if (state !== 'dead')", "if (state === 'unknown')")).missing.length);
const nativeRegistry = boundary(gemini, REGISTRY_START, REGISTRY_END);
assert(patchSource(gemini.replace(nativeRegistry, nativeRegistry.replace('this.config.isTrustedFolder()', 'true'))).missing.length);
assert(patchSource(brain + '\n' + PRUNER_START).missing.length, 'ambiguous boundary refuses');
assert(patchSource(patchedGemini.next.replace('rspBrainGenerations.acquire(this.entries)', 'rspBrainGenerations.acquire([])')).missing.length);

const fixture = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'brain-gemini-generations-')));
const pluginParent = path.join(fixture, '.claude/plugins/cache/ruvnet-brain/ruvnet-brain');
const settingsFile = path.join(fixture, '.gemini/settings.json');
const registryFile = path.join(fixture, '.claude/plugins/installed_plugins.json');
const hosts = new Set(), children = [];
const hashes = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
function write(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, typeof data === 'string' ? data : JSON.stringify(data), { mode: 0o600 });
}
function generation(name, modern = true) {
  const root = path.join(pluginParent, name);
  write(path.join(root, '.claude-plugin/plugin.json'), { name: 'ruvnet-brain', version: name });
  write(path.join(root, 'scripts/hook-shim.mjs'), `process.stdout.write(${JSON.stringify(name)});`);
  write(path.join(root, '.orphaned_at'), '1');
  if (modern) fs.mkdirSync(path.join(root, '.in_use'));
  return root;
}
const hook = root => ({ type: 'command', name: 'native-brain', command: 'node "${CLAUDE_PLUGIN_ROOT}/scripts/hook-shim.mjs" session-start',
  env: { RUVNET_HOOK_HOST: 'gemini', CLAUDE_PLUGIN_ROOT: root } });
function select(root) {
  write(registryFile, { plugins: { 'ruvnet-brain@ruvnet-brain': [{ scope: 'user', installPath: root }] } });
  write(settingsFile, { hooks: { SessionStart: [{ hooks: [hook(root)] }] }, security: { fixture: 'unchanged' } });
}
const ps = (command, args, options) => {
  if (command === 'ps' && args.includes('-U')) {
    if (!hosts.size) return { status: 0, stdout: '', stderr: '' };
    return spawnSync('ps', ['-p', [...hosts].join(','), '-o', 'pid=', '-o', 'lstart=', '-o', 'command='], options);
  }
  return spawnSync(command, args, options);
};
const prunerStart = patchedBrain.next.indexOf('// ' + MARKER);
const prunerEnd = patchedBrain.next.indexOf(PRUNER_END, prunerStart);
const prunerCode = patchedBrain.next.slice(prunerStart, prunerEnd).replace('export function prunePluginGenerations', 'function prunePluginGenerations');
const makePruner = (run = ps) => new Function('fs', 'path', 'os', 'crypto', 'spawnSync', 'process', 'dirBytes',
  prunerCode + '\nreturn { prunePluginGenerations, pluginProcessIdentity };')(
  fs, path, { ...os, homedir: () => fixture }, crypto, run, process, () => 0);
const native = makePruner();
const prune = (api = native) => api.prunePluginGenerations({ registryPath: registryFile, apply: true, graceMs: 0 });

// The actual published HookRegistry class executes with inert config/trust dependencies.
// Only its generated hook target is synthetic; no provider, MCP, hook body or user profile runs.
const hostFile = path.join(fixture, 'node_modules/@google/gemini-cli/bundle/gemini.js');
const hostClass = boundary(patchedGemini.next, REGISTRY_START, REGISTRY_END);
write(path.join(fixture, 'package.json'), { type: 'module' });
write(hostFile, `import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os';
import { spawnSync } from 'node:child_process';
${brainGeminiGenerations.toString()}
const home = process.argv[2];
const rspBrainGenerations = brainGeminiGenerations({ fs, path, os: { ...os, homedir: () => home }, spawnSync, process });
const ConfigSource = { Runtime:'runtime', Project:'project', User:'user', System:'system', Extensions:'extensions' };
const HOOKS_CONFIG_FIELDS = [], HookEventName = { SessionStart:'SessionStart' };
const debugLogger = { debug(){}, log(){}, warn(...args){ process.send({ warning: args.map(String) }); } };
const coreEvents = { emitFeedback(){} }; class TrustedHooksManager { getUntrustedHooks(){return [];} }
${hostClass}
const loaded = JSON.parse(fs.readFileSync(path.join(home, '.gemini/settings.json'), 'utf8'));
const config = { getHooks:()=>loaded.hooks, getProjectHooks:()=>null, isTrustedFolder:()=>process.argv[3] !== 'untrusted', getExtensions:()=>[], getDisabledHooks:()=>[] };
const registry = new HookRegistry(config);
process.on('message', async message => {
  if (message === 'initialize') { await registry.initialize(); process.send({ initialized:true, hooks:registry.getAllHooks().length }); }
  if (message === 'hook') {
    const root = loaded.hooks.SessionStart[0].hooks[0].env.CLAUDE_PLUGIN_ROOT;
    const result = spawnSync(process.execPath, [path.join(root, 'scripts/hook-shim.mjs')], { encoding:'utf8' });
    process.send({ hook:result.stdout, status:result.status });
  }
  if (message === 'exit') process.exit(0);
});
process.send({ loaded:true });
`);
const check = spawnSync(process.execPath, ['--check', hostFile], { encoding: 'utf8' });
assert.equal(check.status, 0, check.stderr);
function next(child, key) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { child.off('message', receive); reject(Error('fixture timed out: ' + key)); }, 5000);
    const receive = message => {
      if (!Object.hasOwn(message, key)) return;
      clearTimeout(timer); child.off('message', receive); resolve(message);
    };
    child.on('message', receive);
  });
}
async function host(mode = 'trusted', initialize = true) {
  const child = spawn(process.execPath, [hostFile, fixture, mode], { stdio: ['ignore', 'pipe', 'pipe', 'ipc'] });
  children.push(child); hosts.add(child.pid);
  let errors = ''; child.stderr.on('data', chunk => { errors += chunk; });
  child.on('error', error => { errors += error.message; });
  await next(child, 'loaded');
  if (initialize) { const ready = next(child, 'initialized'); child.send('initialize'); await ready; }
  child.fixtureErrors = () => errors;
  return child;
}
async function stop(child) {
  const exited = new Promise(resolve => child.once('exit', (code, signal) => resolve({ code, signal })));
  child.send('exit'); const result = await exited; hosts.delete(child.pid);
  assert.deepEqual(result, { code: 0, signal: null }, child.fixtureErrors());
}
async function call(child, expected) {
  const output = next(child, 'hook'); child.send('hook');
  assert.deepEqual(await output, { hook: expected, status: 0 });
}
try {
  const a = generation('A'), b = generation('B'), c = generation('C');
  select(a); const first = await host();
  const aLease = path.join(a, '.in_use', 'gemini-' + first.pid + '.json');
  const lease = JSON.parse(fs.readFileSync(aLease, 'utf8'));
  assert.equal(native.pluginProcessIdentity(lease), 'live', 'actual native PID-incarnation matches');
  select(b); const second = await host();
  select(c); const settingsHash = hashes(settingsFile), registryHash = hashes(registryFile);
  const settingsMode = fs.statSync(settingsFile).mode;
  assert.deepEqual(prune().removed, [], 'two live cached hook generations retained');
  await call(first, 'A'); await call(second, 'B');
  const unrelated = generation('unused');
  assert(prune().removed.includes('unused'), 'known leased hosts do not disable unrelated cleanup');
  assert(!fs.existsSync(unrelated));
  assert.equal(hashes(settingsFile), settingsHash); assert.equal(hashes(registryFile), registryHash);
  assert.equal(fs.statSync(settingsFile).mode, settingsMode, 'configuration and permissions unchanged');
  await stop(first);
  assert(!fs.existsSync(aLease), 'graceful exit removes only its lease');
  assert(prune().removed.includes('A')); assert(fs.existsSync(b)); await call(second, 'B');
  await stop(second); assert(prune().removed.includes('B'));

  const race = generation('config-read-race');
  select(race); const waiting = await host('trusted', false); // Already read old config, no lease yet.
  select(c); let result = prune();
  assert(fs.existsSync(race)); assert(result.cleanupBlocked.some(r => /no complete exact-generation lease/.test(r.reason)));
  const titled = makePruner((command, args, options) => {
    const value = ps(command, args, options);
    return args.includes('-U') ? { ...value, stdout: value.stdout.replace(/^(\s*\d+\s+.{24}\s+).+$/gm, '$1gemini --fixture') } : value;
  });
  assert(prune(titled).cleanupBlocked.some(r => /no complete exact-generation lease/.test(r.reason)), 'Gemini process title retains unknown host');
  const ready = next(waiting, 'initialized'); waiting.send('initialize'); await ready;
  assert(fs.existsSync(race)); assert.deepEqual(prune().removed, []); await call(waiting, 'config-read-race');
  await stop(waiting); assert(prune().removed.includes('config-read-race'));

  const unknown = generation('unknown-predecessor');
  select(unknown); const unleased = await host('untrusted');
  select(c); assert(!prune().removed.includes('unknown-predecessor'));
  assert.deepEqual(fs.readdirSync(path.join(unknown, '.in_use')), [], 'untrusted native hooks were not leased');
  await stop(unleased); assert(prune().removed.includes('unknown-predecessor'));

  const legacy = generation('legacy', false);
  select(legacy); const legacyHost = await host(); select(c);
  assert(!fs.existsSync(path.join(legacy, '.in_use')), 'legacy is never made lease-capable');
  assert(!prune().removed.includes('legacy')); await stop(legacyHost);
  assert(!prune().removed.includes('legacy'), 'native legacy protection survives host exit');

  const stale = generation('stale-pid');
  write(path.join(stale, '.in_use/dead.json'), { pid: process.pid, procStart: 'not this PID incarnation' });
  assert.equal(native.pluginProcessIdentity({ pid: process.pid, procStart: 'not this PID incarnation' }), 'dead');
  assert(prune().removed.includes('stale-pid'), 'native reused-PID semantics retained');
  const malformed = generation('malformed');
  write(path.join(malformed, '.in_use/bad.json'), '{');
  assert(!prune().removed.includes('malformed'));
  const ambiguous = generation('ambiguous');
  write(path.join(ambiguous, '.in_use/ambiguous.json'), { pid: process.pid, procStart: 'unknown' });
  result = native.prunePluginGenerations({ registryPath: registryFile, apply: true, graceMs: 0, processIdentity: () => 'unknown' });
  assert(!result.removed.includes('ambiguous'));

  const registered = generation('gemini-only');
  write(settingsFile, { hooks: { SessionStart: [{ hooks: [hook(registered)] }] } });
  assert(!prune().removed.includes('gemini-only'), 'current Gemini root protected independently of Claude registry');
  select(c);
  const change = generation('changed-during-census');
  let changed = false;
  const racing = makePruner((command, args, options) => {
    const result = ps(command, args, options);
    if (args.includes('-U') && !changed) { changed = true; write(settingsFile, { hooks: { SessionStart: [{ hooks: [hook(change)] }] } }); }
    return result;
  });
  assert(!prune(racing).removed.includes('changed-during-census'));
  select(c);
  const failedCensus = generation('unknown-hosts');
  const unavailable = makePruner((command, args, options) => args.includes('-U')
    ? { status: 1, stdout: '', stderr: 'fixture unavailable' } : ps(command, args, options));
  assert(!prune(unavailable).removed.includes('unknown-hosts'));
  assert(fs.existsSync(failedCensus));
  const api = brainGeminiGenerations({ fs, path, os: { ...os, homedir: () => fixture }, spawnSync, process });
  const conflict = generation('conflicting-lease');
  const conflictFile = path.join(conflict, '.in_use', 'gemini-' + process.pid + '.json');
  write(conflictFile, '{unverified original'); const conflictHash = hashes(conflictFile);
  assert.throws(() => api.acquire([{ enabled: true, config: hook(conflict) }]));
  assert.equal(hashes(conflictFile), conflictHash, 'unverified existing lease is never replaced');
  const link = path.join(pluginParent, 'linked-root'); fs.symlinkSync(c, link, 'dir');
  assert.throws(() => api.acquire([{ enabled: true, config: hook(link) }]));
  assert.deepEqual(fs.readdirSync(path.join(c, '.in_use')), [], 'symlink root cannot receive a lease');
  const foreign = path.join(fixture, 'foreign');
  assert.throws(() => api.acquire([{ enabled: true, config: hook(foreign) }]));
  assert(!fs.existsSync(foreign), 'foreign root is not created');
  console.log('brain-gemini-generations: exact native boundaries, two live hosts, configuration races, legacy and PID-incarnation lifecycle passed');
} finally {
  for (const child of children) if (child.exitCode === null && child.signalCode === null) {
    try { await stop(child); } catch { child.kill('SIGTERM'); }
  }
  fs.rmSync(fixture, { recursive: true, force: true });
}
