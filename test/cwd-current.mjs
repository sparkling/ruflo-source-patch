// Current-release project-root regressions that do not fit the older broad fixtures.
// Uses pristine installed vendor bytes, applies the real CLI, executes generated
// helpers/permission paths, and mutation-tests fail-honest replace-all status.

import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { nativeVectorStorageSatisfied, nativeVectorCoreSatisfied, WITHDRAWN_VECTOR_ENTRIES } from '../lib/cwd/native-vector-storage.mjs';
import {
  REPO, findVendorRootWith, findVendorFile, pristineBytes,
} from './fixtures.mjs';

const SB = process.argv[2];
const HOME = path.join(SB, 'home');
const NPX = path.join(SB, 'npx');
const NM = path.join(NPX, 'current', 'node_modules');
const CLI = path.join(NM, '@claude-flow', 'cli');
const AGENTDB = path.join(NM, 'agentdb');
const SOURCE = process.env.RSP_CURRENT_CWD_ROOT || findVendorRootWith('dist/src/permission/permission-audit.js', [
  "swarmDir ?? path.join(process.cwd(), '.swarm')",
]);
const REL = {
  permission: 'dist/src/permission/permission-audit.js',
  helpers: 'dist/src/init/helpers-generator.js',
  statusline: 'dist/src/init/statusline-generator.js',
  swarm: 'dist/src/commands/swarm.js',
  neural: 'dist/src/commands/neural.js',
  hooks: 'dist/src/mcp-tools/hooks-tools.js',
};
const AGENT_REL = {
  core: 'dist/src/core/AgentDB.js',
  ruvector: 'dist/src/backends/ruvector/RuVectorBackend.js',
};
const CURRENT_HOOKS_SOURCE = [
  "import { mkdirSync, writeFileSync, existsSync, readFileSync } from 'fs';",
  "import * as nodeFs from 'fs';",
  "import * as pathMod from 'path';",
  "import { join, resolve } from 'path';",
  "import { getProjectCwd } from './types.js';",
  "const memoryPath = pathMod.resolve(process.cwd(), '.swarm', 'memory.db');",
  'export async function endSession(saveState, sessionId, duration, currentActivity) {',
  '    const daemonStopped = true;',
  "    const sessionPersistence = { controller: 'fixture', persisted: true };",
  '    const allEntries = [];',
  '    const agentCount = 0;',
  '    const trajectoryCount = 0;',
  '    let insightCount = 0;',
  '    const summary = {};',
  "    const insightsPath = resolve(join('.claude-flow', 'data', 'pending-insights.jsonl'));",
  '    if (existsSync(insightsPath)) insightCount = readFileSync(insightsPath).length;',
  '    const observed = pathMod.resolve(process.cwd(), \'.swarm\', \'observed.json\');',
  '    const activity = loadSessionActivity(session, endedAt);',
  '    void memoryPath; void observed; void summary; void currentActivity;',
  '    const router = { VectorDb: class VectorDb {} };',
  '                const db = new router.VectorDb({',
  '                    dimensions: 384,',
  '                    distanceMetric: "cosine",',
  '                });',
  '    void db;',
  '        return {',
  '            sessionId,',
  '            duration,',
  "            statePath: saveState ? `.claude/sessions/${sessionId}.json` : undefined,",
  '            daemon: { stopped: daemonStopped },',
  "            sessionPersistence: sessionPersistence || { controller: 'none', persisted: false },",
  '            summary: {',
  '                tasksExecuted: activity.tasksCompleted,',
  '                filesModified: activity.editsRecorded,',
  '                agentsSpawned: agentCount,',
  '                pendingInsights: insightCount,',
  '                memoryEntries: allEntries.length,',
  '            },',
  '            learningUpdates: {',
  '                patternsLearned: activity.patternsLearned,',
  '                trajectoriesRecorded: trajectoryCount,',
  '            },',
  '        };',
  '}',
].join('\n');
const env = {
  ...process.env,
  RUFLO_SOURCE_PATCH_HOME: HOME,
  RUFLO_NPX_ROOT: NPX,
  RUFLO_GLOBAL_ROOT: path.join(SB, 'global'),
  RSP_NO_HOST_AUTO_UPDATE: '1',
  RSP_NO_LAUNCHCTL: '1',
};
const cli = (args) => spawnSync(process.execPath, [path.join(REPO, 'bin', 'cli.mjs'), ...args], {
  env, encoding: 'utf8',
});
const out = (run) => `${run.stdout || ''}${run.stderr || ''}`;
const fail = (message) => { console.error(`\n✘ ${message}`); process.exit(1); };
const read = (key) => fs.readFileSync(path.join(CLI, REL[key]), 'utf8');
const readAgent = (key) => fs.readFileSync(path.join(AGENTDB, AGENT_REL[key]), 'utf8');

