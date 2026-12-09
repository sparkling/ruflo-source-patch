// #2640 native capability-aware init qualification. Only published contract
// bytes plus a real executable registry/copy/MCP proof retire legacy suppression.
// All probe writes go to an in-memory fixture, never a user's plugin registry.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { nativeHash, nativeFunction, nativeScript } from './native-root-contract.mjs';

const HASHES = {
  "executor": "31f5ca6fde3e7768e0d47e2480b4c20891c16de2ca0a1ca0b0038bc83fb81b2e",
  "dedup": "e812e9f3f5a24f47703d6c5bc8a1abd9c9d9b2dce622581af7f463484a31c4f7",
  "registry": "31dbb314b50d4378ed81de5c95f2675db1f208b9659af81bfc80cf54a4f7f3fa",
  "types": "47c20ee8f0361ae96929039eb0af2dc994aeaa002b7390e702486f9e034caf6a",
  "mcp": "e03ce1aea0afe27318043a43c2c0c329a5bc7d9d5a491f6e1a95d47253c36b67"
};
const PINNED_HASHES = { ...HASHES,
  executor: 'f7f66512358e3c522e08e0bd2ceefac3ea7f69874fd226f345554516c7780999',
  mcp: '4b5e7f4e4c1c70d6d543912e5dd6261bc031bdbea03b0442c7a40c72531c42fc',
  pinning: '0e152cdc2229bcac1467d3555dbf222c99f3e9a325db55b193be509060fb1899',
};
const FUNCTIONS = ["executeInit", "writeMCPConfig", "copySkills", "copyCommands", "copyAgents", "copyDirSkipping", "copyDirRecursive", "countFiles"];
// 3.85.1 adds native install recording around the unchanged dedup dispatch.
// Bind both sides of that split and the real recorder, not just the wrapper.
const MANIFEST_HASHES = { ...PINNED_HASHES,
  executor: '1d38f52fe88da7d403bb64c31e7d5d4b943e75e7b08d157456e0c20d570892d0',
  pinning: '537d03c80ae29c6c0674824bcec74c66b2a3cd4903723d95045c7b2aec1af047',
  manifest: 'd79254684389379a94b1586f6dab64685cf31767c57651345b10a7d0618990e2',
};
const cache = new Map();
const surface = (source, manifest = false) => [...FUNCTIONS, ...(manifest ? ['runInit', 'withInstallManifest'] : [])]
  .map(name => nativeFunction(source, name)).join('\n');

function memoryFs() {
  const files = new Map(), dirs = new Set(['/']);
  const mkdir = dir => { for (let d = dir; !dirs.has(d); d = path.dirname(d)) dirs.add(d); };
  const write = (file, data) => { mkdir(path.dirname(file)); files.set(file, String(data)); };
  const read = (file, encoding) => {
    if (!files.has(file)) throw new Error('absent: ' + file);
    return encoding ? files.get(file) : Buffer.from(files.get(file));
  };
  const stat = file => {
    if (!files.has(file) && !dirs.has(file)) throw new Error('absent: ' + file);
    return { isDirectory: () => dirs.has(file), isFile: () => files.has(file) };
  };
  const list = dir => {
    const entries = new Map();
    for (const f of files.keys()) if (path.dirname(f) === dir) entries.set(path.basename(f), false);
    for (const d of dirs) if (d !== dir && path.dirname(d) === dir) entries.set(path.basename(d), true);
    return [...entries].map(([name, directory]) => ({ name, isDirectory: () => directory }));
  };
  return { files, dirs, write, fs: {
    existsSync: f => files.has(f) || dirs.has(f), readFileSync: read, writeFileSync: write,
    mkdirSync: mkdir, copyFileSync: (from, to) => write(to, read(from)), readdirSync: list,
    statSync: stat, lstatSync: stat, realpathSync: f => f,
  } };
}

