import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// Exact published Brain command trampoline. All executed bodies below are inert
// disposable fixtures; no client, memory, grounding stamp or installed hook runs.
const trampoline = "const f=require('node:fs'),o=require('node:os'),p=require('node:path'),c=require('node:child_process'),d=process.env.CODEX_HOME||p.join(o.homedir(),'.codex'),b=process.env.RUVNET_BRAIN_HOME||p.join(p.dirname(d),'.cache','ruvnet-brain'),w=p.join(b,'codex-hook.mjs');let s;try{s=f.statSync(w)}catch{}if(!s?.isFile())process.exit(0);const r=c.spawnSync(process.execPath,[w,...process.argv.slice(2)],{stdio:['inherit','pipe','pipe'],encoding:'utf8',env:process.env,timeout:Number(process.argv[1]),killSignal:'SIGKILL'});if(r.status===0||r.status===2){if(r.stdout)process.stdout.write(r.stdout);if(r.stderr)process.stderr.write(r.stderr)}process.exit(r.status===2?2:0)";
const hash = value => crypto.createHash('sha256').update(value).digest('hex');
assert.equal(hash(trampoline), 'e87fb00f5b3794cdcf02aae6a8c5ced3f9fea38a73d41c2fad03ea77e1494826');
const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'rsp-grounding-log-')));
const brain = path.join(home, '.cache/ruvnet-brain');
const scripts = path.join(brain, 'versions/5.5.2/scripts');
const runtime = fileURLToPath(new URL('../lib/hook-failure-log/runtime.cjs', import.meta.url));
const dir = path.join(home, '.ruflo-source-patch/hook-failures');
const env = { ...process.env, RUFLO_SOURCE_PATCH_HOME: home, CODEX_HOME: path.join(home, '.codex'),
  RUVNET_BRAIN_HOME: brain, TEST_FIXTURE_SECRET: 'PRIVATE_ENV_SENTINEL' };
const write = (file, text) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); };
const recordFiles = (root=dir) => fs.existsSync(root) ? fs.readdirSync(root, { withFileTypes: true })
  .flatMap(entry => entry.isFile() ? [path.join(root, entry.name)]
    : entry.name === 'grounding-observations' ? fs.readdirSync(path.join(root, entry.name)).map(name => path.join(root, entry.name, name)) : []) : [];
const records = (root=dir) => recordFiles(root).flatMap(file => fs.readFileSync(file, 'utf8')
  .trim().split('\n').filter(Boolean).map(JSON.parse));
const clear = () => { for (const file of recordFiles()) fs.unlinkSync(file); };
// This existing full native fixture is byte-identical to the retained selected
// wrapper. Apply only its already-released #525 replacement, then execute the
// pure reader in our inert chain; never execute the actual native hook body.
const nativeWrapper = fs.readFileSync(new URL('./fixtures/brain-codex-input/native-4.7.28.mjs', import.meta.url), 'utf8');
assert.equal(hash(nativeWrapper),'d3c650ec9f211629d8a8aadb4d4dd0016d9e3ee0cc7a989c86f5629fefef664d');
const installedWrapper = nativeWrapper.replace("    process.stdin.on('data', onData);",
  '    // ruflo-source-patch (stuinfla/ruvnet-brain#525): read() already emits data; consume each chunk only in onReadable.');
assert.equal(hash(installedWrapper),'02947903886c56558e688bf9f7a517b49e6a0fde22cb76c8b335ce082de75b7a');
const nativeReader = installedWrapper.slice(installedWrapper.indexOf('function readHookInput('),installedWrapper.indexOf('\nconst input = await readHookInput();'))
  + '\nconst input = await readHookInput();';