function reset() {
  fs.rmSync(SB, { recursive: true, force: true });
  fs.mkdirSync(path.join(HOME, '.claude'), { recursive: true });
  fs.writeFileSync(path.join(HOME, '.claude', 'settings.json'), '{}\n');
  fs.mkdirSync(path.join(CLI, 'dist', 'src'), { recursive: true });
  fs.writeFileSync(path.join(CLI, 'package.json'), JSON.stringify({
    name: '@claude-flow/cli', type: 'module', version: 'fixture',
  }));
  fs.mkdirSync(AGENTDB, { recursive: true });
  fs.writeFileSync(path.join(AGENTDB, 'package.json'), JSON.stringify({
    name: 'agentdb', type: 'module', version: 'fixture',
  }));
  for (const rel of Object.values(REL)) {
    const destination = path.join(CLI, rel);
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    if (rel === REL.hooks) {
      fs.writeFileSync(destination, CURRENT_HOOKS_SOURCE);
    } else {
      const source = path.join(SOURCE, '@claude-flow', 'cli', rel);
      fs.writeFileSync(destination, pristineBytes(source));
    }
  }
  if (read('helpers').includes("from './pinning.js'")) fs.writeFileSync(path.join(CLI,'dist/src/init/pinning.js'),
    pristineBytes(path.join(SOURCE,'@claude-flow/cli/dist/src/init/pinning.js')));
  for (const rel of Object.values(AGENT_REL)) {
    const destination = path.join(AGENTDB, rel);
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    fs.writeFileSync(destination, pristineBytes(findVendorFile(SOURCE, `agentdb/${rel}`)));
  }
}

reset();
const upstreamAgent = Object.fromEntries(Object.keys(AGENT_REL).map(key => [key, readAgent(key)]));
const installed = cli(['cwd', 'install']);
if (installed.status !== 0) fail(`current cwd anchors did not install:\n${out(installed)}`);
const status = cli(['cwd', 'status']);
if (status.status !== 0 || !/✔\s+cwd\s+\d+\/\d+ file\(s\) satisfied/.test(out(status))) {
  fail(`current cwd target did not report complete satisfaction:\n${out(status)}`);
}

for (const key of ['permission', 'helpers', 'swarm', 'neural']) {
  const checked = spawnSync(process.execPath, ['--check', path.join(CLI, REL[key])], { encoding: 'utf8' });
  if (checked.status !== 0) fail(`${key} output does not parse:\n${out(checked)}`);
}
for (const key of Object.keys(AGENT_REL)) {
  const checked = spawnSync(process.execPath, ['--check', path.join(AGENTDB, AGENT_REL[key])], { encoding: 'utf8' });
  if (checked.status !== 0) fail(`AgentDB ${key} output does not parse:\n${out(checked)}`);
}

const agentCore = readAgent('core');
const nativeCore = nativeVectorCoreSatisfied(agentCore);
const agentBackend = readAgent('ruvector');
for (const key of Object.keys(AGENT_REL)) {
  if (readAgent(key) !== upstreamAgent[key]) fail(`AgentDB ${key} upstream storage behavior was changed`);
}

