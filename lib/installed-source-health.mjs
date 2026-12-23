// The incremental view uses the same desired state, physical claimants and
// native bundle checks as the existing writer. It never performs a repair.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { compositionDescriptors, compositionBundles, descriptorPreflight } from './plugin-compose.mjs';
import { contribute } from './composition-proof.mjs';
import { cliDescriptor, physicalFile } from './cwd/composition-adapter.mjs';
import { ENTRIES, discover as discoverCli, inspectFile, WITHDRAWN_GRAPH_SUFFIX, withdrawnGraphPresent } from './cwd/patch-library.mjs';
import { WITHDRAWN_VECTOR_ENTRIES, withdrawnVectorPresent } from './cwd/native-vector-storage.mjs';
import { healthPass, healthContextUnits, inspectHealthProof, readHealthProof, writeHealthProof } from './incremental-health.mjs';
import { observeImplementation, assertImplementationFresh, sharedImplementation, targetImplementation } from './composition-code.mjs';
import { HOME_BASE, NPX_ROOT, GLOBAL_ROOTS, STABLE_DIR } from './cwd/paths.mjs';
import * as exportsOwner from './ruflo-codex-mod-exports/patcher.mjs';
import * as boundary from './brain-managed-memory-boundary/patcher.mjs';
import * as adrReindex from './adr-reindex/patcher.mjs';
import * as codexHooks from './codex-hooks/patcher.mjs';
import * as codexSkills from './codex-skills/patcher.mjs';
import { protectedQualification } from './protected-source-maintenance.mjs';
import { refuseSourceReuse } from './composition-inputs.mjs';
import { sharedShimRoots } from './ruflo-hooks-schema/patcher.mjs';
import { observeCorePair } from './ruflo-hooks-schema/shared.mjs';

const root = path.dirname(fileURLToPath(import.meta.url));
export const HEALTH_PROOF = path.join(STABLE_DIR, 'source-health.json');
const additive = { 'adr-reindex': adrReindex, 'codex-hooks': codexHooks,
  'ruflo-codex-skills': codexSkills, 'brain-codex-skills': codexSkills };
const rootValue = key => process.env[key] === undefined ? null
  : ['RUFLO_GLOBAL_ROOT', 'RSP_RUFLO_ADR_ROOTS'].includes(key)
    ? process.env[key].split(path.delimiter).filter(Boolean).map(value => path.resolve(value))
    : path.resolve(process.env[key]);
export const healthSelection = state => ({ patchTargets: [...state.patchTargets].sort(),
  pluginTargets: [...state.pluginTargets].sort(), all: state.all === true, retired: state.retired || {},
  context: { home: path.resolve(HOME_BASE), npx: path.resolve(NPX_ROOT), uid: process.getuid?.() ?? null,
    node: process.execPath, version: process.version, platform: process.platform,
    globalRoots: GLOBAL_ROOTS.map(value => path.resolve(value)), recordedRoots: state.globalRoots || [],
    roots: Object.fromEntries(['HOME', 'CODEX_HOME', 'RUVNET_BRAIN_HOME', 'RUFLO_SOURCE_PATCH_HOME',
      'RUFLO_NPX_ROOT', 'RUFLO_GLOBAL_ROOT', 'NPM_CONFIG_PREFIX', 'RSP_CODEX_HOME',
      'RSP_RUFLO_CODEX_MARKETPLACE', 'RSP_RUVNET_BRAIN_HOME', 'RSP_RUVNET_BRAIN_MARKETPLACE',
      'RSP_RUVNET_BRAIN_RUNTIME', 'RSP_RUVNET_BRAIN_KB', 'RSP_RUFLO_ADR_ROOTS', 'RSP_CODEX_BIN',
      'RSP_RUFLO_MARKETPLACE', 'RSP_RUVNET_BRAIN_INSTALLER'].map(k => [k, rootValue(k)])) } });

const errorsOf = value => value?.ok === false ? value.errors || ['source qualification failed'] : [];
const tracksCore = state => state.pluginTargets.some(name => ['ruflo-gemini-outcomes', 'ruflo-wrapper-guard'].includes(name));
const coreUnit = 'membership:codex-core';
// Observe every alias, but apply each entry once per physical member, as the writer does.
const physicalCliFiles = suffix => [...new Set(discoverCli(suffix).map(physicalFile))];
function fileVerdict(file, owners) {
  try {
    const current = fs.readFileSync(file, 'utf8'), backup = file + '.rsp-backup';
    let source = fs.existsSync(backup) ? fs.readFileSync(backup, 'utf8') : current;
    if (!source.length || owners.some(d => d.hasPatch?.(source)))
      throw Error('missing or unproved pristine requires its native owner');
    for (const owner of owners) {
      const result = contribute(owner, source, file);
      if (result.missing.length) throw Error(`${owner.name}: ${result.missing.join('; ')}`);
      source = result.out;
    }
    return { ok: source === current, errors: source === current ? [] : ['installed composition differs from desired source'] };
  } catch (error) { return { ok: false, errors: [error.message] }; }
}
function statusVerdict(status) {
  const absent = status.files === 0 && status.applicability?.state === 'not-applicable';
  const ok = status.applicability?.state !== 'error' && (absent || status.files > 0 && status.patched === status.files);
  return { ok, ...(status.applicability && { applicability: status.applicability }),
    errors: ok ? [] : [status.applicability?.reason || `${status.patched}/${status.files} native members qualified`] };
}