const wrapper = `import fs from 'node:fs'; import path from 'node:path'; import {spawnSync} from 'node:child_process';
${nativeReader}
const brainHome=process.env.RUVNET_BRAIN_HOME || path.join(path.dirname(process.env.CODEX_HOME || path.join(process.env.HOME,'.codex')),'.cache','ruvnet-brain');
const active=JSON.parse(fs.readFileSync(path.join(brainHome,'active.json'),'utf8'));
const activeRoot=fs.realpathSync(path.join(brainHome,active.codeRoot));
if(!activeRoot.startsWith(fs.realpathSync(path.join(brainHome,'versions'))+path.sep))process.exit(0);
const adapter=process.env.TEST_FOREIGN_ADAPTER || path.join(activeRoot,'scripts/codex-hook-adapter.mjs');
const budgetMs=4000,invocationId='PRIVATE_INVOCATION_SENTINEL';
const args=[adapter,...process.argv.slice(2)],options={input,encoding:'utf8',
env:{...process.env,RUVNET_BRAIN_HOME:brainHome,RUVNET_CODEX_BUDGET_MS:String(budgetMs),RUVNET_HOOK_INVOCATION_ID:invocationId},timeout:budgetMs,killSignal:'SIGKILL'};
const before=JSON.stringify([args,options]); const r=spawnSync(process.execPath,args,options);
if(before!==JSON.stringify([args,options]))throw Error('caller arguments mutated');
if(r.status===0||r.status===2){if(r.stdout)process.stdout.write(r.stdout);if(r.stderr)process.stderr.write(r.stderr)}
process.exit(r.status===2?2:0);
`;
const adapter = `import fs from 'node:fs'; import path from 'node:path'; import {fileURLToPath} from 'node:url'; import {spawnSync} from 'node:child_process';
const raw=fs.readFileSync(0,process.env.TEST_BUFFER_INPUT?undefined:'utf8');
if(process.env.TEST_ADAPTER_EXIT)process.exit(Number(process.env.TEST_ADAPTER_EXIT));
let input={};try{input=JSON.parse(raw.toString())}catch{}
const hookId=process.argv[2],shim=path.join(path.dirname(fileURLToPath(import.meta.url)),'hook-shim.mjs');
const projectDir=String(input.cwd||process.env.CLAUDE_PROJECT_DIR||process.cwd());
const env={...process.env,CLAUDE_SESSION_ID:String(input.session_id||process.env.CLAUDE_SESSION_ID||''),
CLAUDE_PLUGIN_ROOT:String(process.env.PLUGIN_ROOT||process.env.CLAUDE_PLUGIN_ROOT||''),CLAUDE_PROJECT_DIR:projectDir,
RUVNET_HOOK_HOST:'codex',RUVNET_CODEX_CONTEXT_FRAMES:'1'};
let shimCwd=process.cwd();try{if(fs.statSync(projectDir).isDirectory())shimCwd=projectDir}catch{}
const BUDGET_MS=Number(process.env.RUVNET_CODEX_BUDGET_MS)||0,began=Date.now(),spent=()=>Date.now()-began;
const runShim=(payload)=>spawnSync(process.execPath,[shim,hookId,...process.argv.slice(3)],{
input:payload,encoding:'utf8',env:{...env,...(BUDGET_MS?{RUVNET_DECISION_DEADLINE:String(Date.now()+Math.max(1,BUDGET_MS-spent()-350))}:{})},cwd:shimCwd,
...(BUDGET_MS?{timeout:Math.max(1,BUDGET_MS-spent()-100),killSignal:'SIGKILL'}:{})});
const r=runShim(raw);
if(r.stdout)process.stdout.write(r.stdout);if(r.stderr)process.stderr.write(r.stderr);process.exit(r.status||0);
`;
const shim = `import {spawnSync} from 'node:child_process';
if(process.env.TEST_EXTRA_CHILD)spawnSync(process.execPath,['-e',"process.stdout.write('PRIVATE_DEEP_CHILD')"],{encoding:'utf8'});
const r=spawnSync('/bin/bash',[${JSON.stringify(path.join(scripts, 'grounding-stamp.sh'))},...process.argv.slice(3)],{
stdio:['inherit','pipe','inherit'],env:{...process.env,RUVNET_NODE_BIN:process.execPath},maxBuffer:16*1024*1024,
...(process.env.TEST_BODY_TIMEOUT?{timeout:50,killSignal:'SIGKILL'}:{})});
if(r.stdout)process.stdout.write(r.stdout);if(r.stderr)process.stderr.write(r.stderr);process.exit(0);
`;
const body = 'cat\nprintf PRIVATE_CHILD_STDERR >&2\nif [ "$TEST_BODY_SIGNAL" = 1 ]; then kill -TERM $$; fi\nexit "${TEST_BODY_EXIT:-0}"\n';
write(path.join(brain, 'codex-hook.mjs'), wrapper);
write(path.join(scripts, 'codex-hook-adapter.mjs'), adapter);
write(path.join(scripts, 'hook-shim.mjs'), shim);
write(path.join(scripts, 'grounding-stamp.sh'), body);
write(path.join(brain, 'active.json'), JSON.stringify({codeRoot:'versions/5.5.2'}));
const event = { hook_event_name: 'PostToolUse', session_id: 'PRIVATE_SESSION_SENTINEL', cwd: home,
  tool_use_id: 'PRIVATE_TOOL_ID_SENTINEL', tool_name: 'mcp__ruvnet_brain__search_ruvnet',
  tool_input: { query: 'PRIVATE_QUERY_SENTINEL' },
  tool_response: { isError: false, content: [{ type: 'text', text: 'PRIVATE_RESPONSE_SENTINEL é🙂'.repeat(1000) }] },
  prompt: 'PRIVATE_PROMPT_SENTINEL', PRIVATE_KEY_SENTINEL: 'PRIVATE_UNKNOWN_VALUE' };