export function proveNativeInit(sources) {
  const disk = memoryFs();
  const home = '/proof/home', config = path.join(home, '.claude'), project = '/proof/project';
  const version = sources.manifest ? '3.85.1' : '3.80.7';
  const api = disk.fs;
  const context = vm.createContext({
    fs: api, ...api, path, join: path.join, resolve: path.resolve, fileURLToPath, createHash, Buffer,
    getInstalledCliVersion: () => version,
    homedir: () => home, os: { homedir: () => home, platform: () => 'linux', arch: () => 'x64' },
    process: { env: {}, platform: 'linux', cwd: () => project },
    MARKETPLACE_NAME: 'ruflo', MARKETPLACE_SOURCE: {}, MOD_PLUGINS: [],
    findSourceDir: kind => '/proof/source/' + kind,
    SKILLS_MAP: { core: ['provided', 'remaining'] },
    COMMANDS_MAP: { core: ['category'] }, AGENTS_MAP: { core: ['category'] },
    detectExistingRufloMCP: () => null,
  }, { microtaskMode: 'afterEvaluate' });
  const run = code => vm.runInContext(code, context, { timeout: 1000 });
  run(`Object.assign(globalThis, (() => { ${nativeScript(sources.registry)}\n; return { installedState, claudeConfigDir, nodeReadFs }; })());`);
  run(`Object.assign(globalThis, (() => { ${nativeScript(sources.dedup)}\n; return { detectRufloPlugins, emptyDedupReport }; })());`);
  if (sources.pinning) {
    run(nativeScript(sources.pinning).replaceAll('import.meta.url', JSON.stringify('file:///proof/package/dist/src/init/pinning.js')));
    run(`setPinnedVersionForTesting('${version}');`);
  }
  if (sources.manifest) {
    run(nativeScript(sources.manifest));
    run(['withInstallManifest', 'executeInit'].map(name => nativeScript(nativeFunction(sources.executor, name))).join('\n'));
  }
  run(nativeScript(sources.types));
  run(nativeScript(sources.mcp));
  run(FUNCTIONS.filter(n => n !== 'executeInit').map(n => nativeScript(nativeFunction(sources.executor, n))).join('\n'));
  // Exact native dispatch block: detection, MCP, skills, commands and agents.
  const entry = nativeFunction(sources.executor, sources.manifest ? 'runInit' : 'executeInit');
  const dispatch = entry.slice(entry.indexOf('    const c = options.components;'), entry.indexOf('        // Generate helpers'));
  if (!dispatch.includes('result.pluginDedup = dedup;')) throw new Error('missing dispatch');
  run(`async function exercise(full = false) {
    const options = { ...(full ? FULL_INIT_OPTIONS : DEFAULT_INIT_OPTIONS), targetDir: '${project}', force: true,
      components: { mcp:true, skills:true, commands:true, agents:true, settings:false },
      skills: { all:true }, commands:{ all:true }, agents:{ all:true },
      mcp: { claudeFlow:true, ruvSwarm:true, flowNexus:false } };
    return ${sources.manifest ? 'executeInit' : 'runInit'}(options);
  }
  async function runInit(options) {
    const targetDir = options.targetDir;
    const result = { created:{ files:[] }, skipped:[], errors:[], summary:{ skillsCount:0, commandsCount:0, agentsCount:0 } };
    ${dispatch}
    } catch (error) { throw error; }
    return result;
  }
  async function createDirectories() {}`);
  for (const kind of ['agents', 'commands']) {
    disk.write(`/proof/source/${kind}/category/provided.md`, 'provided');
    disk.write(`/proof/source/${kind}/category/remaining.md`, 'remaining npx ruflo@latest');
    disk.write(`/proof/plugin/${kind}/provided.md`, 'plugin copy');
  }
  for (const skill of ['provided', 'remaining']) disk.write(`/proof/source/skills/${skill}/SKILL.md`, skill);
  disk.write('/proof/plugin/skills/provided/SKILL.md', 'plugin skill');
  const registry = { plugins: { 'ruflo-core@ruflo': [{ scope:'user', installPath:'/proof/plugin' }] } };
  const registryPath = path.join(config, 'plugins/installed_plugins.json');
  const settingsPath = path.join(config, 'settings.json');
  let checks = 0;
  const check = (dedup, full = false, allProvided = false) => {
    for (const f of disk.files.keys()) if (f.startsWith(project + '/')) disk.files.delete(f);
    for (const d of disk.dirs) if (d.startsWith(project + '/')) disk.dirs.delete(d);
    run(`globalThis.proofResult = undefined; globalThis.proofError = undefined;
      exercise(${full}).then(r => { globalThis.proofResult = r; }, e => { globalThis.proofError = e.message; });`);
    if (context.proofError || !context.proofResult) throw new Error(context.proofError || 'unfinished native dispatch');
    const result = context.proofResult;
    if (result.errors.length) throw new Error(result.errors.join(';'));
    for (const kind of ['agents', 'commands']) {
      if (disk.files.has(`${project}/.claude/${kind}/category/provided.md`) === dedup) throw new Error('provided ' + kind);
      if (disk.files.has(`${project}/.claude/${kind}/category/remaining.md`) === allProvided) throw new Error('remaining ' + kind);
    }
    if (disk.files.has(`${project}/.claude/skills/provided/SKILL.md`) === dedup) throw new Error('provided skill');
    if (disk.files.has(`${project}/.claude/skills/remaining/SKILL.md`) === allProvided) throw new Error('remaining skill');
    const mcp = JSON.parse(disk.files.get(`${project}/.mcp.json`)).mcpServers;
    if (('claude-flow' in mcp) === dedup || !('ruv-swarm' in mcp)) throw new Error('MCP preservation');
    if (sources.pinning) {
      if (!dedup && !mcp['claude-flow'].args.includes('ruflo@' + version)) throw new Error('native MCP pin');
      if (!mcp['ruv-swarm'].args.includes('ruv-swarm@2.0.1')) throw new Error('native third-party pin');
      if (!allProvided && !disk.files.get(`${project}/.claude/commands/category/remaining.md`).includes('ruflo@' + version))
        throw new Error('native copied command pin');
    }
    if (sources.manifest) {
      const recorded = JSON.parse(disk.files.get(`${project}/.claude-flow/install-manifest.json`));
      const expected = [...disk.files].filter(([f]) => f.startsWith(project + '/.claude/'))
        .map(([f, bytes]) => ({ path: path.relative(project, f), sha256: nativeHash(bytes) }))
        .sort((a, b) => a.path.localeCompare(b.path));
      if (JSON.stringify(recorded.files) !== JSON.stringify(expected)
        || JSON.stringify(recorded.createdConfigFiles) !== '[".mcp.json"]'
        || recorded.cliVersion !== version) throw new Error('native install recording');
    }
    if (Boolean(result.pluginDedup) !== dedup) throw new Error('dedup receipt');
    checks++;
  };
  check(false); // absent registry
  disk.write(registryPath, '{bad'); check(false);
  disk.files.delete(registryPath);
  disk.write(path.join(home, '.codex/plugins/installed_plugins.json'), JSON.stringify(registry)); check(false);
  disk.write(registryPath, JSON.stringify(registry)); check(true); // partial bundle
  disk.write(settingsPath, JSON.stringify({ enabledPlugins: { 'ruflo-core@ruflo': false } })); check(false);
  disk.write(settingsPath, JSON.stringify({ enabledPlugins: { 'ruflo-core@ruflo': true } })); check(true);
  check(false, true); // explicit --full preserves unconditionally requested files/MCP
  // A second enabled plugin covers the remaining capabilities; a disabled one
  // cannot suppress them. Fully provided directories are not materialized.
  for (const kind of ['agents','commands']) disk.write(`/proof/second/${kind}/remaining.md`, 'second');
  disk.write('/proof/second/skills/remaining/SKILL.md', 'second');
  registry.plugins['ruflo-agent@ruflo'] = [{scope:'user',installPath:'/proof/second'}];
  disk.write(registryPath,JSON.stringify(registry)); check(true,false,true);
  disk.write(settingsPath,JSON.stringify({enabledPlugins:{'ruflo-agent@ruflo':false}})); check(true);
  delete registry.plugins['ruflo-agent@ruflo'];
  disk.write(registryPath,JSON.stringify(registry));
  // Project/local setting precedence and project-scope registry ownership, via actual detector.
  disk.write(project + '/.claude/settings.json', JSON.stringify({ enabledPlugins: { 'ruflo-core@ruflo': false } }));
  if (run(`detectRufloPlugins('${project}')`) !== null) throw new Error('project disable');
  disk.write(project + '/.claude/settings.local.json', JSON.stringify({ enabledPlugins: { 'ruflo-core@ruflo': true } }));
  if (run(`detectRufloPlugins('${project}')`) === null) throw new Error('local enable');
  registry.plugins['ruflo-core@ruflo'][0] = { scope:'project', projectPath:'/elsewhere', installPath:'/proof/plugin' };
  disk.write(registryPath, JSON.stringify(registry));
  if (run(`detectRufloPlugins('${project}')`) !== null) throw new Error('foreign project');
  checks += 3;
  if (sources.manifest) {
    // Exercise the actual wrapper/recorder on partial failure, nested scopes and
    // a later merge. A recorder stub would fail these independent byte checks.
    const manifestPath = project + '/.claude-flow/install-manifest.json';
    const before = JSON.parse(disk.files.get(manifestPath));
    disk.write(project + '/user.md', 'unowned'); disk.write('/proof/outside.md', 'outside');
    run(`globalThis.partialFailure = undefined;
      withInstallManifest('${project}', async () => {
        fs.writeFileSync('${project}/partial.md', 'partial'); recordInstalledFile('${project}/partial.md');
        await withInstallManifest('${project}', async () => {
          fs.writeFileSync('${project}/nested.md', 'nested'); recordInstalledFile('${project}/nested.md');
          recordInstalledFile('/proof/outside.md'); recordInstalledFile('${project}/absent.md');
        });
        if (readInstallManifest('${project}').files.some(f => f.path === 'nested.md')) throw Error('premature nested flush');
        throw Error('expected partial failure');
      }).catch(e => { globalThis.partialFailure = e.message; });`);
    if (context.partialFailure !== 'expected partial failure' || run('active.size') !== 0) throw new Error('native recording settlement');
    const after = JSON.parse(disk.files.get(manifestPath));
    const expected = [...before.files, ...['partial', 'nested'].map(n => ({ path: n + '.md', sha256: nativeHash(n) }))]
      .sort((a, b) => a.path.localeCompare(b.path));
    if (JSON.stringify(after.files) !== JSON.stringify(expected) || after.createdAt !== before.createdAt
      || !after.updatedAt || JSON.stringify(after.createdConfigFiles) !== JSON.stringify(before.createdConfigFiles))
      throw new Error('native partial manifest merge');
    run(`recordInstalledFile('${project}/user.md');`);
    if (JSON.stringify(JSON.parse(disk.files.get(manifestPath))) !== JSON.stringify(after)) throw new Error('inactive recorder');
    checks += 3;
  }
  return checks;
}

