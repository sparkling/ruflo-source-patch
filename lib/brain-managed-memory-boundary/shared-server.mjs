// Keep lazy composer helpers separate from its descriptor to avoid import-order
// cycles when the full atomic boundary installer is the entry point.
import { composeSource, COMPOSE_TARGETS, isOurs, isKnownFileComposition } from '../plugin-compose.mjs';
import { readState } from '../cwd/state.mjs';
import path from 'node:path';
import { resolveActive } from './discovery.mjs';
import { SPECS as decisionSpecs, hasPatch as hasDecision, preflight as decisionPreflight } from '../brain-decision-mcp/patcher.mjs';
const NAME = 'brain-managed-memory-boundary';
export function serverTargets(includeBoundary = true) {
  const siblings = readState().pluginTargets.filter(target => target !== NAME && COMPOSE_TARGETS.includes(target));
  if (!includeBoundary && siblings.includes('brain-decision-mcp'))
    throw new Error('Remove brain-decision-mcp before its required brain-managed-memory-boundary predecessor');
  return includeBoundary ? [NAME, ...siblings] : siblings;
}
export const composeServer = (source, file, includeBoundary = true) => composeSource(source, serverTargets(includeBoundary), { file });
export const hasServerOwner = source => isOurs(source, COMPOSE_TARGETS);
export const knownServerComposition = (pristine, current, file) => isKnownFileComposition(pristine, current, file);
// The custom boundary transaction must not advertise a selected sibling before
// proving its shell companions and the native generation it will dispatch.
export function preflightServerDependencies(surface, source) {
  if (!hasDecision(source)) return;
  const active = resolveActive({ requiredRelatives: [] }).surface;
  const files = new Set([surface, active].flatMap(owner => decisionSpecs
    .filter(spec => owner.kind === 'full' || spec.relative.startsWith('mcp/'))
    .map(spec => path.join(owner.root, spec.relative))));
  const proof = decisionPreflight([...files], { selected: serverTargets() });
  if (!proof.ok) throw new Error(`selected decision MCP prerequisite: ${proof.errors.join('; ')}`);
}
