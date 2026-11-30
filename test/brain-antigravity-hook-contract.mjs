import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { SPECS, patchSource, isPatched, reverseSource } from '../lib/brain-antigravity-hook-contract/patcher.mjs';
import { antigravityHookContext, antigravityHookOutput } from '../lib/brain-antigravity-hook-contract/runtime.mjs';
import * as gemini from '../lib/brain-gemini-transcript/patcher.mjs';

const originalHost = process.env.RUVNET_HOOK_HOST;
delete process.env.RUVNET_HOOK_HOST;
const nativeInput = fs.readFileSync(new URL('./fixtures/brain-antigravity-input.mjs', import.meta.url), 'utf8');
const nativeShim = fs.readFileSync(new URL('./fixtures/brain-antigravity-shim.mjs', import.meta.url), 'utf8');
const nativeLegacyShim = fs.readFileSync(new URL('./fixtures/brain-antigravity-shim-5.0.mjs', import.meta.url), 'utf8');
const moduleOf = source => import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));
const original = await moduleOf(nativeInput);
const normalized = await moduleOf(patchSource(nativeInput).next);
const common = { conversationId: 'synthetic-conversation', cwd: '/fixture/project', workspacePaths: ['/fixture/project'],
  transcriptPath: '/fixture/native.jsonl', lastUserInput: 'Synthetic qualification only' };
const command = 'printf "fixture \\"quoted\\"" && git commit -m "exact words"';
const event = { ...common, hookEventName: 'PreToolUse', toolCall: { id: 'call-1', name: 'run_command',
  args: { CommandLine: command, Cwd: '/fixture/foreign-tool-cwd' } }, stepIdx: 1 };
const frozen = JSON.stringify(event);
assert.equal(original.normalizeHostEvent(event).host, 'grok', 'native defect reproduced');
assert.equal(original.toolName(original.normalizeHostEvent(event)), '');
assert.equal(original.commandOf(original.normalizeHostEvent(event)), '');
let out = normalized.normalizeHostEvent(event);
assert.equal(out.host, 'antigravity');
assert.equal(out.session_id, common.conversationId);
assert.equal(out.prompt, common.lastUserInput);
assert.equal(out.hook_event_name, 'PreToolUse');
assert.equal(out.tool_use_id, 'call-1');
assert.equal(normalized.toolName(out), 'Bash');
assert.equal(normalized.commandOf(out), command);
assert.equal(out.tool_input.CommandLine, command);
assert.equal(out.cwd, common.cwd);
assert.equal(out.tool_input.Cwd, '/fixture/foreign-tool-cwd');
assert.equal(out.transcript_path, undefined, 'foreign transcript format remains unqualified');
assert.equal(out.transcriptPath, common.transcriptPath);
assert.equal(normalized.isGrokEvent(event), false);
assert.equal(JSON.stringify(event), frozen, 'native evidence is unchanged');
assert.deepEqual(normalized.normalizeHostEvent(out), out);
assert.deepEqual(JSON.parse(normalized.normalizePayloadText(JSON.stringify(event))), out);
assert.deepEqual(normalized.parseHookEvent(JSON.stringify(event)), out);
assert.equal(normalized.normalizeHostEvent({ ...common }).host, 'antigravity', 'public examples omit event name');
for (const name of ['SessionStart', 'PreInvocation', 'PostInvocation', 'Stop']) {
  const input = { ...common, hookEventName: name, fullyIdle: false, continuationActive: false, error: 'cancelled' };
  out = normalized.normalizeHostEvent(input);
  assert.equal(out.hook_event_name, name);
  assert.equal(out.fullyIdle, false); assert.equal(out.error, 'cancelled');
  for (const absent of ['stop_hook_active', 'last_assistant_message', 'tool_response', 'exit_code'])
    assert.equal(out[absent], undefined, absent + ' is not fabricated');
}
for (const [name, canonical] of [['write_to_file', 'Write'], ['replace_file_content', 'Edit'], ['multi_replace_file_content', 'MultiEdit']]) {
  const args = { TargetFile: '/fixture/project/file.txt', CodeContent: 'exact\ncontent', TargetContent: 'old',
    ReplacementContent: 'new', ReplacementChunks: [{ TargetContent: 'old', ReplacementContent: 'new' }] };
  out = normalized.normalizeHostEvent({ ...event, toolCall: { name, args } });
  assert.equal(out.tool_name, canonical); assert.equal(normalized.isWriteTool(out.tool_name), true);
  assert.equal(out.tool_input.file_path, args.TargetFile);
  assert.equal(out.tool_input.TargetFile, args.TargetFile);
  assert.deepEqual(out.toolCall.args, args);
  if (name === 'write_to_file') assert.equal(out.tool_input.content, args.CodeContent);
  if (name === 'replace_file_content') assert.equal(out.tool_input.new_string, 'new');
}
for (const error of ['', undefined, 'native tool failure']) {
  out = normalized.normalizeHostEvent({ ...event, hookEventName: 'PostToolUse', error });
  if (error) assert.deepEqual(out.tool_response, { error, is_error: true, isError: true });
  else assert.equal(out.tool_response, undefined, 'no invented result/grounding receipt');
}
out = normalized.normalizeHostEvent({ ...event, toolCall: { name: 'unknown_mcp_name', args: {} } });
assert.equal(out.tool_name, 'unknown_mcp_name', 'MCP delimiters not inferred');
for (const input of [null, [], {}, { hook_event_name: 'Stop', session_id: 'claude' },
  { hookEventName: 'pre_tool_use', sessionId: 'grok', toolName: 'write', toolInput: { file_path: '/g' } }])
  assert.deepEqual(normalized.normalizeHostEvent(input), original.normalizeHostEvent(input));
