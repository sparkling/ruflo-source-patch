// Brain #574: an RVF product reference is not an arbitrary substring of another identifier.
import fs from 'node:fs';
import path from 'node:path';
import { HOME_BASE } from '../cwd/paths.mjs';
import { discover as discoverBrain } from '../brain-managed-memory-boundary/discovery.mjs';
import { existingPathRelative } from '../path-containment.mjs';
export const NAME = 'brain-grounding-identifiers';
export const RELATIVE = 'scripts/ground-before-write.sh';
export const PATCH_MARKER = 'ruflo-source-patch (stuinfla/ruvnet-brain#574 rvf-identifiers)';
export const MATCHER = `# ${PATCH_MARKER}: keep other products and all evidence checks unchanged.
rsp_grounding_term_present() {
  [[ $1 == *"$2"* ]] || return 1
  [ "$2" = "rvf" ] || return 0
  local rsp_had_nocase=0 rsp_matched=1
  shopt -q nocasematch && rsp_had_nocase=1
  shopt -u nocasematch
  # Delimiters include namespace/package/path punctuation and underscores. Preserve
  # RVFStore/rvfStore/myRvfStore and version suffixes; srvfdw/SRVFDW are not RVF.
  local rsp_token='(^|[^a-zA-Z0-9])[rR][vV][fF]([^a-zA-Z0-9]|$)'
  local rsp_prefix='(^|[^a-zA-Z0-9])[rR][vV][fF][A-Z0-9]'
  local rsp_camel='[a-z0-9]R[vV][fF]([A-Z0-9]|[^a-zA-Z0-9]|$)'
  # A JSON-escaped boundary is uncertain without parsing: retain that raw match.
  local rsp_escape='\\\\(u[0-9a-fA-F]{4}|[nrtbf])[rR][vV][fF]'
  [[ $1 =~ $rsp_token || $1 =~ $rsp_prefix || $1 =~ $rsp_camel || $1 =~ $rsp_escape ]] && rsp_matched=0
  [ "$rsp_had_nocase" = "1" ] && shopt -s nocasematch
  return "$rsp_matched"
}`;
const raw = `MISSING=""
SEEN=""
for t in agentdb metaharness ruvector aidefence agentic-flow agentic-qe ruv-swarm rvf ruflo; do
  [[ $INPUT == *"$t"* ]] || continue`;
const projected = `    for t in $SEEN; do
      [[ $PROJECTED == *"$t"* ]] || continue`;
export const EDITS = [
  [raw, MATCHER + '\n\n' + raw.replace('[[ $INPUT == *"$t"* ]]', 'rsp_grounding_term_present "$INPUT" "$t"')],
  [projected, projected.replace('[[ $PROJECTED == *"$t"* ]]', 'rsp_grounding_term_present "$PROJECTED" "$t"')],
];
// 5.5.7 retains a native list of unseparated RVF suffixes. Keep every native
// positive and add only the existing identifier/uncertain-boundary coverage.
export const NATIVE_MATCHER = MATCHER.replace(
  '  [[ $1 =~ $rsp_token',
  '  shopt -s nocasematch\n  [[ $1 =~ $RVF_RE ]] && rsp_matched=0\n  shopt -u nocasematch\n  [[ $1 =~ $rsp_token');
export const NATIVE_EDITS = [
  ["RVF_RE='(^|[^a-zA-Z0-9])rvf([^a-zA-Z0-9]|$|database|store|runtime|index|format|reader|writer|vector|client|engine|loader|file|bin|cli|sdk|query|search|embed|shard)'\nfor t in agentdb metaharness ruvector aidefence agentic-flow agentic-qe ruv-swarm rvf ruflo; do\n  if [ \"$t\" = \"rvf\" ]; then\n    # Issue #574: fast substring pre-filter avoids O(n) ERE backtracking on 900 KB payloads;\n    # then require word/token boundary so `pg_foreign_server.srvfdw` does not false-positive.\n    [[ $INPUT == *\"rvf\"* ]] || continue\n    [[ $INPUT =~ $RVF_RE ]] || continue\n  else\n    [[ $INPUT == *\"$t\"* ]] || continue\n  fi\n", "RVF_RE='(^|[^a-zA-Z0-9])rvf([^a-zA-Z0-9]|$|database|store|runtime|index|format|reader|writer|vector|client|engine|loader|file|bin|cli|sdk|query|search|embed|shard)'\n" + NATIVE_MATCHER + '\n\n' + 'for t in agentdb metaharness ruvector aidefence agentic-flow agentic-qe ruv-swarm rvf ruflo; do\n  rsp_grounding_term_present "$INPUT" "$t" || continue\n'],
  ["    for t in $SEEN; do\n      if [ \"$t\" = \"rvf\" ]; then\n        [[ $PROJECTED == *\"rvf\"* ]] || continue\n        [[ $PROJECTED =~ $RVF_RE ]] || continue\n      else\n        [[ $PROJECTED == *\"$t\"* ]] || continue\n      fi\n", '    for t in $SEEN; do\n      rsp_grounding_term_present "$PROJECTED" "$t" || continue\n'],
];
const variants = [EDITS, NATIVE_EDITS];
const count = (source, part) => source.split(part).length - 1;
export const hasPatch = source => source.includes(PATCH_MARKER);
const matching = (source, patched) => variants.filter(edits => edits.every(([from, to]) => count(source, patched ? to : from) === 1));
export const isPatched = source => count(source, PATCH_MARKER) === 1 && matching(source, true).length === 1;
export function patchSource(source) {
  if (isPatched(source)) return { next: source, applied: [], missing: [] };
  const matches = matching(source, false);
  if (hasPatch(source) || matches.length !== 1)
    return { next: source, applied: [], missing: ['native-rvf-product-scan'] };
  return { next: matches[0].reduce((text, [from, to]) => text.replace(from, () => to), source),
    applied: ['rvf-product-identifiers'], missing: [] };
}
export const reverse = source => isPatched(source)
  ? matching(source, true)[0].reduceRight((text, [from, to]) => text.replace(to, () => from), source) : source;
const surfaces = () => discoverBrain({ includeOwned: true, allowMissingActive: true,
  ownedMarkers: [PATCH_MARKER], ownedRelatives: [RELATIVE], requiredRelatives: [],
}).filter(surface => surface.kind === 'full');
export const discover = () => surfaces().map(surface => path.join(surface.root, RELATIVE));
export function preflight() {
  const selected = surfaces(), errors = [];
  if (!selected.length) errors.push('No selected native grounding guard');
  for (const surface of selected) {
    const file = path.join(surface.root, RELATIVE);
    try {
      const stat = fs.lstatSync(file);
      if (!stat.isFile() || stat.isSymbolicLink() || !stat.size || stat.nlink !== 1
        || stat.uid !== fs.statSync(HOME_BASE).uid || existingPathRelative(surface.root, file) !== RELATIVE)
        throw Error('absent, empty, foreign or indirect grounding guard');
      if (patchSource(fs.readFileSync(file, 'utf8')).missing.length)
        throw Error('native grounding classifier anchors do not match');
    } catch (error) { errors.push(`${file}: ${error.message}`); }
  }
  return { ok: errors.length === 0, errors };
}
// Retire only on native equivalent identifier discrimination with genuine RVF use,
// uncertain input, evidence and substance controls preserved. Other retirements stay separate.
export const descriptor = { name: NAME, atomic: true, missingIsIncomplete: true,
  discover, preflight, patchSource, hasPatch, isPatched, reverse };
