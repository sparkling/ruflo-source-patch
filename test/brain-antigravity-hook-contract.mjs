import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { SPECS, patchSource, isPatched, reverseSource, historicalPatchSource } from '../lib/brain-antigravity-hook-contract/patcher.mjs';
import { antigravityHookContext, antigravityHookOutput, normalizeAntigravityEvent } from '../lib/brain-antigravity-hook-contract/runtime.mjs';
import { LEGACY_216_NORMALIZE, LEGACY_216_CONTEXT, LEGACY_219_CONTEXT, LEGACY_220_CONTEXT } from '../lib/brain-antigravity-hook-contract/legacy.mjs';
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
const writeFile = JSON.parse(fs.readFileSync(new URL('./fixtures/brain-antigravity-write-file.json', import.meta.url), 'utf8'));
const writeFrozen = JSON.stringify(writeFile);
const writeWith = args => ({ ...writeFile, toolCall: { ...writeFile.toolCall, args } });
// Native request shape is retained; the surrounding hook envelope is synthetic (stdin was not captured).
const appendArgs = { Append: true, Content: '\nExact append "quoted" $literal\n', Path: writeFile.toolCall.args.Path };
const appendWrite = { ...writeWith(appendArgs), stepIdx: 535 };
const appendFrozen = JSON.stringify(appendWrite);
const createWrite = { ...writeWith({ Content: 'Create-mode fixture\n' + 'x'.repeat(330),
  Path: '/fixture/project/new-note.md' }), stepIdx: 541 };
assert.equal(Buffer.byteLength(createWrite.toolCall.args.Content), 350);
const modeMatrix = [undefined, false, true].flatMap(Overwrite => [undefined, false, true].map(Append => ({
  ...createWrite.toolCall.args, ...(Overwrite === undefined ? {} : { Overwrite }),
  ...(Append === undefined ? {} : { Append }),
})));
const createFrozen = JSON.stringify(createWrite);
const malformedModes = [
  ...[null, 0, 'true', {}, []].flatMap(value => [
    { ...appendArgs, Append: value }, { ...appendArgs, Overwrite: value }]),
  { ...appendArgs, Overwrite: true },
].map(writeWith);
for (const hookEventName of ['PreToolUse', 'PostToolUse']) {
  const id = hookEventName === 'PreToolUse' ? 'decision-gate' : 'session-snapshot';
  const args = hookEventName === 'PreToolUse' ? ['write', hookEventName] : [hookEventName];
  for (const modes of modeMatrix.filter(m => !(m.Overwrite === true && m.Append === true))) {
    const input = { ...appendWrite, hookEventName, toolCall: { name: 'write_file', args: modes } };
    assert.equal(antigravityHookContext(JSON.stringify(input), id, args).cwd, input.cwd);
    assert.equal(normalized.antigravityHookContext(JSON.stringify(input), id, args).cwd, input.cwd);
    const mapped = normalized.normalizeHostEvent(input);
    assert.deepEqual(mapped.toolCall.args, modes); assert.equal(mapped.tool_input.content, modes.Content);
    assert.equal(mapped.tool_input.file_path, modes.Path); assert.equal(mapped.tool_input.Append, modes.Append);
    for (const flag of ['Overwrite', 'Append'])
      assert.equal(Object.hasOwn(mapped.tool_input, flag), Object.hasOwn(modes, flag));
    assert.equal(mapped.tool_input.Overwrite, modes.Overwrite); assert.equal(mapped.tool_response, undefined);
  }
  for (const bad of malformedModes)
    assert.throws(() => antigravityHookContext(JSON.stringify({ ...bad, hookEventName }), id, args), /write_file argument\/step/);
}
assert.equal(JSON.stringify(createWrite), createFrozen, 'default creation preserves absent mode fields');
assert.equal(JSON.stringify(appendWrite), appendFrozen, 'append intent/absence and content are never rewritten');