export function nativeInitExpected(source, file) {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.resolve(path.dirname(file), '../../../package.json'), 'utf8'));
    const [major, minor] = String(pkg.version).split('.').map(Number);
    // Version is only a refusal boundary, never acceptance evidence. A modern
    // owner missing its native dependencies must not receive legacy suppression.
    if (pkg.name === '@claude-flow/cli' && (major > 3 || (major === 3 && minor >= 75))) return true;
  } catch { /* exact native signals below also cover reduced fixtures */ }
  if (source.includes("import { detectRufloPlugins, emptyDedupReport } from './plugin-dedup.js';")) return true;
  try {
    const executor = fs.readFileSync(path.join(path.dirname(file), 'executor.js'), 'utf8');
    if (executor.includes('detectRufloPlugins')) return true;
    // A complete legacy bundle call is evidence for compatibility, not a
    // missing native dependency. Unknown/missing modern dependencies refuse.
    if (executor.includes('await copySkills(targetDir, options, result);')) return false;
  } catch { /* missing dependency is not proof of the legacy implementation */ }
  return nativeHash(source) === HASHES.mcp;
}

const LEGACY_MCP = "    if (false && config.claudeFlow) { // ruflo-source-patch(init): the ruflo plugin already provides this server; a project-local standalone copy double-writes .swarm/memory.db (#2621) and its bare tool refs don't resolve under plugin loading (#2685)\n        mcpServers['claude-flow'] = createMCPServerEntry(['ruflo@latest', 'mcp', 'start'], {";
const NATIVE_MCP = "    if (config.claudeFlow) {\n        mcpServers['claude-flow'] = createMCPServerEntry(['ruflo@latest', 'mcp', 'start'], {";

