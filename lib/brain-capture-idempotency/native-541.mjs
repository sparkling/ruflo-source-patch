import { NATIVE_PAIR_HELPER, NATIVE_PAIR_EDITS } from './native-pair.mjs';
import { HANDOFF_HELPER, HANDOFF_EDITS } from './handoff.mjs';
import { CHILD_541, STORE_541, HANDOFF_541 } from './native-541-boundaries.mjs';

// Preserve 5.4.1's consent/privacy validation and complete native reconstruction.
// Reuse the already reviewed owner protocol, first-attempt handoff and read-only
// reconciliation. An unknown previous dispatch is never a second store attempt.
export const NATIVE_541_EDITS = [
  ['native-541-input', "import { resolveBatchTarget } from './agentdb-recall-process.mjs';",
    "import { resolveBatchTarget } from './agentdb-recall-process.mjs';\nimport { readStdinBounded } from './hook-input.mjs';"],
  ['native-541-pair-helper', CHILD_541, NATIVE_PAIR_HELPER + HANDOFF_HELPER + '\n'],
  ['native-541-reconcile', "steps.push({ ...binding, kind: 'store', ruflo, sessionHash,",
    "steps.push({ ...binding, kind: 'store', ruflo, sessionHash,\n          reconcileOnly: Boolean(existingReceipt) || readTurnState(stateFile)[identity]?.key === key,"],
  ['native-541-pending', '  return receipt ? verifiedReceipt(receipt) : Date.now() - previous.at < 2 * STEP_TIMEOUT_MS + 10_000;',
    '  return receipt ? verifiedReceipt(receipt) || turnAttemptPending(receipt) : Date.now() - previous.at < 2 * STEP_TIMEOUT_MS + 10_000;'],
  ['native-541-handoff', HANDOFF_541,
    `    if (store.length && run === undefined && write === runSteps
        && Number.isFinite(deadlineAt) && deadlineAt - Date.now() < DETACH_BUDGET_THRESHOLD_MS
        && !store[0].reconcileOnly) {
      report.turnLaunch = launchFreshTurn(store, { receipts, brainHome, projectDir: binding.projectDir,
        event, env, deadlineMs: Date.now() + 90_000 });
      report.pending = true;
      if (dedupe) markTurnQueued(dedupe.stateFile, dedupe.identity, dedupe.fingerprint, dedupe.key);
    } else if (store.length) {
      if (dedupe) markTurnQueued(dedupe.stateFile, dedupe.identity, dedupe.fingerprint, dedupe.key);
      const [row] = write({ steps: store, receipts, event }, { env, home, projectDir: binding.projectDir, brainHome,
        ...(deadlineAt ? { deadlineMs: deadlineAt } : {}), ...(run ? { run } : {}) });
      Object.assign(report, { recorded: row?.verified === true, receipt: row });
      if (row?.verified && row.alreadyRecorded === true) Object.assign(report, {
        alreadyRecorded: true, committedAt: row.committedAt, committedValueSha256: row.committedValueSha256,
        value: buildTurnRecord({ ...store[0].turnInput, at: new Date(row.committedAt) }),
      });
    }
`],
  ['native-541-state', '    let alreadyRecorded = false; let committedAt; let committedValueSha256;',
    '    let alreadyRecorded = false; let committedAt; let committedValueSha256; let nativePairPhases;'],
  ['native-541-exact-duplicate', '        if (readVal === value) return { matched: true, alreadyRecorded: false };',
    '        if (readVal === value && !duplicate) return { matched: true, alreadyRecorded: false };'],
  ['native-541-dispatch', STORE_541,
    `      const reconcileOnly = kind === 'store' && queued.reconcileOnly === true;
      if (kind === 'store' && !reconcileOnly) {
        if (!receipts) throw Error('Turn attempt receipt unavailable; no dispatch');
        appendReceipt(receipts, { at: new Date().toISOString(), kind, db: redactText(db), storeIdentity: digest(db), key,
          status: 1, verified: false, pending: true, deadlineMs: deadlineMs ?? Date.now() + STEP_TIMEOUT_MS,
          owner: { pid: process.pid, start: turnWorkerProcessStart(process.pid) },
          error: 'turn attempt pending exact readback' });
      }
      const pair = kind === 'store' && !customSeam
        ? runNativeCapturePair({ ruflo, db, key, value, options, deadlineMs, reconcileOnly }) : null;
      nativePairPhases = pair?.phases;
      const invocation = rufloInvocation(ruflo, args);
      const r = pair ? pair.store : reconcileOnly ? { status: 0 } : run(invocation.executable, invocation.args, options);
      status = !r.error && !r.signal && Number.isInteger(r.status) ? r.status : 1;
      const duplicate = kind === 'store' && (reconcileOnly || status !== 0 && /already exists/i.test(captureFailureReason(r, status)));
      let readVal = null, readTerminal = null;
      if (kind === 'store' && !r.error && !r.signal && (status === 0 || duplicate)) {
        if (pair) {
          readTerminal = pair.read;
          readVal = readTerminal?.status === 0 && !readTerminal.error && !readTerminal.signal
            ? String(readTerminal.stdout ?? '') : null;
        } else {
          readVal = read({ ruflo, db, key, options, run: (...a) => (readTerminal = run(...a)) });
          if (readTerminal?.error || readTerminal?.signal || readTerminal && readTerminal.status !== 0) readVal = null;
          else if (read === readBack && readTerminal) readVal = String(readTerminal.stdout ?? '');
        }
        const verdict = judgeReadback(readVal, duplicate);
        if (verdict.matched) {
          verified = true; status = 0;
          if (verdict.alreadyRecorded) {
            alreadyRecorded = true; committedAt = verdict.committedAt; committedValueSha256 = verdict.committedValueSha256;
          }
        }
      }
      if (kind === 'distill' && status === 0) {
        const match = /(?:^|\\n)\\s*skipped:\\s*([^\\n]+)/i.exec(String(r.stdout || '').replace(/\\x1b\\[[0-9;]*m/g, ''));
        if (match) skipped = redactText(match[1]).slice(0, 300);
      }
      if (!verified && duplicate) error = readVal === null ? 'duplicate turn key readback unavailable' : 'duplicate turn key holds different content';
      else if (!verified && (r.error || r.signal || status !== 0)) error = captureFailureReason(r, status);
      else if (kind === 'store' && !verified) { status = 1; error = 'exact turn key/content readback failed'; }
      if (kind === 'store' && !verified && readTerminal && (readTerminal.error || readTerminal.signal || readTerminal.status !== 0)) {
        status = 1; error = 'exact turn readback failed: ' + captureFailureReason(readTerminal, readTerminal.status ?? 1);
      }
`],
  ['native-541-phases', '      ...(alreadyRecorded ? { alreadyRecorded: true, committedAt, committedValueSha256 } : {}),',
    '      ...(alreadyRecorded ? { alreadyRecorded: true, committedAt, committedValueSha256 } : {}),\n      ...(nativePairPhases ? { phases: nativePairPhases } : {}),'],
  NATIVE_PAIR_EDITS.find(([id]) => id === 'native-pair-entry'),
  HANDOFF_EDITS.find(([id]) => id === 'fresh-turn-entry'),
];
const count = (s, t) => s.split(t).length - 1;
export const native541Patched = source => NATIVE_541_EDITS.every(([, , to]) => count(source, to) === 1);
export const native541Candidate = source => source.includes(CHILD_541);
export function patch541(source) {
  if (native541Patched(source)) return { next: source, applied: [], missing: [] };
  let next = source;
  for (const [id, from, to] of NATIVE_541_EDITS) {
    if (count(next, from) !== 1) return { next: source, applied: [], missing: ['native-541-' + id] };
    next = next.replace(from, () => to);
  }
  return { next, applied: ['native-541-capture-pair'], missing: [] };
}
export const reverse541 = source => native541Patched(source)
  ? NATIVE_541_EDITS.reduceRight((s, [, from, to]) => s.replace(to, () => from), source) : source;