const malformedWrites = [null, [], {}, { ...writeFile.toolCall.args, Path: 'relative.md' },
  { ...writeFile.toolCall.args, Path: '/fixture/\0bad' }, { ...writeFile.toolCall.args, Path: 2 },
  { ...writeFile.toolCall.args, Content: null },
  { ...writeFile.toolCall.args, Overwrite: 'true' }].map(writeWith)
  .concat([undefined, -1, 1.5, Number.MAX_SAFE_INTEGER + 1].map(stepIdx => ({ ...writeFile, stepIdx })));
for (const hookEventName of ['PreToolUse', 'PostToolUse']) {
  const id = hookEventName === 'PreToolUse' ? 'decision-gate' : 'session-snapshot';
  const args = hookEventName === 'PreToolUse' ? ['write', hookEventName] : [hookEventName];
  const input = { ...writeFile, hookEventName };
  const mapped = normalized.normalizeHostEvent(input);
  assert.equal(mapped.tool_name, 'Write'); assert.equal(mapped.host_tool_name, 'write_file');
  assert.equal(mapped.tool_input.file_path, input.toolCall.args.Path);
  assert.equal(mapped.tool_input.content, input.toolCall.args.Content);
  assert.deepEqual(mapped.toolCall, input.toolCall);
  for (const key of ['Path', 'Content', 'Overwrite']) assert.equal(mapped.tool_input[key], input.toolCall.args[key]);
  for (const absent of ['tool_response', 'exit_code', 'stdout']) assert.equal(mapped[absent], undefined);
  assert.equal(antigravityHookContext(JSON.stringify(input), id, args).cwd, writeFile.cwd);
  for (const bad of malformedWrites)
    assert.throws(() => antigravityHookContext(JSON.stringify({ ...bad, hookEventName }), id, args), /write_file argument\/step/);
}
const emptyWrite = writeWith({ ...writeFile.toolCall.args, Content: '', Overwrite: false, Cwd: '/foreign' });
assert.equal(normalized.normalizeHostEvent(emptyWrite).tool_input.content, '');
assert.equal(normalized.normalizeHostEvent(emptyWrite).tool_input.Overwrite, false);
assert.equal(antigravityHookContext(JSON.stringify(emptyWrite), 'decision-gate', ['write', 'PreToolUse']).cwd, writeFile.cwd);
assert.equal(JSON.stringify(writeFile), writeFrozen);
for (const error of [undefined, '', 'write failed', null, false, {}, []]) {
  const input = { ...writeFile, hookEventName: 'PostToolUse', error };
  assert.equal(antigravityHookContext(JSON.stringify(input), 'session-snapshot', ['PostToolUse']).eligible,
    error === undefined || error === '');
  const failed = normalized.normalizeHostEvent(input);
  if (typeof error === 'string' && error) assert.deepEqual(failed.tool_response, { error, is_error: true, isError: true });
  else assert.equal(failed.tool_response, undefined);
  assert.equal(failed.error, error, 'unknown/malformed error remains visible and cannot become eligible');
}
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
const released216 = source => patchSource(source).next
  .replace(normalizeAntigravityEvent.toString(), () => LEGACY_216_NORMALIZE)
  .replace(antigravityHookContext.toString(), () => LEGACY_216_CONTEXT)
  .replace(antigravityHookContext.toString().replaceAll('path.isAbsolute', 'antigravityIsAbsolute'),
    () => LEGACY_216_CONTEXT.replaceAll('path.isAbsolute', 'antigravityIsAbsolute'));
