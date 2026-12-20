// Resolve only the Brain generation selected by native active.json, matching host copies, the
// native persistent MCP shell, and older roots that already carry this target's ownership marker.
// No version is selected, downloaded, promoted, pinned, or inferred here.

import fs from 'node:fs';
import path from 'node:path';
import { HOME_BASE } from '../cwd/paths.mjs';
import { PATCH_MARKER, VENDOR_SPECS } from './transforms.mjs';
import { existingPathRelative } from '../path-containment.mjs';
import { publisherSurfaces } from './publishers.mjs';

const FULL_ADDITIVES = [
  'scripts/managed-memory-policy.mjs',
  'scripts/managed-memory-gate.mjs',
  'mcp/managed-memory-diagnostic.mjs',
];

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function inside(parent, child) {
  const relative = path.relative(parent, child);
  return relative && !relative.startsWith('..') && !path.isAbsolute(relative);
}

function regular(file) {
  try {
    const stat = fs.lstatSync(file);
    return stat.isFile() && !stat.isSymbolicLink();
  } catch { return false; }
}

function pluginIdentity(root) {
  try {
    const manifest = readJson(path.join(root, '.claude-plugin', 'plugin.json'));
    if (manifest?.name !== 'ruvnet-brain'
        || typeof manifest.version !== 'string'
        || !/^[A-Za-z0-9][A-Za-z0-9._+-]{0,127}$/.test(manifest.version)) return null;
    return manifest;
  } catch { return null; }
}

export function fullSurface(root, expectedVersion, label,
  requiredRelatives = [...VENDOR_SPECS.map(spec => spec.relative), 'scripts/hook-input.mjs']) {
  const requested = path.resolve(root);
  let resolved;
  try { resolved = fs.realpathSync(requested); } catch { return null; }
  if (resolved !== requested) return null;
  const manifest = pluginIdentity(resolved);
  if (!manifest || (expectedVersion && manifest.version !== expectedVersion)) return null;
  if (!requiredRelatives.every(relative => regular(path.join(resolved, relative)))) return null;
  return { root: resolved, version: manifest.version, label, kind: 'full' };
}

function persistentMcpSurface(root) {
  const requested = path.resolve(root);
  let resolved;
  try { resolved = fs.realpathSync(requested); } catch { return null; }
  if (resolved !== requested) return null;
  const server = path.join(resolved, 'mcp', 'server.mjs');
  const managed = path.join(resolved, 'mcp', 'managed-cli-interface.mjs');
  if (!regular(server) || !regular(managed)) return null;
  try {
    const source = fs.readFileSync(server, 'utf8');
    if (!source.includes('ruvnet-brain MCP server')
        || !source.includes("from './managed-cli-interface.mjs'")) return null;
  } catch { return null; }
  return { root: resolved, version: 'persistent', label: 'persistent MCP shell', kind: 'mcp' };
}

function owned(root, kind = 'full', markers = [PATCH_MARKER], ownedRelatives = null) {
  const relatives = ownedRelatives || (kind === 'mcp'
    ? ['mcp/server.mjs', 'mcp/managed-memory-diagnostic.mjs', 'scripts/managed-memory-policy.mjs']
    : [...VENDOR_SPECS.map((spec) => spec.relative), ...FULL_ADDITIVES]);
  return relatives.some((relative) => {
    try {
      const file = path.join(root, relative), inside = existingPathRelative(root, file);
      if (!regular(file) || inside === null || !inside) return false;
      const source = fs.readFileSync(file, 'utf8'); return markers.some(marker => source.includes(marker));
    }
    catch { return false; }
  });
}

function versionDirs(base) {
  try {
    return fs.readdirSync(base, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && !entry.isSymbolicLink())
      .map((entry) => path.join(base, entry.name));
  } catch { return []; }
}