function completeRecordedScope(proof, state) {
  if (!proof) return false;
  const units = proof.units, has = key => Object.hasOwn(units, key);
  if (tracksCore(state) && !has(coreUnit)) return false;
  for (const descriptor of compositionDescriptors().filter(d => state.pluginTargets.includes(d.name))) {
    const row = units[`discover:${descriptor.name}`];
    if (!row) return false;
    for (const file of row.value.files || []) if (!has(`file:${file}`)) return false;
    const groups = row.value.bundles?.length ? row.value.bundles : [[]];
    if (groups.some(files => !has(`preflight:${descriptor.name}:${files[0] || ''}`))) return false;
  }
  for (const entry of ENTRIES) {
    const row = units[`discover:cli:${entry.id}`];
    if (!row || (row.value.files || []).some(file => !has(`file:${file}`) || !has(`status:cli:${file}`))) return false;
  }
  if (state.patchTargets.some(name => !has(`target:cli:${name}`))) return false;
  for (const entry of [...WITHDRAWN_VECTOR_ENTRIES, { id: 'graph-retrieval' }]) {
    const row = units[`discover:withdrawn:${entry.id}`];
    if (!row || (row.value.files || []).some(file => !has(`withdrawn:${entry.id}:${file}`))) return false;
  }
  if (state.pluginTargets.includes('brain-managed-memory-boundary') && !has('custom:boundary')) return false;
  if (state.pluginTargets.some(name => additive[name] && !has(`custom:${name}`))) return false;
  if (state.pluginTargets.includes('ruflo-codex-mod-exports')) {
    const row = units['custom-discover:exports'];
    if (!row || (row.value.surfaces || []).some(s => !has(`custom:exports:${s.root}`))) return false;
  }
  return true;
}

export function inspectInstalledHealth(state) {
  const proof = readHealthProof(HEALTH_PROOF), observed = inspectHealthProof(proof, healthSelection(state));
  const units = observed.units || proof?.units;
  if (!completeRecordedScope(units && { units }, state)) {
    observed.settled = false; observed.changed.push('incomplete proof scope');
  }
  const log = units ? Object.entries(units).flatMap(([key, unit]) =>
    [...errorsOf(unit.value).map(error => `INCOMPLETE [${key}] ${error}`),
      ...(!unit.reusable ? [`INCOMPLETE [${key}] unchanged proof unavailable: ${unit.limitations.join('; ')}`] : [])]) : [];
  if (proof?.pending) log.push(...proof.pending.errors.map(error => `INCOMPLETE [pending repair] ${error}`));
  const notApplicable = units ? Object.entries(units).filter(([, unit]) => unit.value?.applicability?.state === 'not-applicable')
    .map(([key, unit]) => ({ target: key.startsWith('preflight:') ? key.split(':')[1] : key.slice('custom:'.length),
      reason: unit.value.applicability.reason })) : [];
  return { ...observed, proof, units, log, notApplicable, healthy: observed.settled && log.length === 0 };
}

/** Pure cold/changed qualification, invoked under the normal mutation lock.
 * `extras` are existing named source-only maintenance checks, never actions. */