for (const source of [nativeInput, nativeShim, nativeLegacyShim]) {
  const patched = patchSource(source);
  assert.deepEqual(patched.missing, []); assert.equal(isPatched(patched.next), true);
  assert.equal(patchSource(patched.next).next, patched.next); assert.equal(reverseSource(patched.next), source);
  assert.ok(patchSource(source + '\n' + SPECS.find(s => s.relative.endsWith(source === nativeInput ? 'hook-input.mjs' : 'hook-shim.mjs')).edits[0][1]).missing.length);
  const both = patchSource(gemini.patchSource(source).next).next;
  assert.equal(gemini.isPatched(both), true, 'existing sibling recognition survives');
  assert.equal(isPatched(both), true);
  assert.equal(reverseSource(both), gemini.patchSource(source).next);
  assert.equal(gemini.reverseSource(both), patched.next);
}
const bothParser = await moduleOf(patchSource(gemini.patchSource(nativeInput).next).next);
const geminiParser = await moduleOf(gemini.patchSource(nativeInput).next);
for (const input of [{ hook_event_name: 'BeforeTool', tool_name: 'run_shell_command', tool_input: { command } },
  { hook_event_name: 'AfterAgent', prompt_response: 'native response' }])
  assert.deepEqual(bothParser.normalizeHostEvent(input), geminiParser.normalizeHostEvent(input));
const result = (status, stdout = '', stderr = '') => ({ status, stdout: Buffer.from(stdout), stderr: Buffer.from(stderr) });
assert.deepEqual(JSON.parse(antigravityHookOutput(result(0, 'restored context'), 'session-start').stdout),
  { injectSteps: [{ systemMessage: { systemMessage: 'restored context' } }] });
assert.deepEqual(JSON.parse(antigravityHookOutput(result(2, '', 'guard reason\n'), 'decision-gate').stdout),
  { decision: 'deny', reason: 'guard reason' });
assert.deepEqual(JSON.parse(antigravityHookOutput(result(0), 'decision-gate').stdout), { decision: 'allow' });
assert.equal(antigravityHookOutput(result(2), 'decision-gate').code, 0, 'semantic denial is native JSON');
for (const status of [1, 3, 7]) for (const body of ['session-start', 'decision-gate'])
  assert.equal(antigravityHookOutput(result(status, 'failure'), body).code, status);
assert.equal(antigravityHookOutput({ ...result(null), signal: 'SIGTERM' }, 'session-start').code, 1);
assert.throws(() => antigravityHookContext(JSON.stringify({ ...common, cwd: undefined, workspacePaths: ['/a', '/b'] }), 'session-start', ['SessionStart']), /cwd/);

