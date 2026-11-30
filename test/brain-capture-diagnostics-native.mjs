import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { SPECS, descriptor, preflight, patchSource, reverseSource, isPatched } from '../lib/brain-capture-diagnostics/patcher.mjs';
import { patchSource as launch, reverseSource as undoLaunch } from '../lib/brain-capture-launch/patcher.mjs';
import { EARLY_FROM, EARLY_TO, nativeDetached, diagnosedDetached } from '../lib/brain-capture-diagnostics/native-552.mjs';
import { nativeSpecs as previousNativeSpecs } from '../lib/brain-capture-diagnostics/native-541.mjs';
import * as agy from '../lib/brain-antigravity-hook-contract/patcher.mjs';

// Run from the capture diagnostics fixture, sharing its isolated context and data.
export function verifyNativeCaptureDiagnostics({digest,context,section,sandbox,rows,a,b}) {
  // Published 5.4.1 implements correlation/stderr itself. Preserve those native
  // responsibilities while qualifying hashed-key compatibility and the observer.
  const modern=JSON.parse(fs.readFileSync(new URL('./fixtures/brain-native-5.4.1.json',import.meta.url)));
  for(const spec of SPECS) {
    const entry=modern.sources[spec.relative];assert.equal(digest(entry.source),entry.sha256);
    const result=patchSource(entry.source);assert.deepEqual(result.missing,[],spec.relative);
    assert(isPatched(result.next),spec.relative);assert.equal(patchSource(result.next).next,result.next);
    assert.equal(reverseSource(result.next),entry.source);
    assert.equal(spawnSync(process.execPath,['--input-type=module','--check'],{input:result.next,encoding:'utf8'}).status,0,spec.relative);
  }
  // Installed preflight sees the final composition, after launch owns detachLearning.
  const nativeLearning=modern.sources['scripts/learn-capture.mjs'].source;
  const diagnosed=patchSource(nativeLearning).next, composed=launch(diagnosed);
  assert.deepEqual(composed.missing,[]);
  assert.equal(undoLaunch(composed.next),diagnosed);
  assert.equal(reverseSource(undoLaunch(composed.next)),nativeLearning);
  const learningFile=path.join(sandbox,'learn-capture.mjs');
  fs.writeFileSync(learningFile,composed.next);
  assert.deepEqual(preflight([learningFile]),{ok:true,errors:[]},'final installed composition is supported');
  assert.deepEqual(descriptor.prepare([learningFile]),{log:[],errors:[]},'prepare only observes the supported composition');
  assert.equal(fs.readFileSync(learningFile,'utf8'),composed.next,'preflight never rewrites installed source');
  for(const altered of [
    composed.next.replace('const diagnostics = correlation || arguments[1]?.diagnostics;', 'const diagnostics = {};'),
    composed.next.replace('if (preparedObservation.session) corr.session = shortHash(preparedObservation.session);', 'corr.session = foreign();'),
  ]) {
    assert.notEqual(altered,composed.next);
    fs.writeFileSync(learningFile,altered);
    assert.equal(preflight([learningFile]).ok,false,'unknown sibling or diagnostics edits remain refused');
    assert(descriptor.prepare([learningFile]).errors.length);
    assert.equal(fs.readFileSync(learningFile,'utf8'),altered,'refusal preserves bytes');
  }
  const modernLogger=context(patchSource(modern.sources['scripts/hook-failures.mjs'].source).next);
  const modernHome=path.join(sandbox,'native-541');
  for(const expectedKey of [a.expectedKey,b.expectedKey,a.expectedKey,b.expectedKey])
    modernLogger.recordHookFailure({hook:'turn-capture',error:'same failure',...a,expectedKey},{brainHome:modernHome,now:1000});
  modernLogger.failureLine(modernHome,{now:1001});
  assert.equal(rows(modernHome).length,4,'native repeated failures preserve each exact hashed key');
  assert.deepEqual(new Set(rows(modernHome).map(row=>row.expectedKey)),new Set([a.expectedKey,b.expectedKey]));
  const modernRead=context(section(patchSource(modern.sources['scripts/turn-outcome-capture.mjs'].source).next,'function readBack(', '/** The worker:'),
    {rufloInvocation:()=>({executable:'/inert',args:[]}),TURN_NAMESPACE:'turns'});
  for(const terminal of [{error:Error('failed')},{signal:'SIGTERM'}])
    assert.equal(modernRead.readBack({run:()=>({status:0,stdout:'exact',...terminal})}),null);
  assert.equal(modernRead.readBack({run:()=>({status:0,stdout:'exact\n'})}),'exact\n','native piped content stays byte-exact');

  // Published 5.5.2 retains this native child. Qualify only the attribution
  // ordering change with inert dependencies, preserving cleanup and consent.
  assert(nativeDetached(nativeLearning));
  const early = nativeLearning.replace(EARLY_FROM, () => EARLY_TO);
  assert(diagnosedDetached(early));
  assert.equal(early.replace(EARLY_TO, () => EARLY_FROM), nativeLearning);
  assert(!nativeDetached(nativeLearning.replace(EARLY_FROM,
    () => EARLY_FROM.replace("throw new Error('ruflo not found')", 'throw foreign()'))));
  assert(!diagnosedDetached(early.replace('observation = preparedObservation;', 'observation = foreign;')));
  const runChild = (source, { enabled = true, binary = null, mode = '--observe', failStore = false,
    payload = { tool: 'Write', action: 'fixture action', session: 'fixture session' }, raw } = {}) => {
    const calls = [], failures = [], env = { RUVNET_LEARN_TOKEN: 'fixture-token', RUVNET_LEARN_SLOT: '/inert/slot' };
    Object.defineProperty(env, 'RUVNET_LEARN_OBSERVATION', { get() { calls.push('payload'); return raw ?? JSON.stringify(payload); } });
    const ctx = context(section(source, 'function runDetached(mode)', '\nconst isMain =')
      + '\nglobalThis.runDetached = runDetached;', {
      process: { env, pid: 17 }, defaultBrainHome: () => '/inert',
      learningContext: () => { calls.push('consent'); return { enabled, projectDir: '/inert/project' }; },
      learningTarget: () => '/inert/project/.swarm/memory.db', shortHash: value => digest(value).slice(0, 16),
      resolveRuflo: () => { calls.push('resolve'); return binary; },
      observationKey: observation => { calls.push('key'); return 'fixture-key'; },
      recordHookFailure: row => failures.push(row),
      recordLearningObservation: (_binary, _context, observation, options) => {
        calls.push('store'); assert.equal(options.allowed(), enabled); assert.equal(observation.action, payload.action);
        if (failStore) throw Error('fixture write failed');
      },
      distillObservations: () => calls.push('distill'), markCaptured: () => calls.push('ack'),
      clearInFlight: () => calls.push('clear'), releaseObserveSlot: () => calls.push('release'),
    });
    ctx.runDetached(mode); return { calls, failures };
  };
  const originalEarlyFailure = runChild(nativeLearning), correctedEarlyFailure = runChild(early);
  assert.equal(originalEarlyFailure.failures[0].key, undefined);
  assert.equal(correctedEarlyFailure.failures[0].key, 'fixture-key');
  assert.equal(correctedEarlyFailure.failures[0].session, digest('fixture session').slice(0, 16));
  assert.equal(correctedEarlyFailure.failures[0].event, 'PostToolUse');
  for (const result of [originalEarlyFailure, correctedEarlyFailure]) {
    assert(!result.calls.includes('clear'), 'resolver failure retains original pending cleanup semantics');
    assert(!result.calls.includes('store') && !result.calls.includes('ack'));
    assert.equal(result.calls.filter(call => call === 'release').length, 1);
  }
  for (const source of [nativeLearning, early]) {
    const off = runChild(source, { enabled: false, raw: '{malformed' });
    assert.deepEqual(off.calls, ['consent', 'release']); assert.equal(off.failures.length, 0);
    const distill = runChild(source, { mode: '--distill', binary: '/inert', raw: '{malformed' });
    assert.deepEqual(distill.calls, ['consent', 'resolve', 'distill', 'release']);
    assert.equal(distill.failures.length, 0);
    for (const failStore of [false, true]) {
      const result = runChild(source, { binary: '/inert', failStore });
      assert.equal(result.calls.filter(call => call === 'store').length, 1);
      assert.equal(result.calls.filter(call => call === 'clear').length, 1);
      assert.equal(result.calls.filter(call => call === 'release').length, 1);
      assert.equal(result.calls.includes('ack'), !failStore);
      assert.equal(result.failures.length, failStore ? 1 : 0);
    }
  }
  for (const options of [{ raw: '{malformed' }, { payload: { tool: 'Unknown', action: 'fixture' } }]) {
    const result = runChild(early, options);
    assert.equal(result.failures.length, 1); assert.equal(result.failures[0].key, undefined);
    assert(!result.calls.includes('resolve') && !result.calls.includes('clear') && !result.calls.includes('ack'));
  }

  const latest = JSON.parse(fs.readFileSync(new URL('./fixtures/brain-native-5.5.2.json', import.meta.url)));
  const sources = { ...modern.sources, ...latest.sources };
  for (const spec of SPECS) {
    const entry = sources[spec.relative]; assert.equal(digest(entry.source), entry.sha256);
    const result = patchSource(entry.source); assert.deepEqual(result.missing, [], spec.relative);
    assert(isPatched(result.next)); assert.equal(reverseSource(result.next), entry.source);
    assert.equal(patchSource(result.next).next, result.next);
    assert.equal(spawnSync(process.execPath, ['--input-type=module', '--check'], { input: result.next }).status, 0);
    if (['scripts/ruflo-memory-hooks.mjs', 'scripts/learning-store.mjs'].includes(spec.relative))
      assert.equal(result.next, entry.source, 'native checkpoint/store behavior has no diagnostics overlay');
    if (['scripts/session-snapshot-hook.mjs', 'scripts/turn-outcome-capture.mjs'].includes(spec.relative)) {
      assert.doesNotMatch(result.next, /failureScope\(\{ expectedKey:/, 'native keys are not duplicated');
      const sibling = agy.patchSource(result.next); assert.deepEqual(sibling.missing, []);
      assert.equal(agy.reverseSource(sibling.next), result.next);
      assert(sibling.next.includes('report.distill') || sibling.next.includes('learningDistill'), 'existing AGY Stop owners remain present');
    }
  }
  // The released native profile is retained solely for exact inverse/upgrade.
  for (const spec of previousNativeSpecs(SPECS)) {
    const entry = modern.sources[spec.relative];
    const old = spec.edits.reduce((text, { from, to }) => text.replace(from, () => to), entry.source);
    assert.equal(reverseSource(old), entry.source, spec.relative);
    assert.equal(patchSource(old).next, patchSource(entry.source).next, 'known former native profile upgrades exactly');
    assert.equal(descriptor.historicalPatchSource(entry.source, old).next, old);
  }
}
