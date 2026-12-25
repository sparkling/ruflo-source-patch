// Normal source maintenance, with full intent separate from changed effects.
// Explicit install/uninstall retains its existing full qualification path.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readState, missingAllTargets } from './state.mjs';
import { apply, scanUncoveredBuilds } from './patch-library.mjs';
import { applyPlugins } from '../plugin-registry.mjs';
import { evaluate, SUPERSEDED_BY, retireSuperseded } from '../supersede.mjs';
import { reconsiderRetired, inspectRetiredRegressions } from '../retirement-regression.mjs';
import { stableLibDrift, healStableLib } from './stable.mjs';
import { HEALTH_PROOF, inspectInstalledHealth, qualifyInstalledHealth, publishInstalledHealth } from '../installed-source-health.mjs';
import { retirementImplementation } from '../composition-code.mjs';
import { pendingHealthRepair, readHealthProof } from '../incremental-health.mjs';
import { maintenanceDenials } from '../protected-source-maintenance.mjs';
import { guardBundleWrite } from './codex-bundle-guard.mjs';

const lib = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
export function maintenanceChecks(state, { monitor = false } = {}) {
  const checks = [{ key: 'catalogue', code: [path.join(lib, 'cwd/state.mjs'),
    path.join(lib, 'cwd/patch-library.mjs'), path.join(lib, 'plugin-registry.mjs')],
    selection: { all: state.all, patchTargets: state.patchTargets, pluginTargets: state.pluginTargets, retired: state.retired },
    run: () => { const missing = missingAllTargets(state); return { ok: !missing.length,
      errors: missing.length ? [`all-mode adoption incomplete: ${missing.join(', ')}`] : [] }; } },
    { key: 'recurrence', code: [path.join(lib, 'retirement-regression.mjs')],
    selection: { all: state.all, retired: state.retired }, run: () => {
      const regressions = inspectRetiredRegressions(state);
      return { ok: regressions.length === 0, regressions,
        errors: regressions.map(r => `${r.target}: ${r.state}: ${r.reason}`) };
    } }];
  for (const target of [...state.patchTargets, ...state.pluginTargets]) if (SUPERSEDED_BY[target]) {
    checks.push({ key: `retirement:${target}`, code: retirementImplementation(target),
      selection: target,
      run: () => { const result = evaluate(target); return { ok: result.state !== 'superseded', result,
        errors: result.state === 'superseded' ? [`${target}: native retirement requires reconciliation`] : [] }; } });
  }
  if (monitor) {
    checks.push({ key: 'stable', code: [path.join(lib, 'cwd/stable.mjs')], selection: null,
      run: () => { const drift = stableLibDrift(); return { ok: !drift?.length, drift,
        errors: drift?.length ? ['stable library differs from its immutable owner'] : [] }; } });
    checks.push({ key: 'uncovered', code: [path.join(lib, 'cwd/patch-library.mjs')], selection: null,
      run: () => { const errors = scanUncoveredBuilds(); return { ok: errors.length === 0, errors }; } });
  }
  return checks;
}
export function unchangedResult(observation) {
  const pending = observation?.proof?.pending;
  const deferred = observation?.settled && pending?.codexCache === true
    && Array.isArray(pending.files) && pending.files.length > 0
    && (!pending.maintenance || pending.maintenance.length === 0);
  return { observed: true, healthy: observation.healthy, patched: 0, repaired: 0, unchanged: 0, skipped: 0,
    incomplete: observation.log.length, errors: 0, retired: 0, rebaselined: 0, deferred, log: observation.log };
}
// Process liveness is never a cached permission. Test again on every
// observation of an unfinished, qualified export and at the actual writer.
export function retryableCodexExports(units) {
  for (const [key, unit] of Object.entries(units)) {
    if (!key.startsWith('custom:exports:') || !unit.value?.installable) continue;
    try { guardBundleWrite(key.slice('custom:exports:'.length)); }
    catch (error) { if (error.code === 'RSP_CODEX_BUSY') continue; }
    return true;
  }
  return false;
}
// A settled observation may still be unhealthy. Never reuse a process check
// or suppress independent work. The files stay in the retry proof until idle.
function stillBusy(pending) {
  if (pending?.codexCache !== true || pending.maintenance.length || !pending.files.length
      || pending.files.length !== pending.errors.length) return false;
  return pending.files.every(file => {
    try { guardBundleWrite(file); return false; }
    catch (error) { return error.code === 'RSP_CODEX_BUSY'; }
  });
}
export function incrementalObservation(state, { monitor = false } = {}) {
  const result = inspectInstalledHealth(state);
  if (!result.units?.['maintenance:catalogue'] || !result.units?.['maintenance:recurrence'])
    return { ...result, settled: false };
  if (monitor && (!result.units?.['maintenance:stable'] || !result.units?.['maintenance:uncovered']))
    return { ...result, settled: false };
  if (result.settled && !result.healthy && retryableCodexExports(result.units))
    return { ...result, settled: false };
  const pending = result.proof?.pending;
  if (result.changed.length === 1 && result.changed[0] === 'pending affected repair' && stillBusy(pending)) {
    // Each pending refusal and its independent source verdict describe one
    // file. Keep both diagnostics and count that file once on unchanged ticks.
    const log = [];
    for (const file of pending.files) {
      const verdict = result.log.find(line => line.startsWith('INCOMPLETE [file:' + file + '] '));
      const refusal = pending.errors.find(line => line.startsWith('error ' + file + ': '));
      if (!verdict || !refusal) return result;
      log.push(verdict + ' — ' + refusal);
    }
    if (log.length * 2 === result.log.length) return { ...result, log, settled: true, healthy: false };
  }
  // SessionStart reports a current monitor-only refusal without taking its
  // repair authority. Every input must still match; the monitor retains work.
  if (!monitor && pending?.maintenance.length === 1 && pending.maintenance[0] === 'stable'
    && !pending.files.length && !pending.owners.length && result.changed.length === 1
    && result.changed[0] === 'pending affected repair') return { ...result, settled: true };
  return result;
}