// Execute the existing shim functions against disposable inert bodies, not user hooks or stores.
const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'brain-agy-contract-')));
try {
  const registered = path.join(dir, 'registered');
  fs.mkdirSync(path.join(registered, '.claude-plugin'), { recursive: true });
  fs.mkdirSync(path.join(dir, '.claude/plugins'), { recursive: true });
  fs.writeFileSync(path.join(registered, '.claude-plugin/plugin.json'), JSON.stringify({ name: 'ruvnet-brain', version: '3.3.0' }));
  fs.writeFileSync(path.join(dir, '.claude/plugins/installed_plugins.json'), JSON.stringify({ plugins: {
    'ruvnet-brain@ruvnet-brain': [{ installPath: registered }],
  } }));
  const inventory = spawnSync(process.execPath, ['--input-type=module', '-e',
    `import {discover,preflight} from ${JSON.stringify(new URL('../lib/brain-antigravity-hook-contract/patcher.mjs', import.meta.url).href)};
    const files=discover(); console.log(JSON.stringify({files,qualification:preflight(files)}));`],
  { env: { ...process.env, RUFLO_SOURCE_PATCH_HOME: dir, RSP_RUVNET_BRAIN_HOME: path.join(dir, 'absent-active') }, encoding: 'utf8' });
  assert.equal(inventory.status, 0, inventory.stderr);
  assert.equal(JSON.parse(inventory.stdout).files.length, 6, 'unselected inventory retains incomplete declared members');
  assert.equal(JSON.parse(inventory.stdout).qualification.ok, false, 'selected activation still refuses missing members');
  const activeHome = path.join(dir, '.cache/ruvnet-brain');
  const partialRoot = path.join(activeHome, 'versions/3.3.0');
  fs.mkdirSync(path.join(partialRoot, '.claude-plugin'), { recursive: true });
  fs.copyFileSync(path.join(registered, '.claude-plugin/plugin.json'), path.join(partialRoot, '.claude-plugin/plugin.json'));
  fs.writeFileSync(path.join(activeHome, 'active.json'), JSON.stringify({ version: '3.3.0', codeRoot: 'versions/3.3.0' }));
  const activeInventory = spawnSync(process.execPath, ['--input-type=module', '-e',
    `import {discover,preflight} from ${JSON.stringify(new URL('../lib/brain-antigravity-hook-contract/patcher.mjs', import.meta.url).href)};
    const files=discover(); console.log(JSON.stringify({files,qualification:preflight(files)}));`],
  { env: { ...process.env, RUFLO_SOURCE_PATCH_HOME: dir, RSP_RUVNET_BRAIN_HOME: activeHome }, encoding: 'utf8' });
  assert.equal(activeInventory.status, 0, activeInventory.stderr);
  assert.equal(JSON.parse(activeInventory.stdout).files.length, 12, 'partial active shell cannot break unrelated inventory');
  assert.equal(JSON.parse(activeInventory.stdout).qualification.ok, false, 'selected partial active shell still fails atomically');
  for (const name of ['shell', 'active', 'project', 'foreign']) fs.mkdirSync(path.join(dir, name, 'scripts'), { recursive: true });
  const paths = { shell: path.join(dir, 'shell'), active: path.join(dir, 'active'), project: path.join(dir, 'project') };
  const log = path.join(dir, 'calls.jsonl'), failure = path.join(dir, 'failures.jsonl');
  fs.writeFileSync(path.join(dir, 'input.mjs'), patchSource(nativeInput).next);
  fs.writeFileSync(path.join(paths.active, 'scripts/body.mjs'), `import fs from 'node:fs';
    import {parseHookEvent} from '../../input.mjs';
    const payload=parseHookEvent(fs.readFileSync(0,'utf8'));
    fs.appendFileSync(process.env.FIXTURE_CALL_LOG,JSON.stringify({cwd:process.cwd(),declared:process.env.CLAUDE_PROJECT_DIR,payload})+'\\n');
    if(process.env.FIXTURE_SIGNAL)process.kill(process.pid,'SIGTERM');
    process.stderr.write(process.env.FIXTURE_STDERR||'');
    process.stdout.write(process.env.FIXTURE_STDOUT||'');
    process.exit(Number(process.env.FIXTURE_STATUS)||0);`);
  const run = (source, host, id, args, input, status = 0, extra = {}) => {
    fs.writeFileSync(path.join(dir, 'shim.mjs'), source);
    fs.writeFileSync(log, '');
    const r = spawnSync(process.execPath, [path.join(dir, 'shim.mjs'), id, ...args], {
      input: JSON.stringify(input), encoding: 'utf8', cwd: paths.shell, timeout: 5000,
      env: { ...process.env, HOME: dir, RUVNET_HOOK_HOST: host, FIXTURE_PLUGIN_ROOT: paths.shell,
        FIXTURE_ACTIVE_ROOT: paths.active, FIXTURE_BRAIN_HOME: dir, FIXTURE_CALL_LOG: log,
        FIXTURE_FAILURE_LOG: failure, FIXTURE_STATUS: String(status), FIXTURE_STDOUT: 'exact context', FIXTURE_STDERR: '', ...extra },
    });
    return { code: r.status, stdout: r.stdout, stderr: r.stderr, calls: fs.readFileSync(log, 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse) };
  };
  for (const nativeShim of [nativeLegacyShim, fs.readFileSync(new URL('./fixtures/brain-antigravity-shim.mjs', import.meta.url), 'utf8')]) {
  const patched = patchSource(nativeShim).next;
  const input = { ...event, cwd: paths.project, toolCall: { name: 'write_to_file', args: { TargetFile: '/fixture/file', Cwd: path.join(dir, 'foreign') } } };
  let r = run(patched, 'antigravity', 'session-start', ['SessionStart'], { ...input, hookEventName: 'SessionStart' });
  assert.equal(r.code, 0, r.stderr);
  assert.equal(JSON.parse(r.stdout).injectSteps[0].systemMessage.systemMessage, 'exact context');
  assert.equal(r.calls[0].cwd, paths.project); assert.equal(r.calls[0].declared, paths.project);
  r = run(patched, 'antigravity', 'decision-gate', ['write', 'PreToolUse'], input, 2, { FIXTURE_STDERR: 'native refusal\n' });
  assert.equal(r.code, 0); assert.equal(JSON.parse(r.stdout).decision, 'deny');
  assert.equal(JSON.parse(r.stdout).reason, 'native refusal'); assert.equal(r.stderr, 'native refusal\n');
  assert.equal(r.calls[0].cwd, paths.project); assert.equal(r.calls[0].payload.tool_name, 'Write');
  for (const [id, args, hookEventName] of [['session-snapshot', ['Stop'], 'Stop'], ['session-snapshot', ['PostToolUse'], 'PostToolUse'],
    ['session-start', ['SessionStart'], 'PreInvocation'], ['decision-gate', ['write', 'PreToolUse'], 'PostToolUse']]) {
    r = run(patched, 'antigravity', id, args, { ...input, hookEventName, fullyIdle: true });
    assert.equal(r.code, 1); assert.deepEqual(r.calls, []); assert.equal(r.stdout, '');
  }
  r = run(patched, 'antigravity', 'session-start', ['SessionStart'], { ...common, cwd: undefined });
  assert.equal(r.code, 1); assert.deepEqual(r.calls, []);
  r = run(patched, 'antigravity', 'session-start', ['SessionStart'], { ...common, cwd: paths.project }, 7);
  assert.equal(r.code, 7, 'nonzero body failure is not converted to successful context');
  r = run(patched, 'antigravity', 'session-start', ['SessionStart'], { ...common, cwd: paths.project }, 0, { FIXTURE_SIGNAL: '1' });
  assert.equal(r.code, 1);
  r = run(patched, 'antigravity', 'session-start', ['SessionStart'], { ...common, cwd: paths.project }, 0, { FIXTURE_DEADLINE_MS: '-1' });
  assert.equal(r.code, 1); assert.deepEqual(r.calls, []); assert.equal(r.stdout, '');
  fs.renameSync(path.join(paths.active, 'scripts/body.mjs'), path.join(paths.active, 'scripts/body-held.mjs'));
  r = run(patched, 'antigravity', 'session-start', ['SessionStart'], { ...common, cwd: paths.project });
  assert.equal(r.code, 1); assert.deepEqual(r.calls, []); assert.match(r.stderr, /missing/);
  fs.renameSync(path.join(paths.active, 'scripts/body-held.mjs'), path.join(paths.active, 'scripts/body.mjs'));
  for (const host of ['claude', 'codex', 'grok', 'gemini']) for (const status of [0, 2, 7]) {
    const baseline = gemini.patchSource(nativeShim).next;
    const before = run(baseline, host, 'session-start', [], input, status);
    const after = run(patchSource(baseline).next, host, 'session-start', [], input, status);
    assert.deepEqual(after, before, host + ' output/exit/project behavior unchanged');
  }
  }
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
  if (originalHost === undefined) delete process.env.RUVNET_HOOK_HOST; else process.env.RUVNET_HOOK_HOST = originalHost;
}
console.log('brain-antigravity-hook-contract: native parser, guarded dispatch, outputs, other hosts and exact composition passed');
