import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { SPECS, descriptor, preflight, patchSource, reverseSource, isPatched } from '../lib/brain-capture-diagnostics/patcher.mjs';
import { patchSource as launch, reverseSource as undoLaunch } from '../lib/brain-capture-launch/patcher.mjs';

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
    composed.next.replace('...failureScope({ expectedKey: key, project: context.projectDir || input.cwd }),','...foreignScope(),'),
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
}
