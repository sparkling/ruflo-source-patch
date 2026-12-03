// Brain #515: distinguish unavailable ADR inspection phases without changing policy decisions.
// Independent of the already-native bounded transport target and its retained retirement.
import fs from 'node:fs';
import path from 'node:path';
import { HOME_BASE } from '../cwd/paths.mjs';
import { discover as discoverBrain } from '../brain-managed-memory-boundary/discovery.mjs';
import { existingPathRelative } from '../path-containment.mjs';
import { PATCH_MARKER as TRANSPORT_MARKER, SPECS as TRANSPORT_SPECS } from '../brain-adr-envelope/patcher.mjs';
export const NAME = 'brain-adr-diagnostics';
export const PATCH_MARKER = 'ruflo-source-patch (stuinfla/ruvnet-brain#515 adr-diagnostics)';
export const SPEC = { relative: 'scripts/adr-currency-gate.mjs', edits: [[
    `    try {
      const deadline = Math.min(Number(process.env.RUVNET_DECISION_DEADLINE) || Infinity, Date.now() + 3000);
      const payload = JSON.parse(fs.readFileSync(0, 'utf8'));
      const scope = owningEditedCheckout(payload, deadline);
      if (scope) {
        const result = await boundedStaleGovernorsOf(scope, deadline);
        if (result.skipped) { process.stderr.write(result.skipped + '\\n'); process.exitCode = 3; }
        else if (result.stale.length) { process.stderr.write(refusalText(scope.rel, result.stale) + '\\n'); process.exitCode = 2; }
      }
    } catch { process.stderr.write('ADR owning-checkout inspection unavailable; no currency verdict was obtained.\\n'); process.exitCode = 3; }`,
    `    // ${PATCH_MARKER}: fixed failure phases; never expose exception text or event content.
    let inspectionPhase = 'input-read';
    try {
      const deadline = Math.min(Number(process.env.RUVNET_DECISION_DEADLINE) || Infinity, Date.now() + 3000);
      const raw = fs.readFileSync(0, 'utf8');
      inspectionPhase = 'input-parse';
      const payload = JSON.parse(raw);
      inspectionPhase = 'owning-checkout';
      const scope = owningEditedCheckout(payload, deadline);
      if (scope) {
        inspectionPhase = 'evaluation';
        const result = await boundedStaleGovernorsOf(scope, deadline);
        if (result.skipped) { process.stderr.write(result.skipped + '\\n'); process.exitCode = 3; }
        else if (result.stale.length) { process.stderr.write(refusalText(scope.rel, result.stale) + '\\n'); process.exitCode = 2; }
      }
    } catch (error) {
      const reason = inspectionPhase === 'input-read' ? 'ADR input read unavailable'
        : inspectionPhase === 'input-parse' ? 'ADR input JSON invalid or incomplete'
        : inspectionPhase === 'evaluation' ? 'ADR currency evaluation unavailable'
        : error?.message === 'ADR scope deadline exceeded' ? 'ADR owning-checkout deadline exceeded'
        : error?.code === 'ETIMEDOUT' ? 'ADR owning-checkout timed out'
        : 'ADR owning-checkout inspection unavailable';
      process.stderr.write(reason + '; no currency verdict was obtained.\\n'); process.exitCode = 3;
    }`,
  ]] };
const count = (source, text) => source.split(text).length - 1;
export const hasPatch = source => source.includes(PATCH_MARKER);
export const isPatched = source => count(source, PATCH_MARKER) === 1
  && SPEC.edits.every(([, to]) => count(source, to) === 1);
export function patchSource(source) {
  if (isPatched(source)) return { next: source, applied: [], missing: [] };
  if (hasPatch(source) || SPEC.edits.some(([from]) => count(source, from) !== 1))
    return { next: source, applied: [], missing: ['native-adr-inspection-main'] };
  return { next: SPEC.edits.reduce((text, [from, to]) => text.replace(from, () => to), source),
    applied: ['adr-inspection-diagnostics'], missing: [] };
}
export const reverseSource = source => isPatched(source)
  ? SPEC.edits.reduceRight((text, [from, to]) => text.replace(to, () => from), source) : source;
const surfaces = () => discoverBrain({ includeOwned: true, allowMissingActive: true,
  ownedMarkers: [PATCH_MARKER, TRANSPORT_MARKER],
  ownedRelatives: [SPEC.relative, ...TRANSPORT_SPECS.map(spec => spec.relative)],
  // Missing expected ADR sources stay visible to this target's preflight. Other targets do not require them.
  requiredRelatives: [],
}).filter(surface => surface.kind === 'full');
export const discover = () => surfaces().map(surface => path.join(surface.root, SPEC.relative));
export function preflight() {
  const errors = [], selected = surfaces();
  if (!selected.length) errors.push('No selected native ADR inspection source');
  for (const surface of selected) {
    const file = path.join(surface.root, SPEC.relative);
    try {
      const stat = fs.lstatSync(file);
      if (!stat.isFile() || stat.isSymbolicLink() || !stat.size || stat.nlink !== 1
        || stat.uid !== fs.statSync(HOME_BASE).uid
        || existingPathRelative(surface.root, file) !== SPEC.relative)
        throw Error('absent, empty, foreign or indirect ADR inspection member');
      if (patchSource(fs.readFileSync(file, 'utf8')).missing.length)
        throw Error('native ADR inspection anchors do not match');
    } catch (error) { errors.push(`${file}: ${error.message}`); }
  }
  return { ok: errors.length === 0, errors };
}
// Retire only on a native equivalent that preserves failure phase, privacy, status and deadline semantics.
export const descriptor = { name: NAME, atomic: true, missingIsIncomplete: true,
  discover, patchSource, hasPatch, isPatched, reverse: reverseSource, preflight };
