#!/usr/bin/env node
// Captured installed Brain composition in an isolated fixture; siblings are retained.
// No installed hook, MCP or database runs.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { patchSource, reverseSource, recover, preflight, projectPreflight, SPECS, descriptor, PATCH_MARKER } from '../lib/brain-decision-mcp/patcher.mjs';
import { isKnownComposition } from '../lib/composition-proof.mjs';
import { composeSource } from '../lib/plugin-compose.mjs';
import { descriptor as scratch } from '../lib/brain-scratch-preservation/patcher.mjs';
import { descriptor as recallOwner } from '../lib/brain-recall-owner-reuse/patcher.mjs';
import { descriptor as recallWithdrawal } from '../lib/brain-recall-runtime/patcher.mjs';
import { descriptor as timeouts } from '../lib/brain-hook-timeouts/patcher.mjs';
import { descriptor as completion } from '../lib/brain-codex-completion/patcher.mjs';
import { descriptor as gemini } from '../lib/brain-gemini-transcript/patcher.mjs';
import { descriptor as memoryBoundary } from '../lib/brain-managed-memory-boundary/composition.mjs';
import { PLAN_TOOL } from '../lib/brain-decision-mcp/plan.mjs';

const fixture = JSON.parse(fs.readFileSync(new URL('./fixtures/brain-decision-mcp/native-5.5.2.json', import.meta.url)));
const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'rsp-decision-mcp-')));
const scripts = path.join(base, 'scripts'), root = path.join(base, 'project');
const store = path.join(root, '.swarm/memory.db'), transcript = path.join(base, 'native.jsonl');
const brainHome = path.join(base, 'brain');
fs.mkdirSync(scripts); fs.mkdirSync(path.dirname(store), { recursive: true });
fs.writeFileSync(store, 'inert existence marker: never opened as a database');
const write = (name, text) => fs.writeFileSync(path.join(scripts, name), text);
const hash = text => crypto.createHash('sha256').update(text).digest('hex');
const owners = {
  'mcp/server.mjs': [memoryBoundary], 'mcp/managed-cli-generation.mjs': [],
  'scripts/decision-record.mjs': [scratch], 'scripts/decision-recall-gate.mjs': [],
  'scripts/agentdb-recall.mjs': [recallWithdrawal, scratch, recallOwner, timeouts],
  'scripts/continuation-gate.mjs': [completion, gemini],
};
const selected = [...new Set(Object.values(owners).flat().map(owner => owner.name))];
try {
  for (const spec of SPECS) {
    const source = fixture.files[path.basename(spec.relative)], next = patchSource(source);
    assert.deepEqual(next.missing, [], spec.relative);
    assert.equal(reverseSource(next.next), source, 'exact inverse retains existing named siblings');
    assert.equal(patchSource(next.next).next, next.next, 'idempotent');
    assert(isKnownComposition(source, next.next, [descriptor], spec.relative));
    assert(!isKnownComposition(source, next.next + '\n// foreign change', [descriptor], spec.relative));
    assert(patchSource(next.next.replace(PATCH_MARKER, PATCH_MARKER + ' changed')).missing.length);
    assert(patchSource(source.replace(spec.edits[0][1], 'changed native boundary')).missing.length);
    const syntax = spawnSync(process.execPath, ['--input-type=module', '--check'], { input: next.next, encoding: 'utf8' });
    assert.equal(syntax.status, 0, syntax.stderr);
    const target = path.join(base, spec.relative);
    fs.mkdirSync(path.dirname(target), { recursive: true }); fs.writeFileSync(target, next.next);
    assert.equal(hash(fs.readFileSync(target, 'utf8')), hash(next.next));
    let pristine = source;
    for (const owner of [...owners[spec.relative]].reverse())
      if (owner.hasPatch(pristine)) pristine = owner.reverse(pristine);
    const names = owners[spec.relative].map(owner => owner.name);
    assert.equal(composeSource(pristine, names), source, 'native -> exact existing named composition');
    assert.equal(descriptor.isPatched(pristine), false, 'pristine is never installed success');
    const fresh = projectPreflight(pristine, { relative: spec.relative, selected });
    assert.deepEqual(fresh.missing, [], spec.relative + ' fresh native preflight');
    assert.equal(fresh.currentIsPristine, true);
    assert.equal(fresh.next, composeSource(pristine, [...names, descriptor.name]), 'same actual composer output');
    for (const current of [source, next.next]) {
      const projected = projectPreflight(current, { relative: spec.relative, selected });
      assert.deepEqual(projected.missing, []); assert.equal(projected.next, fresh.next);
    }
    for (const unknown of [pristine + '\n// foreign', source + '\n// foreign', next.next + '\n// foreign',
      next.next.replace(PATCH_MARKER, PATCH_MARKER + ' changed')])
      assert(projectPreflight(unknown, { relative: spec.relative, selected }).missing.length);
    fs.writeFileSync(target, pristine);
    assert.equal(preflight([target], { selected }).ok, true, 'fresh preflight projects; it does not apply');
    assert.equal(fs.readFileSync(target, 'utf8'), pristine);
    fs.writeFileSync(target, next.next);
  }
  const released = fixture.released227DecisionRecord;
  assert.equal(hash(released.source), released.sha256, 'exact retained released member, not a synthetic old profile');
  const decisionBefore = fixture.files['decision-record.mjs'];
  const decisionNext = patchSource(decisionBefore).next;
  assert.equal(reverseSource(released.source), decisionBefore, 'released string-only evidence restores its exact predecessor');
  assert.equal(descriptor.isPatched(released.source), false, 'released evidence needs the object-value correction');
  assert.equal(patchSource(released.source).next, decisionNext, 'released contribution upgrades exactly');
  assert.deepEqual(patchSource(released.source).missing, []);
  assert.equal(projectPreflight(released.source, { selected }).next, decisionNext);
  const decisionPristine = scratch.reverse(decisionBefore);
  assert(isKnownComposition(decisionPristine, released.source, [scratch, descriptor]));
  assert.equal(composeSource(decisionPristine, [scratch.name, descriptor.name]), decisionNext);
  assert.equal(reverseSource(decisionNext), decisionBefore);
  assert.equal(patchSource(decisionNext).next, decisionNext);
  const released242 = JSON.parse(fs.readFileSync(new URL('./fixtures/brain-decision-mcp/released-242-contribution.json', import.meta.url)));
  assert.equal(hash(released242.contribution), released242.sha256);
  const evidence = SPECS.find(spec => spec.relative === 'scripts/decision-record.mjs').edits[0];
  const oldTailMember = decisionNext.replace(evidence[2], () => released242.contribution);
  assert.equal(hash(oldTailMember), released242.installedDecisionRecordSha256, 'exact installed .228–.242 member');
  assert.equal(reverseSource(oldTailMember), decisionBefore);
  assert.equal(patchSource(oldTailMember).next, decisionNext);
  assert.deepEqual(patchSource(oldTailMember).missing, []);
  assert.equal(projectPreflight(oldTailMember, { selected }).next, decisionNext);
  assert(isKnownComposition(decisionPristine, oldTailMember, [scratch, descriptor]));
  const oldRecovered = recover(oldTailMember);
  assert.equal(oldRecovered.candidate, decisionBefore);
  assert.equal(oldRecovered.verify(decisionBefore), oldTailMember);
  const recording = source => source.slice(source.indexOf('function decisionMcpTranscript('), source.indexOf('export async function decisionMcpConsult('));
  const recorded = source => source.slice(source.indexOf('function decisionMcpRecorded('), source.indexOf('export const consultFile'));
  assert.equal(recording(oldTailMember), recording(decisionNext), 'native tail wrapper retained only for unchanged Stop recording');
  assert.equal(recorded(oldTailMember), recorded(decisionNext), 'Stop recording path byte-identical');
  assert(patchSource(oldTailMember.replace('maxMs: 0', 'maxMs: 1')).missing.length, 'altered released reader refuses');
  for (const foreign of [released.source.replace("typeof input.value === 'string'", "input.value != null"),
    released.source + '\n// foreign']) {
    assert(!isKnownComposition(decisionPristine, foreign, [scratch, descriptor]));
    assert(projectPreflight(foreign, { selected }).missing.length);
  }
  const files = SPECS.map(spec => path.join(base, spec.relative));
  assert.equal(preflight(files, { selected }).ok, true);
  for (const required of [memoryBoundary.name, recallOwner.name]) {
    const subset = selected.filter(name => name !== required);
    assert.equal(preflight(files, { selected: subset }).ok, false, 'an unselected prerequisite is not assumed');
  }
  for (const profile of Object.values(fixture.serverProfiles)) {
    const fresh = projectPreflight(profile.pristine, { relative: 'mcp/server.mjs', selected });
    assert.deepEqual(fresh.missing, []);
    assert.equal(fresh.next, composeSource(profile.pristine, [memoryBoundary.name, descriptor.name]));
    assert.equal(projectPreflight(profile.pristine, { selected: [] }).missing.length, 1);
  }
  const rawRecall = owners['scripts/agentdb-recall.mjs'].slice().reverse().reduce((source, owner) =>
    owner.hasPatch(source) ? owner.reverse(source) : source, fixture.files['agentdb-recall.mjs']);
  for (const optional of [[], [scratch.name], [timeouts.name], [scratch.name, timeouts.name]]) {
    const names = [recallOwner.name, ...optional];
    assert.equal(projectPreflight(rawRecall, { selected: names }).next,
      composeSource(rawRecall, [...names, descriptor.name]), 'only actual selected siblings are projected');
  }
  assert(projectPreflight(rawRecall.replace('1900', '1901'), { selected }).missing.length);
  assert(projectPreflight(fixture.files['agentdb-recall.mjs'].replace('diagnosticSessionId }', 'foreignSession }'), { selected }).missing.length);
  const missing = files[0] + '.missing'; assert.equal(preflight([missing]).ok, false);
  const symlink = path.join(scripts, 'unsafe.mjs'); fs.symlinkSync(files[0], symlink);
  assert.equal(preflight([symlink]).ok, false);

  // Exercise the actual reconciliation owner with state still recording both
  // targets, as uninstall intentionally does until reconciliation succeeds.
  const dependencyRun = spawnSync(process.execPath, ['--input-type=module', '-'], {
    encoding: 'utf8', input: `
import assert from 'node:assert/strict';
import fs from 'node:fs'; import path from 'node:path';
const home = ${JSON.stringify(path.join(base, 'dependency-home'))};
process.env.RUFLO_SOURCE_PATCH_HOME = home;
process.env.RUFLO_NPX_ROOT = path.join(home, 'npx');
process.env.RUFLO_GLOBAL_ROOT = path.join(home, 'global');
process.env.RSP_RUVNET_BRAIN_HOME = path.join(home, '.cache/ruvnet-brain');
process.env.RSP_RUVNET_BRAIN_RUNTIME = path.join(home, 'runtime');
process.env.RSP_RUVNET_BRAIN_MARKETPLACE = path.join(home, 'marketplace');
process.env.CLAUDE_PLUGIN_ROOT = path.join(home, 'plugin');
process.env.CODEX_HOME = path.join(home, '.codex');
const use = relative => import(new URL(relative, ${JSON.stringify(import.meta.url)}));
const decision = await use('../lib/brain-decision-mcp/patcher.mjs');
const recall = (await use('../lib/brain-recall-owner-reuse/patcher.mjs')).descriptor;
const compose = await use('../lib/plugin-compose.mjs');
const boundary = (await use('../lib/brain-managed-memory-boundary/composition.mjs')).descriptor;
const state = await use('../lib/cwd/state.mjs');
const brain = process.env.RSP_RUVNET_BRAIN_HOME, active = path.join(brain, 'versions/5.5.2');
const put = (file, body) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, body); };
put(path.join(active, '.claude-plugin/plugin.json'), JSON.stringify({ name: 'ruvnet-brain', version: '5.5.2' }));
put(path.join(brain, 'active.json'), JSON.stringify({ version: '5.5.2', codeRoot: 'versions/5.5.2' }));
for (const name of ['hook-shim.mjs', 'hook-input.mjs', 'hijack-ruvnet.sh'])
  put(path.join(active, 'scripts', name), '// inert peripheral: never executed');
const names = [boundary.name, recall.name, decision.NAME];
const members = ${JSON.stringify(SPECS.map(spec => ({ relative: spec.relative, source: fs.readFileSync(path.join(base, spec.relative), 'utf8') })))};
for (const member of members) {
  const projected = decision.projectPreflight(member.source, { relative: member.relative, selected: names });
  assert.deepEqual(projected.missing, []);
  put(path.join(active, member.relative), projected.next);
}
const member = path.join(active, 'scripts/agentdb-recall.mjs');
const original = fs.readFileSync(member, 'utf8');
const pristine = ${JSON.stringify(rawRecall)};
put(member + '.rsp-backup', pristine);
state.writeState({ patchTargets: [], pluginTargets: names });
const beforeState = JSON.stringify(state.readState());
// Isolate this dependency: the complete native reader bundle is covered by its
// own suite; this fixture keeps the real decision preflight and composer.
recall.discover = () => [member]; recall.preflight = () => ({ ok: true });
boundary.discover = () => [];
const remaining = names.filter(name => name !== recall.name);
for (const attempt of [() => compose.reconcile(remaining, [recall.name]),
  () => compose.applyComposed(remaining, { files: [member] })]) {
  const result = attempt();
  assert(result.incomplete > 0 && result.patched === 0, JSON.stringify(result));
  assert(result.log.some(line => line.includes('bundle preflight') && line.includes(recall.name)));
  assert.equal(fs.readFileSync(member, 'utf8'), original);
  assert.equal(fs.readFileSync(member + '.rsp-backup', 'utf8'), pristine);
  assert.equal(JSON.stringify(state.readState()), beforeState);
}
console.log('dependency removal and selective composition refuse without writes');
` });
  assert.equal(dependencyRun.status, 0, dependencyRun.stderr || dependencyRun.stdout);

  // Native peripheral interfaces are inert. Any memory driver/CLI invocation fails.
  write('ruflo-bin.mjs', `const deny=()=>{throw Error('TEST: forbidden memory driver')};
export const resolveRuflo=()=>process.env.TEST_NATIVE_LEGACY==='1'?null:deny();
export const rufloInvocation=deny,rufloRunDir=deny,rufloCwdFor=deny,rufloScratchRoot=deny,rufloScratchDisposition=deny;`);
  write('agentdb-recall-process.mjs', `const deny=()=>{throw Error('TEST: forbidden memory operation')};
export const searchOnce=deny,nativeRead=deny,exactReads=deny,searchJsonResult=deny,openBatchSession=deny;`);
  write('project-store-resolver.mjs', `import path from 'node:path';
export const resolveProjectStore=({projectDir})=>({projectRoot:projectDir,canonicalAgentDbPath:path.join(projectDir,'.swarm/memory.db'),projectIdentity:{id:'fixture-project'}});
export const storeEncryptedAtRest=()=>false,ENCRYPTED_STORE_REASON='fixture-encrypted';`);
  write('turn-outcome-capture.mjs', `import fs from 'node:fs';import path from 'node:path';
export const resolveTurnDb=({projectDir})=>process.env.TEST_PRIVACY_DENY==='1'?{skipped:'opt-out'}:
{projectRoot:projectDir,db:path.join(projectDir,'.swarm/memory.db'),contentPathExcludes:[]};
export const readSettledTranscript=file=>{const all=fs.readFileSync(file);const offset=Math.max(0,all.length-2*1024*1024);
const lines=all.subarray(offset).toString('utf8').split(/\\r?\\n/);if(offset>0)lines.shift();return lines};`);
  write('completion-claim-evidence.mjs', fixture.sections.textOf + fixture.sections.currentTurnRecords);
  write('continuity-events.mjs', "export const redactText=x=>String(x).replaceAll('SECRET','[REDACTED]');");
  write('turn-capture-privacy.mjs', 'export const maskExcludedPaths=x=>x;');
  write('hook-failures.mjs', "export const recordHookFailure=()=>{throw Error('TEST: unexpected CLI failure path')};");
  write('entrypoint.mjs', "import {fileURLToPath} from 'node:url';export const isDirectInvocation=url=>process.argv[1]===fileURLToPath(url);");
  write('hook-input.mjs', 'export const isHarnessGenerated=()=>false;export const readStdinBounded=()=>{throw Error("TEST: no hook stdin")};');
  write('runtime-preferences.mjs', 'export const learningContext=()=>({enabled:false});');
  write('learning-store.mjs', 'export const learningTarget=()=>{throw Error("TEST: no user store")};export const LEARNING_NAMESPACE="learning";');
  write('learn-capture.mjs', 'export const safeAction=x=>x;');
  write('lesson-store.mjs', 'export const makeLesson=x=>x;');
  write('checkpoint-keys.mjs', `import path from 'node:path';export const checkpointMs=()=>null;
export const checkpointNamespaces=root=>[path.basename(root),'default'];export const newestCheckpoint=()=>null;`);

  const decision = await import(pathToFileURL(path.join(scripts, 'decision-record.mjs')));
  const gate = await import(pathToFileURL(path.join(scripts, 'decision-recall-gate.mjs')));
  const { recall } = await import(pathToFileURL(path.join(scripts, 'agentdb-recall.mjs')));
  const env = { HOME: base, RUVNET_BRAIN_HOME: brainHome, RUVNET_DECISION_DEADLINE: String(Date.now() + 60000) };
  const session = 'fixture-session'; let seq = 0;
  const planInput = { sessionId: session, what: 'Architecture', why: 'Reason', shape: 'Shape',
    evidence: [{ kind: 'adr', ref: 'docs/adr/ADR-1.md' }] };
  const plan = decision.planDecisionRecord(planInput, { env, cwd: root });
  assert.equal(plan.ok, true, 'empty decision store needs no existing record to learn its native project identity');
  assert.equal(plan.projectIdentity, 'fixture-project');
  assert.equal(plan.executed, false); assert.equal(plan.receipt, false); assert.equal(plan.authority, false);
  assert.equal(plan.store.arguments.dbPath, store); assert.equal(plan.store.arguments.requireNative, true);
  assert.equal(plan.store.arguments.appendOnly, true); assert.equal(plan.store.arguments.upsert, false);
  const prepared = JSON.parse(plan.store.arguments.value);
  assert.equal(prepared.projectIdentity, 'fixture-project'); assert.equal(prepared.session, session);
  assert.equal(plan.verify.arguments.key, plan.store.arguments.key);
  for (const field of ['projectIdentity', 'projectRoot', 'dbPath', 'host', 'at', 'cwd'])
    assert.equal(decision.planDecisionRecord({ ...planInput, [field]: 'foreign' }, { env, cwd: root }).ok, false, field);
  assert.equal(decision.planDecisionRecord({ ...planInput, sessionId: '' }, { env, cwd: root }).ok, false);
  process.env.TEST_PRIVACY_DENY = '1';
  assert.equal(decision.planDecisionRecord(planInput, { env, cwd: root }).ok, false);
  delete process.env.TEST_PRIVACY_DENY;
  assert(!fs.existsSync(brainHome), 'planning creates no receipts or memory transport');
  // The shell delegates to its native generation owner; this branch never imports a local copy.
  const [, anchor, edited] = SPECS.find(row => row.relative === 'mcp/server.mjs').edits.find(row => row[0] === 'read-only-plan-dispatch');
  const dispatch = edited.slice(0, -anchor.length);
  const invokePlan = new Function('params', 'id', 'clientOk', 'DECISION_RECORD_PLAN_TOOL', 'decisionGeneration', 'decisionPlanningAvailable', 'clientErr',
    'return (async()=>{' + dispatch + '})()');
  let loads = 0;
  const dispatched = await invokePlan({ name: PLAN_TOOL.name, arguments: planInput }, 1, (_id, value) => value,
    PLAN_TOOL, { dispatchDecisionPlan: async (name, input) => { loads++; assert.equal(name, PLAN_TOOL.name);
      return { isError: false, content: [{ type: 'text', text: JSON.stringify(decision.planDecisionRecord(input, { env, cwd: root })) }] }; } }, true);
  assert.equal(loads, 1); assert.equal(dispatched.isError, false);
  assert.equal(JSON.parse(dispatched.content[0].text).executed, false);
  const rows = [];
  function pair(name, input, result, extra = {}) {
    const id = `tool-${++seq}`, timestamp = new Date().toISOString();
    rows.push({ type: 'assistant', sessionId: session, cwd: root, timestamp,
      message: { content: [{ type: 'tool_use', id, name: 'mcp__ruflo__' + name, input }] } });
    rows.push({ type: 'user', sessionId: session, cwd: root, timestamp,
      message: { content: [{ type: 'tool_result', tool_use_id: id, content: [{ type: 'text', text: JSON.stringify(result) }] }] }, ...extra });
  }
  const common = { dbPath: store, nativeResult: true }, namespace = path.basename(root);
  function save(values = rows) { fs.writeFileSync(transcript, values.map(row => typeof row === 'string' ? row : JSON.stringify(row)).join('\n') + '\n'); }
  function consult() {
    rows.length = 0;
    rows.push({ type: 'user', sessionId: session, cwd: root, timestamp: new Date().toISOString(), message: { content: 'Architecture decision' } });
    pair('memory_owner_identity', {}, { protocol: 1, cwd: root, pin: null });
    for (const ns of [namespace, 'default', 'lessons', 'continuity-events'])
      pair('memory_list', { ...common, namespace: ns, limit: 50, offset: 0 }, { success: true, entries: [], total: 0 });
    pair('memory_search', { ...common, namespace, query: 'architecture decision', limit: 12 }, { success: true, results: [] });
    save();
  }
  const payload = { cwd: root, transcript_path: transcript, session_id: session, tool_name: 'Write',
    tool_input: { file_path: 'docs/adr/ADR-1.md', content: '# Architecture' } };
  consult();
  const proof = await decision.decisionMcpConsult(payload, { resolution: { projectRoot: root, canonicalAgentDbPath: store }, env, now: Date.now() });
  assert.equal(proof?.outcome, 'ok-empty');
  assert.equal(proof.source, 'native-mcp-transcript');
  assert(!fs.existsSync(brainHome), 'no persisted consult/ack receipt or second driver');
  assert.equal((await gate.evaluate(payload, { env })).code, 0);
  assert(!fs.existsSync(brainHome), 'valid MCP evidence does not enter the native retry ledger');

  const padding = { type: 'assistant', sessionId: session, cwd: root, timestamp: new Date().toISOString(),
    message: { content: 'x'.repeat(3 * 1024 * 1024) } };
  const longRows = [...rows.slice(0, 3), padding, ...rows.slice(3)];
  save(longRows);
  assert(fs.statSync(transcript).size > 2 * 1024 * 1024);
  const largeEnv = { ...env, RUVNET_DECISION_DEADLINE: String(Date.now() + 2000) };
  assert.equal((await gate.evaluate(payload, { env: largeEnv })).code, 0, 'actual composed consultation accepts complete >2MiB chain within inherited budget');
  assert(!fs.existsSync(brainHome), 'large valid chain creates no private receipt/driver');
  write('decision-record.mjs', oldTailMember);
  const oldTail = await import(pathToFileURL(path.join(scripts, 'decision-record.mjs')).href + '?released-tail');
  assert.equal(await oldTail.decisionMcpConsult(payload, { resolution: { projectRoot: root, canonicalAgentDbPath: store }, env, now: Date.now() }),
    null, 'same valid large chain was unavailable with exact released tail reader');
  write('decision-record.mjs', decisionNext);
  consult();

  const cli = spawnSync(process.execPath, [path.join(scripts, 'decision-recall-gate.mjs')],
    { input: JSON.stringify(payload), encoding: 'utf8', env: { ...process.env, ...env } });
  assert.equal(cli.status, 0, cli.stderr);
  assert.equal(cli.stdout, ''); assert.equal(cli.stderr, '');
  assert(!fs.existsSync(brainHome), 'actual inert child awaits evidence before verdict');
  for (const candidate of [
    [rows[0], '{broken interior', ...rows.slice(1)],
    [...rows, '{partial final'],
    [{ type: 'user', message: { content: 'new turn' } }],
  ]) {
    save(candidate);
    assert.equal(await decision.decisionMcpConsult(payload, { resolution: { projectRoot: root, canonicalAgentDbPath: store }, env, now: Date.now() }), null);
  }
  consult();
  assert.equal(await decision.decisionMcpConsult({ ...payload, session_id: 'foreign' },
    { resolution: { projectRoot: root, canonicalAgentDbPath: store }, env, now: Date.now() }), null);
  assert.equal(await decision.decisionMcpConsult(payload, { resolution: { projectRoot: root, canonicalAgentDbPath: store },
    env: { ...env, RUVNET_DECISION_DEADLINE: '1' }, now: Date.now() }), null);
  process.env.TEST_PRIVACY_DENY = '1';
  assert.equal(await decision.decisionMcpConsult(payload, { resolution: { projectRoot: root, canonicalAgentDbPath: store }, env, now: Date.now() }), null);
  delete process.env.TEST_PRIVACY_DENY;
  process.env.TEST_NATIVE_LEGACY = '1';
  assert.equal((await recall({ prompt: 'architecture', projectDir: root, env })).reason, 'global Ruflo unavailable',
    'ordinary native path still resolves its existing driver');
  delete process.env.TEST_NATIVE_LEGACY;

  // A failed/missing proof follows native refusal; no bypass or receipt fabrication.
  save([rows[0]]);
  const refused = await gate.evaluate({ ...payload, session_id: 'fresh-refusal' }, { env });
  assert.equal(refused.code, 2);
  assert.match(refused.stderr, /Structured MCP path/);
  // Existing native CLI receipt behavior is preserved, including UNKNOWN wording.
  decision.writeConsultReceipt({ projectRoot: root, brainHome, outcome: 'unavailable', topic: 'fixture' });
  const legacy = await gate.evaluate(payload, { env });
  assert.equal(legacy.code, 0); assert.match(legacy.stdout, /UNKNOWN/);
  fs.rmSync(brainHome, { recursive: true });

  consult();
  const adr = payload.tool_input.file_path;
  rows.push({ type: 'assistant', sessionId: session, cwd: root, timestamp: new Date().toISOString(), message: { content:
    [{ type: 'tool_use', id: 'write-adr', name: 'Write', input: { file_path: adr } }] } });
  rows.push({ type: 'user', sessionId: session, cwd: root, timestamp: new Date().toISOString(), toolUseResult: { type: 'create' },
    message: { content: [{ type: 'tool_result', tool_use_id: 'write-adr', content: 'created' }] } });
  const recordingPlan = decision.planDecisionRecord(planInput, { env, cwd: root });
  pair('memory_store', recordingPlan.store.arguments, { success: true, id: 'native-test-row' });
  pair('memory_retrieve', recordingPlan.verify.arguments,
    { success: true, found: true, entry: { key: recordingPlan.store.arguments.key, namespace, content: recordingPlan.store.arguments.value } });
  save();
  assert.equal(decision.decisionRecordDebt({ transcriptPath: transcript, cwd: root, sessionId: session, env }), null);
  assert(!fs.existsSync(brainHome), 'Stop evidence creates no private receipt/driver');
  const secondAdr = 'docs/adr/ADR-2.md';
  rows.push({ type: 'assistant', sessionId: session, cwd: root, timestamp: new Date().toISOString(), message: { content:
    [{ type: 'tool_use', id: 'write-adr-2', name: 'Write', input: { file_path: secondAdr } }] } });
  rows.push({ type: 'user', sessionId: session, cwd: root, timestamp: new Date().toISOString(), toolUseResult: { type: 'create' },
    message: { content: [{ type: 'tool_result', tool_use_id: 'write-adr-2', content: 'created' }] } });
  pair('memory_owner_identity', {}, { protocol: 1, cwd: root, pin: null });
  const secondPlan = decision.planDecisionRecord({ ...planInput, what: 'Second architecture', evidence: [{ kind: 'adr', ref: secondAdr }] }, { env, cwd: root });
  pair('memory_store', secondPlan.store.arguments, { success: true, id: 'second-native-test-row' });
  pair('memory_retrieve', secondPlan.verify.arguments, { success: true, found: true,
    entry: { key: secondPlan.store.arguments.key, namespace, content: secondPlan.store.arguments.value } });
  save();
  assert.equal(decision.decisionRecordDebt({ transcriptPath: transcript, cwd: root, sessionId: session, env }), null,
    'create A → owner/record A → create B → new owner/record B preserves both completed records');
  const verifiedRecordRows = structuredClone(rows);
  assert(decision.decisionRecordDebt({ transcriptPath: transcript, cwd: root, sessionId: 'foreign', env }));
  save([...rows.slice(0, -1)]);
  assert(decision.decisionRecordDebt({ transcriptPath: transcript, cwd: root, sessionId: session, env }), 'pending store readback retains debt');
  save([...rows.slice(0, 3), '{broken interior', ...rows.slice(3)]);
  assert(decision.decisionRecordDebt({ transcriptPath: transcript, cwd: root, sessionId: session, env }), 'malformed interior retains debt');
  // 5.5.7's public MCP summary is deliberately weaker than policy proof.
  // Exercise the actual new six-member composition in a fresh module process.
  const modern = JSON.parse(fs.readFileSync(new URL('./fixtures/brain-decision-mcp/native-5.5.7.json', import.meta.url)));
  for (const spec of SPECS) {
    const source = modern.files[spec.relative]; assert.equal(hash(source), modern.sha256[spec.relative]);
    const projected = projectPreflight(source, { relative: spec.relative, selected });
    assert.deepEqual(projected.missing, [], spec.relative);
    assert.equal(projected.next, composeSource(source, [...selected, descriptor.name]));
    assert.equal(projectPreflight(projected.next, { relative: spec.relative, selected }).next, projected.next);
    const prior = reverseSource(projected.next);
    assert.equal(patchSource(prior).next, projected.next);
    assert(projectPreflight(source + '\n// foreign', { relative: spec.relative, selected }).missing.length);
    const syntax = spawnSync(process.execPath, ['--input-type=module', '--check'], { input: projected.next, encoding: 'utf8' });
    assert.equal(syntax.status, 0, syntax.stderr);
    fs.writeFileSync(path.join(base, spec.relative), projected.next);
  }
  consult(); const consultationRows = structuredClone(rows);
  const modernRun = spawnSync(process.execPath, ['--input-type=module', '-'], { encoding: 'utf8', input: `
import assert from 'node:assert/strict';import fs from 'node:fs';import {pathToFileURL} from 'node:url';
const decision=await import(pathToFileURL(${JSON.stringify(path.join(scripts, 'decision-record.mjs'))}));
const gate=await import(pathToFileURL(${JSON.stringify(path.join(scripts, 'decision-recall-gate.mjs'))}));
const env=${JSON.stringify(env)},payload=${JSON.stringify(payload)},root=${JSON.stringify(root)},session=${JSON.stringify(session)};
const transcript=${JSON.stringify(transcript)},brainHome=${JSON.stringify(brainHome)};
const consultation=${JSON.stringify(consultationRows)},recorded=${JSON.stringify(verifiedRecordRows)};
const save=rows=>fs.writeFileSync(transcript,rows.map(JSON.stringify).join('\\n')+'\\n');
const debt=()=>decision.decisionRecordDebt({transcriptPath:transcript,cwd:root,sessionId:session,env});
save(consultation);assert.equal((await gate.evaluate(payload,{env})).code,0);
save(recorded);assert.equal(debt(),null,'complete exact native MCP record remains valid');
const firstWrite=recorded.findIndex(r=>r.message?.content?.some?.(c=>c.type==='tool_use'&&c.name==='Write'));
const prefix=recorded.slice(0,firstWrite+2);
const generic=(name,input,result)=>{
 const id='generic-'+name,timestamp=new Date().toISOString();return [
 {type:'assistant',sessionId:session,cwd:root,timestamp,message:{content:[{type:'tool_use',id,name:'mcp__other__'+name,input}]}},
 {type:'user',sessionId:session,cwd:root,timestamp,message:{content:[{type:'tool_result',tool_use_id:id,content:JSON.stringify(result)}]}}];
};
const weak=[...prefix,...generic('memory_store',{key:'same',dbPath:'/other',namespace:'wrong',value:'wrong'},{success:true}),
 ...generic('memory_retrieve',{key:'same',dbPath:'/different',namespace:'different'},{success:true,found:true,entry:{content:'different'}})];
save(weak);assert.equal(decision.auditDecisionTurn(weak).recorded,true,'public native summary preserved');
assert(debt(),'same-key cross-store/namespace/content cannot erase policy debt');
save([...prefix,...generic('decision_record',{}, {success:true})]);assert(debt(),'generic record success is not a native-owner receipt');
for(const [label,change] of [
 ['wrong store',u=>u.input.dbPath='/foreign'],['wrong namespace',u=>u.input.namespace='foreign'],
 ['wrong value',u=>u.input.value='different'],['missing native flag',u=>delete u.input.requireNative],
]){const copy=structuredClone(recorded);const calls=copy.flatMap(r=>r.message?.content||[]).filter(u=>u.name?.endsWith('__memory_store'));calls.forEach(change);save(copy);assert(debt(),label);}
const altered=structuredClone(recorded);for(const r of altered)for(const v of r.message?.content||[])if(v.type==='tool_result'&&Array.isArray(v.content)&&v.content[0]?.text?.includes('entry')){const body=JSON.parse(v.content[0].text);if(body.entry)body.entry.content='different';v.content[0].text=JSON.stringify(body);}save(altered);assert(debt(),'exact readback content required');
save([...prefix,...generic('memory_retrieve',{key:'unrelated',dbPath:'/other'},{found:true,entry:{content:'unrelated'}})]);
assert.equal(decision.hasStructuredMcpConsult({transcriptPath:transcript}),true,'native generic helper unchanged');
const fresh={...payload,session_id:'generic-recall-refusal'};assert.equal((await gate.evaluate(fresh,{env})).code,2);
assert.equal((await gate.evaluate(fresh,{env})).code,0,'native one-refusal retry behavior remains');
fs.rmSync(brainHome,{recursive:true,force:true});
const cli=generic('cli',{command:'node decision-record.mjs --record --what fixture'}, {success:true});cli[0].message.content[0].name='Bash';save([...prefix,...cli]);assert.equal(debt(),null,'native successful CLI proof retained');
console.log('PASS: 5.5.7 policy exactness, native public audit/CLI/retry preservation, six-member composition');
` });
  assert.equal(modernRun.status, 0, modernRun.stderr || modernRun.stdout);
  process.stdout.write(modernRun.stdout);
  assert.equal(fs.readFileSync(store, 'utf8'), 'inert existence marker: never opened as a database');
  console.log('PASS: six-member exact composition, read-only MCP planning, awaited policy, no-driver recall and Stop evidence (inert)');
} finally {
  delete process.env.TEST_PRIVACY_DENY; delete process.env.TEST_NATIVE_LEGACY;
  fs.rmSync(base, { recursive: true, force: true });
}