for (const [source, expected] of [[nativeInput, '16fcf11e8c0d67a384c49916d32625a5eec289d7b8f20a2e3405dca8931c8c87'],
  [nativeShim, '45fa18c9aea9972c3ea917cd314f89a2ba67af2296c999bf924ffe7fa4b8faeb'],
  [nativeLegacyShim, 'aefb4afe14f2f82ea84706654c5759a863442e2679f183629174cb6926f2c552']]) {
  const sibling = gemini.patchSource(source).next, previous = released216(sibling);
  assert.equal(createHash('sha256').update(previous).digest('hex'), expected, 'exact immutable .216 fixture bytes');
  assert.equal(reverseSource(previous), sibling); assert.equal(historicalPatchSource(sibling, previous).next, previous);
  assert.equal(patchSource(previous).next, patchSource(sibling).next);
  const foreign = previous.replace('antigravity', 'foreign');
  assert(patchSource(foreign).missing.length); assert.equal(reverseSource(foreign), foreign);
}
const released219 = source => patchSource(source).next
  .replace(antigravityHookContext.toString(), () => LEGACY_219_CONTEXT)
  .replace(antigravityHookContext.toString().replaceAll('path.isAbsolute', 'antigravityIsAbsolute'),
    () => LEGACY_219_CONTEXT.replaceAll('path.isAbsolute', 'antigravityIsAbsolute'));
for (const source of [nativeInput, nativeShim, nativeLegacyShim]) {
  const sibling = gemini.patchSource(source).next, previous = released219(sibling);
  assert.equal(reverseSource(previous), sibling); assert.equal(historicalPatchSource(sibling, previous).next, previous);
  assert.equal(patchSource(previous).next, patchSource(sibling).next);
  const foreign = previous.replace("typeof write.Overwrite !== 'boolean'", 'false');
  assert(patchSource(foreign).missing.length); assert.equal(reverseSource(foreign), foreign);
}
const released220 = source => patchSource(source).next
  .replace(antigravityHookContext.toString(), () => LEGACY_220_CONTEXT)
  .replace(antigravityHookContext.toString().replaceAll('path.isAbsolute', 'antigravityIsAbsolute'),
    () => LEGACY_220_CONTEXT.replaceAll('path.isAbsolute', 'antigravityIsAbsolute'));
for (const [source, expected] of [[nativeInput, 'c5c2439fab591f1364dd753c3f377b5dad57583789ef2b314b7d698a802e7641'],
  [nativeShim, 'd47e8cb5e632e4ae8729fabd6dbaebac230fe38844e702ce9154aee3dfb1de55'],
  [nativeLegacyShim, '856c169ffc23e7e424dfed86e533193cbabe2b603d1031f1b51c67cd99fb5c64']]) {
  const sibling = gemini.patchSource(source).next, previous = released220(sibling);
  assert.equal(createHash('sha256').update(previous).digest('hex'), expected);
  assert.equal(reverseSource(previous), sibling); assert.equal(historicalPatchSource(sibling, previous).next, previous);
  assert.equal(patchSource(previous).next, patchSource(sibling).next);
  const foreign = previous.replace('write.Overwrite === true && write.Append === true', 'false');
  assert(patchSource(foreign).missing.length); assert.equal(reverseSource(foreign), foreign);
}
const oldCreateParser = await moduleOf(released220(nativeInput));
assert.throws(() => oldCreateParser.antigravityHookContext(JSON.stringify(createWrite), 'decision-gate', ['write', 'PreToolUse']), /write_file argument\/step/);
// Native 5.5.2 already owns normalization: remove the exact old duplicate overlay,
// preserve native bytes and add only the context export required by existing lifecycle bodies.
const native552Fixture = JSON.parse(fs.readFileSync(new URL('./fixtures/brain-antigravity-input-5.5.2.json', import.meta.url), 'utf8'));
const native552 = native552Fixture.source;
assert.equal(createHash('sha256').update(native552).digest('hex'), native552Fixture.sha256);
const legacyParserSpec = SPECS.find(s => s.relative === 'scripts/hook-input.mjs');
const bad219 = legacyParserSpec.edits.reduce((text, [, from, next]) => text.replace(from, () => next), native552)
  .replace(antigravityHookContext.toString().replaceAll('path.isAbsolute', 'antigravityIsAbsolute'),
    () => LEGACY_219_CONTEXT.replaceAll('path.isAbsolute', 'antigravityIsAbsolute'));
