import assert from 'node:assert/strict';
import vm from 'node:vm';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { VENDOR_SPECS } from '../lib/brain-managed-memory-boundary/transforms.mjs';
import { patchSource, reverseSource, isPatched, historicalPatchSource, preflight, descriptor as timeoutDescriptor } from '../lib/brain-hook-timeouts/patcher.mjs';
import { patchSource as captureBudget, isPatched as captureBudgetApplied, nativeSatisfied as nativeCapture, descriptor as captureDescriptor } from '../lib/brain-capture-budget/patcher.mjs';
import { descriptor as loggerDescriptor } from '../lib/hook-failure-log/patcher.mjs';
import { patchSource as inputRepair } from '../lib/brain-codex-input/patcher.mjs';
import { contribute, isKnownComposition } from '../lib/composition-proof.mjs';
const cmd=(id,ms=9000)=>`node -e "spawn({env:process.env,timeout:Number(process.argv[1])})" ${ms} ${id}`;
const row=(command,timeout=10)=>[{hooks:[{type:'command',command,timeout}]}];
const nativeBudget=fs.readFileSync(new URL('./fixtures/brain-session-start-budget-4.7.28.mjs',import.meta.url),'utf8');
const budgetPatch=patchSource(nativeBudget);assert.deepEqual(budgetPatch.missing,[]);
assert.equal(reverseSource(budgetPatch.next),nativeBudget);
const manifests={};
const published=JSON.parse(fs.readFileSync(new URL('./fixtures/brain-native-5.4.1.json',import.meta.url))).sources;
const modernBudget=published['scripts/session-start-budget.mjs'].source;
const nativeWrapper=fs.readFileSync(new URL('./fixtures/brain-capture-budget/codex-wrapper-5.5.6.mjs',import.meta.url),'utf8');
const legacyWrapper=inputRepair(fs.readFileSync(new URL('./fixtures/brain-codex-input/native-4.7.28.mjs',import.meta.url),'utf8')).next;
assert(isPatched(modernBudget));assert.equal(patchSource(modernBudget).next,modernBudget);
assert.equal(reverseSource(modernBudget),modernBudget);
for(const name of ['hooks.json','codex-hooks.json']) {
  const source=name==='codex-hooks.json'?captureBudget(published['hooks/'+name].source).next:published['hooks/'+name].source;
  const fixed=patchSource(source);assert.deepEqual(fixed.missing,[]);assert(isPatched(fixed.next));
  assert.equal(reverseSource(fixed.next),source);assert.equal(patchSource(fixed.next).next,fixed.next);
  const before=JSON.parse(source),after=JSON.parse(fixed.next);
  assert.deepEqual(after.hooks.SessionStart,before.hooks.SessionStart,'keep native 16-second SessionStart');
  const snapshot=after.hooks.Stop.flatMap(group=>group.hooks||[]).filter(row=>/session-snapshot Stop(?: \|\| true)?$/.test(row.command));
  assert.equal(snapshot.length,1);assert.equal(snapshot[0].timeout,40,'remaining capture mitigation retained');
}
// The current native predecessor needs no capture-budget target or marker. The
// separately authorized mitigation remains reversible and preserves all siblings.
for(const logging of [false,true]) {
  const native=published['hooks/codex-hooks.json'].source;
  const source=logging?loggerDescriptor.patchSource(native).next:native;
  const current=patchSource(source);assert.deepEqual(current.missing,[]);
  assert(current.next.includes('; native capture]'));assert(nativeCapture(current.next));
  assert.equal(reverseSource(current.next),source);
  assert.equal(contribute(timeoutDescriptor,source,'/fixture/hooks/codex-hooks.json').out,current.next);
  const before=JSON.parse(source),after=JSON.parse(current.next);
  for(const event of ['SessionStart','SessionEnd','PreToolUse','PostToolUse'])assert.deepEqual(after.hooks[event],before.hooks[event]);
  for(const event of ['Stop','PreCompact']) {
    const row=after.hooks[event].flatMap(group=>group.hooks).find(h=>h.command.endsWith('session-snapshot '+event));
    assert.equal(row.timeout,40);assert(row.command.includes('" 35000 '));
    const expression=row.command.match(/-e "([\s\S]*)" 35000 /)[1];
    for(const override of [null,'2400','33000']) {
      const env=override===null?{}:{RUVNET_CODEX_HOOK_TIMEOUT_MS:override};let observed;
      const modules={'node:fs':{statSync:()=>({isFile:()=>true})},'node:os':{homedir:()=>'/fixture'},'node:path':path,
        'node:child_process':{spawnSync:(...args)=>{observed=args[2];return {status:0};}}};
      vm.runInNewContext(expression,{process:{env,execPath:'/fixture/node',argv:['node','35000','session-snapshot',event],exit:c=>assert.equal(c,0)},
        require:name=>{assert(Object.hasOwn(modules,name));return modules[name];}},{timeout:1000});
      assert.equal(observed.env.RUVNET_CODEX_HOOK_TIMEOUT_MS,override??'33000');assert.equal(observed.timeout,35000);
    }
  }
  const oldCapture=captureDescriptor.historicalPatchSource(native,'').next;
  const oldBase=logging?loggerDescriptor.patchSource(oldCapture).next:oldCapture;
  const old=patchSource(oldBase).next;
  assert(!old.includes('; native capture]'));assert.equal(reverseSource(old),oldBase);
  assert.equal(historicalPatchSource(oldBase,old).next,old);
  const owners=[captureDescriptor,...logging?[loggerDescriptor]:[],timeoutDescriptor];
  assert(isKnownComposition(native,old,owners,'/fixture/hooks/codex-hooks.json'),'prior owned composition remains provable');
  assert(isKnownComposition(native,current.next,owners,'/fixture/hooks/codex-hooks.json'),'current native predecessor composition is provable');
  assert(!isKnownComposition(native,current.next.replace("??'33000'","??'33001'"),owners,'/fixture/hooks/codex-hooks.json'));
}
for(const codex of [true,false]) {
  const command=(id,ms)=>codex?cmd(id,ms):`node "\${CLAUDE_PLUGIN_ROOT}/scripts/hook-shim.mjs" ${id} || true`;
  let source=JSON.stringify({description:'Native fixture',hooks:{
    SessionStart:row(command('session-start',7500),8),
    UserPromptSubmit:row(command('ground-ruvnet')),Stop:row(command('session-snapshot Stop')),
    PreCompact:row(command('session-snapshot PreCompact')),SessionEnd:row(command('session-snapshot SessionEnd',2500),codex?3:10),
    PreToolUse:row(command('decision-gate write'),5),PostToolUse:row(command('session-snapshot PostToolUse')),
  }},null,2)+'\n';
  const pristine=source;
  manifests[codex?'codex-hooks.json':'hooks.json']=pristine;
  if(codex)source=captureBudget(source).next;
  const result=patchSource(source);assert.deepEqual(result.missing,[]);
  if(codex) {
    const directory=fs.mkdtempSync(path.join(os.tmpdir(),'brain-timeout-preflight-'));
    const file=path.join(directory,'hooks','codex-hooks.json');
    fs.mkdirSync(path.dirname(file));
    try {
      assert(patchSource(pristine).missing.length,'actual timeout transform still requires capture composition');
      for(const bytes of [pristine,source,result.next]) {
        fs.writeFileSync(file,bytes);
        assert.deepEqual(preflight([file]),{ok:true,errors:[]});
        assert.equal(fs.readFileSync(file,'utf8'),bytes,'preflight never writes');
      }
      for(const mutate of [
        d=>{d.hooks.Stop[0].hooks[0].timeout=11;},
        d=>{d.hooks.PreCompact[0].hooks[0].command=cmd('session-snapshot PreCompact',9001);},
        d=>{d.hooks.Stop[0].hooks[0].command=d.hooks.Stop[0].hooks[0].command.replace('env:process.env,','env:{},');},
        d=>{delete d.hooks.PreCompact;},
      ]) {
        const malformed=JSON.parse(pristine);mutate(malformed);
        fs.writeFileSync(file,JSON.stringify(malformed));
        assert.equal(preflight([file]).ok,false);
      }
      fs.unlinkSync(file);
      assert.equal(preflight([file]).ok,false,'missing member refuses');
      const target=path.join(directory,'original.json');fs.writeFileSync(target,pristine);
      fs.symlinkSync(target,file);
      assert.equal(preflight([file]).ok,false,'symlink refuses');
    } finally {fs.rmSync(directory,{recursive:true,force:true});}
  }
  assert.equal(reverseSource(result.next),source);assert(isPatched(result.next));
  assert.equal(patchSource(result.next).next,result.next);
  const before=JSON.parse(source),after=JSON.parse(result.next);
  for(const event of ['PreToolUse','PostToolUse',...(codex?['SessionEnd']:[])])assert.deepEqual(after.hooks[event],before.hooks[event]);
  assert.equal(after.hooks.UserPromptSubmit[0].hooks[0].timeout,40);
  assert.equal(after.hooks.SessionStart[0].hooks[0].timeout,16);
  if(codex)assert(after.hooks.SessionStart[0].hooks[0].command.includes('" 15500 session-start'));
  // Execute the native derived-sum/deadline functions against the changed manifest.
  // No native runtime import, project resolver or managed store enters this VM.
  const budget=vm.runInNewContext(budgetPatch.next.slice(budgetPatch.next.indexOf('export function sessionStartTimeoutMs'))
    .replaceAll('export ','')+'\n({STAGE_BUDGETS_MS,sumBudgetsMs,sessionStartDeadlineAt,MEASURED_NODE_BOOT_MS})',
    {fs:{readFileSync:()=>JSON.stringify(after)},path,HERE:'/isolated/scripts',HOOKS_JSON_PATH:'/isolated/hooks.json'});
  assert.equal(budget.STAGE_BUDGETS_MS.restore,10000);
  assert.equal(budget.sumBudgetsMs()+budget.MEASURED_NODE_BOOT_MS,13400);
  const options={host:codex?'codex':'claude',env:{},startedAt:1000};
  const deadline=budget.sessionStartDeadlineAt(options);
  assert.equal(deadline,1000+(codex?15250:15750));
  assert(deadline-1000>budget.sumBudgetsMs());
  assert.equal(budget.sessionStartDeadlineAt({...options,env:{RUVNET_SESSION_START_DEADLINE_AT:'4500'}}),4500,
    'shorter inherited absolute deadline still wins');
  for(const event of ['Stop','PreCompact',...(codex?[]:['SessionEnd'])])assert.equal(after.hooks[event][0].hooks[0].timeout,40);
  if(codex){
    assert(captureBudgetApplied(result.next),'prior capture patch remains exactly recognizable');
    for(const [event,outer,inner] of [['UserPromptSubmit',36000,'34000'],['Stop',35000,'33000']]){
      const c=after.hooks[event][0].hooks[0].command;let observed;
      vm.runInNewContext(c.split('"')[1],{process:{env:{},argv:['node',String(outer)]},spawn:x=>observed=x});
      assert.equal(observed.timeout,outer);assert.equal(observed.env.RUVNET_CODEX_HOOK_TIMEOUT_MS,inner);
      assert(c.includes(`" ${outer} `));
    }
  }
  const legacy=result.next.replace(/'34000'/g,"'17000'").replace(/\" 36000 /g,'\" 18000 ');
  const oldManifest=JSON.parse(legacy);
  oldManifest.hooks.UserPromptSubmit[0].hooks[0].timeout=20;
  oldManifest.hooks.SessionStart=before.hooks.SessionStart;
  if(!codex)oldManifest.hooks.SessionEnd[0].hooks[0].timeout=10;
  const old=JSON.stringify(oldManifest,null,2)+'\n';
  assert.equal(historicalPatchSource(source).next,old,'composition engine can prove exact historical bytes');
  assert.equal(patchSource(old).next,result.next,'exact prior timeout profile upgrades without losing other handlers');
  const released158=structuredClone(after);released158.hooks.SessionStart=before.hooks.SessionStart;
  const released158Source=JSON.stringify(released158,null,2)+'\n';
  assert.equal(patchSource(released158Source).next,result.next,'release158 profile upgrades exactly');
  assert.equal(historicalPatchSource(source,released158Source).next,released158Source,'composer proves actual158 source');
  assert(patchSource(source.replace('"timeout": 10','"timeout": 99')).missing.length);
}
for(const source of [
  'export const DEFAULT_DEADLINE_MS = 1900;\nconst budget = Math.min(requested, 1900) : DEFAULT_DEADLINE_MS;',
  'export const CAPTURE_BUDGET_MS = 8_000;',
  'export const STAGE_BUDGETS_MS = {\n  restore: 3500,\n};',
]) {const r=patchSource(source);assert.deepEqual(r.missing,[]);assert.equal(reverseSource(r.next),source);assert(isPatched(r.next));}
assert(patchSource('export const DEFAULT_DEADLINE_MS = 1901;').missing.length);
assert(patchSource('export const STAGE_BUDGETS_MS = {\n  restore: 3501,\n};').missing.length);
// Retained bundle ownership must carry its composition prerequisite across native promotion.
const home=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'brain-timeout-generations-')));
try {
  const brain=path.join(home,'brain');
  const write=(file,bytes)=>{fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,bytes);};
  for(const version of ['4.7.27','4.7.28','4.7.30','5.5.6']) {
    const root=path.join(brain,'versions',version);
    for(const relative of [...VENDOR_SPECS.map(s=>s.relative),'scripts/hook-input.mjs'])write(path.join(root,relative),'// native fixture\n');
    write(path.join(root,'.claude-plugin/plugin.json'),JSON.stringify({name:'ruvnet-brain',version}));
    for(const [name,bytes] of Object.entries(manifests))write(path.join(root,'hooks',name),version==='5.5.6'?published['hooks/'+name].source:bytes);
    const recall='export const DEFAULT_DEADLINE_MS = 1900;\nconst budget = Math.min(requested, 1900) : DEFAULT_DEADLINE_MS;';
    write(path.join(root,'scripts/agentdb-recall.mjs'),version==='4.7.28'?patchSource(recall).next:recall);
    write(path.join(root,'scripts/session-snapshot-hook.mjs'),'export const CAPTURE_BUDGET_MS = 8_000;');
    write(path.join(root,'scripts/session-start-budget.mjs'),version==='5.5.6'?modernBudget:nativeBudget);
    if(version==='5.5.6')write(path.join(root,'scripts/codex-hook-wrapper.mjs'),nativeWrapper);
  }
  write(path.join(brain,'codex-hook.mjs'),nativeWrapper);
  const active=JSON.stringify({version:'5.5.6',codeRoot:'versions/5.5.6'});
  write(path.join(brain,'active.json'),active);
  const bootRoot=path.join(home,'codex/plugins/cache/ruvnet-brain/ruvnet-brain/5.5.6');
  fs.cpSync(path.join(brain,'versions/5.5.6'),bootRoot,{recursive:true});
  const capture=fileURLToPath(new URL('../lib/brain-capture-budget/patcher.mjs',import.meta.url));
  const compose=fileURLToPath(new URL('../lib/plugin-compose.mjs',import.meta.url));
  const code=`import assert from 'node:assert/strict';import fs from 'node:fs';
    import {discover,historicalPatchSource,nativeSatisfied} from ${JSON.stringify(capture)};import {applyComposed} from ${JSON.stringify(compose)};
    const files=discover();assert(files.some(f=>f.includes('/4.7.28/')));assert(!files.some(f=>f.includes('/4.7.27/')));
    const nativeFile=${JSON.stringify(path.join(brain,'versions/5.5.6/hooks/codex-hooks.json'))};
    const native=fs.readFileSync(nativeFile,'utf8');
    const timeouts=await import(${JSON.stringify(fileURLToPath(new URL('../lib/brain-hook-timeouts/patcher.mjs',import.meta.url)))});
    const previous=timeouts.patchSource(historicalPatchSource(native,'').next).next;
    const logger=await import(${JSON.stringify(fileURLToPath(new URL('../lib/hook-failure-log/patcher.mjs',import.meta.url)))});
    const bootRoot=${JSON.stringify(bootRoot)};
    assert(timeouts.discover().includes(bootRoot+'/scripts/session-start-budget.mjs'));
    for(const file of [...files,...timeouts.discover(),...logger.discover()])assert(!file.startsWith(bootRoot+'/hooks/'));
    fs.writeFileSync(nativeFile+'.rsp-backup',native);fs.writeFileSync(nativeFile,previous);
    const targets=['brain-capture-budget','brain-hook-timeouts'];
    const first=applyComposed(targets,{cliTargets:[]});assert.equal(first.errors,0,JSON.stringify(first));assert.equal(first.incomplete,0,JSON.stringify(first));
    const current=fs.readFileSync(nativeFile,'utf8');assert(current.includes('; native capture]'));assert(nativeSatisfied(current,nativeFile));
    assert.equal(timeouts.reverseSource(current),native);assert.equal(fs.readFileSync(nativeFile+'.rsp-backup','utf8'),native);
    const second=applyComposed(targets,{cliTargets:[]});assert.equal(second.patched,0,JSON.stringify(second));assert.equal(second.incomplete,0,JSON.stringify(second));
    assert.equal(fs.readFileSync(bootRoot+'/hooks/codex-hooks.json','utf8'),native);
    // Reproduce the recorded HZ graph without changing its native-owned stable
    // wrapper. The same manifest must retain the old explicit override.
    const stable=${JSON.stringify(path.join(brain,'codex-hook.mjs'))};
    fs.writeFileSync(stable,${JSON.stringify(legacyWrapper)});
    const oldStable=fs.readFileSync(stable,'utf8');
    const third=applyComposed(targets,{cliTargets:[]});assert.equal(third.errors,0,JSON.stringify(third));assert.equal(third.incomplete,0,JSON.stringify(third));
    const legacy=fs.readFileSync(nativeFile,'utf8');assert(!legacy.includes('; native capture]'));assert(!nativeSatisfied(legacy,nativeFile));
    assert.equal(legacy,previous);assert.equal(fs.readFileSync(stable,'utf8'),oldStable);assert.equal(fs.readFileSync(nativeFile+'.rsp-backup','utf8'),native);
    const fourth=applyComposed(targets,{cliTargets:[]});assert.equal(fourth.patched,0,JSON.stringify(fourth));assert.equal(fourth.incomplete,0,JSON.stringify(fourth));
    fs.writeFileSync(stable,oldStable+'\\n// unqualified edit');
    const refused=applyComposed(targets,{cliTargets:[]});assert(refused.incomplete>0);assert.equal(fs.readFileSync(nativeFile,'utf8'),legacy);
    fs.writeFileSync(stable,${JSON.stringify(nativeWrapper)});
    const restored=applyComposed(targets,{cliTargets:[]});assert.equal(restored.errors,0,JSON.stringify(restored));assert.equal(restored.incomplete,0,JSON.stringify(restored));
    assert.equal(fs.readFileSync(nativeFile,'utf8'),current);assert(nativeSatisfied(current,nativeFile));
    assert.equal(fs.readFileSync(${JSON.stringify(path.join(brain,'active.json'))},'utf8'),${JSON.stringify(active)});`;
  const result=spawnSync(process.execPath,['--input-type=module','-e',code],{encoding:'utf8',env:{...process.env,
    RUFLO_SOURCE_PATCH_HOME:home,RSP_RUVNET_BRAIN_HOME:brain,RSP_CODEX_HOME:path.join(home,'codex'),
    RSP_RUVNET_BRAIN_MARKETPLACE:path.join(home,'empty-marketplace'),RSP_RUVNET_BRAIN_RUNTIME:path.join(home,'empty-runtime'),
    RUFLO_GLOBAL_ROOT:path.join(home,'empty-global'),RUFLO_NPX_ROOT:path.join(home,'empty-npx')}});
  assert.equal(result.status,0,result.stderr);
} finally {fs.rmSync(home,{recursive:true,force:true});}
console.log('temporary hook timeouts: scoped, bounded, reversible; restore10000/host16000/Codex15500; SessionEnd and other hooks unchanged');