/** The caller owns the existing native mutation lock for the entire operation. */
export function incrementalReapply({ monitor = false } = {}) {
  let state = readState();
  const previous = readHealthProof(HEALTH_PROOF), pending = previous?.pending?.maintenance || [];
  // A changed SessionStart must revalidate, not discard, prior monitor inputs.
  // Only a real monitor may perform the existing stable-library heal action.
  const retainedMonitor = monitor || Boolean(previous?.units['maintenance:stable'] || previous?.units['maintenance:uncovered']);
  const checks = value => maintenanceChecks(value, { monitor: retainedMonitor });
  let before = qualifyInstalledHealth(state, { previous, extras: checks(state), phase: 'before-effects' });
  const log = [], counts = { patched: 0, unchanged: 0, skipped: 0, incomplete: 0, errors: 0, retired: 0 };
  const maintenance = new Set();
  if (!monitor && before.proof.units['maintenance:stable']?.value.drift?.length) maintenance.add('stable');
  let repairErrors = 0;
  const changedMaintenance = key => pending.includes(key) || before.proof.changed.includes(`maintenance:${key}`);
  const recurrence = changedMaintenance('recurrence') && before.proof.units['maintenance:recurrence'].value.regressions?.length;
  const retiring = [...state.patchTargets, ...state.pluginTargets].filter(target =>
    changedMaintenance(`retirement:${target}`) && before.proof.units[`maintenance:retirement:${target}`]?.value.result?.state === 'superseded');
  const attemptedMaintenance = [...new Set([...pending, ...maintenance,
    ...(recurrence ? ['recurrence'] : []), ...retiring.map(target => `retirement:${target}`),
    ...(monitor && changedMaintenance('stable') && before.proof.units['maintenance:stable'].value.drift?.length ? ['stable'] : [])])];
  // Reserve complete retry custody before any effect. A later capacity refusal
  // cannot leave an old healthy context eligible after a partial repair.
  const attemptedFiles = new Set(), attemptedOwners = new Set();
  const reserve = qualification => {
    for (const file of qualification.files) attemptedFiles.add(file);
    for (const owner of qualification.owners) attemptedOwners.add(owner);
    return pendingHealthRepair(qualification.proof, {
      files: [...attemptedFiles], owners: [...attemptedOwners], maintenance: attemptedMaintenance,
      errors: [...qualification.log, 'Health proof capacity exceeded after effects; qualification evidence unavailable; recorded scope requires retry'],
    }, { minimal: true });
  };
  let emergency = reserve(before);
  const capacityFailure = (error, phase) => {
    if (error.code !== 'RSP_HEALTH_CAPACITY') throw error;
    publishInstalledHealth(emergency);
    const failures = [...log, ...before.log, `INCOMPLETE ${phase}: ${error.message}; affected repair remains pending`];
    return { ...counts, errors: counts.errors + 1, incomplete: Math.max(counts.incomplete, failures.length),
      repaired: counts.patched, rebaselined: 0, log: failures };
  };
  if (recurrence) {
    const result = reconsiderRetired(); log.push(...result.log); counts.errors += result.errors;
    if (result.errors) maintenance.add('recurrence');
  }
  if (retiring.length) {
    const result = retireSuperseded(readState(), { targets: retiring });
    log.push(...result.log); counts.retired += result.retired; counts.errors += result.errors;
    for (const target of result.failed) maintenance.add(`retirement:${target}`);
  }
  if (monitor && changedMaintenance('stable') && before.proof.units['maintenance:stable'].value.drift?.length) {
    const healed = healStableLib();
    // Loaded modules retain their old implementation identity until the next
    // process. Never certify a new library using these already-loaded owners.
    return { ...counts, repaired: 0, log: [...log, `SELF-UPDATE stable library refreshed ${healed.healed}; source qualification deferred to next process`] };
  }
  const next = readState();
  if (JSON.stringify(next) !== JSON.stringify(state)) {
    state = next;
    try {
      before = qualifyInstalledHealth(state, { previous: before.proof, extras: checks(state), phase: 'after-maintenance' });
      emergency = reserve(before);
    } catch (error) { return capacityFailure(error, 'after-maintenance'); }
  }
  let busyCodex = [], busyFiles = [];
  let expectedDeferral = false;
  if (!before.healthy && (before.files.size || before.owners.size)) {
    const cli = apply(state.patchTargets, { files: before.files });
    const plugins = applyPlugins(state.pluginTargets, { files: before.files, owners: before.owners, removed: before.removed });
    busyCodex = plugins.busyCodex || [];
    busyFiles = plugins.busyFiles || [];
    for (const result of [cli, plugins]) {
      repairErrors += result.errors || 0;
      for (const key of ['patched', 'unchanged', 'skipped', 'incomplete', 'errors']) counts[key] += result[key] || 0;
      log.push(...result.log);
    }
  }
  let after;
  try { after = qualifyInstalledHealth(readState(), { previous: before.proof, extras: checks(readState()), phase: 'after-effects' }); }
  catch (error) { return capacityFailure(error, 'after-effects'); }
  // Preparation may catch a helper refusal before any write. Keep required
  // effects pending; qualification refusals already invalidate their own unit.
  const refusedEffects = maintenanceDenials().filter(item => item.write || item.unit === null);
  if (refusedEffects.length) {
    counts.errors = Math.max(counts.errors, 1);
    repairErrors = Math.max(repairErrors, 1);
    for (const item of refusedEffects) if (!log.includes(item.message)) log.push(`error ${item.message}`);
  }
  try {
    // A refusal before the first write already has a per-package retry
    // record. Never requeue every inspected owner for that refusal alone.
    const pureCodexDeferral = busyCodex.length && counts.errors === busyCodex.length && !refusedEffects.length &&
      busyCodex.every(root => after.results.get('custom:exports:' + root)?.value.installable);
    expectedDeferral = Boolean(pureCodexDeferral && !maintenance.size);
    if (counts.errors && !pureCodexDeferral || maintenance.size) {
      const failures = log.filter(line => /error|failed/i.test(line));
      const named = [...before.files].filter(file => failures.some(line => line.includes(file)));
      // Only narrow a complete set of typed writer refusals with the matching
      // post-check. Mixed failures keep the original conservative retry scope.
      const held = busyFiles.length && busyFiles.length === counts.errors && !counts.incomplete
        && !maintenance.size && !refusedEffects.length && failures.length === busyFiles.length
        && after.log.length === busyFiles.length && named.length === busyFiles.length
        && busyFiles.every(({ file, owners }) => owners.length && named.includes(file)
          && after.results.get('file:' + file)?.value.ok === false);
      expectedDeferral = Boolean(!maintenance.size && (pureCodexDeferral || held));
      publishInstalledHealth(pendingHealthRepair(after.proof, {
        files: repairErrors ? named.length ? named : [...before.files] : [],
        owners: held ? [...new Set(busyFiles.flatMap(item => item.owners))] : repairErrors ? [...before.owners] : [],
        ...(held ? { codexCache: true } : {}), errors: failures,
        maintenance: [...maintenance],
      }));
    } else publishInstalledHealth(after.proof);
  } catch (error) { return capacityFailure(error, 'after-effects:publication'); }
  // Keep unchanged refusals visible. Their exact input identities, not a
  // blanket healthy flag, avoid repeating the failed work on every tick.
  log.push(...after.log);
  counts.incomplete = Math.max(counts.incomplete, after.log.length);
  return { ...counts, repaired: counts.patched, rebaselined: log.filter(l => l.includes('re-baselined')).length,
    deferred: expectedDeferral, log };
}
