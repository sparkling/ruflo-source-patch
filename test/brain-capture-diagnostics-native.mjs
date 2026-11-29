import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { SPECS, patchSource, reverseSource, isPatched } from '../lib/brain-capture-diagnostics/patcher.mjs';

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
