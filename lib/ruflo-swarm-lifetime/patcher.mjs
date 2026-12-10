// Ruflo #5194: retain untracked lifetimes and provide guarded existing-ID recovery.
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { discover as discoverCli } from '../cwd/package-discovery.mjs';
import { recoverSwarm, recoveryToolMetadata } from './runtime.mjs';

export const NAME = 'ruflo-swarm-lifetime';
export const MARKER = 'ruflo-source-patch (ruflo#5194)';
const ttlBranch = [
  '        else {',
  '            const ageMs = nowMs - new Date(swarm.updatedAt).getTime();',
  '            if (Number.isFinite(ageMs) && ageMs > ORPHAN_TTL_MS) {',
  '                orphanReason = `no pid recorded and heartbeat is ${Math.round(ageMs / 3600000)}h stale`;',
  '            }',
  '        }',
].join('\n');
const ttlComment = [
  ' *   - TTL fallback: pre-#1799 entries have no `pid`; reap them when their',
  ' *     `updatedAt` is older than 24h. This is conservative — long-idle but',
  ' *     legitimately running swarms can recover by writing a heartbeat.',
].join('\n');
const recoveryObject = JSON.stringify(recoveryToolMetadata, null, 4).replace(/\n}$/, ',\n    handler: recoverSwarm\n}');
export const preventionEdits = [
  [ttlComment, ' *   - A missing tracked PID gives no lifetime evidence; only an explicit stop\n *     can terminate that record. Default initialization deliberately omits PID.'],
  ['const ORPHAN_TTL_MS = 24 * 60 * 60 * 1000;\n', `// ${MARKER}: no invented heartbeat lease for PID-less native swarms.\n`],
  ['    const nowIso = new Date().toISOString();\n    const nowMs = Date.now();', '    const nowIso = new Date().toISOString();'],
  [ttlBranch, '        // No tracked PID: lifetime remains owner-controlled.'],
];
export const edits = [
  ...preventionEdits,
  ["import { join } from 'node:path';", "import { join } from 'node:path';\nimport { createHash } from 'node:crypto';"],
  ['export function loadSwarmStore() {', 'function readSwarmStoreUnreconciled() {'],
  ['    // #1799 — reconcile orphans on every load and persist if anything changed.',
    '    return store;\n}\nexport function loadSwarmStore() {\n    const store = readSwarmStoreUnreconciled();\n    // #1799 — reconcile orphans on every load and persist if anything changed.'],
  ['export const swarmTools = [', `${recoverSwarm.toString()}\n\nexport const swarmTools = [\n    ${recoveryObject.replaceAll('\n', '\n    ')},`],
];
const count = (source, text) => text ? source.split(text).length - 1 : 0;
const defaultUntracked = source => source.includes('pid: config.trackHostProcess === true ? process.pid : undefined,')
  && source.includes('function withSwarmStoreLock(operation) {')
  && source.includes('        return operation();');
const legacyBoundary = source => {
  const start = source.indexOf('// Swarm state persistence'), end = source.indexOf('// Input validation', start);
  return start >= 0 && end > start ? createHash('sha256').update(source.slice(start, end)).digest('hex') : null;
};
// 3.85.6 fixes prevention natively. Keep only our separately authorized,
// existing-ID recovery; never rewrite the native reconciliation function.
const preventionNative = source => {
  const fn = source.match(/function reconcileOrphanSwarms\(store\) \{[\s\S]*?\n\}/)?.[0];
  return fn && createHash('sha256').update(fn).digest('hex') === 'c6dcc192fdf1f800fd040e06ac97e97991ff4d5cdcd9a7623ae8f859caf10e59';
};
const recoveryOnlyEdits = edits.slice(preventionEdits.length).map(([from, next], index) =>
  [from, index === 0 ? next + `\n// ${MARKER}: guarded recovery; native lifetime prevention retained.` : next]);
const profiles = [
  { recovery: true, edits, qualified: source => defaultUntracked(source)
    && source.includes("import { nullPrototypeRecords, readPreservedJsonStore } from './record-store.js';") },
  { recovery: false, edits: preventionEdits, qualified: source => defaultUntracked(source)
    && source.includes("import { nullPrototypeRecords } from './record-store.js';")
    && legacyBoundary(source) === '01ef5099ddfc58d316ad3830dead3cb2f0ad4b6dc6a01118bf790e392d2ebc22' },
  { recovery: true, edits: recoveryOnlyEdits, qualified: source => defaultUntracked(source)
    && preventionNative(source)
    && source.includes("import { nullPrototypeRecords, readPreservedJsonStore } from './record-store.js';") },
];
const restore = (source, profile) => [...profile.edits].reverse().reduce((s, [from, next]) => s.replace(next, () => from), source);
const nativeProfile = source => profiles.find(p => p.qualified(source) && p.edits.every(([from]) => count(source, from) === 1));
export const hasPatch = source => source.includes(MARKER);
const patchedProfile = source => count(source, MARKER) === 1 && profiles.find(p => p.edits.every(([, next]) => count(source, next) === 1)
  && nativeProfile(restore(source, p)) === p);
export const isPatched = source => Boolean(patchedProfile(source));
export const nativeRecoverySupported = source => Boolean((patchedProfile(source) || nativeProfile(source))?.recovery);
export function patchSource(source) {
  if (isPatched(source)) return { next: source, applied: [], missing: [] };
  const profile = nativeProfile(source);
  if (hasPatch(source) || !profile)
    return { next: source, applied: [], missing: ['native PID-less TTL, preserved-store and exact recovery boundary'] };
  return { next: profile.edits.reduce((s, [from, next]) => s.replace(from, () => next), source),
    applied: [NAME, profile.recovery ? 'guarded-recovery' : 'legacy-prevention-only'], missing: [] };
}
export function reverse(source) {
  const profile = patchedProfile(source);
  return profile ? restore(source, profile) : source;
}
export const discover = () => discoverCli(['@claude-flow', 'cli', 'dist', 'src', 'mcp-tools', 'swarm-tools.js']);
export function preflight(files = discover()) {
  const errors = [];
  for (const file of files) try {
    const stat = fs.lstatSync(file);
    if (!stat.isFile() || stat.isSymbolicLink() || !stat.size) throw Error('unsafe native swarm module');
    if (patchSource(fs.readFileSync(file, 'utf8')).missing.length) throw Error('native source contract is unqualified');
  } catch (error) { errors.push(file + ': ' + error.message); }
  return { ok: !errors.length, errors };
}
// Retire on proven native PID-less lifetime behavior once owner-held recoveries are settled,
// or an equivalent supported native recovery exists. No automatic fleet scan is required.
export const descriptor = { name: NAME, atomic: true, missingIsIncomplete: true,
  discover, preflight, patchSource, hasPatch, isPatched, reverse };