export function nativeInitSatisfied(source, file) {
  try {
    if (!file) return false;
    const dir = path.dirname(file);
    const read = name => {
      if (path.basename(file) === name) return source;
      const value = fs.readFileSync(path.join(dir, name), 'utf8');
      // During one ordered apply the sibling MCP file may still carry our
      // exact old suppression. Qualify only its hash-proven reversible bytes.
      return name === 'mcp-generator.js' ? value.replace(LEGACY_MCP, NATIVE_MCP) : value;
    };
    const sources = {
      executor: read('executor.js'), mcp: read('mcp-generator.js'), types: read('types.js'),
      dedup: read('plugin-dedup.js'), registry: fs.readFileSync(path.join(dir, '../mods/plugin-resolve.js'), 'utf8'),
    };
    const hasManifest = sources.executor.includes("from './install-manifest.js'");
    const hashes = hasManifest ? MANIFEST_HASHES : sources.mcp.includes("from './pinning.js'") ? PINNED_HASHES : HASHES;
    if (hashes.pinning) sources.pinning = read('pinning.js');
    if (hasManifest) sources.manifest = read('install-manifest.js');
    for (const [key, value] of Object.entries(sources)) {
      if (nativeHash(key === 'executor' ? surface(value, hasManifest) : value) !== hashes[key]) return false;
    }
    const imports = ["import * as fs from 'fs';", "import * as path from 'path';",
      "import { detectPlatform, DEFAULT_INIT_OPTIONS } from './types.js';",
      "import { generateMCPJson } from './mcp-generator.js';",
      "import { detectRufloPlugins, emptyDedupReport } from './plugin-dedup.js';"];
    if (hashes.pinning) imports.push("import { copyFilePinned, npxOurs, ourSpec, thirdPartySpec } from './pinning.js';");
    if (hasManifest) imports.push("import { beginInstallRecording, endInstallRecording, recordCreatedConfigFile, recordInstalledFile } from './install-manifest.js';");
    if (imports.some(line => sources.executor.split(line).length !== 2)
      || !sources.executor.includes('await writeHelpers(targetDir, options, result);')) return false;
    const key = nativeHash(JSON.stringify(sources));
    if (!cache.has(key)) cache.set(key, proveNativeInit(sources) >= 12);
    return cache.get(key);
  } catch { return false; }
}