// A host can select a newer protocol shell while native active.json still owns
// the executable generation. Follow the registered native MCP route only; this
// does not make the shell's lifecycle scripts part of the active generation.
function registeredMcpSurfaces() {
  const registry = path.join(HOME_BASE, '.claude', 'plugins', 'installed_plugins.json');
  if (!fs.existsSync(registry)) return [];
  const owner = fs.statSync(HOME_BASE).uid;
  if (!regular(registry) || fs.statSync(registry).uid !== owner) throw new Error('Registered Brain MCP inventory is not an owned regular file');
  const rows = readJson(registry).plugins?.['ruvnet-brain@ruvnet-brain'] || [];
  if (!Array.isArray(rows)) throw new Error('Registered Brain MCP inventory has an invalid entry list');
  const cache = path.join(HOME_BASE, '.claude', 'plugins', 'cache', 'ruvnet-brain', 'ruvnet-brain');
  return rows.filter(row => row?.enabled !== false).map(row => {
    if (!row || typeof row.installPath !== 'string' || !path.isAbsolute(row.installPath)
        || typeof row.version !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._+-]{0,127}$/.test(row.version)
        || !['user', 'project', 'local'].includes(row.scope)
        || row.scope !== 'user' && (typeof row.projectPath !== 'string' || !path.isAbsolute(row.projectPath))
        || fs.lstatSync(row.installPath).isSymbolicLink()
        || fs.statSync(row.installPath).uid !== owner
        || existingPathRelative(cache, row.installPath) !== row.version) {
      throw new Error('Registered Brain MCP root identity is unqualified');
    }
    const root = fs.realpathSync(row.installPath);
    for (const relative of ['.claude-plugin/plugin.json', '.mcp.json', 'mcp/server.mjs', 'mcp/managed-cli-interface.mjs']) {
      const file = path.join(root, relative);
      if (!regular(file) || fs.statSync(file).uid !== owner || existingPathRelative(root, file) !== relative)
        throw new Error(`Registered Brain MCP member is missing or indirect: ${file}`);
    }
    const manifest = pluginIdentity(root), config = readJson(path.join(root, '.mcp.json'));
    const servers = config?.mcpServers, server = servers?.['ruvnet-brain'];
    if (!manifest || manifest.version !== row.version || manifest.mcpServers !== undefined
        || Object.keys(config).join() !== 'mcpServers' || Object.keys(servers || {}).join() !== 'ruvnet-brain'
        || Object.keys(server || {}).sort().join() !== 'args,command' || server.command !== 'node'
        || JSON.stringify(server.args) !== JSON.stringify(['${CLAUDE_PLUGIN_ROOT}/mcp/server.mjs'])) {
      throw new Error('Registered Brain MCP manifest does not select the qualified native shell');
    }
    return { root, version: row.version, label: `registered Claude MCP shell ${row.version}`, kind: 'mcp' };
  });
}

export function resolveActive({ requiredRelatives } = {}) {
  const brainHome = path.resolve(process.env.RSP_RUVNET_BRAIN_HOME
    || path.join(HOME_BASE, '.cache', 'ruvnet-brain'));
  const activeFile = path.join(brainHome, 'active.json');
  const active = readJson(activeFile);
  if (typeof active?.version !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._+-]{0,127}$/.test(active.version)
      || typeof active?.codeRoot !== 'string' || !active.codeRoot) {
    throw new Error(`${activeFile} does not name a valid native version and codeRoot`);
  }
  const versions = fs.realpathSync(path.join(brainHome, 'versions'));
  const root = fs.realpathSync(path.resolve(brainHome, active.codeRoot));
  if (!inside(versions, root)) throw new Error(`${activeFile} codeRoot escapes the native versions directory`);
  const surface = fullSurface(root, active.version, `native active generation ${active.version}`, requiredRelatives);
  if (!surface) throw new Error(`native active generation ${active.version} is incomplete or has a mismatched manifest`);
  return { brainHome, active, surface };
}

export function codexBrainCache() {
  return path.resolve(process.env.RSP_CODEX_HOME || process.env.CODEX_HOME || path.join(HOME_BASE, '.codex'),
    'plugins', 'cache', 'ruvnet-brain', 'ruvnet-brain');
}

// The native boot verifier compares these declarations against the release.
// Leave the installed Codex manifests alone, including during reapplication.
export function isCodexBootHook(file) {
  const relative = path.relative(codexBrainCache(), file).split(path.sep);
  return relative.length === 3 && /^\d+\.\d+\.\d+$/.test(relative[0]) && relative[1] === 'hooks'
    && ['codex-hooks.json', 'hooks.json'].includes(relative[2]);
}

