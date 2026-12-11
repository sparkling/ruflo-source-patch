// #377: execute upstream producer/consumer bodies with inert persistence.
import vm from 'node:vm';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { hasPatch, PATCH_MARKER } from './patcher.mjs';
import { discover as discoverBrain } from '../brain-managed-memory-boundary/discovery.mjs';
import { brainRetirementFiles, checkNativeFiles } from '../native-retirements.mjs';
import { existingPathRelative } from '../path-containment.mjs';

// Retirement proves this target's member even in a partial owned generation.
// Unrelated application prerequisites must not hide a remaining owned edit.
const relative = 'scripts/learn-capture.mjs';
const discover = () => discoverBrain({ includeOwned: true,
  ownedMarkers: [PATCH_MARKER], ownedRelatives: [relative], requiredRelatives: [],
}).filter(surface => surface.kind === 'full').map(surface => path.join(surface.root, relative));

export function nativeLearningReceipts(source) {
  if (hasPatch(source)) return false;
  // Published 4.7.14 predates capture/coalescing markers entirely. There is no
  // premature acknowledgement to remove; retain its native persistence path.
  if (createHash('sha256').update(source).digest('hex') ===
      '95561e2f3508b6da05f0a7c2e25060efd496644833e4ac2b5ca10d5079e27e99') return true;
  const parent = source.match(/export function captureLearning\([\s\S]*?\n\}/)?.[0];
  const child = source.match(/function runDetached\([\s\S]*?\n\}/)?.[0];
  if (!parent || !child) return false;
  try {
    for (const enabled of [true, false]) {
      for (const fails of [true, false]) {
        const events = [];
        const context = vm.createContext({
          path, process: { cwd: () => '/inert', env: {
            RUVNET_LEARN_OBSERVATION: JSON.stringify({ tool: 'Bash', action: 'git status' }), RUVNET_LEARN_SLOT: 'slot' } },
          learningContext: () => ({ enabled, projectDir: '/inert', home: '/inert', scope: 'project' }), resolveRuflo: () => 'inert',
          defaultBrainHome: () => '/inert', safeAction: () => 'git status',
          observationKey: () => 'key', recentlyCaptured: () => false,
          captureInFlight: () => false, acquireObserveSlot: () => 'slot',
          // Existing launch helpers are admission/timing seams, never persistence.
          captureWaitAdmit: (_home, _key, options) => {
            if (!options.allowed()) throw Error('capture admission consent changed');
            return { slot: 'slot', token: 'token' };
          },
          captureHandoff: () => true, captureTimingRefusal: () => {}, captureTimingWrite: fn => fn(() => {}),
          learningTarget: () => '/inert/.swarm/memory.db', shortHash: () => 'inert-hash',
          markInFlight: () => events.push('pending'),
          detachLearning: () => { events.push('detach'); return true; },
          markCaptured: () => events.push('captured'),
          clearInFlight: () => events.push('clear'), releaseObserveSlot: () => events.push('release'),
          recordHookFailure: () => events.push('failure'), shedObservation: () => false,
          recordLearningObservation: () => { events.push('readback'); if (fails) throw Error('unverified write'); },
          distillObservations: () => { throw Error('unexpected distillation'); },
        });
        vm.runInContext(parent.replace('export ', '') + '\n' + child, context, { timeout: 100 });
        const run = expression => vm.runInContext(expression, context, { timeout: 100 });
        run("captureLearning({tool_name:'Bash'}, {detach:true})");
        if (events.includes('captured') || events.includes('readback')) return false;
        if (enabled !== events.includes('detach')) return false;
        events.length = 0;
        run("runDetached('--observe')");
        if (events.includes('captured') !== (enabled && !fails)) return false;
        if (enabled && !events.includes('readback')) return false;
        if (enabled && fails && !events.includes('failure')) return false;
        if (enabled && !events.includes('clear')) return false;
        if (!events.includes('release')) return false;
        if (enabled && !fails && events.indexOf('captured') < events.indexOf('readback')) return false;
        events.length = 0;
        run("captureLearning({tool_name:'Bash'}, {detach:false})");
        if (events.includes('captured') !== (enabled && !fails)) return false;
      }
    }
    return true;
  } catch { return false; }
}

export function learningReceiptsSupersession() {
  return { issue: 'https://github.com/stuinfla/ruvnet-brain/issues/377',
    replacement: 'native verified acknowledgement, or exact pre-marker capture with no premature acknowledgement',
    check() {
      try {
        return checkNativeFiles({ name: 'brain-learning-receipts',
          files: brainRetirementFiles({ discover }, [relative]),
          preflight(files) {
            const errors = files.filter(file => existingPathRelative(path.dirname(path.dirname(file)), file) !== relative)
              .map(file => `${file}: native capture member escapes its selected Brain root`);
            return { ok: errors.length === 0, errors };
          },
          hasPatch, native: nativeLearningReceipts });
      } catch (error) { return { state: 'unknown', evidence: error.message }; }
    } };
}
