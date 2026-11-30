import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { NATIVE } from '../lib/brain-turn-status/native.mjs';
import { NATIVE_541 } from '../lib/brain-turn-status/native-541.mjs';

const sandbox = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'rsp-turn-status-')));
process.env.RUFLO_SOURCE_PATCH_HOME = sandbox;
process.env.RSP_RUVNET_BRAIN_HOME = path.join(sandbox,'.cache/ruvnet-brain');
process.env.RSP_CODEX_HOME = path.join(sandbox,'.codex');
process.env.RUFLO_GLOBAL_ROOT = path.join(sandbox,'npm');
process.env.RUFLO_NPX_ROOT = path.join(sandbox,'npx');
const patch = await import('../lib/brain-turn-status/patcher.mjs');
try {
  const result = patch.patchSource(NATIVE);
  assert.deepEqual(result.missing, []);
  assert.ok(patch.isPatched(result.next));
  assert.equal(patch.reverse(result.next), NATIVE, 'byte-exact restoration');
  assert.equal(patch.patchSource(result.next).next, result.next, 'idempotent');
  assert.equal(patch.patchSource(patch.PREVIOUS).next, result.next);
  assert.equal(patch.reverse(patch.PREVIOUS), NATIVE);
  for (const source of [NATIVE + NATIVE, NATIVE.replace('resolveTurnDb', 'changedRoot'), result.next.replace('pendingKeys:', 'changedKeys:')]) {
    assert.ok(patch.patchSource(source).missing.length, 'unknown boundaries refuse mutation');
    assert.equal(patch.patchSource(source).next, source);
  }
  // Executable ESM consumer: importing the named export must work, as SessionStart does.
  // All dependencies are pure stubs. No installed runtime, environment, DB or process owner is used.
  const fixture = `import path from 'node:path'; import crypto from 'node:crypto';
const os={homedir:()=>'/fixture'};
const digest=s=>crypto.createHash('sha256').update(s).digest('hex');
let input={}; export function configure(value){input=value;}
const resolveTurnDb=()=>({db:'/fixture/project/.swarm/memory.db',skipped:input.skipped});
const storeEncryptedAtRest=()=>input.encrypted; const ENCRYPTED_STORE_REASON='encrypted';
const firstTurnCaptureNotice=()=>input.notice; const turnCapturePolicyFile=()=>'/fixture/policy';
const bytesFor=file=>Buffer.from((input[path.basename(file)]||[]).join('\\n')+'\\n');
const fs={statSync:file=>({size:bytesFor(file).length})};
const readTail=(file,limit)=>{const name=path.basename(file);if(input.errors?.[name])throw Object.assign(Error('fixture'),{code:input.errors[name]});const all=bytesFor(file),offset=Math.max(0,all.length-limit),lines=all.subarray(offset).toString().split(/\\r?\\n/);if(offset>0)lines.shift();return lines;};
const turnAttemptPending=r=>r.pending===true&&r.owner?.alive===true&&r.deadlineMs>input.now;
const redactText=s=>s; const TURN_STATUS_FRESH_MS=3600000;
${result.next}
`;
  fs.writeFileSync(path.join(sandbox, 'runtime.mjs'), fixture);
  fs.writeFileSync(path.join(sandbox, 'consumer.mjs'), `import {turnRecordingStatus,configure} from './runtime.mjs'; export function run(value){configure(value);return turnRecordingStatus({home:'/fixture',projectDir:'/fixture/project',env:{},now:value.now,noticeOnFirstUse:true});}`);
  const { run } = await import(pathToFileURL(path.join(sandbox, 'consumer.mjs')));
  const crypto = await import('node:crypto');
  const digest = s => crypto.createHash('sha256').update(s).digest('hex');
  const store = digest('/fixture/project/.swarm/memory.db');
  const now = Date.parse('2026-11-06T13:24:30.622Z');
  const row = (key, at, extra={}) => ({at:new Date(at).toISOString(),kind:'store',storeIdentity:store,key,status:0,verified:true,...extra});
  const pending = row('r3',now-244,{pending:true,status:1,verified:false,error:'turn attempt pending exact readback',owner:{alive:true},deadlineMs:now+29000});
  const invoke = (rows=[],extra={}) => run({now,'receipts.jsonl':rows.map(JSON.stringify),...extra});
  let status=invoke([pending]);
  assert.equal(status.state,'warn');
  assert.match(status.line,/pending exact readback/);
  assert.doesNotMatch(status.line,/failed|failing/);
  assert.deepEqual(status.pendingKeys,['r3']);
  for (const extra of [{owner:{alive:false}},{owner:null},{deadlineMs:now-1}]) {
    status=invoke([{...pending,...extra}]);
    assert.match(status.line,/failed or unconfirmed/);
    assert.deepEqual(status.pendingKeys,[]);
  }
  status=invoke([row('r3',now+2000)],{now:now+3000,'receipts.jsonl.1':[JSON.stringify(pending)]});
  assert.equal(status.state,'ok','same-key terminal receipt supersedes rotated pending');
  const padding=Array.from({length:250},(_,i)=>JSON.stringify(row('foreign-'+i,now,{storeIdentity:'foreign',padding:'x'.repeat(700)})));
  const rotated={'receipts.jsonl.1':[JSON.stringify({...pending,owner:{alive:false}})],
    'receipts.jsonl':[JSON.stringify(row('r3',now)),...padding]};
  status=invoke([],rotated);
  assert.equal(status.state,'ok','confirmation at start of >128KiB current file supersedes rotated pending');
  fs.writeFileSync(path.join(sandbox,'old-runtime.mjs'),fixture.replace(result.next,patch.PREVIOUS));
  const old=await import(pathToFileURL(path.join(sandbox,'old-runtime.mjs')));
  old.configure({now,...rotated});
  assert.match(old.turnRecordingStatus({home:'/fixture',env:{},now}).line,/failed or unconfirmed/,'mutation: prior tail resurrected pending');
  assert.match(invoke([],{'receipts.jsonl':[JSON.stringify(row('big',now,{padding:'x'.repeat(530000)}))]}).line,/exceeds bounded coverage/);
  const failure={at:new Date(now-10000).toISOString(),hook:'turn-capture',store:store.slice(0,16),session:'r6-session-hash',expectedKey:digest('r6').slice(0,16),error:'capacity exhausted before dispatch'};
  const ledger={'hook-failures.jsonl':[JSON.stringify(failure)]};
  // The published 5.4.1 reader already preserves rotations/integrity. Keep it and
  // exercise only the remaining warning/key-settlement defect in its real body.
  const modern = patch.patchSource(NATIVE_541);
  assert.deepEqual(modern.missing, []);
  assert(patch.isPatched(modern.next));
  assert.equal(patch.reverse(modern.next), NATIVE_541);
  assert.equal(patch.patchSource(modern.next).next, modern.next);
  assert(patch.patchSource(NATIVE_541 + NATIVE_541).missing.length);
  assert(patch.patchSource(NATIVE_541.replace('const byKey = new Map()', 'const byKey = changed()')).missing.length);
  const boundedReader = `
const RECEIPTS_READ_BYTES=512*1024;
const isLivePending=r=>turnAttemptPending(r);
const readBoundedReceipts=file=>{
  let malformedCount=0;
  const rows=[path.basename(file)+'.1',path.basename(file)].flatMap((name,fileOrder)=>
    (input[name]||[]).flatMap((line,lineOrder)=>{try{const row=JSON.parse(line);if(!row||typeof row!=='object'||Array.isArray(row))throw Error();return[{row,fileOrder,lineOrder}];}catch{malformedCount++;return[];}}));
  return{rows,malformedCount,unreadable:!!input.unreadable,oversized:!!input.oversized};
};`;
  fs.writeFileSync(path.join(sandbox,'modern-runtime.mjs'),fixture.replace(result.next,boundedReader+'\n'+modern.next));
  fs.writeFileSync(path.join(sandbox,'native-modern-runtime.mjs'),fixture.replace(result.next,boundedReader+'\n'+NATIVE_541));
  const modernRuntime=await import(pathToFileURL(path.join(sandbox,'modern-runtime.mjs')));
  const nativeModern=await import(pathToFileURL(path.join(sandbox,'native-modern-runtime.mjs')));
  const modernInvoke=(rows,extra={},implementation=modernRuntime)=>{
    implementation.configure({now,'receipts.jsonl':rows.map(JSON.stringify),...extra});
    return implementation.turnRecordingStatus({home:'/fixture',env:{},now});
  };
  assert.equal(modernInvoke([pending]).state,'warn');
  assert.equal(modernInvoke([pending],{},nativeModern).state,'unknown','published pending is hidden by the warn-only consumer');
  assert.equal(modernInvoke([row('other',now)],ledger, nativeModern).state,'ok','published unrelated success masks the historical failure');
  assert.match(modernInvoke([row('other',now)],ledger).line,/Project historical recording failure/);
  assert.equal(modernInvoke([row('r6',now)],ledger).state,'ok');
  assert.equal(modernInvoke([row('other',now)],{'hook-failures.jsonl':[JSON.stringify({...failure,key:'r6',expectedKey:undefined})]}).state,'warn');
  assert.equal(modernInvoke([row('r6',now)],{'hook-failures.jsonl':[JSON.stringify({...failure,key:'r6',expectedKey:undefined})]}).state,'ok');
  assert.equal(modernInvoke([row('other',now)],{unreadable:true}).state,'warn');
  assert.equal(modernInvoke([row('other',now)],{oversized:true}).state,'warn');
  assert.equal(modernInvoke([row('other',now)],{'hook-failures.jsonl':['null']}).state,'warn');
  // Native 5.5.2 supersedes the former whole-function replacement. Retained
  // downstream expectedKey-only rows need only this validated fallback.
  const native552Fixture = JSON.parse(fs.readFileSync(new URL('./fixtures/brain-native-5.5.2.json', import.meta.url)));
  const native552Source = native552Fixture.sources['scripts/turn-outcome-capture.mjs'].source;
  assert.equal(digest(native552Source), native552Fixture.sources['scripts/turn-outcome-capture.mjs'].sha256);
  const latest = patch.patchSource(native552Source);
  assert.deepEqual(latest.missing, []); assert(patch.isPatched(latest.next));
  assert.equal(patch.reverse(latest.next), native552Source);
  assert.equal(patch.patchSource(latest.next).next, latest.next);
  for (const foreign of [native552Source.replace('const verifiedAtByKey = new Map()', 'const verifiedAtByKey = foreign()'),
    latest.next.replace('/^[0-9a-f]{16}$/', '/.*/')]) {
    assert(patch.patchSource(foreign).missing.length); assert.equal(patch.patchSource(foreign).next, foreign);
  }
  const statusBody = source => source.slice(source.indexOf('export function turnRecordingStatus('), source.indexOf('\nasync function runDetachedTurn('));
  const verified = '\nconst verifiedReceipt = r => r?.status === 0 && r.verified === true;\n';
  fs.writeFileSync(path.join(sandbox,'latest-runtime.mjs'),fixture.replace(result.next,boundedReader+verified+statusBody(latest.next)));
  const latestRuntime=await import(pathToFileURL(path.join(sandbox,'latest-runtime.mjs')));
  const latestInvoke=(rows,extra={})=>modernInvoke(rows,extra,latestRuntime);
  assert.equal(latestInvoke([row('other',now)],ledger).state,'warn');
  assert.equal(latestInvoke([row('r6',now)],ledger).state,'ok');
  const failureInput = value => ({'hook-failures.jsonl':[JSON.stringify(value)]});
  assert.equal(latestInvoke([row('r6',now)],failureInput({...failure,key:'different-key'})).state,'warn','native key retains priority');
  assert.equal(latestInvoke([row('r6',now)],failureInput({...failure,key:digest('r6').slice(0,16)})).state,'ok');
  assert.equal(latestInvoke([row('r6',now-5000)],failureInput({...failure,at:new Date(now-1000).toISOString(),since:new Date(now-10000).toISOString(),count:2})).state,'ok','native repeat since settles');
  assert.equal(latestInvoke([row('other',now)],failureInput({...failure,at:new Date(now-8*86400000).toISOString()})).state,'ok','native seven-day horizon retained');
  for (const expectedKey of [null,17,{},'a'.repeat(15),'A'.repeat(16),'a'.repeat(17)])
    assert.equal(latestInvoke([row('other',now)],failureInput({...failure,expectedKey})).state,'ok','invalid alias never becomes a key');
  const consumerSource=native552Fixture.sources['scripts/session-start-core.mjs'].source;
  assert.equal(digest(consumerSource),native552Fixture.sources['scripts/session-start-core.mjs'].sha256);
  const consumerStart=consumerSource.indexOf("  if (turnStatus.line && (turnStatus.state === 'warn'");
  const consumer=consumerSource.slice(consumerStart,consumerSource.indexOf('  // Opt-in, matching',consumerStart));
  const visible=value=>{const lines=[];new Function('turnStatus','emit',consumer)(value,line=>lines.push(line));return lines.length>0;};
  for (const extra of [{unreadable:true},{oversized:true},{'hook-failures.jsonl':['{broken']}]) {
    const actual=latestInvoke([row('other',now)],extra);assert.equal(actual.state,'unknown');assert(visible(actual));
  }
  assert.equal(latestInvoke([pending]).state,'unknown','live pending is not a failed-write verdict');
  assert(!visible(latestInvoke([pending])),'pending visibility remains an explicit native consumer limit');
  status=invoke([row('other',now)],ledger);
  assert.match(status.line,/Project historical recording failure/);
  assert.match(status.line,/r6-session-hash/);
  assert.match(status.line,/Current-session attribution is not established/);
  assert.equal(status.state,'warn','unrelated success cannot erase missing historical capture');
  assert.equal(invoke([row('r6',now)],ledger).state,'ok','same-key later exact proof resolves scoped warning');
  status=invoke([row('r6',now)],{'hook-failures.jsonl':[JSON.stringify({...failure,store:undefined})]});
  assert.match(status.line,/Unscoped historical.*applicability unknown/);
  status=invoke([row('good',now)],{'receipts.jsonl.1':['null','3','"text"','[]','{broken',JSON.stringify({at:'bad'})]});
  assert.equal(status.state,'warn');
  assert.match(status.line,/coverage incomplete/);
  assert.match(invoke([],{'hook-failures.jsonl':['null']}).line,/malformed receipt/);
  assert.equal(invoke([row('good',now)],{errors:{'receipts.jsonl.1':'EACCES'}}).state,'warn');
  assert.equal(invoke([row('good',now)],{errors:{'receipts.jsonl.1':'ENOENT'}}).state,'ok');
  assert.equal(invoke().state,'unknown');
  assert.equal(invoke([row('old',now-3600001)]).state,'unknown');
  assert.equal(invoke([row('legacy',now,{verified:undefined})]).state,'unknown');
  assert.equal(invoke([],{encrypted:true}).state,'warn');
  assert.equal(invoke([],{skipped:'disabled'}).state,'unknown');
  assert.equal(invoke([],{notice:'native consent notice'}).notice,'native consent notice');
  // Deduplicate BEFORE bounding the newest 20 keys, and reorder overwritten Map entries.
  const older=Array.from({length:25},(_,i)=>row(`key-${i}`,now-1000+i));
  status=invoke([...older,row('key-0',now,{status:1,verified:false,error:'latest failure'})]);
  assert.match(status.line,/latest failure/);
  assert.match(status.line,/1\/20/);
  assert.doesNotMatch(invoke([row('foreign',now,{storeIdentity:'other-store'})]).line,/✓/);
  const { VENDOR_SPECS } = await import('../lib/brain-managed-memory-boundary/transforms.mjs');
  const root=path.join(process.env.RSP_RUVNET_BRAIN_HOME,'versions/4.7.28');
  const write=(file,text)=>{fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,text);};
  write(path.join(root,'.claude-plugin/plugin.json'),JSON.stringify({name:'ruvnet-brain',version:'4.7.28'}));
  for(const spec of VENDOR_SPECS) write(path.join(root,spec.relative),'// isolated discovery fixture');
  write(path.join(root,'scripts/hook-input.mjs'),'// isolated discovery fixture');
  write(path.join(process.env.RSP_RUVNET_BRAIN_HOME,'active.json'),JSON.stringify({version:'4.7.28',codeRoot:root}));
  const file=path.join(root,'scripts/turn-outcome-capture.mjs');
  write(file,NATIVE);
  assert.deepEqual(patch.discover(),[file]);
  const { applyComposed,statusComposed,reconcile }=await import('../lib/plugin-compose.mjs');
  let composition=applyComposed([patch.NAME]);
  assert.equal(composition.errors,0,JSON.stringify(composition));
  assert.equal(composition.incomplete,0);
  assert.equal(statusComposed([patch.NAME])[patch.NAME].patched,1);
  assert.equal(fs.readFileSync(file+'.rsp-backup','utf8'),NATIVE);
  assert.equal(applyComposed([patch.NAME]).unchanged,1);
  write(file,patch.PREVIOUS);
  composition=applyComposed([patch.NAME]);
  assert.equal(composition.errors,0,JSON.stringify(composition));
  assert.equal(fs.readFileSync(file,'utf8'),result.next,'historical composition upgrades from unchanged pristine');
  const olderRoot=path.join(process.env.RSP_RUVNET_BRAIN_HOME,'versions/4.7.27');
  fs.cpSync(root,olderRoot,{recursive:true});
  write(path.join(olderRoot,'.claude-plugin/plugin.json'),JSON.stringify({name:'ruvnet-brain',version:'4.7.27'}));
  assert.equal(patch.discover().length,2,'older source owned by this target remains discoverable');
  composition=reconcile([],[patch.NAME]);
  assert.equal(composition.errors,0,JSON.stringify(composition));
  assert.equal(fs.readFileSync(file,'utf8'),NATIVE,'shared composer uninstall restores pristine');
  assert.equal(statusComposed([patch.NAME])[patch.NAME].patched,0);
  assert.equal(fs.readFileSync(path.join(olderRoot,'scripts/turn-outcome-capture.mjs'),'utf8'),NATIVE);
  console.log('brain-turn-status: exact anchors/restoration, named ESM consumer, pending ownership, rotation/order, historical scope and malformed coverage passed');
} finally { fs.rmSync(sandbox,{recursive:true,force:true}); }