assert.equal(createHash('sha256').update(bad219).digest('hex'), 'fe71cb6707c93b3992b4e385b483c6d7e78f14925e58f5c2e4ccd7c5265d7087');
assert.equal(spawnSync(process.execPath, ['--input-type=module', '--check'], { input: bad219 }).status, 1);
assert.equal(reverseSource(bad219), native552); assert.equal(historicalPatchSource(native552, bad219).next, bad219);
const minimal552 = patchSource(bad219); assert.deepEqual(minimal552.missing, []);
assert.equal(minimal552.next, patchSource(native552).next); assert(isPatched(minimal552.next));
assert.equal(reverseSource(minimal552.next), native552); assert.equal(patchSource(minimal552.next).next, minimal552.next);
assert.equal(spawnSync(process.execPath, ['--input-type=module', '--check'], { input: minimal552.next }).status, 0);
assert.equal(minimal552.applied.length, 1, 'only the missing shared context is added');
const block = text => text.slice(text.indexOf('export const ANTIGRAVITY_TOOL_ALIASES'), text.indexOf('// ── GROK CLI PAYLOADS'));
assert.equal(block(minimal552.next), block(native552), 'native functions are not renamed or overwritten');
const nativeGemini552 = gemini.patchSource(native552); assert.deepEqual(nativeGemini552.missing, []);
const nativeBoth552 = patchSource(nativeGemini552.next); assert.deepEqual(nativeBoth552.missing, []);
assert.equal(nativeBoth552.next, gemini.patchSource(minimal552.next).next, 'both exact sibling composition orders agree');
assert(isPatched(nativeBoth552.next)); assert(gemini.isPatched(nativeBoth552.next));
assert.equal(reverseSource(nativeBoth552.next), nativeGemini552.next);
assert.equal(gemini.reverseSource(nativeBoth552.next), minimal552.next);
// The 5.5.7 parser adds a Gemini-aware exclusion/dispatch pair. The native AGY
// normalization block and shared context remain the same owner, in either order.
const native557 = JSON.parse(fs.readFileSync(new URL('./fixtures/brain-lesson-input/native.json', import.meta.url)))['helper-557'];
const agy557 = patchSource(native557), gemini557 = gemini.patchSource(native557);
assert.deepEqual(agy557.missing, []); assert.deepEqual(gemini557.missing, []);
assert.equal(reverseSource(agy557.next), native557); assert.equal(patchSource(agy557.next).next, agy557.next);
assert.equal(block(agy557.next), block(native557));
const both557 = patchSource(gemini557.next);
assert.deepEqual(both557.missing, []); assert.equal(both557.next, gemini.patchSource(agy557.next).next);
assert(isPatched(both557.next)); assert(gemini.isPatched(both557.next));
assert.equal(reverseSource(both557.next), gemini557.next);
assert.equal(gemini.reverseSource(both557.next), agy557.next);
const lessonInput557 = await import('../lib/brain-lesson-input/patcher.mjs');
for (const helper of [native557, agy557.next, gemini557.next, both557.next])
  assert.equal(lessonInput557.nativeSource(helper), native557, 'shared lesson dependency proves exact helper inverses');