const hooks = read('hooks');
for (const stale of [
  "statePath: saveState ? `.claude/sessions/${sessionId}.json` : undefined,",
  "const insightsPath = resolve(join('.claude-flow', 'data', 'pending-insights.jsonl'));",
  "process.cwd(), '.swarm'",
]) {
  if (hooks.includes(stale)) fail(`current hooks build retains stale session state behavior: ${stale}`);
}
for (const required of [
  "const stateDir = join(__rufloResolveRoot(getProjectCwd()), '.claude', 'sessions');",
  "const routerStateDir = join(__rufloResolveRoot(getProjectCwd()), '.swarm');",
  "storagePath: join(routerStateDir, 'ruvector-router.db'),",
  'const sessionSummary = {',
  'return { ...snapshot, statePath };',
]) {
  if (!hooks.includes(required)) fail(`current hooks build missed the 3.38.16 repair: ${required}`);
}
if (hooks.includes('const db = new router.VectorDb({\n                    dimensions: 384')) {
  fail('semantic router still relies on RuVector\'s cwd-relative default storage path');
}
const hooksChecked = spawnSync(process.execPath, ['--check', path.join(CLI, REL.hooks)], { encoding: 'utf8' });
if (hooksChecked.status !== 0) fail(`current hooks output does not parse:\n${out(hooksChecked)}`);
const hooksFile = path.join(CLI, REL.hooks);
fs.writeFileSync(hooksFile, hooks.replace('        return { ...snapshot, statePath };', '        return snapshot;'));
if (cli(['cwd', 'status']).status === 0 || cli(['monitor', 'check']).status === 0) {
  fail('mutated 3.38.16 session snapshot still passed status or monitor check');
}
fs.writeFileSync(hooksFile, hooks);

const project = path.join(SB, 'project');
const deep = path.join(project, 'src', 'deep');
fs.mkdirSync(path.join(project, '.git'), { recursive: true });
fs.mkdirSync(path.join(project, '.claude-flow'), { recursive: true });
fs.mkdirSync(deep, { recursive: true });
const projectReal = fs.realpathSync(project);
// 3.56 extracted the resolver; its default caller must still supply the project root.
{
  const { ENTRIES, composeCliContribution } = await import('../lib/cwd/patch-library.mjs');
  const delegate = "import { resolveMemoryRoot } from './memory-root.js';\nlet _memoryRootCache;\nexport function root() { _memoryRootCache = resolveMemoryRoot(process.cwd()); return _memoryRootCache; }";
  const composed = composeCliContribution(delegate, ENTRIES.filter(e => e.id === 'cwd/memory-root-delegate'));
  if (composed.missing.length || composed.applied.length !== 1) fail('extracted memory-root caller not patched');
  const folder = path.join(SB, 'delegate'); fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(path.join(folder, 'package.json'), '{"type":"module"}');
  fs.writeFileSync(path.join(folder, 'memory-root.js'), 'export const resolveMemoryRoot = cwd => cwd;');
  fs.writeFileSync(path.join(folder, 'initializer.mjs'), composed.next);
  const run = spawnSync(process.execPath, ['--input-type=module', '-e',
    `import { root } from ${JSON.stringify(pathToFileURL(path.join(folder, 'initializer.mjs')).href)}; console.log(root());`],
    { cwd: deep, encoding: 'utf8' });
  if (run.status !== 0 || run.stdout.trim() !== projectReal) fail(`extracted memory root escaped project: ${out(run)}`);
}

// Run both exact hooks constructor shapes. HZ's retained3.32.9 uses twelve
// spaces, while current releases use sixteen; indentation is literal data for
// the patcher, and both must anchor persistent router state at the project root.
const { FRAGMENTS } = await import('../lib/cwd/patch-library.mjs');
for (const width of [12, 16]) {
  const indent = ' '.repeat(width);
  const variant = CURRENT_HOOKS_SOURCE.replace(
    '                const db = new router.VectorDb({\n                    dimensions: 384,',
    `${indent}const db = new router.VectorDb({\n${indent}    dimensions: 384,`);
  fs.writeFileSync(hooksFile, variant);
  const installedVariant = cli(['cwd', 'install']);
  if (installedVariant.status !== 0) fail(`hooks indentation ${width} did not install:\n${out(installedVariant)}`);
  const patchedVariant = read('hooks');
  if (!patchedVariant.includes(`${indent}    storagePath: join(routerStateDir, 'ruvector-router.db'),`))
    fail(`hooks indentation ${width} omitted persistent project-root storage`);
  const start = patchedVariant.indexOf('const routerStateDir =');
  const dbStart = patchedVariant.indexOf('const db = new router.VectorDb({', start);
  const end = patchedVariant.indexOf('});', dbStart) + 3;
  const constructor = patchedVariant.slice(start, end);
  const routerRunner = path.join(SB, `router-${width}.mjs`);
  fs.writeFileSync(routerRunner, `import assert from 'node:assert/strict';
import { join } from 'node:path';
import { mkdirSync } from 'node:fs';
${FRAGMENTS.req.src}
${FRAGMENTS.resolveRoot.src}
const getProjectCwd = () => process.cwd();
const router = { VectorDb: class { constructor(options) { this.options = options; } } };
${constructor}
assert.equal(db.options.storagePath, ${JSON.stringify(path.join(projectReal, '.swarm', 'ruvector-router.db'))});
assert.equal(db.options.dimensions, 384);
`);
  const run = spawnSync(process.execPath, [routerRunner], { cwd: deep, encoding: 'utf8' });
  if (run.status !== 0) fail(`hooks indentation ${width} constructor behavior failed:\n${out(run)}`);
}


