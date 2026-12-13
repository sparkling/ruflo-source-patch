import { BOUNDARIES_541 as native } from './native-541-boundaries.mjs';
import { OWNERSHIP } from './ownership.mjs';
import { OWNERSHIP_EDITS } from './transforms.mjs';
import { TIMING_EDITS, addFailureRetention, failureRetentionValid, undoFailureRetention } from './diagnostics.mjs';
import { addWait, undoWait, isWaiting } from './backpressure.mjs';
import { addSteps, undoSteps, stepsValid } from './step-timing.mjs';

const owned = id => OWNERSHIP_EDITS.find(([name]) => name === id)[2];
const detach = `export function detachLearning(mode, { env = process.env, brainHome, observation, slot, key: requestedKey, token, correlation } = {}) {
  brainHome ||= defaultBrainHome(env);
  const diagnostics = correlation || arguments[1]?.diagnostics;
${owned('failed-launch-ownership')}
      env: { ...env,
        ...(observation ? { RUVNET_LEARN_OBSERVATION: JSON.stringify(observation) } : {}),
        RUVNET_BRAIN_HOME: brainHome,
        RUVNET_LEARN_FAILURE_SCOPE: JSON.stringify(typeof validFailureScope === 'function' ? validFailureScope(diagnostics) : {}),
        ...(slot ? { RUVNET_LEARN_SLOT: slot, RUVNET_LEARN_TOKEN: admissionToken } : {}) },
    });
  } catch (error) { launchFailure(error); return false; }
  child.once('spawn', () => { started = true; });
  child.on('error', launchFailure);
  child.unref();
${owned('parent-handoff')}
  return true;
}`;
const nativeDetach = native.detachLearning.replace('        ...(observation ? { RUVNET_LEARN_OBSERVATION:',
  '        RUVNET_LEARN_FAILURE_SCOPE: JSON.stringify(validFailureScope(correlation)),\n        ...(observation ? { RUVNET_LEARN_OBSERVATION:');
export const BASE_541_EDITS = [
  ['native-541-import', "import crypto from 'node:crypto';", "import crypto from 'node:crypto';\nimport { randomUUID } from 'node:crypto';"],
  ['native-541-gate', native.withCaptureGate, OWNERSHIP.replace('function withCaptureGate(', 'export function withCaptureGate(')],
  ...[['captureInFlight','flight-ownership'],['markInFlight','pending-renewal'],['clearInFlight','pending-release'],
    ['markCaptured','acknowledgement-pruning'],['slotStale','live-slot-preservation'],
    ['acquireObserveSlot','slot-claim'],['releaseObserveSlot','slot-release']]
    .map(([name,id])=>[id,native[name],owned(id)]),
  ['native-541-admission', native.admission,
    `      const admission = captureAdmit(brainHome, key);
      if (admission?.coalesced) return true;
      const slot = admission?.slot;
      if (!slot) return shedObservation(brainHome, corr);
      return detachLearning('--observe', { env: { ...env, RUFLO_BIN: binary }, brainHome, observation,
        slot, admissionToken: admission.token, correlation: corr });
`],
  ['native-541-detach', nativeDetach, detach],
  ['native-541-adoption-state', 'function runDetached(mode) {', owned('child-adoption-state')],
  ['native-541-adoption', '    const context = learningContext(); // consent is re-read: a withdrawn consent writes nothing', owned('child-adoption')],
  ['native-541-cleanup', native.cleanup, owned('child-cleanup')],
  // Preserve the native acknowledgement key while adapting its existing timing seam.
  ['native-541-ack', '    markCaptured(brainHome, obsKey); // acknowledged only after the exact readback succeeded (#377)',
    '    markCaptured(brainHome, observationKey(observation)); // acknowledged only after the exact readback succeeded (#377)'],
];
const rawEdits = BASE_541_EDITS.map(([id,from,to]) => [id,id === 'native-541-detach' ? native.detachLearning : from,to]);
// 5.5.2 already preserves old live PIDs. Keep its exact inverse separate from
// 5.4.1 while reusing the selected owner/token protocol, not its former age test.
const native552Slot = native.slotStale.replace(
  'if (!Number.isInteger(held?.pid) || now - Number(held.at) > SLOT_STALE_MS) return true;',
  'if (!Number.isInteger(held?.pid)) return true;');
