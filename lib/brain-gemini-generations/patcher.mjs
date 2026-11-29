// Brain #554 / #153: Gemini participates in native generation lifetime leases.
import fs from 'node:fs';
import { withdrawDescriptor } from '../ruflo-memory-entries-only/transform.mjs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { GLOBAL_ROOTS } from '../cwd/paths.mjs';
import { discover as discoverConsole } from '../brain-console-lifecycle/discovery.mjs';
import { brainGeminiGenerations } from './runtime.mjs';
export const NAME = 'brain-gemini-generations';
export const MARKER = 'ruflo-source-patch (stuinfla/ruvnet-brain#554/#153)';
export const PRUNER_START = 'export function prunePluginGenerations(';
export const PRUNER_END = '/** Size of a directory tree';
export const REGISTRY_START = 'var HookRegistry = class {';
export const REGISTRY_END = '\n// ';
const PRUNER_HASHES = new Set([
  '8340c0e75dae3e77e22e940f54ab58f60afcd5de293b4848346d08200218d4a0',
  // Exact older lease-aware pruner: collector.retain also protects its expired legacy roots.
  '14e41655be4f737ea580ecaecdeac9eb3191a8d3ffd2cd96bf1483887ddee4c4',
]);
const REGISTRY_HASHES = new Set([
  'b807e80a8dfa361a4e934942b9ee20636b25ba85ffa0a7dd2c0f01335eae5aab',
  '97ad1d5e77b1a324d89247a01eeac48cbb9ff6973077a720dc777ef8eb3ed582',
]);
const count = (source, text) => source.split(text).length - 1;
const digest = text => createHash('sha256').update(text).digest('hex');
export function boundary(source, start, end) {
  if (count(source, start) !== 1) return null;
  const begin = source.indexOf(start), finish = source.indexOf(end, begin + start.length);
  return finish < 0 ? null : source.slice(begin, finish);
}
const factory = '// ' + MARKER + ': native host PID-incarnation leases.\n' + brainGeminiGenerations.toString() + '\n';
const hostPrefix = factory
  + "import rspBrainFs from 'node:fs';\nimport rspBrainPath from 'node:path';\nimport rspBrainOs from 'node:os';\n"
  + "import { spawnSync as rspBrainSpawnSync } from 'node:child_process';\n"
  + 'const rspBrainGenerations = brainGeminiGenerations({ fs: rspBrainFs, path: rspBrainPath, os: rspBrainOs, spawnSync: rspBrainSpawnSync, process });\n\n';
export const HOST_EDITS = [
  [REGISTRY_START, hostPrefix + REGISTRY_START],
  ['    this.processHooksFromConfig();',
    '    this.processHooksFromConfig();\n    try { rspBrainGenerations.acquire(this.entries); }\n'
      + '    catch (error) { debugLogger.warn("Brain hook generation lease unavailable; cleanup must retain uncertain hosts", error); }'],
];
export const PRUNER_EDITS = [
  [PRUNER_START, factory + PRUNER_START],
  ['  const keep = new Set(active.map((p) => path.resolve(p)));',
    '  let geminiGenerations;\n  try { geminiGenerations = brainGeminiGenerations({ fs, path, os, spawnSync, process }).collector(active, processIdentity); }\n'
      + '  catch (error) { return nothing("Gemini generation ownership unavailable: " + error.message); }\n'
      + '  const keep = new Set([...active, ...geminiGenerations.roots].map((p) => path.resolve(p)));'],
  ['    if (currentRaw !== registryRaw) continue;',
    '    if (currentRaw !== registryRaw) continue;\n    const geminiReason = geminiGenerations.retain(candidate.path);\n'
      + '    if (geminiReason) { cleanupBlocked.push({ version: candidate.version, reason: geminiReason }); continue; }'],
];
const bundles = [HOST_EDITS, PRUNER_EDITS];
export const hasPatch = source => source.includes(MARKER);
export function reverse(source) {
  return bundles.flat().reduceRight((body, [from, to]) => body.replace(to, () => from), source);
}
function nativeKind(source) {
  const pruner = boundary(source, PRUNER_START, PRUNER_END);
  if (pruner && PRUNER_HASHES.has(digest(pruner))) return 1;
  const registry = boundary(source, REGISTRY_START, REGISTRY_END);
  if (registry && REGISTRY_HASHES.has(digest(registry))) return 0;
  return -1;
}
export function historicalIsPatched(source) {
  if (!hasPatch(source)) return false;
  const restored = reverse(source), kind = nativeKind(restored);
  return kind >= 0 && bundles[kind].every(([, next]) => count(source, next) === 1)
    && !hasPatch(restored);
}
export function historicalPatchSource(source) {
  if (historicalIsPatched(source)) return { next: source, applied: [], missing: [] };
  const kind = nativeKind(source), edits = bundles[kind];
  if (hasPatch(source) || kind < 0 || !edits.every(([from]) => count(source, from) === 1))
    return { next: source, applied: [], missing: ['reviewed native Gemini registry or Brain pruner boundary'] };
  const next = edits.reduce((body, [from, to]) => body.replace(from, () => to), source);
  return { next, applied: [kind === 0 ? 'native-gemini-generation-lease' : 'native-gemini-generation-retention'], missing: [] };
}
export function discover() {
  const files = new Set(discoverConsole({ ownedMarker: MARKER, allInstallerVersions: true })
    .filter(file => file.endsWith('/bin/install.mjs')));
  for (const root of GLOBAL_ROOTS) {
    const pkg = path.join(root, '@google/gemini-cli');
    try {
      if (JSON.parse(fs.readFileSync(path.join(pkg, 'package.json'), 'utf8')).name !== '@google/gemini-cli') continue;
      const bundle = fs.realpathSync(path.join(pkg, 'bundle'));
      for (const name of fs.readdirSync(bundle)) {
        if (!/^chunk-[A-Z0-9]+\.js$/.test(name)) continue;
        const file = path.join(bundle, name), stat = fs.lstatSync(file);
        if (stat.isFile() && !stat.isSymbolicLink() && fs.readFileSync(file, 'utf8').includes(REGISTRY_START)) files.add(file);
      }
    } catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
  return [...files];
}
// Owner withdrawal: keep the exact historical transform only for provenance and removal.
// A new install must preserve native client behavior, never reintroduce this overlay.
export const isPatched = source => !hasPatch(source) && historicalPatchSource(source).missing.length === 0;
export const patchSource = source => descriptor.patchSource(source);
export const descriptor = { ...withdrawDescriptor({ name: NAME, atomic: true, missingIsIncomplete: true,
  discover, patchSource: historicalPatchSource, hasPatch, isPatched: historicalIsPatched, reverse }, isPatched),
  restorationOnly: true };