// Execute both untouched upstream AgentDB layers with test doubles. This checks the
// constructor boundary that created ./ruvector.db without creating a real native
// database during the suite.
const agentStubs = {
  'dist/src/controllers/ReflexionMemory.js': 'export class ReflexionMemory { constructor() {} }\n',
  'dist/src/controllers/SkillLibrary.js': 'export class SkillLibrary { constructor() {} }\n',
  'dist/src/controllers/CausalMemoryGraph.js': 'export class CausalMemoryGraph { constructor() {} }\n',
  'dist/src/controllers/EmbeddingService.js': 'export class EmbeddingService { async initialize() {} }\n',
  'dist/src/backends/factory.js': [
    'export async function createBackend(type, config) {',
    '  globalThis.__agentdbBackendConfigs ??= [];',
    '  globalThis.__agentdbBackendConfigs.push({ type, config });',
    "  return { name: 'stub' };",
    '}',
    '',
  ].join('\n'),
};
for (const [rel, source] of Object.entries(agentStubs)) {
  const file = path.join(AGENTDB, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, source);
}
const fakeRuvector = path.join(AGENTDB, 'node_modules', 'ruvector');
fs.mkdirSync(fakeRuvector, { recursive: true });
fs.writeFileSync(path.join(fakeRuvector, 'package.json'), JSON.stringify({
  name: 'ruvector', type: 'module', exports: './index.js',
}));
fs.writeFileSync(path.join(fakeRuvector, 'index.js'), [
  'export class VectorDB {',
  '  constructor(options) { this.options = options; }',
  '  setEfSearch() {}',
  '  async len() { return 0; }',
  '}',
  '',
].join('\n'));

