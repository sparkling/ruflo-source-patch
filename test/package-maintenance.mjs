import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const scratch=fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(),'rsp-package-maintenance-')));
process.env.RUFLO_SOURCE_PATCH_HOME=scratch;
process.env.RUFLO_NPX_ROOT=path.join(scratch,'.npm/_npx');
process.env.RUFLO_GLOBAL_ROOT=path.join(scratch,'global');
const {configurePackageMaintenance,runPackageMaintenance,packageMaintenanceStatus,cacheDisposition}=await import('../lib/cwd/package-maintenance.mjs');
const npm=path.join(scratch,'bin/npm');fs.mkdirSync(path.dirname(npm),{recursive:true});fs.writeFileSync(npm,'fixture');
const now=Date.now(),root=process.env.RUFLO_NPX_ROOT,calls=[];
function cache(key,name,version,age=0){const dir=path.join(root,key);fs.mkdirSync(path.join(dir,'node_modules',name),{recursive:true});fs.writeFileSync(path.join(dir,'package.json'),JSON.stringify({dependencies:{[name]:version}}));fs.writeFileSync(path.join(dir,'node_modules',name,'package.json'),JSON.stringify({name,version}));fs.utimesSync(dir,new Date(now-age*86400000),new Date(now-age*86400000));}
try {
 const {checkBoot,disposable,containsState,verifyBootFiles,verifyNightlyFiles}=await import('../lib/cwd/shared-runtime.mjs');
 const {isCodexBootHook}=await import('../lib/brain-managed-memory-boundary/discovery.mjs');
 process.env.RSP_CODEX_HOME=path.join(scratch,'.codex-test');
 const codex=path.join(process.env.RSP_CODEX_HOME,'plugins/cache/ruvnet-brain/ruvnet-brain/5.5.10');
 for(const name of ['codex-hooks.json','hooks.json']){
   const file=path.join(codex,'hooks',name);
   assert(isCodexBootHook(file));
   assert(!isCodexBootHook(file.replace('.codex','.claude')));
   assert(!isCodexBootHook(file.replace('5.5.10','5.5.10/sub')));
 }
 assert(!isCodexBootHook(path.join(codex,'scripts/session-start-budget.mjs')));
 fs.mkdirSync(path.join(codex,'.codex-plugin'),{recursive:true});
 fs.writeFileSync(path.join(codex,'.codex-plugin/plugin.json'),'{"version":"5.5.10"}');
 assert.throws(()=>verifyBootFiles('5.5.10'),/drift/);
 assert.throws(()=>verifyBootFiles('5.5.11'),/Unqualified/);
 const registration=path.join(scratch,'.cache/ruvnet-brain/scheduler/registration.json');
 fs.mkdirSync(path.dirname(registration),{recursive:true});
 const updateModules={
   'automatic-update.mjs':{sha256:'8544ceaa76e7c418ffd7e24b2f09e3aac12f240e4f1c0984b465af1e17882525'},
   'user-settings.mjs':{sha256:'e19f7dfcaa71dfaf65f1ee535b8433f9fa3a10dc0f4b97867dc2e5caf286c498'},
   'ruvnet-gate1-pattern.mjs':{sha256:'570cbf2bb5aab0544ba70d16788a9eab759123e754566f6aa13935db804ff4b3'},
   'developer-update-owner.mjs':{sha256:'a901b6b2c31d85477c64d9e26e01467267561c2e3ddd00936e27176f1c7521d2'},
   'developer-update-policy.mjs':{sha256:'d845b24d072d5c8c376cb33ba24196cea725b755714b08520b483edb0f957e30'},
 };
 const saveRegistration=()=>fs.writeFileSync(registration,JSON.stringify({schemaVersion:2,kind:'ruvnet-brain-nightly-scheduler',
   identity:'com.ruvnet.brain-update',packageTarget:{spec:'ruvnet-brain@latest'},runnerPath:'/untrusted',updateModules}));
 saveRegistration();
 assert.throws(verifyNightlyFiles,/module set/);
 updateModules['enterprise-policy.mjs']={sha256:'789e8f5e4294d341848fad93412b6e34801c3dc8b493c9385579d612333f3a2c'};
 saveRegistration();
 assert.throws(verifyNightlyFiles,/runner drift/);
 fs.unlinkSync(registration);fs.symlinkSync(npm,registration);
 assert.throws(verifyNightlyFiles,/Unsafe Brain file/);fs.unlinkSync(registration);
 const {maintenanceChecks}=await import('../lib/cwd/incremental-reapply.mjs');
 const selection=retired=>maintenanceChecks({all:true,patchTargets:[],pluginTargets:[],retired})
   .find(x=>x.key==='recurrence').selection;
 for(const target of ['ruflo-swarm-codex-hooks','brain-host-recovery'])
   assert.notDeepEqual(selection({[target]:{id:1}}),selection({}));
 const nested=path.join(scratch,'probe/node_modules/sub');
 fs.mkdirSync(nested,{recursive:true});
 assert.equal(containsState(scratch),false);
 fs.writeFileSync(path.join(nested,'example.db-wal'),'inert fixture');
 assert.equal(containsState(scratch),true);
 const ready={version:'5.5.10',state:'ready'};
 const proof={desiredVersion:ready.version,hosts:{claude:ready,codex:{...ready,restartRequired:true,restartScope:'open-sessions',
  bootSurface:{state:'boot-surface-ready',unproven:[]}}},consoleRuntime:{state:'ready',runtimeVersion:ready.version}};
 assert(checkBoot('5.5.10',proof));
 const unchanged={...proof,hosts:{claude:{...ready,restartRequired:true,restartScope:'open-sessions'},codex:ready}};
 assert(checkBoot('5.5.10',unchanged));
 for(const name of ['claude','codex']){
   for(const extra of [{restartRequired:true,restartScope:'unproven'}, {restartRequired:'false'},
      {bootSurface:{state:'unproven'}},{restartScope:'unproven'}])
     assert(!checkBoot('5.5.10',{...unchanged,hosts:{...unchanged.hosts,[name]:{...ready,...extra}}}));
 }
 assert(!checkBoot('5.5.7',proof));
 proof.hosts.codex.bootSurface.unproven.push('skills/');
 assert(!checkBoot('5.5.10',proof));
 const old={key:'1234567890abcdef',packages:[{name:'ruflo',version:'3.86.0'}]};
 const versions={ruflo:'3.87.0'};
 assert(disposable(old,versions));
 for(const change of [{unsafe:true},{managedState:true},{key:'../escape'},
   {packages:[...old.packages,{name:'other',version:'1.0.0'}]},
   {packages:[{name:'ruvnet-brain',version:'5.5.7'}]},
   {packages:[{name:'ruflo',version:'3.87.0'}]}])assert(!disposable({...old,...change},versions));
 assert.deepEqual(runPackageMaintenance(),{skipped:'not-enabled'});
 assert.throws(()=>configurePackageMaintenance({enabled:true,npm,prefixes:['relative']}),/Invalid/);
 configurePackageMaintenance({enabled:true,npm,prefixes:[scratch],npmSpec:'npm@latest'});
 cache('1111111111111111','ruflo','3.38.0');
 cache('2222222222222222','ruflo','3.38.0');
 cache('3333333333333333','other','1.0.0',31);
 cache('4444444444444444','ruvnet-brain','4.0.0',50);
 cache('5555555555555555','other','1.0.0');
 cache('6666666666666666','ruflo','3.38.0');fs.mkdirSync(path.join(root,'6666666666666666/.swarm'));
 cache('7777777777777777','ruflo','3.38.0');fs.mkdirSync(path.join(scratch,'.codex'));fs.writeFileSync(path.join(scratch,'.codex/config.toml'),path.join(root,'7777777777777777/node_modules/ruflo/bin/ruflo.js'));
 const run=(file,args)=>{calls.push([file,args]);if(args[0]==='view')return '3.59.1\n';if(file==='/bin/ps')return 'node '+path.join(root,'2222222222222222/node_modules/ruflo/bin/ruflo.js');if(file.endsWith('lsof'))return '';if(args.slice(0,3).join(' ')==='cache npx rm'){fs.rmSync(path.join(root,args[3]),{recursive:true});return ''; }if(args[0]==='--version')return '12.2.0';return 'verified';};
 const r=runPackageMaintenance({force:true,run});assert.equal(r.status,'passed');
 assert.deepEqual(r.removed.map(x=>x.key),['1111111111111111','3333333333333333']);
 for(const key of ['2222222222222222','4444444444444444','5555555555555555','6666666666666666','7777777777777777'])assert(fs.existsSync(path.join(root,key)));
 assert(calls.some(([,a])=>a.includes('--engine-strict')));assert(calls.some(([,a])=>a.join(' ')==='cache verify'));
 assert.deepEqual(runPackageMaintenance({run:()=>{throw Error('should not run');}}),{skipped:'not-due'});
 const refused=runPackageMaintenance({force:true,run:()=>{throw Error('unavailable');}});assert.equal(refused.status,'failed');assert.equal(packageMaintenanceStatus().receipt.status,'failed');
 const base={key:'8888888888888888',packages:[{name:'ruflo',version:'3.0.0'}],modifiedAt:now,unsafe:true};assert.equal(cacheDisposition(base,{now,versions:{ruflo:'3.59.1'},protectedKeys:new Set()}),'unclassified');
 configurePackageMaintenance({enabled:false,npm,prefixes:[scratch]});assert.equal(runPackageMaintenance().skipped,'not-enabled');
 console.log('package maintenance: opt-in, cadence, native engine-strict updates/removal/verify, expiry, active/config/Brain/runtime protection, and truthful failure');
} finally {fs.rmSync(scratch,{recursive:true,force:true});}