const native552Marker = '// ruflo-source-patch (brain#519 native-552-slot)';
// 5.5.10 ships the event-cwd handoff. Preserve the native directory check,
// including its fallback when the event's directory has disappeared.
const childDirectory = `    let childCwd = process.cwd();
    if (mode === '--observe' && typeof cwd === 'string' && path.isAbsolute(cwd)) {
      try {
        if (fs.statSync(cwd).isDirectory()) childCwd = cwd;
      } catch { /* nonexistent or inaccessible path: keep process.cwd() so spawn never throws ENOENT/ENOTDIR */ }
    }
`;
function nativeCwd([id,from,to]) {
  if (id === 'native-541-admission') {
    const carry = s => s.replace('correlation: corr });','correlation: corr, cwd: context.projectDir });');
    return [id,carry(from),carry(to)];
  }
  if (id !== 'native-541-detach') return [id,from,to];
  const carry = s => s.replace('token, correlation }','token, correlation, cwd }')
    .replace('    child = spawn(',childDirectory+'    child = spawn(').replace('cwd: process.cwd()', 'cwd: childCwd');
  return [id,carry(from),carry(to)];
}
const editsFor = source => {
  const base = source.includes('stuinfla/ruvnet-brain#518 capture-diagnostics') ? BASE_541_EDITS : rawEdits;
  const edits = source.includes('    let childCwd = process.cwd();') ? base.map(nativeCwd) : base;
  return source.includes(native552Slot) || source.includes(native552Marker)
    ? edits.map(([id, from, to]) => id === 'live-slot-preservation'
      ? [id, native552Slot, to.replace('function slotStale(slot, now) {',
        `function slotStale(slot, now) {\n  ${native552Marker}`)] : [id, from, to]) : edits;
};
const count = (s,t)=>s.split(t).length-1;
const apply = (source, edits) => {
  let next=source;
  for(const [,from,to] of edits) {
    if(count(next,from)!==1)return null;
    next=next.replace(from,()=>to);
  }
  return next;
};
const undo = (source,edits)=>edits.reduceRight((s,[,from,to])=>s.replace(to,()=>from),source);
const matches=(source,edits)=>edits.every(([, ,to])=>count(source,to)===1);
export const native541Candidate=source=>source.includes(native.withCaptureGate);
function base(source) {
  if(!failureRetentionValid(source)||!stepsValid(undoFailureRetention(source)))return null;
  let text=undoSteps(undoFailureRetention(source));
  if(!isWaiting(text))return null;
  text=undoWait(text);
  if(!matches(text,TIMING_EDITS))return null;
  text=undo(text,TIMING_EDITS);
  return matches(text,editsFor(text))?text:null;
}
export const native541Patched=source=>base(source)!==null;
export const reverse541=source=>{const text=base(source);return text===null?source:undo(text,editsFor(text));};
export function patch541(source) {
  if(native541Patched(source))return{next:source,applied:[],missing:[]};
  const ownership=apply(source,editsFor(source));
  const timed=ownership&&apply(ownership,TIMING_EDITS);
  const waited=timed&&addWait(timed);
  const steps=waited&&addSteps(waited);
  const next=steps&&addFailureRetention(steps);
  if(!next)return{next:source,applied:[],missing:[!ownership?'native-541-ownership':!timed?'native-541-timing':!waited?'native-541-wait':!steps?'native-541-steps':'native-541-failure-retention']};
  return{next,applied:['native-541-learning-ownership'],missing:[]};
}