const behaviorRunner = path.join(NM, 'ruvector-storage-behavior.mjs');
fs.writeFileSync(behaviorRunner, [
  "import assert from 'node:assert/strict';",
  "import os from 'node:os';",
  "import fs from 'node:fs';",
  "import path from 'node:path';",
  "import { AgentDB } from './agentdb/dist/src/core/AgentDB.js';",
  "import { RuVectorBackend } from './agentdb/dist/src/backends/ruvector/RuVectorBackend.js';",
  'class TestAgentDB extends AgentDB {',
  '  async initializeDatabase() { return {}; }',
  '  async loadSchemas() {}',
  '}',
  `const configuredDb = ${JSON.stringify(path.join(project, '.swarm', 'agentdb-memory.db'))};`,
  "await new TestAgentDB({ dbPath: configuredDb, vectorBackend: 'ruvector' }).initialize();",
  "await new TestAgentDB({ dbPath: ':memory:', vectorBackend: 'ruvector' }).initialize();",
  nativeCore ? "assert.equal(globalThis.__agentdbBackendConfigs[0].config.storagePath, configuredDb + '.ruvector');"
    : 'assert.equal(globalThis.__agentdbBackendConfigs[0].config.storagePath, undefined);',
  'const memoryPath = globalThis.__agentdbBackendConfigs[1].config.storagePath;',
  'assert.equal(memoryPath, undefined);',
  ...(agentCore.includes("typeof backend.closeAsync === 'function'") ? [
    'const closing = new AgentDB(); const events = []; let finish;',
    'closing.db = { close() { events.push("database"); } };',
    'closing.vectorBackend = { flush: async () => events.push("flush"),',
    '  closeAsync: () => new Promise(resolve => { finish = resolve; events.push("async"); }),',
    '  close: () => events.push("sync") };',
    'const pending = closing.close();',
    'await new Promise(resolve => setImmediate(resolve));',
    'assert.deepEqual(events, ["flush", "async"]);',
    'finish(); await pending;',
    'assert.deepEqual(events, ["flush", "async", "database"]);',
    'events.length = 0;',
    'closing.vectorBackend.closeAsync = async () => { throw Error("fixture"); };',
    'await closing.close(); assert.deepEqual(events, ["flush", "sync", "database"]);',
    'events.length = 0; delete closing.vectorBackend.closeAsync;',
    'await closing.close(); assert.deepEqual(events, ["flush", "sync", "database"]);',
  ] : []),
  'const explicitPath = path.join(os.tmpdir(), `explicit-${process.pid}.db`);',
  "const explicit = new RuVectorBackend({ dimensions: 384, metric: 'cosine', storagePath: explicitPath });",
  'await explicit.initialize();',
  nativeVectorStorageSatisfied(agentBackend) ? 'assert.equal(explicit.db.options.storagePath, explicitPath);'
    : 'assert.equal(explicit.db.options.storagePath, undefined);',
  "const fallback = new RuVectorBackend({ dimensions: 384, metric: 'cosine' });",
  'await fallback.initialize();',
  nativeVectorStorageSatisfied(agentBackend) ? 'assert.equal(path.isAbsolute(fallback.db.options.storagePath), true);'
    : 'assert.equal(fallback.db.options.storagePath, undefined);',
  "assert.notEqual(fallback.db.options.storagePath, path.join(process.cwd(), 'ruvector.db'));",
  "if (typeof fallback.resolveStoragePath === 'function') {",
  "  const another = new RuVectorBackend({ dimensions: 384, storagePath: ':memory:' });",
  '  await another.initialize();',
  '  assert.notEqual(another.db.options.storagePath, fallback.db.options.storagePath);',
  "  const relative = new RuVectorBackend({ dimensions: 384, storagePath: 'nested/index.db' });",
  '  await relative.initialize();',
  "  assert.equal(relative.db.options.storagePath, path.resolve('nested/index.db'));",
  "  for (const storagePath of [42, '../escape.db', '/etc/forbidden.db']) {",
  '    const invalid = new RuVectorBackend({ dimensions: 384, storagePath });',
  '    await assert.rejects(invalid.initialize());',
  '  }',
  '  const dirs = [fallback.ownedTempDir, another.ownedTempDir];',
  '  fallback.removeOwnedTempDir(); another.removeOwnedTempDir();',
  '  await new Promise(resolve => setTimeout(resolve, 20));',
  '  assert(dirs.every(dir => !fs.existsSync(dir)));',
  '}',

  '',
].join('\n'));
const behavior = spawnSync(process.execPath, [behaviorRunner], { cwd: deep, encoding: 'utf8' });
if (behavior.status !== 0) fail(`AgentDB RuVector storage behavior failed:\n${out(behavior)}`);
if (fs.existsSync(path.join(deep, 'ruvector.db'))) fail('AgentDB backend created ruvector.db in the invocation directory');
if (nativeCore && nativeVectorCoreSatisfied(agentCore.replace("storagePath: dbPath === ':memory:' ? undefined : `${dbPath}.ruvector`", "storagePath: 'shared.db'"))) fail('native core mutation accepted');
if (nativeCore && nativeVectorCoreSatisfied(agentCore + '\n// unknown native source')) fail('unknown native core bytes accepted');
if (nativeVectorStorageSatisfied(agentBackend)) {
  for (const [from, to] of [
    ['return pathModule.resolve(this.config.storagePath);', "return '/fixed/index.db';"],
    ["fs.mkdtempSync(pathModule.join(os.tmpdir(), 'agentdb-ruvector-'))", "pathModule.join(os.tmpdir(), 'shared-index')"],
    ['storagePath: this.storagePath', 'storagePath: this.config.storagePath'],
    ['validatePath(this.config.storagePath);', '// validation removed'],
  ]) {
    if (!agentBackend.includes(from)) fail('native mutation anchor absent: ' + from);
    if (nativeVectorStorageSatisfied(agentBackend.replace(from, to))) fail('native mutation was accepted');
  }
}


