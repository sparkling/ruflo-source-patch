// Reconsider only an evidenced recurrence, never an override of a native proof.
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import * as input from './brain-codex-input/patcher.mjs';
import { readState, reactivateTarget, withPatchMutationLock } from './cwd/state.mjs';

const sha = value => createHash('sha256').update(value).digest('hex');
const identity = stat => ['dev', 'ino', 'size', 'mtimeNs', 'ctimeNs'].map(k => String(stat[k])).join(':');

/** Pure source inspection. A generic failed native predicate is NOT recurrence proof. */
export function codexInputRegression() {
  try {
    const files = [...new Set(input.discover())].sort();
    if (!files.length) return { state: 'absent', reason: 'no installed wrapper claimants; retirement retained' };
    const before = files.map(file => ({ file, identity: identity(fs.lstatSync(file, { bigint: true })) }));
    const ready = input.preflight(files);
    if (!ready.ok) throw Error(ready.errors.join('; '));
    let required = 0;
    const evidence = before.map(({ file, identity: initial }) => {
      const source = fs.readFileSync(file, 'utf8');
      if (!input.nativeSatisfied(source)) {
        const pristine = input.reverseSource(source), result = input.patchSource(pristine);
        if (result.missing.length || !result.applied.length
          || input.reverseSource(result.next) !== pristine
          || (source !== pristine && source !== result.next))
          throw Error(`unqualified recurrence: ${file}`);
        required++;
      }
      if (initial !== identity(fs.lstatSync(file, { bigint: true })))
        throw Error(`source changed during recurrence proof: ${file}`);
      return { file, sha256: sha(source), identity: initial };
    });
    // Ownership dependencies and all claimants must remain valid through the complete read.
    const after = input.preflight(files);
    if (!after.ok || JSON.stringify([...new Set(input.discover())].sort()) !== JSON.stringify(files)
      || evidence.some(row => row.identity !== identity(fs.lstatSync(row.file, { bigint: true }))
        || row.sha256 !== sha(fs.readFileSync(row.file))))
      throw Error('wrapper ownership or source changed during recurrence proof');
    return { state: required ? 'regressed' : 'native', evidence,
      reason: `${required}/${files.length} qualified wrapper claimants still require Brain #525` };
  } catch (error) { return { state: 'unknown', reason: error.message }; }
}

// Deliberately no whole-catalogue probing or generic `unretire` switch.
export function inspectRetiredRegressions(state = readState(), requested = []) {
  const target = input.NAME;
  if (!state.retired[target] || (!state.all && !requested.includes(target))) return [];
  const result = codexInputRegression();
  return ['native', 'absent'].includes(result.state) ? [] : [{ target, ...result }];
}
export const retirementsHealthy = state => inspectRetiredRegressions(state).length === 0;
export const retirementProblems = state => inspectRetiredRegressions(state)
  .map(result => `${result.target}: retired proof ${result.state}: ${result.reason}`);

/** Called by normal repair paths, under the same lock as selection and composition. */
export function reconsiderRetired({ requested = [] } = {}) {
  return withPatchMutationLock(() => {
    const state = readState(), log = []; let reactivated = 0, errors = 0;
    for (const proof of inspectRetiredRegressions(state, requested)) {
      if (proof.state !== 'regressed') {
        errors++;
        log.push(`error reconsidering ${proof.target}: ${proof.reason}; retirement preserved`);
        continue;
      }
      const changed = reactivateTarget(proof.target, {
        retirement: state.retired[proof.target], requested: requested.includes(proof.target),
        evidence: proof,
        verify: () => JSON.stringify(codexInputRegression()) === JSON.stringify({
          state: proof.state, evidence: proof.evidence, reason: proof.reason,
        }),
      });
      if (!changed) { errors++; log.push(`error reconsidering ${proof.target}: intent or proof changed; retirement preserved`); }
      else { reactivated++; log.push(`reactivated ${proof.target}: ${proof.reason}; prior retirement archived`); }
    }
    return { reactivated, errors, log };
  });
}
