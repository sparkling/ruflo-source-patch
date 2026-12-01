// Keep lazy composer helpers separate from its descriptor to avoid import-order
// cycles when the full atomic boundary installer is the entry point.
import { composeSource, COMPOSE_TARGETS, isOurs, isKnownFileComposition } from '../plugin-compose.mjs';
import { readState } from '../cwd/state.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { resolveActive } from './discovery.mjs';
import { reverseMcp } from './transforms.mjs';
import { SPECS as decisionSpecs, hasPatch as hasDecision, isPatched as decisionPatched,
  preflight as decisionPreflight, projectPreflight, installedPredecessorProof,
  exactDecisionPredecessor } from '../brain-decision-mcp/patcher.mjs';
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
  if (surface.publisher) {
    const sha = text => createHash('sha256').update(text).digest('hex');
    const server = exactDecisionPredecessor(source);
    const generation = exactDecisionPredecessor(fs.readFileSync(path.join(surface.root, 'mcp/managed-cli-generation.mjs'), 'utf8'));
    if (server === null || generation === null || sha(reverseMcp(server)) !== surface.publisher.profile.server
        || sha(generation) !== surface.publisher.profile.generation)
      throw Error(`${surface.root}: unqualified native publisher pair composition`);
    if (surface.publisher.profile.decision === false && serverTargets().includes('brain-decision-mcp')) {
      const active = resolveActive({ requiredRelatives: [] }).surface;
      const current = exactDecisionPredecessor(fs.readFileSync(path.join(active.root, 'mcp/server.mjs'), 'utf8'));
      if (current === null || sha(reverseMcp(current)) !== surface.publisher.profile.server)
        throw Error(`${surface.root}: legacy publisher cannot preserve the selected decision planner`);
    }
  }
  if (!hasDecision(source)) return [];
  const active = resolveActive({ requiredRelatives: [] }).surface;
  const files = new Set([surface, active].flatMap(owner => decisionSpecs
    .filter(spec => owner.kind === 'full' || spec.relative.startsWith('mcp/'))
    .map(spec => path.join(owner.root, spec.relative))));
  const selected = serverTargets();
  const proof = decisionPreflight([...files], { selected });
  if (!proof.ok) throw new Error(`selected decision MCP prerequisite: ${proof.errors.join('; ')}`);
  const companions = [...files].filter(file => !file.endsWith('/mcp/server.mjs'));
  installedPredecessorProof(companions, { selected });
  // A pure projection is not an installed companion. Return only the proven
  // non-server members so the existing transaction can commit them first.
  return companions.map(file => {
    const current = fs.readFileSync(file, 'utf8');
    const relative = path.relative(path.dirname(path.dirname(file)), file).split(path.sep).join('/');
    const projected = projectPreflight(current, { relative, selected, includePristine: true });
    if (projected.missing.length) throw new Error(`${file}: ${projected.missing.join('; ')}`);
    const next = composeSource(projected.pristine, selected, { file });
    if (!decisionPatched(next)) throw new Error(`${file}: selected decision companion is incomplete`);
    return { file, current, pristine: projected.pristine, next };
  });
}