// Permission defaults are live API behavior, not merely strings in a build.
const priorCwd = process.cwd();
process.chdir(deep);
const permission = await import(`${pathToFileURL(path.join(CLI, REL.permission)).href}?t=${Date.now()}`);
const expectedAudit = path.join(projectReal, '.swarm', 'permission-audit.jsonl');
const expectedGrants = path.join(projectReal, '.swarm', 'permissions.jsonl');
if (permission.auditLogPath() !== expectedAudit || permission.grantsPath() !== expectedGrants) {
  fail(`permission ledgers followed the nested cwd: ${permission.auditLogPath()} / ${permission.grantsPath()}`);
}
const explicitSwarm = path.join(deep, 'explicit-swarm');
if (permission.auditLogPath(explicitSwarm) !== path.join(explicitSwarm, 'permission-audit.jsonl')) {
  fail('permission patch changed an explicit caller-supplied swarm directory');
}
process.chdir(priorCwd);

// Generated helpers execute from a drifted cwd but derive their project from their
// installed .claude/helpers location. This catches a textual patch in dead generator code.
const helpers = await import(`${pathToFileURL(path.join(CLI, REL.helpers)).href}?t=${Date.now()}`);
const helperDir = path.join(project, '.claude', 'helpers');
fs.mkdirSync(helperDir, { recursive: true });
const helperEnv = { ...process.env }; delete helperEnv.CLAUDE_PROJECT_DIR;
const generated = [
  ['session-manager.cjs', helpers.generateSessionManager(), ['start']],
  ['memory-helper.cjs', helpers.generateMemoryHelper(), ['set', 'answer', '42']],
  ['cross-platform-session.cjs', helpers.generateCrossPlatformSessionManager(), ['start']],
];
for (const [name, source, args] of generated) {
  const file = path.join(helperDir, name);
  fs.writeFileSync(file, source);
  const run = spawnSync(process.execPath, [file, ...args], { cwd: deep, env: helperEnv, encoding: 'utf8' });
  if (run.status !== 0) fail(`${name} failed from nested cwd:\n${out(run)}`);
  if (source.includes('process.env.CLAUDE_PROJECT_DIR')) {
    const explicit = path.join(SB, 'explicit-helper-root', name); fs.mkdirSync(path.join(explicit, '.claude-flow'), { recursive: true });
    const pinned = spawnSync(process.execPath, [file, ...args], { cwd: deep,
      env: { ...helperEnv, CLAUDE_PROJECT_DIR: explicit }, encoding: 'utf8' });
    if (pinned.status !== 0 || !fs.existsSync(path.join(explicit, '.claude-flow/sessions/current.json')))
      fail(`${name} ignored the explicit project root:\n${out(pinned)}`);
  }
}
if (generated[0][1].includes('function assertSessionDirContained()')) {
  const flow = path.join(project, '.claude-flow'), saved = flow + '.fixture-saved';
  const outside = path.join(SB, 'outside-session-root'); fs.mkdirSync(outside);
  fs.renameSync(flow, saved); fs.symlinkSync(outside, flow, 'dir');
  try {
    const run = spawnSync(process.execPath, [path.join(helperDir, 'session-manager.cjs'), 'start'], { cwd: deep, env: helperEnv, encoding: 'utf8' });
    if (run.status === 0 || !out(run).includes('Session directory resolves outside the project')) fail('native session containment guard was bypassed');
    if (fs.readdirSync(outside).length) fail('helper wrote through a planted session-directory symlink');
  } finally { fs.unlinkSync(flow); fs.renameSync(saved, flow); }
}
for (const expected of [
  path.join(project, '.claude-flow', 'sessions', 'current.json'),
  path.join(project, '.claude-flow', 'data', 'memory.json'),
]) {
  if (!fs.existsSync(expected)) fail(`generated helper wrote no project-root artifact: ${expected}`);
}
if (fs.existsSync(path.join(deep, '.claude-flow'))) fail('generated helper leaked .claude-flow under nested cwd');

const swarm = read('swarm');
for (const raw of ["process.cwd(), '.swarm'", "process.cwd(), '.claude-flow'"]) {
  if (swarm.includes(raw)) fail(`swarm command retains raw state anchor: ${raw}`);
}
if (!swarm.includes("__rufloResolveRoot(process.cwd()), '.claude-flow'")) {
  fail('swarm status registries were not project-root anchored');
}