assert.equal(lessonInput557.nativeSource(both557.next.replace('function normalizeGeminiEvent', 'function foreignGeminiEvent')), null);
assert.equal(spawnSync(process.execPath, ['--input-type=module', '--check'], { input: both557.next }).status, 0);
for (const source of [native557.replace('content: args.Content', 'content: "foreign"'),
  both557.next.replace('isAntigravityEvent(ev) || isGeminiEvent(ev)) return false;', 'isAntigravityEvent(ev)) return false;'),
  both557.next.replace('function normalizeGeminiEvent', 'function foreignGeminiEvent')]) {
  assert(patchSource(source).missing.length); assert.equal(reverseSource(source), source);
}
const previous552 = released220(nativeGemini552.next);
assert.equal(createHash('sha256').update(previous552).digest('hex'), '2c8ebfaa7c9c602a096a1631e94f481a3ac41a84cd5efa60af66e1a24b9e8154');
assert.equal(reverseSource(previous552), nativeGemini552.next);
assert.equal(historicalPatchSource(nativeGemini552.next, previous552).next, previous552);
assert.equal(patchSource(previous552).next, nativeBoth552.next);
const foreignPrevious552 = previous552.replace('content: args.Content', 'content: "foreign"');
assert(patchSource(foreignPrevious552).missing.length); assert.equal(reverseSource(foreignPrevious552), foreignPrevious552);
const foreignGemini552 = nativeBoth552.next.replace('function isGeminiEvent', 'function foreignGeminiEvent');
assert(patchSource(foreignGemini552).missing.length, 'unproved sibling code cannot qualify native retirement');
assert.equal(reverseSource(foreignGemini552), foreignGemini552);
const nativeContext = vm.createContext({ path, antigravityIsAbsolute: path.isAbsolute });
vm.runInContext(block(native552).replace(/^export /gm, '') + '\n' +
  minimal552.next.match(/export function antigravityHookContext\([\s\S]*?\n}/)[0].replace(/^export /, ''), nativeContext);
for (const hookEventName of ['PreToolUse', 'PostToolUse']) {
  const input = { ...appendWrite, hookEventName, error: 'native failure' };
  const mapped = nativeContext.normalizeAntigravityEvent(input);
  assert.equal(mapped.host, 'antigravity'); assert.equal(mapped.session_id, input.conversationId);
  assert.equal(mapped.tool_name, 'Write'); assert.equal(mapped.tool_input.Append, true);
  assert(!Object.hasOwn(mapped.tool_input, 'Overwrite')); assert.equal(mapped.tool_input.content, appendArgs.Content);
  assert.equal(mapped.tool_input.file_path, appendArgs.Path); assert.equal(mapped.cwd, input.cwd);
  assert.equal(mapped.tool_response.is_error, true); assert.equal(JSON.stringify(mapped.toolCall), JSON.stringify(input.toolCall));
  const context = nativeContext.antigravityHookContext(JSON.stringify(input), hookEventName === 'PreToolUse' ? 'decision-gate' : 'session-snapshot',
    hookEventName === 'PreToolUse' ? ['write', hookEventName] : [hookEventName]);
  assert.equal(context.cwd, input.cwd); if (hookEventName === 'PostToolUse') assert.equal(context.eligible, false);
}
const native552Module = await moduleOf(minimal552.next.replace("import { isDirectInvocation } from './entrypoint.mjs';",
  'const isDirectInvocation = () => false; // fixture: never execute parser CLI'));
const nativeParityInputs = [event, writeFile, appendWrite, createWrite, { ...writeFile, error: 'native failure' },
  { ...event, toolCall: { name: 'view_file', args: { AbsolutePath: '/fixture/project/read.md' } } },
  ...['write_to_file', 'replace_file_content', 'multi_replace_file_content'].map(name => ({ ...event, toolCall: { name,
    args: { TargetFile: '/fixture/project/note.md', CodeContent: 'exact text', TargetContent: 'old', ReplacementContent: 'new',
      ReplacementChunks: [{ TargetContent: 'old', ReplacementContent: 'new' }] } } })),
  { hook_event_name: 'PreToolUse', session_id: 'claude', tool_name: 'Bash', tool_input: { command } },
  { hook_event_name: 'Stop', session_id: 'codex' },
  { hookEventName: 'pre_tool_use', sessionId: 'grok', toolName: 'write', toolInput: { file_path: '/g' } }];
