// Native persistent-shell and generation-owner sources, isolated from every live client/store.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import readline from 'node:readline';
import { spawn, spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { patchSource, reverseSource, exactDecisionPredecessor, PATCH_MARKER } from '../lib/brain-decision-mcp/patcher.mjs';
import { patchMcp } from '../lib/brain-managed-memory-boundary/transforms.mjs';
import { nativeSatisfied as nativeManagedHealth } from '../lib/brain-managed-cli-generation/patcher.mjs';

const fixture = JSON.parse(fs.readFileSync(new URL('./fixtures/brain-decision-mcp/native-5.5.2.json', import.meta.url)));
const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'rsp-decision-generation-')));
const home = path.join(root, 'home'), brain = path.join(home, '.cache/ruvnet-brain');
const shell = path.join(home, '.claude/ruvnet-brain'), project = path.join(root, 'project');
const put = (file, body) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, body); };
const sha = value => crypto.createHash('sha256').update(value).digest('hex');
const env = { HOME: home, RUVNET_BRAIN_HOME: brain, PATH: process.env.PATH };
const activePath = path.join(brain, 'active.json');
const select = (version, generation = 1) => put(activePath, JSON.stringify({ version, generation, codeRoot: 'versions/' + version }));
const leased = () => fs.existsSync(path.join(brain, 'leases')) ? fs.readdirSync(path.join(brain, 'leases')) : [];
const planBody = version => `import fs from 'node:fs';import path from 'node:path';
export function planDecisionRecord(args, {env}) {
 if (args.throw) throw Error('inert planner failure');
 return {ok:!args.private,authority:false,executed:false,receipt:false,version:${JSON.stringify(version)},
 cwd:process.cwd(),args,leaseCount:fs.readdirSync(path.join(env.RUVNET_BRAIN_HOME,'leases')).length};
}`;
const stage = version => {
  const target = path.join(brain, 'versions', version);
  put(path.join(target, '.claude-plugin/plugin.json'), JSON.stringify({ name: 'ruvnet-brain', version }));
  put(path.join(target, 'scripts/decision-record.mjs'), planBody(version));
  put(path.join(target, 'mcp/managed-cli-interface.mjs'), `export const callManagedCli=async(name,args)=>({isError:false,name,args,nativeCli:true});`);
  return target;
};
try {
  fs.mkdirSync(project, { recursive: true });
  const native = fixture.files['managed-cli-generation.mjs'], generation = patchSource(native);
  assert.deepEqual(generation.missing, []);
  assert.equal(reverseSource(generation.next), native);
  assert.equal(exactDecisionPredecessor(generation.next), native);
  assert.equal(patchSource(generation.next).next, generation.next);
  assert(patchSource(native + '\n// foreign module').missing.length);
  assert.equal(exactDecisionPredecessor(generation.next.replace(PATCH_MARKER, PATCH_MARKER + '-foreign')), null);
  const file = path.join(shell, 'mcp/managed-cli-generation.mjs'); put(file, generation.next);
  const mod = await import(pathToFileURL(file));
  const one = stage('0.0.101'), two = stage('0.0.102');
  const call = mod.createDecisionPlanDispatcher({ fallbackRoot: shell });
  const run = (args = {}, caller = call) => caller('decision_record_plan', args, env);
  const good = result => { assert.equal(result.isError, false, JSON.stringify(result)); return JSON.parse(result.content[0].text); };
  const bad = result => assert.equal(result.isError, true, JSON.stringify(result));
  bad(await run()); assert.deepEqual(leased(), [], 'persistent shell cannot manufacture an active generation');
  select('0.0.101');
  const first = good(await run({ what: 'A' }));
  assert.equal(first.version, '0.0.101'); assert.equal(first.executed, false); assert.equal(first.leaseCount, 1);
  assert.deepEqual(leased(), [], 'native owner releases the exact request lease');
  bad(await run({ private: true })); bad(await run({ throw: true })); assert.deepEqual(leased(), []);
  bad(await call('foreign_tool', {}, env));
  select('0.0.102', 2); assert.equal(good(await run()).version, '0.0.102');
  const handler = path.join(two, 'scripts/decision-record.mjs'), original = fs.readFileSync(handler);
  fs.appendFileSync(handler, '\n// changed immutable module');
  bad(await run()); assert.deepEqual(leased(), []); fs.writeFileSync(handler, original);
  assert.throws(() => mod.managedGenerationIdentity(two, { handlerRelative: '../foreign.mjs' }));
  for (const state of [null, {}, { version: '0.0.101', generation: 3, codeRoot: '../outside' },
    { version: 'wrong', generation: 3, codeRoot: 'versions/0.0.101' }]) {
    put(activePath, JSON.stringify(state)); bad(await run()); assert.deepEqual(leased(), []);
  }
  select('0.0.102', 4);
  const manifest = path.join(two, '.claude-plugin/plugin.json'), manifestBytes = fs.readFileSync(manifest);
  put(manifest, '{"name":"foreign","version":"0.0.102"}'); bad(await run()); fs.writeFileSync(manifest, manifestBytes);
  fs.renameSync(handler, handler + '.kept'); fs.symlinkSync(handler + '.kept', handler);
  bad(await run()); fs.unlinkSync(handler); fs.renameSync(handler + '.kept', handler);
  fs.renameSync(path.dirname(handler), path.join(root, 'outside-scripts'));
  fs.symlinkSync(path.join(root, 'outside-scripts'), path.dirname(handler));
  bad(await run()); fs.unlinkSync(path.dirname(handler)); fs.renameSync(path.join(root, 'outside-scripts'), path.dirname(handler));
  // Selection changes or module mutations during import cannot produce an accepted plan.
  for (const change of ['promotion', 'module']) {
    select('0.0.101', 5); const selectedFile = path.join(one, 'scripts/decision-record.mjs');
    const prior = fs.readFileSync(selectedFile); let invoked = false;
    const racing = mod.createDecisionPlanDispatcher({ fallbackRoot: shell, importModule: async () => {
      assert.equal(leased().length, 1);
      if (change === 'promotion') select('0.0.102', 6); else fs.appendFileSync(selectedFile, '\n// raced');
      return { planDecisionRecord: () => { invoked = true; return { ok: true }; } };
    } });
    bad(await run({}, racing)); assert.equal(invoked, false); assert.deepEqual(leased(), []); fs.writeFileSync(selectedFile, prior);
  }
  select('0.0.101', 7);
  const absentHandler = mod.createDecisionPlanDispatcher({ fallbackRoot: shell, importModule: async () => ({}) });
  bad(await run({}, absentHandler)); assert.deepEqual(leased(), []);
  const cli = mod.createManagedCliDispatcher({ fallbackRoot: shell });
  assert.deepEqual(await cli('ruvnet_cli_help', { executable: 'ruflo', argv: [] }, env), {
    isError: false, name: 'ruvnet_cli_help', args: { executable: 'ruflo', argv: [] }, nativeCli: true,
  }, 'existing CLI path and literal args retain their native owner');
  assert.deepEqual(leased(), []);

  // Exercise copied persistent server protocol directly; no installed MCP/native client starts.
  const stubs = {
    'scripts/lf-lines.mjs': "import readline from 'node:readline';export const lfLineReader=input=>readline.createInterface({input});",
    'scripts/mcp-readiness.mjs': 'export const writeOwn=()=>{};',
    'scripts/brain-location.mjs': 'export const unmountedNotice=()=>null;',
    'scripts/node-runtime.mjs': 'const deny=()=>{throw Error("unexpected worker startup")};export const firstLine=deny,nodeCandidates=deny,resolveNodeChain=deny,selfTest=deny;',
    'mcp/managed-cli-interface.mjs': 'export const MANAGED_CLI_TOOLS=[];',
    'mcp/managed-memory-diagnostic.mjs': 'export const MANAGED_MEMORY_DIAGNOSTIC_TOOL={name:"inert_diagnostic"};export const callManagedMemoryDiagnostic=()=>{throw Error("unexpected diagnostic")};',
  };
  for (const [relative, source] of Object.entries(stubs)) put(path.join(shell, relative), source);
  for (const profile of fixture.serverProfiles) {
    assert.equal(sha(profile.source), profile.sha256); assert.equal(sha(profile.pristine), profile.pristineSha256);
    const boundary = patchMcp(profile.pristine); assert.deepEqual(boundary.missing, []); assert.equal(boundary.next, profile.source);
    const next = patchSource(boundary.next); assert.deepEqual(next.missing, [], profile.name);
    assert.equal(reverseSource(next.next), boundary.next); assert.equal(patchSource(next.next).next, next.next);
    assert.equal(nativeManagedHealth(next.next), true, 'native managed-dispatch boundary remains unchanged');
    assert(patchSource(profile.source + '\n// foreign server').missing.length);
    assert.equal(spawnSync(process.execPath, ['--input-type=module', '--check'], { input: next.next }).status, 0);
    if (!profile.name.startsWith('retained-persistent')) continue;
    put(path.join(shell, 'mcp/server.mjs'), next.next);
    const child = spawn(process.execPath, [path.join(shell, 'mcp/server.mjs')], { cwd: project, env,
      stdio: ['pipe', 'pipe', 'pipe'] });
    const completion = new Promise(resolve => child.once('close', (code, signal) => resolve({ code, signal })));
    const waits = new Map(); let seq = 0, stderr = '';
    child.stderr.on('data', chunk => { stderr += chunk; });
    const lines = readline.createInterface({ input: child.stdout });
    lines.on('line', line => { const r = JSON.parse(line), pending = waits.get(r.id);
      if (pending) { clearTimeout(pending.timer); waits.delete(r.id); pending.resolve(r); } });
    const rpc = (method, params) => new Promise((resolve, reject) => {
      const id = ++seq, timer = setTimeout(() => reject(Error('inert shell deadline: ' + stderr)), 2000);
      waits.set(id, { resolve, timer }); child.stdin.write(JSON.stringify({ id, method, params }) + '\n');
    });
    try {
      const listing = await rpc('tools/list', {}), tool = listing.result.tools.find(row => row.name === 'decision_record_plan');
      assert(tool); assert.equal(tool.annotations.readOnlyHint, true);
      const result = await rpc('tools/call', { name: tool.name, arguments: { what: 'Native planner' } });
      const value = good(result.result); assert.equal(value.cwd, project); assert.equal(value.version, '0.0.101');
      assert.equal(value.leaseCount, 1); assert.equal(value.authority, false); assert.deepEqual(leased(), []);
      assert.equal(fs.existsSync(path.join(shell, 'scripts/decision-record.mjs')), false, 'no copied decision owner');
    } finally {
      for (const pending of waits.values()) clearTimeout(pending.timer);
      child.stdin.end(); assert.deepEqual(await completion, { code: 0, signal: null }); lines.close();
    }
    assert.equal(stderr, ''); assert.deepEqual(leased(), []);
  }
  console.log('PASS: native selector, immutable module identity, request leases, CLI preservation and persistent MCP plan dispatch (inert)');
} finally { fs.rmSync(root, { recursive: true, force: true }); }
