// Brain #518: preserve an already validated detached observation's native identity
// before resolver failure. Consent, owner adoption, cleanup and capture stay native.
// Published 5.4.1/5.5.2 share this exact child body; no version-only admission.
import { reviewedBoundary } from '../brain-native/reviewed-source.mjs';
import { createHash } from 'node:crypto';
import { hasRead, isReading, undoRead, patchRead } from '../brain-capture-launch/learning-read-first.mjs';
import { hasSteps, stepsValid, undoSteps, addSteps } from '../brain-capture-launch/step-timing.mjs';
import { native541Patched as ownedLaunch, reverse541 as undoLaunch, patch541 as replayLaunch } from '../brain-capture-launch/native-541.mjs';
import { beforeContext } from '../brain-capture-launch/context.mjs';
import { native541Patched as ownedPair541, reverse541 as undoPair541, patch541 as replayPair541 } from '../brain-capture-idempotency/native-541.mjs';
import { native552Patched as ownedPair552, reverse552 as undoPair552, patch552 as replayPair552 } from '../brain-capture-idempotency/native-552.mjs';
export const EARLY_MARKER = 'ruflo-source-patch (stuinfla/ruvnet-brain#518 early-native-correlation)';
export const EARLY_FROM = "    const binary = resolveRuflo({ env: process.env });\n    if (!binary) throw new Error('ruflo not found');\n    if (mode === '--distill') { distillObservations(binary, context, { env: process.env }); return; }\n    const o = JSON.parse(process.env.RUVNET_LEARN_OBSERVATION || '{}');\n    if (!['Bash', 'Write', 'Edit', 'MultiEdit'].includes(o.tool) || typeof o.action !== 'string') throw new Error('invalid detached observation');\n    observation = { tool: o.tool, action: o.action, session: String(o.session || '') };\n    obsKey = observationKey(observation);\n    if (observation.session) corr.session = shortHash(observation.session);\n";
export const EARLY_TO = "    // ruflo-source-patch (stuinfla/ruvnet-brain#518 early-native-correlation): preserve known identity before resolver failure.\n    let preparedObservation;\n    if (mode !== '--distill') {\n      const o = JSON.parse(process.env.RUVNET_LEARN_OBSERVATION || '{}');\n      if (!['Bash', 'Write', 'Edit', 'MultiEdit'].includes(o.tool) || typeof o.action !== 'string') throw new Error('invalid detached observation');\n      preparedObservation = { tool: o.tool, action: o.action, session: String(o.session || '') };\n      obsKey = observationKey(preparedObservation);\n      if (preparedObservation.session) corr.session = shortHash(preparedObservation.session);\n    }\n    const binary = resolveRuflo({ env: process.env });\n    if (!binary) throw new Error('ruflo not found');\n    if (mode === '--distill') { distillObservations(binary, context, { env: process.env }); return; }\n    observation = preparedObservation;\n";
const START = 'function runDetached(mode) {';
const END = '\nconst isMain =';
const hashes = {
  native: "82d98181104552972ea9e1c1ac91287c9c792e8b2b3995643ed06f8d359b64b7",
  patched: "8a42946970d90050f1b6decda635aa53602736ba377857182ea227153dc36306",
};
const predecessor = (source, owns, undo, replay) => {
  if (!owns(source)) return source;
  const native = undo(source), proof = replay(native);
  return native !== source && !proof.missing.length && proof.next === source ? native : '';
};
const beforeLaunch = source => {
  const plain = beforeContext(source);
  return plain === null ? '' : predecessor(plain, ownedLaunch, undoLaunch, replayLaunch);
};
const beforePair = source => predecessor(predecessor(source, ownedPair552, undoPair552, replayPair552),
  ownedPair541, undoPair541, replayPair541);
export const nativeDetached = source => reviewedBoundary(beforeLaunch(source), START, END, hashes.native);
export const diagnosedDetached = source => reviewedBoundary(beforeLaunch(source), START, END, hashes.patched);
export const earlyNativeSpec = { relative: 'scripts/learn-capture.mjs', identity: START,
  guard: source => nativeDetached(source) || diagnosedDetached(source),
  edits: [{ id: 'early-native-correlation', from: EARLY_FROM, to: EARLY_TO }],
};

const count = (source, text) => source.split(text).length - 1;
const boundary = (source, start, end, hash) => reviewedBoundary(source, start, end, hash);
function nativeLearningStore(source) {
  if (hasSteps(source)) {
    const native = undoSteps(source);
    if (!stepsValid(source) || native === source || addSteps(native) !== source) return false;
    source = native;
  }
  if (hasRead(source)) {
    const native = undoRead(source), proof = patchRead(native);
    if (!isReading(source) || native === source || proof.missing.length || proof.next !== source) return false;
    source = native;
  }
  return createHash('sha256').update(source).digest('hex')
    === '45f369f538f71f187f2ea621485ce4251ec2dd6aa37dc2d79ce641a8439f0241';
}

// Native behavior is admitted by reviewed bytes, including members unchanged
// since 5.4.1. Keep helpers actually imported by the selected AGY contribution;
// retire redundant producers/observer rather than duplicate native capture.
export function narrowedNativeSpecs(legacy, previous) {
  const prior = relative => previous.find(spec => spec.relative === `scripts/${relative}`);
  const find = (relative, id) => legacy.find(spec => spec.relative === `scripts/${relative}`).edits.find(edit => edit.id === id);
  const logger = prior('hook-failures.mjs');
  return [
    { ...logger, guard: source => {
      const native = logger.edits.reduceRight((text, { from, to }) => count(text, to) === 1 ? text.replace(to, () => from) : text, source);
      return createHash('sha256').update(native).digest('hex') === '3cb9eeaa661c378234445ef9ff32281b1722365bc4daede70e10efb458b33756';
    } },
    { relative: 'scripts/ruflo-memory-hooks.mjs', identity: 'export function rufloMemory(', native: true, edits: [],
      guard: source => boundary(source, 'export function rufloMemory(', 'function parseJson(',
        '142bf5b7bff7c93ab89ac8ef79b51d8fb69536558904ea63b9bedf605bffacf8')
        && boundary(source, 'export async function checkpoint(', 'export const RESTORE_FAST_LIMIT',
          '2f3b87c418295bf39dc28204aea453b58f1ef0f2f5f56c3dde38f97ab4b5e6d7') },
    { relative: 'scripts/session-snapshot-hook.mjs', identity: 'const correlationFields = ',
      edits: [find('session-snapshot-hook.mjs', 'scope-import')],
      guard: source => boundary(source, 'const correlationFields = ', '/** The detached checkpoint:',
        'f5d6a2d5dd8fedc5684ec940efbbcc8fc0a11c95a132ae57ea47a165c6456d02') },
    earlyNativeSpec,
    { relative: 'scripts/learning-store.mjs', identity: 'export function recordLearningObservation(',
      native: true, edits: [], guard: nativeLearningStore },
    { relative: 'scripts/turn-outcome-capture.mjs', identity: 'export function runSteps(',
      edits: [find('turn-outcome-capture.mjs', 'scope-import'), find('turn-outcome-capture.mjs', 'binding-scope')],
      guard: source => boundary(beforePair(source), 'function readBack(', '/** The worker:',
        'd388278db0b77513ce846e600e5227dd4376e9695f4624aa8ec6d583e680b688')
        && boundary(beforePair(source), 'export function runSteps(', '/** Bounded recent evidence',
          'e94b69faa6027ec7cc509faddf1a6c8322fa6dfa51c193fec121fdf89b0d14da') },
  ].map(spec => ({ ...spec, narrowed: true }));
}
