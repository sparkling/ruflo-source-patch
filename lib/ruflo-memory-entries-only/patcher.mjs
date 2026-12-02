// Ruflo #4666: retained HZ ordinary-entry capture adapter. Downstream, not upstream.
// Retire after native concurrent-owner capture and exact readback replace this route.
import fs from 'node:fs';
import path from 'node:path';
import {createRequire} from 'node:module';
import {createHash} from 'node:crypto';
import {performance} from 'node:perf_hooks';
import {spawnSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import {discover as discoverBrain, resolveActive} from '../brain-managed-memory-boundary/discovery.mjs';
import {HOME_BASE} from '../cwd/paths.mjs';
import {observeEnvironment} from '../composition-inputs.mjs';
import {makeSurface, makeDescriptor, withdrawDescriptor} from './transform.mjs';
import {isPatched as ownerApplied, reverse as reverseOwner} from '../ruflo-memory-owner/patcher.mjs';

export const NAME = 'ruflo-memory-entries-only';
export const BRAIN_RELATIVE = 'scripts/turn-outcome-capture.mjs';
const specs = JSON.parse(fs.readFileSync(new URL('./edits.json', import.meta.url), 'utf8'));

const NATIVE_RESOLVER_RELATIVE = 'scripts/ruflo-bin.mjs';
const BRIDGE_ENV = '__RUFLO_BRIDGE_PAYLOAD__';
const BRIDGE_MARKER = '__RUFLO_BRIDGE_RESULT__';
const BRIDGE_TIMEOUT_MS = 30000;
const BRIDGE_MAX_BUFFER = 4 * 1024 * 1024;

// Older Node releases require this bounded ESM bridge. Current Node can invoke
// the same synchronous native export in the parent, exposing its filesystem
// observations without executing the resolved CLI or opening SQLite.
const BRIDGE_SOURCE = `
const MARKER = ${JSON.stringify(BRIDGE_MARKER)};
const PAYLOAD_ENV = ${JSON.stringify(BRIDGE_ENV)};
let result;
try {
  const payload = JSON.parse(process.env[PAYLOAD_ENV] || 'null');
  delete process.env[PAYLOAD_ENV];
  if (!payload || typeof payload.moduleURL !== 'string' || !payload.moduleURL)
    throw Error('Native Ruflo resolver bridge payload is invalid');
  const native = await import(payload.moduleURL);
  if (typeof native?.resolveRuflo !== 'function')
    result = {ok: false, message: 'Active Brain has no public resolveRuflo export'};
  else {
    const binary = native.resolveRuflo({env: process.env, home: payload.home});
    result = binary
      ? {ok: true, binary}
      : {ok: false, message: 'Active Brain cannot resolve its native Ruflo executable'};
  }
} catch (error) {
  result = {ok: false, message: error?.message ? String(error.message) : String(error)};
}
process.exitCode = result.ok ? 0 : 1;
process.stdout.write(MARKER + JSON.stringify(result) + '\\n');
`;

const nativeRequire = createRequire(import.meta.url), loadedResolvers = new Map();
const digest = source => createHash('sha256').update(source).digest('hex');
// Complete retained native/composed modules from the publisher fixtures. Their
// import graphs are builtins only and resolveRuflo reads RUFLO_BIN/HOME/PATH.
// Unknown remainder, including top-level effects, keeps the bounded child route.
const resolverHashes = new Set([
  '1de9b7b40bfc1c0420138db048794527233647bc61fb3b3e5ca8bb9c8ffc44d9',
  '20e15362a2fdb6dfba3a3cc6db9144c07791b50359759500f89e8554f98f9616',
  'b3309d8b4e430711b5938fcf91a20532e9e62923109b21cd911ecc11610695a5',
  'bb742a6b93b7c5ba484e003aeea7acddc7c949c1775aab11653a88f08e83f135',
]);
function observedNativeResolver(file) {
  if (!process.features?.require_module) return null;
  if (fs.statSync(file).ctimeMs >= Math.floor(performance.timeOrigin)) return null;
  const identity = digest(fs.readFileSync(file)), prior = loadedResolvers.get(file);
  if (!resolverHashes.has(identity)) return null;
  if (prior) return prior.identity === identity ? prior.module : null;
  if (nativeRequire.cache[file]) return null; // A different caller owns an unobserved load.
  let native;
  try { native = nativeRequire(file); }
  catch (error) { if (error.code === 'ERR_REQUIRE_ASYNC_MODULE') return null; throw error; }
  if (digest(fs.readFileSync(file, 'utf8')) !== identity) throw Error('Native resolver changed during loading');
  loadedResolvers.set(file, { identity, module: native });
  return native;
}
export function resolveNativeBinary(nativeResolverPath) {
  const native = observedNativeResolver(nativeResolverPath);
  if (native) {
    if (typeof native.resolveRuflo !== 'function') throw Error('Active Brain has no public resolveRuflo export');
    const env = new Proxy(process.env, { get(target, key) {
      if (key === 'PATH' || key === 'RUFLO_BIN') observeEnvironment(key);
      return Reflect.get(target, key);
    } });
    const binary = native.resolveRuflo({ env, home: HOME_BASE });
    if (typeof binary !== 'string' || !binary) throw Error('Active Brain cannot resolve its native Ruflo executable');
    return binary;
  }
  const payload = JSON.stringify({moduleURL: pathToFileURL(nativeResolverPath).href, home: HOME_BASE});
  const child = spawnSync(process.execPath, ['--input-type=module', '--eval', BRIDGE_SOURCE], {
    env: {...process.env, [BRIDGE_ENV]: payload},
    encoding: 'utf8',
    timeout: BRIDGE_TIMEOUT_MS,
    maxBuffer: BRIDGE_MAX_BUFFER
  });
  if (child.error) throw Error(`Native Ruflo resolver bridge failed (${child.error.code ?? 'unknown'}): ${child.error.message}`);
  const stdout = typeof child.stdout === 'string' ? child.stdout : '';
  const markerAt = stdout.lastIndexOf(BRIDGE_MARKER);
  if (markerAt === -1) {
    const detail = [child.stderr, child.signal ? `signal ${child.signal}` : null]
      .filter(Boolean).map(value => String(value).trim()).join(', ');
    throw Error(`Active Brain native resolver bridge produced no result (status ${child.status ?? 'null'}${detail ? `: ${detail}` : ''})`);
  }
  const start = markerAt + BRIDGE_MARKER.length;
  const end = stdout.indexOf('\n', start);
  let result;
  try {
    result = JSON.parse(end === -1 ? stdout.slice(start) : stdout.slice(start, end));
  } catch (error) {
    throw Error(`Active Brain native resolver bridge output is not valid JSON: ${error.message}`);
  }
  if (result && result.ok === true) {
    if (child.status !== 0 || child.signal)
      throw Error(`Active Brain native resolver bridge terminated unsuccessfully (status ${child.status ?? 'null'}, signal ${child.signal ?? 'none'})`);
    if (typeof result.binary !== 'string' || !result.binary)
      throw Error('Active Brain native resolver bridge returned an invalid binary path');
    return result.binary;
  }
  if (result && result.ok === false && typeof result.message === 'string' && result.message)
    throw Error(result.message);
  throw Error('Active Brain native resolver bridge returned an unexpected result');
}

export function discover() {
  const surfaces = discoverBrain({includeOwned:false, allowMissingActive:true});
  if (!surfaces.length) return [];
  let active;
  try {
    active = resolveActive();
  } catch (error) {
    // Absence of active.json is not-applicable; malformed active state stays visible.
    if (error?.code === 'ENOENT') return [];
    throw error;
  }
  const activeSurface = active?.surface;
  if (!activeSurface?.root) return [];
  const nativeResolverPath = path.join(activeSurface.root, NATIVE_RESOLVER_RELATIVE);
  let nativeStat;
  try {
    nativeStat = fs.lstatSync(nativeResolverPath);
  } catch (error) {
    if (error?.code === 'ENOENT') return [];
    throw error;
  }
  if (!nativeStat.isFile()) throw Error(`Active Brain native resolver is not a regular file: ${nativeResolverPath}`);
  const binary = resolveNativeBinary(nativeResolverPath);
  const entry = fs.realpathSync(binary);
  // The native CLI exports ./dist/*, but need not export its package manifest.
  // Resolve the required source from the same binary; never execute the CLI.
  const cli = createRequire(entry).resolve('@claude-flow/cli/dist/src/memory/memory-bridge.js');
  const cliRoot = path.resolve(path.dirname(cli), '../../..');
  const manifestFile = path.join(cliRoot, 'package.json');
  if (JSON.parse(fs.readFileSync(manifestFile, 'utf8')).name !== '@claude-flow/cli'
    || cli !== path.join(cliRoot, 'dist/src/memory/memory-bridge.js'))
    throw Error('Resolved native Ruflo CLI package identity mismatch');
  const memoryTools = path.join(cliRoot, 'dist/src/mcp-tools/memory-tools.js');
  const candidates = [cli, memoryTools, ...surfaces.filter(surface => surface.kind === 'full')
    .map(surface => path.join(surface.root, BRAIN_RELATIVE))];
  const unique = new Set();
  for (const file of candidates) {
    if (!fs.lstatSync(file).isFile()) throw Error(`Capture source is not a regular file: ${file}`);
    unique.add(fs.realpathSync(file));
  }
  return [...unique];
}
export function applicability() {
  return discover().length ? {state:'applicable'}
    : {state:'not-applicable', reason:'no active Brain native Ruflo resolver'};
}
const base = makeDescriptor({name:NAME, discover, surfaces:specs.map(makeSurface)});
// The retained prototype initializes intelligence, then declines every controller
// it produced in purpose mode. That second model load consumes the readback budget.
const coldFrom = 'const initResult = await intelligence.initializeIntelligence();';
const coldTo = 'const initResult = memoryEntriesOnly ? {} : await intelligence.initializeIntelligence();';
const bridgeSource = source => source.includes(specs[0].identity);
const modelFrom = '        await embedder.initialize();';
const previousModelTo = `        // Exact reads do not need a model; preserve native role-aware generation on first embedding.
        if (typeof embedder.embedFor !== 'function' || typeof embedder.initialize !== 'function')
            throw new Error('memory-entries-only mode: native embedding lifecycle unavailable');
        const nativeEmbedFor = embedder.embedFor.bind(embedder);
        let embeddingReady;
        embedder.embedFor = (...args) => {
            embeddingReady ??= embedder.initialize();
            return embeddingReady.then(() => nativeEmbedFor(...args));
        };`;
const modelTo = `        // Exact reads need no embedding model. Native embedding and rescue run before a write embeds.
        let embeddingReady;
        const prepareEmbedding = () => {
            embeddingReady ??= embedder.initialize().then(() => rescueAgentdbEmbedder({ embedder }));
            return embeddingReady;
        };`;
export const captureCostEdits = [
  [coldFrom, coldTo], [modelFrom, modelTo],
  ['return { database, embedder, isWasm: false, close() {',
   'return { database, embedder, prepareEmbedding, isWasm: false, close() {'],
  ['    rescueAgentdbEmbedder(agentdb).catch(() => { });',
   "    if (typeof agentdb.prepareEmbedding !== 'function') rescueAgentdbEmbedder(agentdb).catch(() => { });"],
  ['async function embedForBridge(agentdb, text) {',
   'async function embedForBridge(agentdb, text) {\n    await agentdb?.prepareEmbedding?.();'],
];
const reverseCost = source => captureCostEdits.reduceRight((s, [from, to]) => s.replace(to, () => from), source)
  .replace(previousModelTo, () => modelFrom);
// Upstream bridgeStoreEntry permits legacy stores without vector_indexes.
// Retain the exact old requirement only for historical composition/reversal.
export const legacySchemaCheck = "        if (!database.prepare(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'vector_indexes'`).get())\n            throw new Error('memory-entries-only mode: vector_indexes table missing');\n";
const embeddingAnchor = '        const embedder = new EmbeddingService({';
const normalizeLegacy = source => reverseCost(source).replace(legacySchemaCheck, '');
// Owner correction: restore the retained baseline. These renditions exist only
// to recognize and undo the withdrawn startup changes, never to reinstall them.
export const legacyDescriptor = { ...base, applicability,
  historicalPatchSource: (source, current = '') => {
    const result = base.patchSource(source); let next = result.next;
    if (captureCostEdits.every(([, to]) => current.includes(to)))
      next = captureCostEdits.reduce((s, [from, to]) => s.replace(from, () => to), next);
    else {
      if (current.includes(coldTo)) next = next.replace(coldFrom, () => coldTo);
      if (current.includes(previousModelTo)) next = next.replace(modelFrom, () => previousModelTo);
    }
    if (current.includes(legacySchemaCheck)) next = next.replace(embeddingAnchor, () => legacySchemaCheck + embeddingAnchor);
    return { ...result, next };
  },
  hasPatch: source => base.hasPatch(normalizeLegacy(source)),
  isPatched: source => base.isPatched(source) && !captureCostEdits.some(([, to]) => source.includes(to)),
  reverse: source => base.reverse(normalizeLegacy(source)),
  patchSource(source) {
    const result = base.patchSource(normalizeLegacy(source));
    return { ...result, applied: result.next === source ? [] : [...result.applied, 'restore-native-initialization'] };
  },
};
// Owner withdrawal: return to the full upstream registry; no substitute driver.
const withdrawn = withdrawDescriptor(legacyDescriptor, source =>
  specs.some(spec => source.includes(spec.identity))
  && !source.includes('MEMORY_ENTRIES_ONLY') && !source.includes('memoryEntriesOnly'));
// Keep the independent error-propagation bug fix; it must not select a driver.
const toolSpec = specs.find(spec => spec.id === 'memory-tools');
const errorSpec = { ...toolSpec, edits: toolSpec.edits.map(edit => ({
  ...edit, new: edit.new.replace('dbPath, memoryEntriesOnly: true', 'dbPath'),
})) };
// 3.71.4 keeps the same retrieval contract and adds native caller-path authority.
// Recognize both exact published signatures without rewriting the path resolver.
const withContext = source => source
  .replace('handler: async (input) => {', 'handler: async (input, context) => {')
  .replace('resolveDbPathOption(input.dbPath)', 'resolveDbPathOption(input.dbPath, context)');
// 3.75 adds native agent namespace partitions. Keep its validation and returned
// scope metadata byte-for-byte; only the existing failed-read guard is added.
const withScope = source => withContext(source)
  .replace("            const namespace = input.namespace || 'default';", `            // #1227: a scoped read only ever sees its own scope's namespace.
            const scoped = resolveScopedNamespace({ scope: input.scope, agentId: input.agentId, namespace: input.namespace || 'default' });
            if (!scoped.ok) {
                return { key, namespace: input.namespace, value: null, found: false, error: scoped.error };
            }
            const namespace = scoped.namespace;
            const scopeInfo = scoped.scope ? { scope: scoped.scope, agentId: scoped.agentId } : {};`)
  .replace('                        namespace,\n                        value,',
    '                        namespace,\n                        ...scopeInfo,\n                        value,')
  .replace('                    namespace,\n                    value: null,\n                    found: false,\n                };',
    '                    namespace,\n                    ...scopeInfo,\n                    value: null,\n                    found: false,\n                };');
const toolErrors = [makeSurface(errorSpec), makeSurface({ ...errorSpec,
  edits: errorSpec.edits.map(edit => ({ ...edit, old: withContext(edit.old), new: withContext(edit.new) })),
}), makeSurface({ ...errorSpec,
  edits: errorSpec.edits.map(edit => ({ ...edit, old: withScope(edit.old), new: withScope(edit.new) })),
})];
const selectToolErrors = source => {
  const matches = toolErrors.filter(surface => !surface.patch(source).missing.length);
  return matches.length === 1 ? matches[0] : null;
};
export const descriptor = { ...withdrawn,
  isPatched(source) {
    if (!source.includes(toolSpec.identity)) return withdrawn.isPatched(source);
    const native = ownerApplied(source) ? reverseOwner(source) : source;
    return selectToolErrors(native)?.patched(native) ?? false;
  },
  hasPatch: source => toolErrors.some(surface => surface.patched(source)) || legacyDescriptor.hasPatch(source),
  reverse: source => {
    const restored = legacyDescriptor.reverse(source);
    return source.includes(toolSpec.identity) ? selectToolErrors(restored)?.reverse(restored) ?? source : restored;
  },
  patchSource: source => {
    if (!source.includes(toolSpec.identity)) return withdrawn.patchSource(source);
    const restored = legacyDescriptor.reverse(source);
    return selectToolErrors(restored)?.patch(restored)
      ?? { next: source, applied: [], missing: ['memory-tools:unrecognized-or-ambiguous-signature'] };
  },
};
