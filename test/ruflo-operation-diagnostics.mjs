// The qualified installed 3.71.4 dispatch body, with exact released150 bindings.
// Only native authorization/storage collaborators are disposable test doubles.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { nativeFunction } from '../lib/cwd/native-root-contract.mjs';
import { createOperationDiagnostics } from '../lib/ruflo-memory-owner/operation-diagnostics.mjs';
import { patchSource, reverse, isPatched } from '../lib/ruflo-memory-owner/patcher.mjs';
const sha = value => createHash('sha256').update(value).digest('hex');
const historical = JSON.parse(fs.readFileSync(new URL('../lib/ruflo-memory-owner/released-4.46.150.json', import.meta.url)));
assert.equal(sha(historical.dispatch), historical.dispatchSha256);
const previous = historical.runtime + '/**\n * V3 CLI MCP Client\n */\n' + historical.dispatch + '\n';
const native = reverse(previous), candidate = patchSource(previous);
assert.deepEqual(candidate.missing, []); assert(isPatched(candidate.next));
assert.equal(reverse(candidate.next), native); assert.equal(patchSource(candidate.next).next, candidate.next);
assert.equal(patchSource(native).next, candidate.next);
assert(patchSource(previous.replace('batch.flush, 50', 'batch.flush, 51')).missing.length);
assert(patchSource(candidate.next.replace("rspTrace('handler-end')", "rspTrace('foreign')")).missing.length);
const start = candidate.next.indexOf('export async function callMCPTool(');
const body = candidate.next.slice(start, candidate.next.indexOf('\n}\n', start) + 2).replace('export async function', 'return async function');
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'rsp-operation-diagnostic-'));
const saved = { ...process.env };
try {
  process.env.RUFLO_SOURCE_PATCH_HOME = temp;
  delete process.env.RSP_OPERATION_DIAGNOSTICS; delete process.env.RSP_POLICY_DIAGNOSTICS;
  const diagnostics = await createOperationDiagnostics(), dir = path.join(temp, '.ruflo-source-patch/mcp-operation-diagnostics');
  const rows = () => fs.existsSync(dir) ? fs.readdirSync(dir).map(f => JSON.parse(fs.readFileSync(path.join(dir, f)))) : [];
  const clear = () => { if (fs.existsSync(dir)) for (const file of fs.readdirSync(dir)) fs.unlinkSync(path.join(dir, file)); };
  const tick = () => new Promise(resolve => setImmediate(resolve));
  class MCPClientError extends Error { constructor(message, tool, cause) { super(message, { cause }); this.tool = tool; } }
  // Always exercise the exact published asynchronous dispatch/loader, without
  // importing its real tools or connecting to an installed memory owner.
  const fixture = JSON.parse(fs.readFileSync(new URL('./fixtures/ruflo-memory-owner/client-guardrail-3.85.1.json', import.meta.url)));
  assert.equal(fixture.archiveSha256, 'ab39cb27d4eeca1c474ed72d4fb1e09c81cfb3cd41d0e6835442bdd718fcf111');
  const member = fixture.members.client, publishedBytes = gunzipSync(Buffer.from(member.gzipBase64, 'base64'));
  assert.equal(publishedBytes.length, member.size); assert.equal(sha(publishedBytes), member.sha256);
  const published = publishedBytes.toString('utf8'), patched = patchSource(published);
  assert.deepEqual(patched.missing, []); assert.equal(reverse(patched.next), published);
  assert(isPatched(patched.next)); assert.equal(patchSource(patched.next).next, patched.next);
  assert.equal(patched.next.slice(patched.next.indexOf('let _guardrailPromise = null;')),
    published.slice(published.indexOf('let _guardrailPromise = null;')), 'native async loader/screen bytes untouched');
  const drift = patched.next.replace('const guarded = await applyContentBoundaryGuardrail(toolName, forwarded.result);',
    'const guarded = applyContentBoundaryGuardrail(toolName, forwarded.result);');
  assert.notEqual(drift, patched.next); assert(patchSource(drift).missing.length); assert.equal(patchSource(drift).next, drift);
  const unawaited = published.replace('return (await applyContentBoundaryGuardrail(toolName, result));',
    'return applyContentBoundaryGuardrail(toolName, result);');
  assert(patchSource(unawaited).missing.length, 'unknown async source shape refuses');
  assert(patchSource(published + published).missing.length, 'ambiguous native source refuses');
  const nativeBody = nativeFunction(patched.next, 'callMCPTool').replace('export async function', 'return async function');
  let forwardedNative = false, nativeResult = { content: 'fixture-safe' }, nativeHandlers = 0, nativePolicy = 0;
  const phases = [], nativeOwner = { configured: () => false, policyContext: c => c,
    tryForward: async () => ({ forwarded: forwardedNative, result: nativeResult }), policyEvaluator: () => undefined };
  const deps = { TOOL_REGISTRY: new Map([['memory_list', { handler: async () => { nativeHandlers++; return nativeResult; } }]]),
    MCPClientError, authorizeMcpTool: async () => { nativePolicy++; return { enforcedOutcome: 'allowed' }; },
    classifyMcpTool: () => ({}), rspMemoryOwner: nativeOwner,
    rspOperationDiagnostics: () => phase => phases.push(phase) };
  for (const forward of [false, true]) for (const reject of [false, true]) {
    forwardedNative = forward; phases.length = 0;
    let release; const gate = new Promise((resolve, rejectPromise) => { release = reject ? rejectPromise : resolve; });
    const guardError = Error('fixture asynchronous guard failure');
    const names = [...Object.keys(deps), 'applyContentBoundaryGuardrail'];
    const dispatch = new Function(...names, nativeBody)(...Object.values(deps), () => gate);
    const pending = dispatch('memory_list', {}, {});
    let settled = false; pending.then(() => { settled = true; }, () => { settled = true; });
    await tick(); assert.equal(settled, false); assert(!phases.includes('return')); assert(!phases.includes('error'));
    release(reject ? guardError : nativeResult);
    if (reject) {
      await assert.rejects(pending, error => error instanceof MCPClientError && error.cause === guardError);
      assert.equal(phases.at(-1), 'error'); assert(!phases.includes('return'));
    } else { assert.equal(await pending, nativeResult); assert.equal(phases.at(-1), 'return'); }
    assert.equal(phases.includes('handler-start'), !forward, 'forwarded calls do not run the local handler');
  }
  // Execute the published lazy ESM import and field-screen implementation with
  // a disposable security package. Its scanner is an explicit test double.
  const security = path.join(temp, 'node_modules/@claude-flow/security'); fs.mkdirSync(security, { recursive: true });
  fs.writeFileSync(path.join(security, 'package.json'), JSON.stringify({ name: '@claude-flow/security', type: 'module', exports: './index.js' }));
  fs.writeFileSync(path.join(security, 'index.js'), `export function createToolOutputGuardrail() {
    return { scanAndEnforce(text) {
      if (text === 'fixture-error') throw Error('fixture scanner failure');
      if (text === 'fixture-reject') return { action:'reject', result:{ highest:'critical', findings:[{ severity:'critical', category:'fixture-category' }] } };
      if (text === 'fixture-redact') return { action:'redact', content:'redacted' };
      return { action:'allow' };
    } };
  }`);
  const modulePath = path.join(temp, 'native-screen.mjs');
  fs.writeFileSync(modulePath, 'let _guardrailPromise = null;\n'
    + ['getContentBoundaryGuardrail', 'rejectionMarker', 'applyContentBoundaryGuardrail']
      .map(name => nativeFunction(published, name)).join('\n')
    + `\nexport function makeCall({ ${Object.keys(deps).join(', ')} }) {\n${nativeBody}\n}\n`);
  const { makeCall } = await import(pathToFileURL(modulePath));
  const nativeCall = makeCall(deps);
  for (const forward of [false, true]) {
    forwardedNative = forward; nativeResult = { content: 'fixture-reject', other: { intact: true } };
    process.env.CLAUDE_FLOW_STRICT_GUARDRAIL = 'false';
    assert.equal(await nativeCall('memory_list', {}, {}), nativeResult, 'native opt-out preserves identity');
    process.env.CLAUDE_FLOW_STRICT_GUARDRAIL = 'true'; phases.length = 0;
    const policyBefore = nativePolicy, handlersBefore = nativeHandlers;
    const rejected = await nativeCall('memory_list', {}, {});
    assert.equal(rejected.content, '<rejected-by-guardrail tool="memory_list" category=fixture-category>');
    assert.equal(rejected.other, nativeResult.other); assert.equal(nativeResult.content, 'fixture-reject');
    assert.equal(phases.at(-1), 'return'); assert.equal(nativePolicy - policyBefore, forward ? 0 : 1);
    assert.equal(nativeHandlers - handlersBefore, forward ? 0 : 1);
    nativeResult = { content: 'fixture-redact' }; assert.deepEqual(await nativeCall('memory_list', {}, {}), { content: 'redacted' });
    nativeResult = { content: 'fixture-safe' }; assert.equal(await nativeCall('memory_list', {}, {}), nativeResult);
    nativeResult = { content: 'fixture-error' }; phases.length = 0;
    await assert.rejects(nativeCall('memory_list', {}, {}), error => error instanceof MCPClientError && error.cause?.message === 'fixture scanner failure');
    assert.equal(phases.at(-1), 'error'); assert(!phases.includes('return'));
  }
  if (saved.CLAUDE_FLOW_STRICT_GUARDRAIL === undefined) delete process.env.CLAUDE_FLOW_STRICT_GUARDRAIL;
  else process.env.CLAUDE_FLOW_STRICT_GUARDRAIL = saved.CLAUDE_FLOW_STRICT_GUARDRAIL;
  console.log('Published 3.85.1 async guard: local/forwarded completion and rejection, real ESM loader with inert scanner, strict opt-out/reject/redact, exact inverse and drift refusals passed.');
  let authorizations = 0, handlers = 0, serializations = 0, evaluatorCalls = 0;
  let allowed = true, forwarded = false, failure, defaultEvaluator = false, guardFailure;
  const result = { content: 'PRIVATE_RESULT' }, input = { secret: 'PRIVATE_INPUT', toJSON() { serializations++; return { secret: this.secret }; } };
  const root = path.join(temp, 'project'); fs.mkdirSync(root);
  const evaluate = (request, selected) => {
    evaluatorCalls++; assert.equal(selected, root); assert.equal(request.context.metadata.inputDigest, 'sha256:' + sha('{"secret":"PRIVATE_INPUT"}'));
    return { enforcedOutcome: allowed ? 'allowed' : 'denied', reason: 'fixture', receiptId: 'native-decision' };
  };
  const authorize = async (_name, value, _context, _attributes, evaluator) => {
    authorizations++; const request = { context: { metadata: { inputDigest: 'sha256:' + sha(JSON.stringify(value)) } } };
    return (evaluator ?? evaluate)(request, root);
  };
  const owner = { policyContext: c => c, tryForward: async () => ({ forwarded, result }),
    policyEvaluator: () => defaultEvaluator ? undefined : evaluate, configured: () => false };
  const registry = new Map([['memory_list', { handler: async () => { handlers++; if (failure) throw failure; return result; } }]]);
  const call = new Function('TOOL_REGISTRY', 'MCPClientError', 'authorizeMcpTool', 'classifyMcpTool',
    'rspMemoryOwner', 'applyContentBoundaryGuardrail', 'rspOperationDiagnostics', body)(registry, MCPClientError, authorize,
    () => ({}), owner, (_tool, value) => { if (guardFailure) throw guardFailure; return value; }, diagnostics);
  assert.equal(await call('memory_list', input, { projectRoot: root }), result); await tick();
  assert.equal(serializations, 1, 'diagnostics must not serialize input a second time');
  assert.equal(authorizations, 1); assert.equal(evaluatorCalls, 1); assert.equal(handlers, 1);
  let row = rows()[0];
  assert.equal(row.project, sha(root).slice(0, 16)); assert.equal(row.projectSource, 'native-policy');
  assert.equal(row.inputDigest, 'sha256:' + sha('{"secret":"PRIVATE_INPUT"}'));
  assert.equal(row.digestSource, 'native-policy-request');
  assert.deepEqual(row.phases.filter(x => x.phase !== 'lag-sample').map(x => x.phase),
    ['entered', 'forward-start', 'forward-end', 'policy-request', 'authorized', 'handler-start', 'handler-end', 'return']);
  assert.equal(row.metricScope, 'process-interval-including-overlapping-calls');
  assert(row.phases.every(x => x.elapsedMs >= 0 && x.cpuUserMicros >= 0 && x.cpuSystemMicros >= 0));
  assert(!JSON.stringify(row).includes('PRIVATE_INPUT')); assert(!JSON.stringify(row).includes('PRIVATE_RESULT'));
  assert.equal(fs.statSync(dir).mode & 0o777, 0o700);
  for (const file of fs.readdirSync(dir)) assert.equal(fs.statSync(path.join(dir, file)).mode & 0o777, 0o600);
  clear(); allowed = false;
  await assert.rejects(call('memory_list', input, {}), error => error instanceof MCPClientError && /policy-denied/.test(error.message));
  await tick(); assert.equal(handlers, 1); assert(rows()[0].phases.some(x => x.phase === 'error'));
  clear(); allowed = true; failure = Object.assign(Error('PRIVATE_ERROR'), { code: 'EIO' });
  await assert.rejects(call('memory_list', input, {}), error => error.cause === failure);
  await tick(); row = rows()[0]; assert.equal(row.phases.find(x => x.phase === 'error').errorCode, 'EIO');
  assert(!JSON.stringify(row).includes('PRIVATE_ERROR'));
  clear(); failure = undefined; guardFailure = Error('guardrail failure');
  await assert.rejects(call('memory_list', input, {}), error => error.cause === guardFailure);
  await tick(); assert(rows()[0].phases.some(x => x.phase === 'handler-end')); guardFailure = undefined;
  clear(); forwarded = true; const before = authorizations;
  assert.equal(await call('memory_list', input, {}), result); await tick();
  assert.equal(authorizations, before); assert.equal(rows()[0].inputDigest, null);
  clear(); forwarded = false; defaultEvaluator = true;
  assert.equal(await call('memory_list', input, {}), result); await tick();
  assert.equal(rows()[0].digestSource, 'unavailable'); defaultEvaluator = false;
  clear(); await assert.rejects(call('absent', input, {}), /MCP tool not found/); await tick();
  assert.deepEqual(rows()[0].phases.filter(x => x.phase !== 'lag-sample').map(x => x.phase), ['entered', 'error']);
  clear(); const trace = diagnostics('memory_list', { projectRoot: root });
  const until = performance.now() + 25; while (performance.now() < until) {}
  for (let i = 0; i < 1000; i++) trace('handler-start'); await tick();
  row = rows()[0]; assert.equal(row.phases.filter(x => x.phase === 'handler-start').length, 1);
  assert(row.phases.find(x => x.phase === 'lag-sample').immediateDelayMs >= 20);
  assert(row.phases.at(-1).cpuUserMicros + row.phases.at(-1).cpuSystemMicros > 0);
  // Existing unsafe slots cannot redirect writes or truncate another file.
  const selected = path.join(dir, fs.readdirSync(dir)[0]), outside = path.join(temp, 'private-other');
  fs.writeFileSync(outside, 'UNCHANGED', { mode: 0o600 }); fs.unlinkSync(selected); fs.symlinkSync(outside, selected);
  trace('handler-end'); assert.equal(fs.readFileSync(outside, 'utf8'), 'UNCHANGED');
  fs.unlinkSync(selected); fs.linkSync(outside, selected); trace('return');
  assert.equal(fs.readFileSync(outside, 'utf8'), 'UNCHANGED'); clear();
  for (let i = 0; i < 200; i++) diagnostics('memory_list', {})('return'); await tick();
  assert(fs.readdirSync(dir).length <= 128); assert(rows().every(x => Buffer.byteLength(JSON.stringify(x)) <= 8192 && x.phases.length <= 10));
  clear(); fs.rmdirSync(dir); fs.symlinkSync(path.dirname(outside), dir);
  assert.equal(await call('memory_list', input, {}), result); await tick(); assert.equal(fs.readFileSync(outside, 'utf8'), 'UNCHANGED');
  fs.unlinkSync(dir); process.env.RSP_OPERATION_DIAGNOSTICS = 'off';
  assert.equal(await call('memory_list', input, {}), result); await tick(); assert(!fs.existsSync(dir));
  delete process.env.RSP_OPERATION_DIAGNOSTICS;
  // Native initialize installs current session synchronously before its Promise
  // settles; diagnostics must retain that ordering and exact result/error identity.
  let release, initialized = false;
  const waiting = new Promise(resolve => { release = resolve; });
  const server = { handleInitialize(request) {
    assert.equal(this, server); assert.equal(request.params.clientInfo.name, 'PRIVATE_CLIENT');
    initialized = true; return waiting.then(() => result);
  } };
  diagnostics.initialize(server);
  const initialization = server.handleInitialize({ params: { clientInfo: { name: 'PRIVATE_CLIENT' } } });
  assert(initialized, 'initialize executes in the original synchronous turn');
  await tick(); row = rows()[0]; assert.equal(row.tool, 'initialize');
  assert.equal(row.clientDigest, sha('PRIVATE_CLIENT')); assert(!JSON.stringify(row).includes('PRIVATE_CLIENT'));
  assert(!row.phases.some(x => x.phase === 'return')); release(); assert.equal(await initialization, result);
  assert(rows()[0].phases.some(x => x.phase === 'return')); clear();
  const thrown = Error('PRIVATE_INITIALIZE_ERROR'), broken = { handleInitialize() { throw thrown; } };
  diagnostics.initialize(broken); assert.throws(() => broken.handleInitialize({}), error => error === thrown);
  await tick(); assert(!JSON.stringify(rows()).includes('PRIVATE_INITIALIZE_ERROR'));
  if (process.env.RSP_OWNER_NATIVE_ROOT) {
    clear();
    const require = createRequire(path.join(process.env.RSP_OWNER_NATIVE_ROOT, 'package.json'));
    const { MCPServer } = await import(pathToFileURL(require.resolve('@claude-flow/mcp')));
    const nativeServer = new MCPServer({ transport: 'http' }, { debug() {}, info() {}, warn() {}, error() {} });
    diagnostics.initialize(nativeServer);
    try {
      const request = { jsonrpc: '2.0', id: 1, method: 'initialize', params: {
        protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'private-native-test', version: '1' } } };
      const pending = nativeServer.handleInitialize(request);
      assert.equal(nativeServer.getSessions().length, 1, 'actual native initializer still allocates before first await');
      const response = await pending; assert.equal(response.id, 1); assert(response.result);
      await tick(); row = rows()[0]; assert.equal(row.tool, 'initialize');
      assert.equal(row.clientDigest, sha('private-native-test')); assert(row.phases.some(x => x.phase === 'return'));
    } finally {
      for (const session of nativeServer.getSessions()) nativeServer.terminateSession(session.id);
      // No transport was started; native stop() is a no-op in that state.
      nativeServer.sessionManager.destroy(); nativeServer.taskManager.destroy(); nativeServer.rateLimiter.destroy();
    }
  }
  console.log('native dispatch timing: exact150 migration/reversal, unchanged results/authorization/errors, native digest reuse, bounded private slots, unsafe sinks and per-call scheduling/CPU observations pass');
} finally {
  for (const key of Object.keys(process.env)) if (!(key in saved)) delete process.env[key];
  Object.assign(process.env, saved); fs.rmSync(temp, { recursive: true, force: true });
}
