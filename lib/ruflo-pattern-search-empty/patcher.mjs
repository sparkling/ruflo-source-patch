import fs from 'node:fs';
import { discover as discoverCli } from '../cwd/package-discovery.mjs';

export const NAME = 'ruflo-pattern-search-empty';
export const PATCH_MARKER = 'ruflo-source-patch (ruflo#3288 healthy-empty search)';
export const ANCHOR = '            const result = await bridge.bridgeSearchPatterns({ query, topK, minConfidence });\n';
export const REPLACEMENT = ANCHOR + `            // ${PATCH_MARKER}: zero hits do not imply controller failure.
            if (result?.controller === 'reasoningBank' && Array.isArray(result.results)
                && !result.degraded && !result.error && result.success !== false)
                return result;
`;
const count = (source, text) => source.split(text).length - 1;
export const hasPatch = source => source.includes(PATCH_MARKER);
export const isPatched = source => count(source, PATCH_MARKER) === 1
  && count(source, ANCHOR) === 1 && count(source, REPLACEMENT) === 1;
export function patchSource(source) {
  if (isPatched(source)) return { next: source, applied: [], missing: [] };
  if (hasPatch(source) || count(source, ANCHOR) !== 1)
    return { next: source, applied: [], missing: ['native-pattern-search-empty-anchor'] };
  return { next: source.replace(ANCHOR, REPLACEMENT), applied: [NAME], missing: [] };
}
export const reverseSource = source => isPatched(source) ? source.replace(REPLACEMENT, ANCHOR) : source;
export const discover = () => discoverCli(['@claude-flow', 'cli', 'dist', 'src', 'mcp-tools', 'agentdb-tools.js']);
export function preflight() {
  const errors = [];
  for (const file of discover()) {
    try {
      const stat = fs.lstatSync(file);
      if (!stat.isFile() || stat.isSymbolicLink() || !stat.size) throw new Error('unsafe native pattern search source');
      if (patchSource(fs.readFileSync(file, 'utf8')).missing.length) throw new Error('unproved native pattern search anchor');
    } catch (error) { errors.push(`${file}: ${error.message}`); }
  }
  return { ok: errors.length === 0, errors };
}
export const descriptor = { name: NAME, atomic: true, missingIsIncomplete: true,
  discover, preflight, patchSource, hasPatch, isPatched, reverse: reverseSource };