const bytes = Buffer.from(JSON.stringify(event));
function run(input = bytes, extra = {}, observed = true, code = trampoline, hook = 'grounding-stamp') {
  return spawnSync(process.execPath, [...(observed ? ['--require', runtime] : []), '-e', code, '4500', hook],
    { input, env: { ...env, ...extra }, cwd: home, encoding: 'utf8', timeout: 6000 });
}
function invariant(a, b) {
  assert.equal(a.status, b.status); assert.equal(a.signal, b.signal);
  assert.equal(a.stdout, b.stdout); assert.equal(a.stderr, b.stderr);
}
function runAdapter(input, extra = {}, observed = true) {
  return spawnSync(process.execPath, [...(observed ? ['--require', runtime] : []), path.join(scripts,'codex-hook-adapter.mjs'),'grounding-stamp'],
    { input, env: { ...env, ...extra }, cwd: home, encoding:'utf8',maxBuffer:4*1024*1024,timeout:6000 });
}
try {
  const plain = run(bytes, {}, false), observed = run();
  invariant(plain, observed); assert.equal(observed.stdout, bytes.toString());
  let rows = records(), starts = rows.filter(r => r.phase === 'grounding-dispatch-start');
  assert.equal(starts.length, 4, 'observe the genuine trampoline, wrapper, adapter and shim child calls');
  const payloads = starts.filter(r => r.input?.sha256);
  assert.equal(payloads.length, 2, 'only already-materialized wrapper/adapter input is observed');
  for (const row of payloads) {
    assert.equal(row.input.sha256, hash(bytes)); assert.equal(row.input.bytes, bytes.length);
    assert.equal(row.input.event, 'PostToolUse'); assert.equal(row.input.tool, 'search_ruvnet');
    assert.equal(row.input.toolValue.sha256, hash(event.tool_name));
    assert.equal(row.input.query.sha256, hash(event.tool_input.query));
    assert.equal(row.input.response.sha256, hash(JSON.stringify(event.tool_response)));
    assert.equal(row.input.session.sha256, hash(event.session_id));
  }
  assert.equal(rows.filter(r => r.phase === 'grounding-dispatch-end').length, 4);
  assert.deepEqual(rows.find(r => r.phase === 'grounding-dispatch-end' && r.childStage === 'body').stderr,
    {captured:false,mode:'inherit'}, 'inherited child stderr is not the JSON bytes for null');
  assert.equal(rows.filter(r => r.phase === 'exited' && r.status === 0).length, 4, 'successful observation remains inspectable');
  for (const sentinel of ['PRIVATE_QUERY_SENTINEL', 'PRIVATE_RESPONSE_SENTINEL', 'PRIVATE_PROMPT_SENTINEL',
    'PRIVATE_SESSION_SENTINEL', 'PRIVATE_TOOL_ID_SENTINEL', 'PRIVATE_ENV_SENTINEL', 'PRIVATE_CHILD_STDERR',
    'PRIVATE_KEY_SENTINEL','PRIVATE_UNKNOWN_VALUE','PRIVATE_INVOCATION_SENTINEL',event.tool_name])
    assert(!JSON.stringify(rows).includes(sentinel), 'no raw confidential values in diagnostic records');
  for (const status of ['7', '2']) {
    clear(); invariant(run(bytes, { TEST_BODY_EXIT: status }, false), run(bytes, { TEST_BODY_EXIT: status }));
    assert(records().some(r => r.phase === 'grounding-dispatch-end' && r.childStage === 'body' && r.status === Number(status)));
  }
  clear(); invariant(run(bytes, { TEST_ADAPTER_EXIT: '7' }, false), run(bytes, { TEST_ADAPTER_EXIT: '7' }));
  assert(records().some(r => r.phase === 'grounding-dispatch-end' && r.childStage === 'adapter' && r.status === 7));
  assert(records().some(r => r.phase === 'exited' && r.status === 0), 'outer native failure masking is retained, not repaired by diagnostics');
  clear(); invariant(run(bytes, { TEST_BODY_SIGNAL: '1' }, false), run(bytes, { TEST_BODY_SIGNAL: '1' }));
  assert(records().some(r => r.phase === 'grounding-dispatch-end' && r.signal === 'SIGTERM'));
  write(path.join(scripts, 'grounding-stamp.sh'), 'exec sleep 2\n');
  clear(); invariant(run(bytes, { TEST_BODY_TIMEOUT: '1' }, false), run(bytes, { TEST_BODY_TIMEOUT: '1' }));
  assert(records().some(r => r.phase === 'grounding-dispatch-end' && r.errorCode === 'ETIMEDOUT' && r.signal === 'SIGKILL'));
  write(path.join(scripts, 'grounding-stamp.sh'), body);
  clear(); const malformed = Buffer.from('{"unfinished":'); invariant(run(malformed, {}, false), run(malformed));
  assert(records().some(r => r.phase === 'grounding-dispatch-start' && r.input?.parse === 'malformed'));

  clear(); const child = spawn(process.execPath, ['--require', runtime, '-e', trampoline, '4500', 'grounding-stamp'],
    { env, cwd: home, stdio: ['pipe', 'pipe', 'pipe'] });
  let stdout = '', stderr = ''; child.stdout.on('data', b => { stdout += b; }); child.stderr.on('data', b => { stderr += b; });
  child.stdin.on('error', () => {});
  const done = new Promise(resolve => child.once('close', (code, signal) => resolve({ status: code, signal, stdout, stderr })));
  for (let at = 0; at < bytes.length; at += 4097) {
    child.stdin.write(bytes.subarray(at, at + 4097)); await new Promise(resolve => setTimeout(resolve, 2));
  }
  // Leave stdin open: native complete-value reading must still finish, exactly once.
  const split = await done; invariant(plain, split);
  assert(records().filter(r => r.input?.sha256 === hash(bytes)).length === 2);
  clear(); const large = Buffer.from(JSON.stringify({ ...event, tool_response: { content: [{ type: 'text', text: 'é🙂'.repeat(140000) }] } }));
  assert(large.length < 1024 * 1024); invariant(run(large, {}, false), run(large));
  assert(records().filter(r => r.input?.sha256 === hash(large)).length === 2);
  // The native wrapper itself caps input at 1 MiB. Exercise the diagnostic bound
  // separately at the adapter's already-materialized string/Buffer seam.
  const oversized=Buffer.from(JSON.stringify({ ...event, tool_response:'é🙂'.repeat(180000) }));
  for (const TEST_BUFFER_INPUT of ['', '1']) {
    clear(); invariant(runAdapter(oversized,{TEST_BUFFER_INPUT},false),runAdapter(oversized,{TEST_BUFFER_INPUT}));
    const input=records().find(r=>r.phase==='grounding-dispatch-start').input;
    assert.equal(input.parse,'oversized');assert.equal(input.sha256,hash(oversized));assert.equal(input.bytes,oversized.length);
    assert(!Object.hasOwn(input,'response'), 'over-bound payload is hashed without structured parsing');
    const output=records().find(r=>r.phase==='grounding-dispatch-end'&&r.childStage==='body').stdout;
    assert.equal(output.sha256,hash(oversized));assert.equal(output.bytes,oversized.length);
  }
  clear(); invariant(run(bytes,{TEST_EXTRA_CHILD:'1'},false),run(bytes,{TEST_EXTRA_CHILD:'1'}));
  assert.equal(records().filter(r=>r.phase==='grounding-dispatch-start').length,4,'arbitrary deeper child is not instrumented');
  assert(!JSON.stringify(records()).includes('PRIVATE_DEEP_CHILD'));

  // Logging HOME never selects the native Brain root. The native HOME/CODEX
  // defaults must remain identical to the pinned trampoline when both pins lack values.
  clear(); const loggingHome=path.join(home,'separate-diagnostics-owner');
  const defaults={HOME:home,CODEX_HOME:'',RUVNET_BRAIN_HOME:'',RUFLO_SOURCE_PATCH_HOME:loggingHome};
  invariant(run(bytes,defaults,false),run(bytes,defaults));
  assert.equal(records(path.join(loggingHome,'.ruflo-source-patch/hook-failures')).filter(r=>r.phase==='grounding-dispatch-start').length,4);

  clear(); invariant(run(bytes, {}, false, trampoline + ';', 'grounding-stamp'), run(bytes, {}, true, trampoline + ';', 'grounding-stamp'));
  assert.equal(records().length, 0, 'foreign trampoline is not instrumented');
  clear(); invariant(run(bytes, {}, false, trampoline, 'session-snapshot'), run(bytes, {}, true, trampoline, 'session-snapshot'));
  assert.equal(records().length, 0, 'unrelated hooks retain existing success disposal');
  const foreign = path.join(home, 'foreign/codex-hook-adapter.mjs'); write(foreign, adapter);
  clear(); invariant(run(bytes, { TEST_FOREIGN_ADAPTER: foreign }, false), run(bytes, { TEST_FOREIGN_ADAPTER: foreign }));
  assert(records().some(r => r.phase === 'grounding-dispatch-start' && r.propagation === 'refused'));
  assert(!records().some(r => r.phase === 'started' && r.script === foreign));
  clear(); fs.renameSync(path.join(scripts, 'codex-hook-adapter.mjs'), path.join(scripts, 'adapter-owned.mjs'));
  fs.symlinkSync(path.join(scripts, 'adapter-owned.mjs'), path.join(scripts, 'codex-hook-adapter.mjs'));
  invariant(run(bytes, {}, false), run()); assert(records().some(r => r.propagation === 'refused'));
  fs.unlinkSync(path.join(scripts, 'codex-hook-adapter.mjs')); fs.renameSync(path.join(scripts, 'adapter-owned.mjs'), path.join(scripts, 'codex-hook-adapter.mjs'));
  clear(); const observations=path.join(dir,'grounding-observations');
  const historic=path.join(dir,'1000000000000-999999999-0000000000000000.jsonl');
  fs.writeFileSync(historic,'{"historicalFailure":true}\n',{mode:0o600});
  for(let i=0;i<40;i++)fs.writeFileSync(path.join(observations,`${1000000000000+i}-999999999-${String(i).padStart(16,'0')}.success.jsonl`),'{}\n',{mode:0o600});
  run();assert(fs.existsSync(historic),'success volume never evicts prior failures');
  assert(fs.readdirSync(observations).filter(n=>n.endsWith('.success.jsonl')).length<=32);
  clear();
  for(let i=0;i<64;i++)fs.writeFileSync(path.join(observations,`${Date.now()+i}-${process.pid}-${String(i).padStart(16,'0')}.jsonl`),'{}\n',{mode:0o600});
  for(let i=0;i<256;i++)fs.writeFileSync(path.join(dir,`${1000000000000+i}-999999999-${String(i).padStart(16,'0')}.jsonl`),'{}\n',{mode:0o600});
  run();assert.equal(fs.readdirSync(dir).filter(n=>n.endsWith('.jsonl')).length,256,'fallback success cannot evict a historical failure');
  invariant(runAdapter(bytes,{TEST_ADAPTER_EXIT:'7'},false),runAdapter(bytes,{TEST_ADAPTER_EXIT:'7'}));
  rows=records();assert(rows.some(r=>r.phase==='started'&&r.groundingObservation==='capacity'));
  assert(rows.some(r=>r.phase==='exited'&&r.status===7),'capacity preserves legacy failure receipt');
  assert(!rows.some(r=>r.phase==='grounding-dispatch-start'),'capacity disables propagation');
  clear(); fs.chmodSync(observations,0o500);
  invariant(runAdapter(bytes,{TEST_ADAPTER_EXIT:'7'},false),runAdapter(bytes,{TEST_ADAPTER_EXIT:'7'}));
  assert(records().some(r=>r.phase==='started'&&r.groundingObservation==='unavailable'));
  assert(records().some(r=>r.phase==='exited'&&r.status===7),'receipt-open failure preserves legacy logging');
  fs.chmodSync(observations,0o700);
  clear(); fs.rmdirSync(observations); const elsewhere=path.join(home,'unsafe-observations');fs.mkdirSync(elsewhere);
  fs.symlinkSync(elsewhere,observations);
  invariant(runAdapter(bytes,{TEST_ADAPTER_EXIT:'7'},false),runAdapter(bytes,{TEST_ADAPTER_EXIT:'7'}));
  assert(records().some(r=>r.phase==='started'&&r.groundingObservation==='unavailable'));
  assert(records().some(r=>r.phase==='exited'&&r.status===7));assert.deepEqual(fs.readdirSync(elsewhere),[]);
  fs.unlinkSync(observations);
  for (const file of recordFiles()) assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  console.log('grounding diagnostics: native chain/input/outcome joins, split/large/UTF-8, masking, privacy and foreign refusal passed');
} finally { fs.rmSync(home, { recursive: true, force: true }); }