export function discover({ includeOwned = true, allowMissingActive = false, ownedMarkers = [PATCH_MARKER], ownedRelatives = null,
  companionMarker = null,
  requiredRelatives, includeRegisteredMcp = false, includePublishers = false, qualifyPublishers = true } = {}) {
  if (typeof includeRegisteredMcp !== 'boolean') throw new TypeError('registered MCP discovery must be explicit');
  if (companionMarker !== null && (typeof companionMarker !== 'string' || !companionMarker || companionMarker.length > 1024))
    throw new TypeError('companion marker must be a bounded non-empty string');
  if (typeof includePublishers !== 'boolean') throw new TypeError('native publisher discovery must be explicit');
  if (typeof qualifyPublishers !== 'boolean') throw new TypeError('native publisher qualification must be explicit');
  if (!Array.isArray(ownedMarkers) || !ownedMarkers.length || ownedMarkers.length > 8
    || ownedMarkers.some(marker => typeof marker !== 'string' || !marker || marker.length > 1024)) throw new TypeError('owned Brain markers must be a bounded non-empty string list');
  if (ownedRelatives !== null && (!Array.isArray(ownedRelatives) || !ownedRelatives.length || ownedRelatives.length > 32
    || ownedRelatives.some(relative => typeof relative !== 'string' || !relative || relative.length > 4096
      || relative.includes('\\') || relative.includes('\0') || path.isAbsolute(relative) || path.win32.isAbsolute(relative)
      || path.posix.normalize(relative) !== relative || relative.split('/').some(part => part === '.' || part === '..')))) {
    throw new TypeError('owned Brain relatives must be bounded normalized relative paths');
  }
  if (allowMissingActive) {
    const home = path.resolve(process.env.RSP_RUVNET_BRAIN_HOME || path.join(HOME_BASE, '.cache', 'ruvnet-brain'));
    try { fs.lstatSync(path.join(home, 'active.json')); }
    catch (error) { if (error?.code === 'ENOENT') return []; throw error; }
  }
  const { brainHome, active, surface } = resolveActive({ requiredRelatives });
  const found = new Map([[surface.root, surface]]);
  const addFull = (root, expectedVersion, label, requireOwned = false) => {
    const relatives = ownedRelatives || [...VENDOR_SPECS.map(spec => spec.relative), ...FULL_ADDITIVES];
    const full = relatives.filter(relative => !relative.startsWith('mcp/') && !FULL_ADDITIVES.includes(relative));
    // Retaining an old patched protocol shell must not turn its MCP ownership
    // into authority to patch previously unowned lifecycle bodies.
    const fullOwned = owned(root, 'full', ownedMarkers, full);
    const mcpOnly = includeRegisteredMcp && requireOwned && !fullOwned;
    const candidate = fullSurface(root, expectedVersion, label, mcpOnly
      ? ['mcp/server.mjs', 'mcp/managed-cli-interface.mjs'] : requiredRelatives);
    // A retained decision dispatcher still needs its server predecessor.
    // Its marker cannot claim lifecycle hooks. Composition proves the bytes.
    if (!candidate || requireOwned && !owned(candidate.root, 'full', ownedMarkers, ownedRelatives) &&
        !(mcpOnly && companionMarker && owned(candidate.root, 'mcp', [companionMarker],
          ['mcp/server.mjs', 'mcp/managed-cli-generation.mjs']))) return;
    if (requireOwned && found.has(candidate.root)
        && (found.get(candidate.root).kind === 'full' || mcpOnly)) return;
    if (mcpOnly) candidate.kind = 'mcp';
    found.set(candidate.root, candidate);
  };

  const claudeCache = path.join(HOME_BASE, '.claude', 'plugins', 'cache', 'ruvnet-brain', 'ruvnet-brain');
  const codexCache = codexBrainCache();
  addFull(path.join(claudeCache, active.version), active.version, `Claude cache ${active.version}`);
  addFull(path.join(codexCache, active.version), active.version, `Codex cache ${active.version}`);

  const claudeMarketplace = path.resolve(process.env.RSP_RUVNET_BRAIN_MARKETPLACE
    || path.join(HOME_BASE, '.claude', 'plugins', 'marketplaces', 'ruvnet-brain'));
  addFull(path.join(claudeMarketplace, 'plugin'), active.version, 'Claude marketplace plugin');
  addFull(path.join(HOME_BASE, '.codex', 'plugins', 'marketplaces', 'ruvnet-brain', 'plugin'),
    active.version, 'Codex marketplace plugin');

  const runtimeRoot = path.resolve(process.env.RSP_RUVNET_BRAIN_RUNTIME
    || path.join(HOME_BASE, '.claude', 'ruvnet-brain'));
  const runtime = persistentMcpSurface(runtimeRoot);
  if (runtime) found.set(runtime.root, runtime);

  if (includeRegisteredMcp) for (const registered of registeredMcpSurfaces()) {
    if (!found.has(registered.root)) found.set(registered.root, registered);
  }

  if (includePublishers) for (const publisher of publisherSurfaces({ qualify: qualifyPublishers })) {
    const existing = found.get(publisher.root);
    found.set(publisher.root, existing ? { ...existing, publisher: publisher.publisher } : publisher);
  }

  if (includeOwned) {
    for (const root of versionDirs(path.join(brainHome, 'versions'))) {
      addFull(root, null, `owned native generation ${path.basename(root)}`, true);
    }
    for (const root of versionDirs(claudeCache)) addFull(root, null, `owned Claude cache ${path.basename(root)}`, true);
    for (const root of versionDirs(codexCache)) addFull(root, null, `owned Codex cache ${path.basename(root)}`, true);
    addFull(path.join(claudeMarketplace, 'plugin'), null, 'owned Claude marketplace plugin', true);
    addFull(path.join(HOME_BASE, '.codex', 'plugins', 'marketplaces', 'ruvnet-brain', 'plugin'),
      null, 'owned Codex marketplace plugin', true);
  }
  return [...found.values()];
}

export function surfaceFiles(surface) {
  const vendor = surface.kind === 'mcp'
    ? VENDOR_SPECS.filter((spec) => spec.id === 'mcp')
    : VENDOR_SPECS;
  const additive = surface.kind === 'mcp'
    ? ['scripts/managed-memory-policy.mjs', 'mcp/managed-memory-diagnostic.mjs']
    : FULL_ADDITIVES;
  return { vendor, additive };
}
