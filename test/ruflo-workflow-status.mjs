import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fixture, toolSource, commandSource, handler, command, decode, envelope, record, validate, definition,
  wireSetup, wire, manager } from './fixtures/workflow-status/harness.mjs';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'rsp-workflow-status-')));
process.env.RUFLO_SOURCE_PATCH_HOME = tmp;
process.env.RUFLO_GLOBAL_ROOT = path.join(tmp, 'global');
process.env.RUFLO_NPX_ROOT = path.join(tmp, 'npx');
process.env.RSP_CODEX_HOME = path.join(tmp, '.codex');
const patch = await import('../lib/ruflo-workflow-status/patcher.mjs');
const native = await import('../lib/ruflo-workflow-status/native.mjs');
const sha = source => createHash('sha256').update(source).digest('hex');
let passed = 0;
const check = async (name, run) => { await run(); passed++; console.log('PASS ' + name); };
const freeze = value => { if (value && typeof value === 'object') { Object.values(value).forEach(freeze); Object.freeze(value); } return value; };
try {
  await check('published 3.85.1 native replacement proves status and display without a patch', () => {
    for (const profile of native.nativeProfiles) {
      const source = fixture.nativeReplacement.sources['dist/src/' + profile.member];
      assert.equal(sha(source), profile.sha256);
      assert.equal(fixture.nativeReplacement.members['dist/src/' + profile.member].sha256, profile.sha256);
      assert.equal(native.proveNativeWorkflowMember(source, profile.member), true);
      assert(patch.nativeSatisfied(source)); assert(patch.isPatched(source)); assert(!patch.hasPatch(source));
      assert.deepEqual(patch.patchSource(source), { next: source, applied: [], missing: [] });
      assert.equal(patch.reverse(source), source);
      assert(!patch.nativeSatisfied(source + '\n// unknown'));
    }
  });
  await check('native proof rejects lost diagnostics, hidden lookup failures and history mutation', () => {
    const source = fixture.nativeReplacement.sources['dist/src/mcp-tools/workflow-tools.js'];
    for (const [from, to] of [
      ['{ executionError: workflow.error }', '{ error: workflow.error }'],
      ['{ executionError: workflow.error }', '{}'],
      ["return { workflowId, error: 'Workflow not found' };", 'return { workflowId };'],
      ['return { success: false, error: vId.error };', 'return {};'],
      ['const completedSteps = workflow.steps.filter', "workflow.status='completed'; const completedSteps = workflow.steps.filter"],
    ]) {
      const status = definition(source);
      assert(status.includes(from));
      assert.throws(() => native.proveNativeWorkflowMember(source.replace(status, status.replace(from, to)), native.nativeProfiles[0].member));
    }
    const display = fixture.nativeReplacement.sources['dist/src/commands/workflow.js'];
    assert.throws(() => native.proveNativeWorkflowMember(display.replace('result.executionError ? [`Error: ${result.executionError}`]',
      'result.error ? [`Error: ${result.error}`]'), native.nativeProfiles[1].member));
    assert.throws(() => native.proveNativeWorkflowMember(display.replace('if (statusError) {', 'if (false) {'), native.nativeProfiles[1].member));
  });
  await check('published complete source pins and exact inverse/idempotence', () => {
    for (const profile of patch.profiles) {
      const source = fixture.sources['dist/src/' + profile.member];
      assert.equal(sha(source), profile.sha256);
      for (const release of fixture.releases) assert.equal(release.members['dist/src/' + profile.member].sha256, sha(source));
      const result = patch.patchSource(source);
      assert.deepEqual(result.missing, []);
      assert(patch.isPatched(result.next));
      assert.equal(patch.reverse(result.next), source);
      assert.equal(patch.patchSource(result.next).next, result.next);
      for (const drift of [source + source, source + '\n// foreign edit', source.replace(profile.from, ''),
        result.next.replace(patch.MARKER, patch.MARKER + ' changed'), result.next + '\n// foreign edit']) {
        assert(patch.patchSource(drift).missing.length);
        assert(!patch.isPatched(drift));
        assert.equal(patch.reverse(drift), drift);
      }
    }
  });
  const fixedTools = patch.patchSource(toolSource).next, fixedCommand = patch.patchSource(commandSource).next;
  const frozen = freeze(structuredClone(record)), snapshot = JSON.stringify(frozen);
  const load = () => ({ workflows: { [frozen.workflowId]: frozen } });
  const before = handler(toolSource, load, validate), after = handler(fixedTools, load, validate);
  const args = { workflowId: frozen.workflowId, verbose: true };
  await check('native historical-error reproduction and corrected owner decoding', async () => {
    const original = await before(args), repaired = await after(args);
    assert.equal(envelope(original).isError, true);
    assert.throws(() => decode(envelope(original)), /Native memory owner refused: Historical execution failure/);
    assert.equal(envelope(repaired).isError, false);
    assert.deepEqual(decode(envelope(repaired)), JSON.parse(JSON.stringify(repaired)));
    const { error, ...details } = original;
    assert.deepEqual(repaired, { ...details, executionError: error });
    assert.equal(repaired.status, 'failed'); assert.equal(repaired.completedSteps, 0);
    assert(!Object.hasOwn(repaired, 'success')); assert(!Object.hasOwn(repaired, 'error'));
    assert.equal(JSON.stringify(frozen), snapshot);
  });
  await check('nonverbose result remains byte-identical', async () => {
    const compact = { ...args, verbose: false };
    assert.equal(JSON.stringify(await before(compact)), JSON.stringify(await after(compact)));
    assert.equal(envelope(await after(compact)).isError, false);
  });
  for (const status of ['failed', 'completed', 'running', 'paused']) {
    for (const error of ['saved failure', '', undefined, null, 9, false, { code: 'old', detail: ['complete'] }, ['old', 'details']]) {
      await check(`preserve optional historical value ${status}/${JSON.stringify(error)}`, async () => {
        const saved = freeze({ ...structuredClone(record), status, error }), oldBytes = JSON.stringify(saved);
        const inspect = handler(fixedTools, () => ({ workflows: { [saved.workflowId]: saved } }), validate);
        const result = await inspect(args);
        assert.deepEqual(result.executionError, error); assert.equal(result.status, status);
        assert.equal(result.completedAt, saved.completedAt); assert.deepEqual(result.variables, saved.variables);
        assert.equal(envelope(result).isError, false);
        assert.equal(JSON.stringify(saved), oldBytes);
      });
    }
  }
  await check('validation refuses before store read; exact native errors preserved', async () => {
    let reads = 0;
    const run = handler(fixedTools, () => { reads++; return { workflows: {} }; }, validate);
    const invalid = await run({ workflowId: 'invalid/', verbose: true });
    assert.deepEqual(invalid, { success: false, error: 'fixture native validator refusal' });
    assert.equal(reads, 0);
    assert.throws(() => decode(envelope(invalid)), /fixture native validator refusal/);
    const missing = await run({ workflowId: 'missing', verbose: true });
    assert.deepEqual(missing, { workflowId: 'missing', error: 'Workflow not found' });
    assert.equal(reads, 1); assert.throws(() => decode(envelope(missing)), /Workflow not found/);
    const readFailure = handler(fixedTools, () => { throw Error('fixture store read refused'); }, validate);
    await assert.rejects(readFailure(args), /fixture store read refused/);
    assert.equal(envelope({ status: 'failed', success: true, error: 'actual operation failure' }).isError, true);
  });
  function outputs() {
    const events = [];
    const output = Object.fromEntries(['writeln', 'printError', 'printJson', 'printBox', 'printTable'].map(name =>
      [name, (...values) => events.push({ name, values })]));
    for (const name of ['bold', 'success', 'highlight', 'dim', 'error']) output[name] = value => String(value);
    return { events, output };
  }
  await check('native CLI text and JSON retain execution history without false lookup error', async () => {
    for (const format of ['text', 'json']) {
      const out = outputs();
      const run = command(fixedCommand, async (name, input) => {
        assert.equal(name, 'workflow_status'); assert.equal(input.verbose, true); return after(input);
      }, out.output);
      const result = await run({ args: [frozen.workflowId], flags: { format } });
      assert.equal(result.success, true); assert.equal(result.data.status, 'failed');
      assert.equal(result.data.executionError, frozen.error);
      assert(!out.events.some(event => event.name === 'printError'));
      if (format === 'text') assert(out.events.some(event => event.name === 'printBox'
        && event.values[0].includes('Execution error: ' + frozen.error)));
      else assert.equal(out.events.find(event => event.name === 'printJson').values[0].executionError, frozen.error);
    }
  });
  await check('native CLI real failure exits and thrown errors remain failures', async () => {
    for (const failure of [{ error: 'Workflow not found' }, { success: false, error: 'invalid workflowId' }, undefined, new Error('store unreadable')]) {
      const out = outputs(), run = command(fixedCommand, async () => {
        if (failure instanceof Error) throw failure; return failure;
      }, out.output);
      const result = await run({ args: ['unknown'], flags: {} });
      assert.equal(result.success, false); assert.equal(result.exitCode, 1);
      assert(out.events.some(event => event.name === 'printError'));
      assert(!out.events.some(event => event.name === 'printBox'));
    }
  });
  await check('independent mutation witnesses catch either omitted producer or consumer edit', async () => {
    assert.equal(envelope(await before(args)).isError, true, 'removing producer edit recreates failure');
    const out = outputs();
    // The native command calls (toolName,input); adapt only that inert call seam.
    const run = command(commandSource, async (_name, input) => after(input), out.output);
    assert.equal((await run({ args: [frozen.workflowId], flags: {} })).success, true);
    assert(!out.events.some(event => event.name === 'printBox' && event.values[0].includes(frozen.error)),
      'omitting the consumer edit loses the diagnostic even after producer repair');
  });
  const messages = [
    { jsonrpc: '2.0', id: 'verbose', method: 'tools/call', params: { name: 'workflow_status', arguments: args } },
    { jsonrpc: '2.0', id: 'compact', method: 'tools/call', params: { name: 'workflow_status', arguments: { ...args, verbose: false } } },
    ...['missing', 'invalid/', 'read-failure'].map(workflowId => ({ jsonrpc: '2.0', id: workflowId, method: 'tools/call',
      params: { name: 'workflow_status', arguments: { workflowId, verbose: true } } })),
    { jsonrpc: '2.0', id: 'unknown-tool', method: 'tools/call', params: { name: 'not_workflow_status', arguments: {} } },
    { jsonrpc: '2.0', id: 'barrier', method: 'ping' },
  ];
  function verifyResponses(responses, fixed, classifies = true) {
    const byId = Object.fromEntries(responses.map(response => [response.id, response]));
    assert.equal(responses.length, messages.length);
    assert.equal(byId.verbose.result.isError, classifies ? !fixed : undefined);
    const body = JSON.parse(byId.verbose.result.content[0].text);
    assert.equal(body.status, 'failed'); assert.equal(body.completedSteps, 0);
    assert.equal(body[fixed ? 'executionError' : 'error'], frozen.error);
    assert.equal(byId.compact.result.isError, classifies ? false : undefined);
    assert.equal(byId.missing.result.isError, classifies ? true : undefined);
    assert.equal(byId['invalid/'].result.isError, classifies ? true : undefined);
    assert.equal(JSON.parse(byId.missing.result.content[0].text).error, 'Workflow not found');
    assert.equal(JSON.parse(byId['invalid/'].result.content[0].text).error, 'fixture native validator refusal');
    assert.equal(byId['read-failure'].error.code, -32603); assert.match(byId['read-failure'].error.message, /store read refused/);
    assert.equal(byId['unknown-tool'].error.code, -32601);
    if (fixed) assert.equal(decode(byId.verbose.result).executionError, frozen.error);
    else if (classifies) assert.throws(() => decode(byId.verbose.result), /Native memory owner refused/);
    else assert.equal(decode(byId.verbose.result).error, frozen.error);
  }
  for (const fixed of [false, true]) {
    const root = path.join(tmp, fixed ? 'wire-after' : 'wire-before'); wireSetup(root, fixed ? fixedTools : toolSource);
    for (const entry of ['bin/cli.js', 'bin/mcp-server.js']) await check(`native stdio ${entry} ${fixed ? 'after' : 'before'}`, async () => {
      // The native standalone server omits isError altogether, even for real
      // returned errors. Preserve that existing limitation; do not hide it by
      // imposing another transport's envelope on this fixture.
      verifyResponses(await wire(root, entry, messages), fixed, entry !== 'bin/mcp-server.js');
    });
    for (const version of ['3.80.12', '3.85.0']) {
      const managerRoot = path.join(root, version); wireSetup(managerRoot, fixed ? fixedTools : toolSource, version);
      const dispatch = await manager(managerRoot);
      for (const modern of [false, true]) await check(`native manager ${version} ${modern ? 'modern' : 'legacy'} ${fixed ? 'after' : 'before'}`, async () => {
        const replies = [];
        for (const message of messages) replies.push(await dispatch(modern ? { ...message, params: { ...message.params,
          _meta: { 'io.modelcontextprotocol/protocolVersion': '2026-07-28', 'io.modelcontextprotocol/clientCapabilities': {} } } } : message));
        verifyResponses(replies, fixed);
      });
    }
  }
  for (const policy of ['deny', 'reject']) await check('current native policy ' + policy + ' remains failure', async () => {
    const root = path.join(tmp, 'policy-' + policy); wireSetup(root, fixedTools, '3.85.0', policy);
    const dispatch = await manager(root), response = await dispatch(messages[0]);
    assert.equal(response.error.code, -32001);
    assert.match(response.error.message, /Policy denied:/);
    assert(!response.result);
  });
  console.log(`PASS workflow status: ${passed} checks; native status/CLI/stdio/manager/owner decode, no real store or execution`);
} finally { fs.rmSync(tmp, { recursive: true, force: true }); }