export function qualifyInstalledHealth(state, { previous = readHealthProof(HEALTH_PROOF),
  descriptors = compositionDescriptors(), cli = true, custom = true, extras = [], phase = 'qualification' } = {}) {
  const selection = healthSelection(state), pass = healthPass({ previous, selection, phase });
  const priorUnits = healthContextUnits(previous, selection);
  const byFile = new Map(), dirtyFiles = new Set(), dirtyOwners = new Set(), log = [], results = new Map();
  for (const file of previous?.pending?.files || []) dirtyFiles.add(file);
  for (const owner of previous?.pending?.owners || []) dirtyOwners.add(owner);
  const priorNames = previous?.selection?.pluginTargets || [];
  const removed = priorNames.filter(name => !state.pluginTargets.includes(name));
  function unit(key, code, identity, operation) {
    const out = pass.qualify(key, { code: [...sharedImplementation, ...code], selection: identity }, () => {
      for (const file of sharedImplementation) assertImplementationFresh(file);
      observeImplementation(code);
      try { return protectedQualification(key, operation); } catch (error) {
        if (error.code === 'RSP_PROTECTED_MAINTENANCE') refuseSourceReuse('protected maintenance effect requires qualification');
        return { ok: false, errors: [error.message] };
      }
    });
    results.set(key, out);
    log.push(...errorsOf(out.value).map(error => `INCOMPLETE [${key}] ${error}`));
    if (!out.reusable) log.push(`INCOMPLETE [${key}] unchanged proof unavailable: ${out.limitations?.join('; ') || 'unobserved input'}`);
    return out;
  }
  const relevant = descriptors.filter(d => state.pluginTargets.includes(d.name) || removed.includes(d.name));
  for (const descriptor of relevant) {
    const code = [targetImplementation(descriptor.name)], selected = state.pluginTargets.includes(descriptor.name);
    const discovered = unit(`discover:${descriptor.name}`, code, selection.context, () => {
      const files = [...new Set(descriptor.discover().map(physicalFile))];
      return { ok: true, files, bundles: compositionBundles(descriptor, files) };
    });
    const priorFiles = priorUnits?.[`discover:${descriptor.name}`]?.value?.files || [];
    if (discovered.changed) for (const file of [...priorFiles, ...(discovered.value.files || [])])
      if (!priorFiles.includes(file) || !(discovered.value.files || []).includes(file)) dirtyFiles.add(file);
    for (const file of discovered.value.files || []) {
      if (!byFile.has(file)) byFile.set(file, []);
      if (selected) byFile.get(file).push(descriptor);
    }
    if (!selected) continue;
    const groups = discovered.value.bundles || [];
    for (const members of groups.length ? groups : [[]]) {
    const preflight = unit(`preflight:${descriptor.name}:${members[0] || ''}`, code,
      { selected, members, selectedTargets: state.pluginTargets }, () => {
      if (descriptor.preflight) {
        const result = descriptorPreflight(descriptor, members, state.pluginTargets);
        if (result?.ok !== true) return { ok: false, errors: result?.errors || ['bundle preflight returned no proof'] };
      }
      if (!(discovered.value.files || []).length) {
        const applicability = descriptor.applicability?.();
        return applicability?.state === 'not-applicable' ? { ok: true, errors: [], applicability }
          : { ok: false, errors: [applicability?.reason || 'no installed target members discovered'] };
      }
      return { ok: true, errors: [] };
    });
    if (preflight.changed) for (const file of members) dirtyFiles.add(file);
    }
  }
  if (cli) {
    const claims = new Map(), code = [path.join(root, 'cwd/patch-library.mjs')];
    const targetStatus = Object.fromEntries(state.patchTargets.map(name => [name, { files: 0, satisfied: 0 }]));
    for (const entry of ENTRIES) {
      const discovered = unit(`discover:cli:${entry.id}`, code, selection.context, () => ({ ok: true,
        files: physicalCliFiles(entry.suffix) }));
      for (const file of discovered.value.files || []) {
        if (!claims.has(file)) claims.set(file, []);
        claims.get(file).push(entry);
      }
    }
    for (const [file, entries] of claims) {
      const descriptor = cliDescriptor(file, entries, state.patchTargets);
      if (!byFile.has(file)) byFile.set(file, []);
      byFile.get(file).unshift(descriptor);
      if (descriptor.preflight) {
        const proof = unit(`preflight:cli:${file}`, code, entries.filter(e => state.patchTargets.includes(e.target)).map(e => e.id), descriptor.preflight);
        if (proof.changed) dirtyFiles.add(file);
      }
    }
    for (const [file, entries] of claims) {
      const selected = entries.filter(entry => state.patchTargets.includes(entry.target));
      const verdict = unit(`status:cli:${file}`, code, selected.map(e => e.id), () => {
        const targets = Object.fromEntries([...new Set(selected.map(e => e.target))].map(target =>
          [target, inspectFile(file, selected.filter(e => e.target === target))]));
        const values = Object.values(targets), ok = values.every(v => v.satisfied === v.files);
        return { ok, targets, errors: ok ? [] : ['CLI members remain unsatisfied'] };
      });
      for (const [name, status] of Object.entries(verdict.value.targets || {}))
        for (const key of ['files', 'satisfied']) targetStatus[name][key] += status[key];
      if (verdict.changed) dirtyFiles.add(file);
    }
    for (const entry of [...WITHDRAWN_VECTOR_ENTRIES, { id: 'graph-retrieval', suffix: WITHDRAWN_GRAPH_SUFFIX }]) {
      const discovered = unit(`discover:withdrawn:${entry.id}`, code, selection.context,
        () => ({ ok: true, files: physicalCliFiles(entry.suffix) }));
      for (const file of discovered.value.files || []) {
        const verdict = unit(`withdrawn:${entry.id}:${file}`, code, entry.id, () => {
          const source = fs.readFileSync(file, 'utf8');
          const remains = entry.id === 'graph-retrieval' ? withdrawnGraphPresent(source) : withdrawnVectorPresent(source, entry);
          if (remains && fs.existsSync(file + '.rsp-backup')) fs.readFileSync(file + '.rsp-backup');
          return { ok: !remains, errors: remains ? ['withdrawn CLI contribution remains'] : [] };
        });
        if (verdict.changed) dirtyFiles.add(file);
      }
    }
    for (const [name, value] of Object.entries(targetStatus)) unit(`target:cli:${name}`, code, value,
      () => ({ ok: value.files > 0 && value.satisfied === value.files,
        errors: !value.files ? ['no installed target files discovered'] : value.satisfied !== value.files
          ? [`${value.satisfied}/${value.files} CLI members satisfied`] : [] }));
  }
  for (const [file, owners] of byFile) {
    const names = owners.map(o => o.name), code = [...new Set(owners.map(o => o.cliOwner
      ? path.join(root, 'cwd/patch-library.mjs') : targetImplementation(o.name)))];
    const proof = unit(`file:${file}`, code, names, () => fileVerdict(file, owners));
    if (proof.changed) dirtyFiles.add(file);
    if (proof.changed) for (const owner of owners) dirtyOwners.add(owner.name);
  }
  if (custom) {
    if (state.pluginTargets.includes('ruflo-codex-mod-exports')) {
      const code = [targetImplementation('ruflo-codex-mod-exports')];
      const discovered = unit('custom-discover:exports', code, selection.context, () => ({ ok: true, surfaces: exportsOwner.discover() }));
      for (const surface of discovered.value.surfaces || []) {
        const proof = unit(`custom:exports:${surface.root}`, code, surface, () => {
          const status = exportsOwner.status([surface]);
          return { ...statusVerdict(status), ...(status.installable && { installable: true }) };
        });
        if (proof.changed || proof.value.installable && phase === 'before-effects') {
          dirtyOwners.add('ruflo-codex-mod-exports');
          for (const member of ['.codex-plugin/plugin.json', 'hooks/codex-hooks.json', 'hooks/codex-hook.cjs'])
            dirtyFiles.add(path.join(surface.root, member));
        }
      }
    }
    if (state.pluginTargets.includes('brain-managed-memory-boundary')) {
      const proof = unit('custom:boundary', [targetImplementation('brain-managed-memory-boundary')], true,
        () => statusVerdict(boundary.status()));
      if (proof.changed) dirtyOwners.add('brain-managed-memory-boundary');
    }
    for (const [name, owner] of Object.entries(additive)) if (state.pluginTargets.includes(name)) {
      const file = name.includes('codex-skills') ? path.join(root, 'codex-skills/patcher.mjs') : targetImplementation(name);
      const proof = unit(`custom:${name}`, [file], true, () => statusVerdict(owner.status(name)));
      if (proof.changed) dirtyOwners.add(name);
    }
  }
  if (tracksCore(state)) {
    const roots = sharedShimRoots(), prior = priorUnits?.[coreUnit]?.value;
    const shims = new Set([...byFile.keys()].filter(file => file.endsWith('/scripts/ruflo-hook.cjs') &&
      (file === path.join(roots.core, 'scripts/ruflo-hook.cjs') || file.startsWith(roots.cache + path.sep))));
    const check = unit(coreUnit, [targetImplementation('ruflo-hooks-schema')],
      { roots, shims: [...shims].sort(), expected: prior?.pair ?? null },
      () => observeCorePair(roots, shims, prior?.pair));
    // During an upgrade the previous pair does not name the incoming cache.
    // Withhold Core hooks across the transition, then reconsider unchanged
    // drift in every previously held copy, including the outgoing version.
    if (!check.value.ok || prior?.ok === false) {
      for (const file of new Set([...dirtyFiles, ...byFile.keys()])) {
        const dir = path.dirname(path.dirname(file));
        if (dir !== roots.core && path.dirname(dir) !== roots.cache) continue;
        if (file !== path.join(dir, 'scripts/ruflo-hook.cjs') && file !== path.join(dir, 'hooks/hooks.json')) continue;
        if (!check.value.ok) dirtyFiles.delete(file);
        else if (results.get('file:' + file)?.value.ok === false) dirtyFiles.add(file);
      }
    }
  }
  for (const extra of extras) unit(`maintenance:${extra.key}`, extra.code, extra.selection, extra.run);
  const proof = pass.finish();
  return { proof, files: dirtyFiles, owners: dirtyOwners, removed, log, results,
    healthy: log.length === 0, settled: proof.reusable };
}
export const publishInstalledHealth = proof => writeHealthProof(HEALTH_PROOF, proof, { stableRoot: STABLE_DIR });
