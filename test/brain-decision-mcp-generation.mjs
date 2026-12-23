// Native persistent-shell and generation-owner sources, isolated from every live client/store.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import readline from 'node:readline';
import { spawn, spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { patchSource, reverseSource, exactDecisionPredecessor, recover, SPECS, PATCH_MARKER } from '../lib/brain-decision-mcp/patcher.mjs';
import { patchMcp } from '../lib/brain-managed-memory-boundary/transforms.mjs';
import { nativeSatisfied as nativeManagedHealth } from '../lib/brain-managed-cli-generation/patcher.mjs';

const fixture = JSON.parse(fs.readFileSync(new URL('./fixtures/brain-decision-mcp/native-5.5.2.json', import.meta.url)));
const recallFixture = JSON.parse(fs.readFileSync(new URL('./fixtures/brain-native-5.4.1.json', import.meta.url))).sources;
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
    'mcp/structured-response.mjs': 'export const enrichSearchResult=()=>{throw Error("unexpected search")};',
    'mcp/hosted-proxy.mjs': 'const deny=()=>{throw Error("unexpected hosted transport")};export const brainOffResult=deny,brainOffState=deny,callHostedSearch=deny,resolveCallSource=deny,resolveRoutingDecision=deny;',
  };
  for (const [relative, source] of Object.entries(stubs)) put(path.join(shell, relative), source);
  for (const profile of fixture.serverProfiles) {
    assert.equal(sha(profile.source), profile.sha256); assert.equal(sha(profile.pristine), profile.pristineSha256);
    const boundary = patchMcp(profile.pristine); assert.deepEqual(boundary.missing, []); assert.equal(boundary.next, profile.source);
    const next = patchSource(boundary.next); assert.deepEqual(next.missing, [], profile.name);
    const dispatchEdit = SPECS[0].edits.find(row => row[0] === 'read-only-plan-dispatch');
    const released = next.next
      .replace("import * as decisionGeneration from './managed-cli-generation.mjs';", "import { dispatchDecisionPlan } from './managed-cli-generation.mjs';")
      .replace("const decisionPlanningAvailable = typeof decisionGeneration.dispatchDecisionPlan === 'function';\n", '')
      .replace('...(decisionPlanningAvailable ? [DECISION_RECORD_PLAN_TOOL] : [])', 'DECISION_RECORD_PLAN_TOOL')
      .replace(dispatchEdit[2], `      if (params?.name === DECISION_RECORD_PLAN_TOOL.name)
        return clientOk(id, await dispatchDecisionPlan(params.name, params.arguments || {}));\n${dispatchEdit[1]}`);
    if (profile.pristineSha256 === '75a0b926d71065f65ff59f809911f8491812119c78f58785680468387866f1ec')
      assert.equal(sha(released), 'a340ac17b2b334c64ede0b9f45409b4ffe37ed30ebd3a35a181e4cdc2da64b98', 'exact installed228 incident server');
    assert.equal(patchSource(released).next, next.next, 'known released contribution upgrades exactly');
    assert.equal(reverseSource(released), boundary.next);
    assert.equal(exactDecisionPredecessor(released), boundary.next);
    assert.equal(recover(released).verify(recover(released).candidate), released);
    assert(patchSource(released.replace('await dispatchDecisionPlan(', 'await foreignPlan(')).missing.length);
    assert(patchSource(released.replace("import { dispatchDecisionPlan }", 'import * as decisionGeneration')).missing.length);
    assert.equal(reverseSource(next.next), boundary.next); assert.equal(patchSource(next.next).next, next.next);
    assert.equal(nativeManagedHealth(next.next), true, 'native managed-dispatch boundary remains unchanged');
    assert(patchSource(profile.source + '\n// foreign server').missing.length);
    assert.equal(spawnSync(process.execPath, ['--input-type=module', '--check'], { input: next.next }).status, 0);
    for (const phase of ['complete', 'native-companion', 'wrong-type', 'native-server']) {
    put(file, phase === 'native-companion' ? native : phase === 'wrong-type'
      ? native + '\nexport const dispatchDecisionPlan = null;\n' : generation.next);
    put(path.join(shell, 'mcp/server.mjs'), phase === 'native-server' ? profile.pristine : next.next);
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
      if (phase !== 'complete') {
        assert.equal(tool, undefined, phase + ': never advertise an unavailable planner');
        if (phase !== 'native-server') {
          const unavailable = await rpc('tools/call', { name: 'decision_record_plan', arguments: {} });
          assert.equal(unavailable.error?.code, -32601, JSON.stringify(unavailable));
          assert.equal(unavailable.result, undefined);
        }
      } else {
      assert(tool); assert.equal(tool.annotations.readOnlyHint, true);
      const result = await rpc('tools/call', { name: tool.name, arguments: { what: 'Native planner' } });
      const value = good(result.result); assert.equal(value.cwd, project); assert.equal(value.version, '0.0.101');
      assert.equal(value.leaseCount, 1); assert.equal(value.authority, false); assert.deepEqual(leased(), []);
      assert.equal(fs.existsSync(path.join(shell, 'scripts/decision-record.mjs')), false, 'no copied decision owner');
      }
    } finally {
      for (const pending of waits.values()) clearTimeout(pending.timer);
      child.stdin.end(); assert.deepEqual(await completion, { code: 0, signal: null }); lines.close();
    }
    assert.equal(stderr, ''); assert.deepEqual(leased(), []);
    }
  }
  // Actual incident shape: Claude registers a 5.5.3 shell, active.json still
  // selects 5.5.2. Source-only discovery/apply fixtures never launch that client.
  const registered = spawnSync(process.execPath, ['--input-type=module', '-'], { encoding: 'utf8', input: `
import assert from 'node:assert/strict'; import fs from 'node:fs'; import path from 'node:path'; import crypto from 'node:crypto';
const home = ${JSON.stringify(path.join(root, 'registered-home'))};
process.env.RUFLO_SOURCE_PATCH_HOME = home;
process.env.RUFLO_NPX_ROOT = path.join(home, 'npx'); process.env.RUFLO_GLOBAL_ROOT = path.join(home, 'global');
process.env.RSP_RUVNET_BRAIN_HOME = path.join(home, '.cache/ruvnet-brain');
process.env.RSP_RUVNET_BRAIN_RUNTIME = path.join(home, '.claude/ruvnet-brain');
process.env.RSP_RUVNET_BRAIN_MARKETPLACE = path.join(home, '.claude/plugins/marketplaces/ruvnet-brain');
process.env.RSP_CODEX_HOME = path.join(home, '.codex');
const use = relative => import(new URL(relative, ${JSON.stringify(import.meta.url)}));
const decision = await use('../lib/brain-decision-mcp/patcher.mjs');
const discovery = await use('../lib/brain-managed-memory-boundary/discovery.mjs');
const boundary = await use('../lib/brain-managed-memory-boundary/patcher.mjs');
const transforms = await use('../lib/brain-managed-memory-boundary/transforms.mjs');
const composition = await use('../lib/plugin-compose.mjs');
const registryOwner = await use('../lib/plugin-registry.mjs');
const state = await use('../lib/cwd/state.mjs');
const recallOwner = await use('../lib/brain-recall-owner-reuse/patcher.mjs');
const fixture = ${JSON.stringify(fixture)};
const nativeServer = fixture.serverProfiles.find(p => p.pristineSha256 === '92a7141031334ae7b430b6c3c6a4ff506527369ed515c98bb4eee5b65356a7be').pristine;
const brain = process.env.RSP_RUVNET_BRAIN_HOME, active = path.join(brain, 'versions/5.5.2');
const cache = path.join(home, '.claude/plugins/cache/ruvnet-brain/ruvnet-brain');
const shell = path.join(cache, '5.5.3'), stale = path.join(cache, '5.5.4');
const registry = path.join(home, '.claude/plugins/installed_plugins.json');
const put = (file, body) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, body); };
const route = { mcpServers: { 'ruvnet-brain': { command: 'node', args: ['\${CLAUDE_PLUGIN_ROOT}/mcp/server.mjs'] } } };
for (const [dir, version] of [[active, '5.5.2'], [shell, '5.5.3'], [stale, '5.5.4']]) {
 put(path.join(dir, '.claude-plugin/plugin.json'), JSON.stringify({ name: 'ruvnet-brain', version }));
 put(path.join(dir, '.mcp.json'), JSON.stringify(route));
 put(path.join(dir, 'mcp/server.mjs'), nativeServer);
 put(path.join(dir, 'mcp/managed-cli-interface.mjs'), 'export const MANAGED_CLI_TOOLS=[];');
 put(path.join(dir, 'mcp/managed-cli-generation.mjs'), fixture.files['managed-cli-generation.mjs']);
}
put(path.join(brain, 'active.json'), JSON.stringify({ version: '5.5.2', generation: 64, codeRoot: 'versions/5.5.2' }));
for (const spec of decision.SPECS.filter(spec => spec.relative.startsWith('scripts/')))
 put(path.join(active, spec.relative), fixture.files[path.basename(spec.relative)]);
const peripheral = transforms.fixtureSources();
put(path.join(active, 'scripts/hook-shim.mjs'), peripheral.nativeShim);
put(path.join(active, 'scripts/hijack-ruvnet.sh'), peripheral.nativeHijack);
put(path.join(active, 'scripts/hook-input.mjs'), '// inert; never imported');
const row = { scope: 'user', version: '5.5.3', installPath: shell };
const register = rows => put(registry, JSON.stringify({ plugins: { 'ruvnet-brain@ruvnet-brain': rows } }));
register([row]);
assert.equal(discovery.discover().some(s => s.root === shell), false, 'shared default discovery remains unchanged');
assert.equal(boundary.discover().find(s => s.root === shell).kind, 'mcp');
const owned = decision.discover().filter(file => file.startsWith(shell + path.sep));
assert.deepEqual(owned.sort(), ['mcp/managed-cli-generation.mjs', 'mcp/server.mjs'].map(r => path.join(shell, r)).sort());
assert.equal(decision.discover().some(file => file.startsWith(stale + path.sep)), false, 'unselected cache is not new authority');
const names = ['brain-managed-memory-boundary', 'brain-recall-owner-reuse', decision.NAME];
state.writeState({ patchTargets: [], pluginTargets: names });
assert.equal(decision.preflight(undefined, { selected: names }).ok, true);
assert.equal(boundary.composerPreflight().ok, false, 'required native helper install is still a real prerequisite');
const filesBelow = dir => fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
 const file = path.join(dir, entry.name);
 return entry.isDirectory() ? filesBelow(file) : [[file, fs.readFileSync(file).toString('base64')]];
}).sort((a, b) => a[0].localeCompare(b[0]));
// A projected sibling is not authority to install only its shared caller.
for (const spec of decision.SPECS.filter(spec => spec.relative.startsWith('scripts/'))) {
 const file = path.join(active, spec.relative), current = fs.readFileSync(file, 'utf8');
 const pristine = decision.projectPreflight(current, { selected: names, includePristine: true }).pristine;
 assert(pristine); put(file, pristine);
 if (spec.relative === 'scripts/agentdb-recall.mjs') {
  put(file + '.rsp-backup', pristine); put(file, recallOwner.patchSource(pristine).next);
 }
}
const missingSibling = filesBelow(home), missingRefusal = boundary.apply();
assert.equal(missingRefusal.incomplete, 1, JSON.stringify(missingRefusal));
assert.deepEqual(filesBelow(home), missingSibling, 'missing recall bundle cannot publish any decision/boundary member');
const recallInputs = ${JSON.stringify(Object.fromEntries(['scripts/agentdb-recall-reader.mjs', 'scripts/agentdb-recall-process.mjs', 'scripts/learning-store.mjs'].map(name => [name, recallFixture[name]])))};
for (const [relative, entry] of Object.entries(recallInputs)) {
 assert.equal(crypto.createHash('sha256').update(entry.source).digest('hex'), entry.sha256);
 put(path.join(active, relative), entry.source);
}
const nativeSibling = filesBelow(home), uninstalledRefusal = boundary.apply();
assert.equal(uninstalledRefusal.incomplete, 1, JSON.stringify(uninstalledRefusal));
assert.deepEqual(filesBelow(home), nativeSibling, 'known native sibling must be installed through its complete owner');
const firstPass = registryOwner.applyPlugins(names);
assert.equal(firstPass.errors, 0, JSON.stringify(firstPass)); assert(firstPass.incomplete > 0);
assert.equal(fs.readFileSync(path.join(shell, 'mcp/server.mjs'), 'utf8'), nativeServer,
 'first normal reapply admits complete siblings but does not publish the unready server');
for (const file of recallOwner.discover()) assert(recallOwner.isPatched(decision.exactDecisionPredecessor(fs.readFileSync(file, 'utf8'))));
for (const file of decision.discover().filter(file => !file.endsWith('/mcp/server.mjs')))
 put(file, decision.exactDecisionPredecessor(fs.readFileSync(file, 'utf8')));
for (const member of [path.join(shell, 'mcp/managed-cli-generation.mjs'), path.join(active, 'scripts/decision-record.mjs')]) {
 const original = fs.readFileSync(member);
 put(member, original + '\\n// foreign selected companion');
 const beforeRefusal = filesBelow(home), refused = boundary.apply();
 assert.equal(refused.incomplete, 1, JSON.stringify(refused));
 assert.deepEqual(filesBelow(home), beforeRefusal, 'unknown shell or selected-generation companion refuses before any helper, server or backup write');
 put(member, original);
}
const rename = fs.renameSync, publications = [];
const beforeCommit = filesBelow(home); let injected = false;
fs.renameSync = (from, to) => {
 if (!injected && to === path.join(shell, 'mcp/server.mjs') && decision.hasPatch(fs.readFileSync(from, 'utf8'))) {
  injected = true; throw new Error('inert server publication failure');
 }
 return rename(from, to);
};
let rollback; try { rollback = boundary.apply(); } finally { fs.renameSync = rename; }
assert.equal(rollback.errors, 1); assert.equal(injected, true);
assert.deepEqual(filesBelow(home), beforeCommit, 'failed publication restores all companion/server/backup bytes');
fs.renameSync = (from, to) => {
 const result = rename(from, to);
 if (to.endsWith('/mcp/server.mjs') && decision.hasPatch(fs.readFileSync(to, 'utf8'))) {
  for (const member of [path.join(path.dirname(to), 'managed-cli-generation.mjs'),
    ...decision.SPECS.filter(s => s.relative.startsWith('scripts/')).map(s => path.join(active, s.relative))])
   assert(decision.isPatched(fs.readFileSync(member, 'utf8')), 'companion must be committed before server: ' + member);
  publications.push(to);
 }
 return result;
};
let applied; try { applied = boundary.apply(); } finally { fs.renameSync = rename; }
assert.equal(applied.errors, 0, JSON.stringify(applied)); assert.equal(applied.incomplete, 0, JSON.stringify(applied));
assert.equal(publications.length, 2);
const combined = composition.applyComposed(names, { files: owned });
assert.equal(combined.errors, 0, JSON.stringify(combined)); assert.equal(combined.incomplete, 0, JSON.stringify(combined));
assert.equal(boundary.composerPreflight().ok, true);
for (const file of owned) assert.equal(decision.isPatched(fs.readFileSync(file, 'utf8')), true);
assert.equal(fs.readFileSync(path.join(shell, 'mcp/server.mjs.rsp-backup'), 'utf8'), nativeServer);
assert.deepEqual(fs.readdirSync(path.join(shell, 'scripts')), ['managed-memory-policy.mjs'], 'no copied planner or lifecycle body');
assert.ok(fs.existsSync(path.join(shell, 'mcp/managed-memory-diagnostic.mjs')));
assert.equal(boundary.discover().find(s => s.root === shell).kind, 'mcp', 'installed ownership must not broaden the registered shell into a full generation');
assert.deepEqual(decision.discover().filter(file => file.startsWith(shell + path.sep)).sort(), owned);
assert.equal(boundary.apply().patched, 0); assert.equal(composition.applyComposed(names, { files: owned }).patched, 0);
const settledPass = registryOwner.applyPlugins(names);
assert.equal(settledPass.errors, 0, JSON.stringify(settledPass)); assert.equal(settledPass.incomplete, 0, JSON.stringify(settledPass));
const companion = path.join(shell, 'mcp/managed-cli-generation.mjs'), completeCompanion = fs.readFileSync(companion);
put(companion, fixture.files['managed-cli-generation.mjs']);
const beforeComposer = filesBelow(home), refusedComposition = composition.applyComposed(names, { files: owned });
assert(refusedComposition.incomplete > 0, 'direct composer cannot publish ahead of the required custom transaction');
assert.deepEqual(filesBelow(home).filter(([file]) => file !== companion), beforeComposer.filter(([file]) => file !== companion),
 'missing companion keeps server publication and all other files unchanged');
assert.deepEqual(fs.readFileSync(companion), completeCompanion, 'independent exact companion repair remains supported');
assert.equal(boundary.apply().errors, 0); assert.deepEqual(fs.readFileSync(companion), completeCompanion);
// If this was previously a full patched generation, its already-owned bodies
// remain monitored even when the native registry now describes its MCP shell.
put(path.join(shell, 'scripts/decision-record.mjs'), decision.patchSource(fixture.files['decision-record.mjs']).next);
assert.equal(decision.discover().filter(file => file.startsWith(shell + path.sep)).length, decision.SPECS.length);
fs.unlinkSync(path.join(shell, 'scripts/decision-record.mjs'));
put(path.join(shell, 'scripts/hook-shim.mjs'), transforms.patchShim(peripheral.nativeShim).next);
put(path.join(shell, 'scripts/hijack-ruvnet.sh'), peripheral.nativeHijack);
put(path.join(shell, 'scripts/hook-input.mjs'), '// inert; never imported');
assert.equal(boundary.discover().find(s => s.root === shell).kind, 'full');
// A retained policy helper is not prior ownership of these native lifecycle bodies.
const savedServer = fs.readFileSync(path.join(shell, 'mcp/server.mjs'));
const diagnosticFile = path.join(shell, 'mcp/managed-memory-diagnostic.mjs'), savedDiagnostic = fs.readFileSync(diagnosticFile);
const diagnosticMode = fs.statSync(diagnosticFile).mode & 0o777;
put(path.join(shell, 'scripts/hook-shim.mjs'), peripheral.nativeShim);
put(path.join(shell, 'mcp/server.mjs'), nativeServer); fs.unlinkSync(diagnosticFile);
assert.equal(boundary.discover().find(s => s.root === shell).kind, 'mcp', 'helper-only ownership cannot broaden the registered shell');
put(path.join(shell, 'mcp/server.mjs'), savedServer); put(diagnosticFile, savedDiagnostic);
fs.chmodSync(diagnosticFile, diagnosticMode);
assert.equal(fs.statSync(diagnosticFile).mode & 0o777, diagnosticMode, 'restore diagnostic ownership mode after the missing-file case');
for (const name of ['hook-shim.mjs', 'hijack-ruvnet.sh', 'hook-input.mjs']) fs.unlinkSync(path.join(shell, 'scripts', name));
assert.equal(boundary.discover().find(s => s.root === shell).kind, 'mcp');
const serverPath = path.join(shell, 'mcp/server.mjs'), exact = fs.readFileSync(serverPath, 'utf8');
put(serverPath, exact + '\\n// foreign'); assert.equal(decision.preflight(undefined, { selected: names }).ok, false); put(serverPath, exact);
// Registration, package identity and native command/args all participate in selection.
for (const bad of [{ ...row, version: '5.5.2' }, { ...row, installPath: active }, { ...row, scope: 'foreign' },
 { ...row, scope: 'project' }, { ...row, installPath: 'relative' }, null]) {
 register([bad]); assert.throws(() => decision.discover());
}
register({ wrong: row }); assert.throws(() => decision.discover());
register([{ ...row, enabled: false }]); assert.equal(boundary.discover({ includeOwned: false }).some(s => s.root === shell), false);
assert.equal(boundary.discover().find(s => s.root === shell).kind, 'mcp');
register([]); assert.deepEqual(decision.discover().filter(file => file.startsWith(shell + path.sep)).sort(), owned,
 'retained protocol ownership stays narrow after native registration moves');
register([row, { ...row, scope: 'project', projectPath: '/inert/project' }]);
assert.equal(boundary.discover().filter(s => s.root === shell).length, 1);
register([row]);
const configFile = path.join(shell, '.mcp.json');
for (const bad of [{ mcpServers: { 'ruvnet-brain': { command: 'node', args: ['../foreign.mjs'] } } },
 { mcpServers: { 'ruvnet-brain': { command: 'foreign', args: route.mcpServers['ruvnet-brain'].args } } },
 { mcpServers: { 'ruvnet-brain': { ...route.mcpServers['ruvnet-brain'], env: { RUVNET_BRAIN_HOME: '/foreign' } } } }]) {
 put(configFile, JSON.stringify(bad)); assert.throws(() => boundary.discover());
}
put(configFile, JSON.stringify(route));
const manifest = path.join(shell, '.claude-plugin/plugin.json'), manifestBytes = fs.readFileSync(manifest);
put(manifest, JSON.stringify({ name: 'ruvnet-brain', version: '5.5.3', mcpServers: './foreign.json' }));
assert.throws(() => boundary.discover()); put(manifest, manifestBytes);
fs.renameSync(serverPath, serverPath + '.kept'); fs.symlinkSync(serverPath + '.kept', serverPath);
assert.throws(() => decision.discover()); fs.unlinkSync(serverPath); fs.renameSync(serverPath + '.kept', serverPath);
fs.renameSync(configFile, configFile + '.kept'); assert.throws(() => boundary.discover()); fs.renameSync(configFile + '.kept', configFile);
const remaining = ['brain-managed-memory-boundary'];
state.writeState({ patchTargets: [], pluginTargets: remaining });
const withdrawn = composition.reconcile(remaining, [decision.NAME, 'brain-recall-owner-reuse']);
assert.equal(withdrawn.errors, 0, JSON.stringify(withdrawn)); assert.equal(withdrawn.incomplete, 0, JSON.stringify(withdrawn));
const remove = fs.rmSync; let removedHelpers = 0;
fs.rmSync = (file, options) => {
 if (file.endsWith('/mcp/managed-memory-diagnostic.mjs')) {
  const server = fs.readFileSync(path.join(path.dirname(file), 'server.mjs'), 'utf8');
  assert(!server.includes("from './managed-memory-diagnostic.mjs'"), 'withdraw server import before deleting its helper');
  removedHelpers++;
 }
 return remove(file, options);
};
let restored; try { restored = boundary.restore(); } finally { fs.rmSync = remove; }
assert.equal(restored.errors, 0, JSON.stringify(restored)); assert.equal(restored.incomplete, 0, JSON.stringify(restored));
assert.equal(removedHelpers, 2); assert.equal(fs.readFileSync(serverPath, 'utf8'), nativeServer);
console.log('PASS: registered newer shell, native MCP referral, exact prerequisite composition and narrow repeat discovery');
` });
  assert.equal(registered.status, 0, registered.stderr || registered.stdout);
  console.log(registered.stdout.trim());
  console.log('PASS: native selector, immutable module identity, request leases, CLI preservation and persistent MCP plan dispatch (inert)');
} finally { fs.rmSync(root, { recursive: true, force: true }); }