for (const input of nativeParityInputs) {
  const before = normalized.normalizeHostEvent(input), after = native552Module.normalizeHostEvent(input);
  assert.deepEqual(after, before, 'previously qualified native field/tool/cwd/error behavior is retained');
  assert.deepEqual(JSON.parse(native552Module.normalizePayloadText(JSON.stringify(input))),
    JSON.parse(normalized.normalizePayloadText(JSON.stringify(input))));
  assert.equal(native552Module.toolName(after), normalized.toolName(before));
  assert.equal(native552Module.commandOf(after), normalized.commandOf(before));
}
for (const modes of modeMatrix) for (const hookEventName of ['PreToolUse', 'PostToolUse']) {
  const input = { ...createWrite, hookEventName, toolCall: { name: 'write_file', args: modes } };
  const call = () => nativeContext.antigravityHookContext(JSON.stringify(input),
    hookEventName === 'PreToolUse' ? 'decision-gate' : 'session-snapshot',
    hookEventName === 'PreToolUse' ? ['write', hookEventName] : [hookEventName]);
  if (modes.Overwrite === true && modes.Append === true) assert.throws(call, /write_file argument\/step/);
  else { assert.equal(call().cwd, input.cwd); assert.deepEqual(native552Module.normalizeHostEvent(input).toolCall.args, modes); }
}
for (const foreign of [native552.replace('content: args.Content', 'content: "foreign"'),
  minimal552.next.replace('return normalizeAntigravityEvent(ev);', 'return ev;')]) {
  assert(patchSource(foreign).missing.length, 'unknown native behavior refuses exact retirement');
  assert.equal(reverseSource(foreign), foreign);
}
const priorAppendParser = await moduleOf(released219(nativeInput));
assert.throws(() => priorAppendParser.antigravityHookContext(JSON.stringify(appendWrite), 'decision-gate', ['write', 'PreToolUse']), /write_file argument\/step/);
const oldParser = await moduleOf(released216(nativeInput));
assert.throws(() => oldParser.antigravityHookContext(JSON.stringify(writeFile), 'decision-gate', ['write', 'PreToolUse']), /Unqualified Antigravity write-gate tool/);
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
  fs.symlinkSync(dir, path.join(dir, 'registered-home'), 'dir');
  fs.writeFileSync(path.join(dir, '.claude/plugins/installed_plugins.json'), JSON.stringify({ plugins: {
    'ruvnet-brain@ruvnet-brain': [{ installPath: path.join(dir, 'registered-home/registered'), version: '3.3.0' }],
  } }));
  const inspectRegistered = () => spawnSync(process.execPath, ['--input-type=module', '-e',
    `import {discover,preflight} from ${JSON.stringify(new URL('../lib/brain-antigravity-hook-contract/patcher.mjs', import.meta.url).href)};
    const files=discover(); console.log(JSON.stringify({files,qualification:preflight(files)}));`],
  { env: { ...process.env, RUFLO_SOURCE_PATCH_HOME: dir, RSP_RUVNET_BRAIN_HOME: path.join(dir, 'absent-active') }, encoding: 'utf8' });
  const inventory = inspectRegistered();
  assert.equal(inventory.status, 0, inventory.stderr);
  assert.equal(JSON.parse(inventory.stdout).files.length, 7, 'unselected inventory retains incomplete declared members');
  assert(JSON.parse(inventory.stdout).files.every(file => file.startsWith(registered + path.sep)),
    'registered ancestor alias resolves to the canonical plugin, retaining identity and selected member checks');
  assert.equal(JSON.parse(inventory.stdout).qualification.ok, false, 'selected activation still refuses missing members');
  fs.writeFileSync(path.join(registered, '.claude-plugin/plugin.json'), JSON.stringify({ name: 'ruvnet-brain', version: '3.3.1' }));
  assert.notEqual(inspectRegistered().status, 0, 'canonical alias cannot bypass the registered version identity');
  fs.writeFileSync(path.join(registered, '.claude-plugin/plugin.json'), JSON.stringify({ name: 'ruvnet-brain', version: '3.3.0' }));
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
  assert.equal(JSON.parse(activeInventory.stdout).files.length, 14, 'partial active shell cannot break unrelated inventory');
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
  const nativeWrite = { ...writeFile, cwd: paths.project, toolCall: { ...writeFile.toolCall,
    args: { ...writeFile.toolCall.args, Cwd: path.join(dir, 'foreign') } } };
  for (const [status, decision] of [[0, 'allow'], [2, 'deny']]) {
    r = run(patched, 'antigravity', 'decision-gate', ['write', 'PreToolUse'], nativeWrite, status,
      { FIXTURE_STDOUT: '', FIXTURE_STDERR: status ? 'existing policy denied\n' : '' });
    assert.equal(r.code, 0); assert.equal(JSON.parse(r.stdout).decision, decision);
    assert.equal(JSON.parse(r.stdout).permissionOverrides, undefined); assert.equal(JSON.parse(r.stdout).overwrite, undefined);
    assert.equal(r.calls.length, 1); assert.equal(r.calls[0].cwd, paths.project); assert.equal(r.calls[0].declared, paths.project);
    assert.equal(r.calls[0].payload.tool_input.content, writeFile.toolCall.args.Content);
    assert.equal(r.calls[0].payload.tool_input.Cwd, path.join(dir, 'foreign'));
  }
  const nativeAppend = { ...appendWrite, cwd: paths.project };
  for (const [status, decision] of [[0, 'allow'], [2, 'deny'], [7, undefined]]) {
    r = run(patched, 'antigravity', 'decision-gate', ['write', 'PreToolUse'], nativeAppend, status,
      { FIXTURE_STDOUT: '', FIXTURE_STDERR: status === 2 ? 'existing append policy denied\n' : '' });
    assert.equal(r.code, status === 7 ? 7 : 0); assert.equal(r.calls.length, 1);
    assert.deepEqual(r.calls[0].payload.toolCall.args, appendArgs);
    assert.equal(r.calls[0].payload.tool_input.Append, true);
    assert.equal(Object.hasOwn(r.calls[0].payload.tool_input, 'Overwrite'), false);
    assert.equal(r.calls[0].cwd, paths.project);
    if (decision) assert.equal(JSON.parse(r.stdout).decision, decision);
    else assert(!r.stdout.includes('"decision"'));
  }
  r = run(patched, 'antigravity', 'session-snapshot', ['PostToolUse'], { ...nativeAppend, hookEventName: 'PostToolUse', error: 'native append failed' });
  assert.equal(r.calls[0].payload.tool_response.is_error, true);
  assert.equal(antigravityHookContext(JSON.stringify({ ...nativeAppend, hookEventName: 'PostToolUse', error: 'native append failed' }), 'session-snapshot', ['PostToolUse']).eligible, false);
  for (const bad of [...malformedWrites.concat(malformedModes).map(value => ({ ...value, cwd: paths.project })),
    ...[undefined, 'relative', path.join(dir, 'absent')].map(cwd => ({ ...nativeWrite, cwd }))]) {
    r = run(patched, 'antigravity', 'decision-gate', ['write', 'PreToolUse'], bad);
    assert.equal(r.code, 1, r.stderr); assert.deepEqual(r.calls, [], 'malformed input refuses before native policy');
  }
  r = run(patched, 'antigravity', 'decision-gate', ['write', 'PreToolUse'], nativeWrite, 7);
  assert.equal(r.code, 7); assert.equal(r.stdout.includes('"decision"'), false);
  r = run(patched, 'antigravity', 'decision-gate', ['write', 'PreToolUse'], nativeWrite, 0, { FIXTURE_SIGNAL: '1' });
  assert.equal(r.code, 1); assert.equal(r.stdout.includes('"decision"'), false);
  r = run(patched, 'antigravity', 'session-snapshot', ['PostToolUse'], { ...nativeWrite, hookEventName: 'PostToolUse' });
  assert.equal(r.code, 0, r.stderr); assert.deepEqual(JSON.parse(r.stdout), {});
  assert.equal(r.calls[0].payload.tool_response, undefined, 'documented Post envelope is not a result receipt');
  r = run(patched, 'antigravity', 'session-snapshot', ['PostToolUse'], { ...nativeWrite, hookEventName: 'PostToolUse' }, 7);
  assert.equal(r.code, 7, 'Post body failure is not converted to successful empty JSON');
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