const neural = read('neural');
for (const raw of [
  "path.resolve(process.cwd(), '.claude-flow/neural/weft-export/sft.jsonl')",
  "path.resolve(process.cwd(), '.claude-flow/neural/weft-export/dpo.jsonl')",
]) {
  if (neural.includes(raw)) fail(`neural command retains raw WEFT default: ${raw}`);
}
if (!neural.includes('requestedOutDir ? process.cwd() : __rufloResolveRoot(process.cwd())')) {
  fail('neural export does not preserve invocation-relative semantics for an explicit --out-dir');
}

// Withdraw the invalid shared-index policy using exact executable proof only.
// These source fixtures never open an index; their data sentinel must survive.
{
  const { composeCliContribution, ENTRIES } = await import('../lib/cwd/patch-library.mjs');
  const sentinel = path.join(AGENTDB, 'retained-vector-data.db');
  fs.writeFileSync(sentinel, 'existing vector data');
  for (const entry of WITHDRAWN_VECTOR_ENTRIES) {
    if (ENTRIES.some(active => active.id === entry.id)) fail('withdrawn vector entry remains active');
    const key = entry.suffix.includes('core') ? 'core' : 'ruvector';
    const file = path.join(AGENTDB, AGENT_REL[key]), backup = file + '.rsp-backup';
    const pristine = entry.edits.map(edit => edit.find).join('\n');
    const patched = composeCliContribution(pristine, [entry]);
    if (patched.missing.length) fail('legacy withdrawal fixture does not compose');
    for (const mode of ['exact', 'foreign', 'missing', 'poisoned']) {
      const current = patched.next + (mode === 'foreign' ? '\n// foreign edit' : '');
      fs.writeFileSync(file, current);
      if (mode === 'missing') fs.rmSync(backup, { force: true });
      else fs.writeFileSync(backup, mode === 'poisoned' ? current : pristine);
      if (cli(['cwd', 'status']).status === 0) fail('withdrawn vector policy reported healthy');
      const result = cli(['cwd', 'install']);
      if (mode === 'exact') {
        if (result.status !== 0 || readAgent(key) !== pristine) fail(`exact withdrawal failed: ${out(result)}`);
        if (cli(['cwd', 'install']).status !== 0 || readAgent(key) !== pristine) fail('withdrawal was not idempotent');
      } else {
        if (result.status === 0 || readAgent(key) !== current) fail(`${mode} withdrawal overwrote unproved bytes`);
        if (mode === 'missing' ? fs.existsSync(backup) : fs.readFileSync(backup, 'utf8') !== (mode === 'poisoned' ? current : pristine))
          fail(`${mode} withdrawal changed its evidence`);
      }
      if (fs.readFileSync(sentinel, 'utf8') !== 'existing vector data') fail('withdrawal touched vector data');
    }
    fs.writeFileSync(file, upstreamAgent[key]); fs.rmSync(backup, { force: true });
  }
}

// Mutation guard: replace-all is complete only when NO raw sibling remains. One
// reverted permission call must fail both status surfaces even though the other
// call still contains the replacement token.
const permissionFile = path.join(CLI, REL.permission);
fs.writeFileSync(permissionFile, read('permission').replace(
  "swarmDir ?? path.join(__rufloResolveRoot(process.cwd()), '.swarm')",
  "swarmDir ?? path.join(process.cwd(), '.swarm')",
));
if (cli(['cwd', 'status']).status === 0 || cli(['monitor', 'check']).status === 0) {
  fail('one reverted replace-all sibling still passed status or monitor check');
}

// A mutating install with no discoverable files must fail, not announce success
// over an empty target.
fs.rmSync(path.join(NPX, 'current'), { recursive: true, force: true });
const emptyInstall = cli(['init', 'install']);
if (emptyInstall.status === 0 || !/INCOMPLETE init — no installed target files discovered/.test(out(emptyInstall))) {
  fail(`zero-file install did not fail honestly:\n${out(emptyInstall)}`);
}
if (cli(['init', 'status']).status === 0 || cli(['all', 'status']).status === 0) {
  fail('zero-file tracked target passed init status or all status');
}

console.log('✔ current cwd coverage (permission/helpers execute at root; swarm/neural rooted; AgentDB storage remains upstream; mutation and zero-file installs fail honest)');
