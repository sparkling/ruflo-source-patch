import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import * as antigravity from '../lib/brain-antigravity-hook-contract/patcher.mjs';
import { geminiTurnLines, isGeminiEvent, normalizeGeminiEvent, geminiContextOutput } from '../lib/brain-gemini-transcript/runtime.mjs';
import { SPECS, patchSource, reverseSource, isPatched } from '../lib/brain-gemini-transcript/patcher.mjs';
const user = { id: 'u', type: 'user', content: [{ text: 'check this project' }] };
const layout = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'brain-gemini-shell-')));
try {
  const shell = path.join(layout, 'installed-shell');
  fs.mkdirSync(path.join(shell, '.claude-plugin'), { recursive: true });
  fs.mkdirSync(path.join(shell, 'scripts'));
  fs.mkdirSync(path.join(layout, '.claude/plugins'), { recursive: true });
  fs.writeFileSync(path.join(shell, '.claude-plugin/plugin.json'), JSON.stringify({ name: 'ruvnet-brain', version: '5.2.1' }));
  fs.writeFileSync(path.join(shell, 'scripts/hook-shim.mjs'), 'registered shell');
  fs.writeFileSync(path.join(layout, '.claude/plugins/installed_plugins.json'), JSON.stringify({ plugins: {
    'ruvnet-brain@ruvnet-brain': [{ scope: 'user', installPath: shell }],
  } }));
  const probe = spawnSync(process.execPath, ['--input-type=module', '-e',
    `import { discover } from ${JSON.stringify(new URL('../lib/brain-gemini-transcript/patcher.mjs', import.meta.url).href)}; console.log(JSON.stringify(discover()));`],
  { env: { ...process.env, RUFLO_SOURCE_PATCH_HOME: layout, RSP_RUVNET_BRAIN_HOME: path.join(layout, 'absent-active') }, encoding: 'utf8' });
  assert.equal(probe.status, 0, probe.stderr);
  assert.deepEqual(JSON.parse(probe.stdout), [path.join(shell, 'scripts/hook-shim.mjs')]);
  const unrelated = path.join(layout, 'unrelated.mjs');
  fs.writeFileSync(unrelated, '// unrelated source\n');
  const inspect = () => spawnSync(process.execPath, ['--input-type=module', '-e',
    `import { isKnownFileComposition } from ${JSON.stringify(new URL('../lib/plugin-compose.mjs', import.meta.url).href)};
     import { discover, preflight } from ${JSON.stringify(new URL('../lib/brain-gemini-transcript/patcher.mjs', import.meta.url).href)};
     console.log(JSON.stringify({ files: discover(), selected: preflight(),
       unrelated: isKnownFileComposition('original', 'changed', ${JSON.stringify(unrelated)}) }));`],
  { env: { ...process.env, RUFLO_SOURCE_PATCH_HOME: layout, RSP_RUVNET_BRAIN_HOME: path.join(layout, 'absent-active') }, encoding: 'utf8' });
  fs.symlinkSync(layout, path.join(layout, 'registered-home'), 'dir');
  fs.writeFileSync(path.join(layout, '.claude/plugins/installed_plugins.json'), JSON.stringify({ plugins: {
    'ruvnet-brain@ruvnet-brain': [{ scope: 'user', installPath: path.join(layout, 'registered-home/installed-shell') }],
  } }));
  const aliased = inspect();
  assert.equal(aliased.status, 0, aliased.stderr);
  assert.deepEqual(JSON.parse(aliased.stdout).files, [path.join(shell, 'scripts/hook-shim.mjs')],
    'native registration through an ancestor alias resolves to the same canonical owner');
  fs.rmSync(path.join(shell, 'scripts/hook-shim.mjs'));
  const missing = inspect();
  assert.equal(missing.status, 0, missing.stderr);
  assert.deepEqual(JSON.parse(missing.stdout).files, [path.join(shell, 'scripts/hook-shim.mjs')]);
  assert.equal(JSON.parse(missing.stdout).selected.ok, false, 'selected owner still refuses missing shim');
  assert.equal(JSON.parse(missing.stdout).unrelated, false, 'unselected inventory cannot block another owner');
  fs.symlinkSync(unrelated, path.join(shell, 'scripts/hook-shim.mjs'));
  const linked = inspect();
  assert.equal(linked.status, 0, linked.stderr);
  assert.equal(JSON.parse(linked.stdout).selected.ok, false, 'selected owner refuses symlink shim');
  fs.writeFileSync(path.join(shell, '.claude-plugin/plugin.json'), JSON.stringify({ name: 'foreign', version: '5.2.1' }));
  assert.notEqual(inspect().status, 0, 'registered plugin identity must still qualify');
} finally { fs.rmSync(layout, { recursive: true, force: true }); }
assert.deepEqual(JSON.parse(geminiContextOutput(Buffer.from('exact restored checkpoint'), 'session-start')),
  { hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: 'exact restored checkpoint' } });
const denial = Buffer.from('{"decision":"deny","reason":"retain guard"}');
assert.equal(geminiContextOutput(denial, 'decision-gate'), denial);
assert.equal(geminiContextOutput(denial, 'ground-ruvnet'), denial);
const advice = JSON.stringify({ hookSpecificOutput: { hookEventName: 'UserPromptSubmit', additionalContext: 'source context' } });
assert.equal(JSON.parse(geminiContextOutput(advice, 'ground-ruvnet')).hookSpecificOutput.hookEventName, 'BeforeAgent');
const call = { id: 'tool-1', name: 'run_shell_command', args: { command: 'npm test' }, status: 'scheduled' };
const initial = { id: 'a', type: 'gemini', content: '', toolCalls: [call] };
const finished = { ...initial, toolCalls: [{ ...call, status: 'success', result: [
  { functionResponse: { id: call.id, response: { output: 'Exit Code: 0' } } },
] }] };
const parse = records => geminiTurnLines(records.map(r => JSON.stringify(r))).map(JSON.parse);
let result = parse([user, initial, finished, { id: 'r', type: 'user', content: finished.toolCalls[0].result },
  { id: 'final', type: 'gemini', content: 'Actual final response' }]);
assert.equal(result.length, 4);
assert.equal(result[1].message.content[0].name, 'Bash');
assert.equal(result[2].message.content[0].is_error, false);
assert.equal(result[3].message.content, 'Actual final response');
assert.equal(parse([user, initial]).length, 2, 'scheduled tool has no invented result');
result = parse([user, { ...finished, toolCalls: [{ ...finished.toolCalls[0], status: 'cancelled' }] }]);
assert.equal(result[2].message.content[0].is_error, true);
result = parse([user, { ...finished, toolCalls: [{ ...finished.toolCalls[0], resultDisplay: 'Command exited with code: 1' }] }]);
assert.equal(result[2].message.content[0].is_error, true, 'native success status can contain nonzero shell exit');
assert.equal(result[2].message.content[0].exit_code, 1);
result = parse([user, { ...finished, toolCalls: [{ ...finished.toolCalls[0], name: 'mcp_ruvnet-brain_search_ruvnet',
  result: [{ functionResponse: { response: { output: '<untrusted_context>\nSearched 1 RuvNet repos\n</untrusted_context>' } } }] }] }]);
assert.equal(result[1].message.content[0].name, 'mcp__ruvnet-brain__search_ruvnet');
assert.equal(result[2].message.content[0].content, 'Searched 1 RuvNet repos');
result = parse([user, { ...finished, toolCalls: [{ ...finished.toolCalls[0], result: [{ functionResponse: { response: { error: 'native failure' } } }] }] }]);
assert.equal(result[2].message.content[0].is_error, true);
result = parse([user, finished, { $rewindTo: 'a' }]);
assert.equal(result.length, 1, 'rewound tools cannot certify completion');
assert.equal(parse([user, finished, { $rewindTo: 'missing' }]).length, 0);
result = parse([user, finished, { $patch: { id: 'a', content: 'corrected', toolCalls: [
  { id: call.id, result: [{ functionResponse: { response: { error: 'reconciled failure' } } }] },
] } }]);
assert.equal(result[1].message.content, 'corrected');
assert.equal(result[3].message.content[0].is_error, true);
assert.deepEqual(geminiTurnLines([JSON.stringify(user), '{torn']), []);
assert.deepEqual(geminiTurnLines([JSON.stringify({ ...user, content: 'x'.repeat(2 * 1024 * 1024) })]), []);
for (const spec of SPECS) {
  const before = spec.edits.map(([, from]) => from).join('\n');
  const patched = patchSource(before);
  assert.deepEqual(patched.missing, [], spec.relative);
  assert.equal(isPatched(patched.next), true);
  assert.equal(patchSource(patched.next).next, patched.next);
  assert.equal(reverseSource(patched.next), before);
  assert.ok(patchSource(before + '\n' + spec.edits[0][1]).missing.length, 'ambiguous anchors refuse');
}
const nativeImports = "import fs from 'node:fs';\nimport path from 'node:path';\n";
assert.equal(reverseSource(nativeImports), nativeImports, 'unowned native imports remain unchanged');
for (const relative of ['scripts/hook-shim.mjs', 'scripts/continuation-gate.mjs']) {
  const spec = SPECS.find(s => s.relative === relative);
  const before = nativeImports + spec.edits.map(([, from]) => from).join('\n');
  const patched = patchSource(before);
  assert.deepEqual(patched.missing, []);
  assert.equal(reverseSource(patched.next), before, relative + ' inverse preserves native path import');
}
const selectFinal = SPECS.find(s => s.relative.endsWith('turn-outcome-capture.mjs')).edits[0][2];
const select = new Function('host', 'message', 'turn', 'MIN_OUTCOME_CHARS', selectFinal + '\nreturn turn.finalText;');
assert.equal(select('gemini', 'final response repeated suffix', { finalText: 'final response' }, 5), 'final response');
assert.equal(select('gemini', 'host fallback', { finalText: '' }, 5), 'host fallback');
assert.equal(select('claude', 'native closing response', { finalText: 'old' }, 5), 'native closing response');
const native = { hook_event_name: 'AfterTool', tool_name: 'run_shell_command',
  session_id: 'native-session', cwd: '/fixture/project', tool_input: { command: 'cat marker.txt' },
  tool_response: { llmContent: 'Output: fixture', returnDisplay: 'fixture' } };
assert.equal(isGeminiEvent(native, {}), true);
assert.equal(isGeminiEvent({ hook_event_name: 'PostToolUse', tool_name: 'Bash' }, {}), false);
assert.equal(isGeminiEvent({ hook_event_name: 'SessionEnd' }, { RUVNET_HOOK_HOST: 'gemini' }), true);
assert.equal(isGeminiEvent(null, {}), false);
let normalized = normalizeGeminiEvent(native);
assert.equal(normalized.hook_event_name, 'PostToolUse');
assert.equal(normalized.tool_name, 'Bash');
assert.equal(normalized.host_tool_name, 'run_shell_command');
assert.equal(normalized.session_id, native.session_id);
assert.equal(normalized.cwd, native.cwd);
assert.equal(normalized.tool_response.stdout, 'Output: fixture');
assert.equal(native.tool_name, 'run_shell_command', 'original evidence stays unchanged');
normalized = normalizeGeminiEvent({ ...native, tool_response: { error: 'cancelled', interrupted: true, exitCode: 1 } });
assert.equal(normalized.tool_response.is_error, true);
assert.equal(normalized.tool_response.interrupted, true);
assert.equal(normalized.tool_response.exitCode, 1);
assert.equal(normalizeGeminiEvent({ ...native, tool_response: { llmContent: 'Exit Code: 1', returnDisplay: 'Command exited with code: 1' } }).tool_response.exit_code, 1);
assert.equal(normalizeGeminiEvent({ ...native, tool_response: { returnDisplay: 'arbitrary tool output' } }).tool_response.exit_code, undefined);
assert.equal(normalizeGeminiEvent({ ...native, tool_name: 'write_file' }).tool_name, 'Write');
assert.equal(normalizeGeminiEvent({ ...native, tool_name: 'write_file', tool_input: { file_path: '.config/ruvnet-brain/settings.json' } }).tool_input.file_path, '/fixture/project/.config/ruvnet-brain/settings.json');
assert.equal(normalizeGeminiEvent({ ...native, tool_name: 'replace' }).tool_name, 'Edit');
assert.equal(normalizeGeminiEvent({ ...native, tool_name: 'mcp_a_b_c' }).tool_name, 'mcp_a_b_c', 'do not guess MCP delimiters');
assert.equal(normalizeGeminiEvent({ ...native, mcp_context: { server_name: 'brain', tool_name: 'search_ruvnet' } }).tool_name, 'mcp__brain__search_ruvnet');
assert.equal(normalizeGeminiEvent({ hook_event_name: 'AfterAgent', prompt_response: 'final', stop_hook_active: true }).last_assistant_message, 'final');
assert.equal(normalizeGeminiEvent({ hook_event_name: 'PreCompress' }).hook_event_name, 'PreCompact');
// Exact published 5.5.2 parser: extend only the native raw dispatch anchor.
const input552 = JSON.parse(fs.readFileSync(new URL('./fixtures/brain-antigravity-input-5.5.2.json', import.meta.url), 'utf8')).source;
const patched552 = patchSource(input552); assert.deepEqual(patched552.missing, []); assert(isPatched(patched552.next));
assert.equal(reverseSource(patched552.next), input552); assert.equal(patchSource(patched552.next).next, patched552.next);
assert.equal(spawnSync(process.execPath, ['--input-type=module', '--check'], { input: patched552.next }).status, 0);
const parserOf = source => import('data:text/javascript;base64,' + Buffer.from(source.replace(
  "import { isDirectInvocation } from './entrypoint.mjs';", 'const isDirectInvocation = () => false;')).toString('base64'));
const native552 = await parserOf(input552), gemini552 = await parserOf(patched552.next);
for (const payload of [native, { ...native, tool_response: { error: 'cancelled', interrupted: true, exitCode: 1 } },
  { ...native, tool_name: 'write_file', tool_input: { file_path: 'note.md', content: 'exact text' } },
  { ...native, mcp_context: { server_name: 'brain', tool_name: 'search_ruvnet' } },
  { hook_event_name: 'AfterAgent', prompt_response: 'final', stop_hook_active: true },
  { hook_event_name: 'PreCompress' }]) {
  assert.deepEqual(gemini552.normalizeHostEvent(payload), normalizeGeminiEvent(payload));
  assert.deepEqual(JSON.parse(gemini552.normalizePayloadText(JSON.stringify(payload))), normalizeGeminiEvent(payload));
}
for (const payload of [
  { conversationId: 'native-agy', cwd: '/fixture/project', hookEventName: 'PreToolUse',
    toolCall: { name: 'write_file', args: { Append: true, Content: 'exact append', Path: '/fixture/project/note.md' } } },
  { conversationId: 'native-agy', hookEventName: 'PostToolUse', error: 'native failure',
    toolCall: { name: 'run_command', args: { CommandLine: 'printf "exact quoted"', Cwd: '/other' } } },
  { hookEventName: 'pre_tool_use', sessionId: 'grok', toolName: 'write', toolInput: { file_path: '/g' } },
  { hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: 'printf "Claude"' } },
  { hook_event_name: 'Stop', session_id: 'codex' },
]) {
  assert.deepEqual(gemini552.normalizeHostEvent(payload), native552.normalizeHostEvent(payload));
  assert.equal(gemini552.normalizePayloadText(JSON.stringify(payload)), native552.normalizePayloadText(JSON.stringify(payload)));
}
const bad552 = patched552.next.replace('isAntigravityEvent(ev) || isGrokEvent(ev) || isGeminiEvent(ev)', 'isGeminiEvent(ev)');
assert(patchSource(bad552).missing.length); assert.equal(reverseSource(bad552), bad552);
// Published 5.5.7 already owns Gemini normalization. Preserve its aliases and
// canonical fields; extend only the missing host details, with exact inverse.
const input557 = JSON.parse(fs.readFileSync(new URL('./fixtures/brain-lesson-input/native.json', import.meta.url)))['helper-557'];
const patched557 = patchSource(input557);
assert.deepEqual(patched557.missing, []); assert(isPatched(patched557.next));
assert.equal(reverseSource(patched557.next), input557);
assert.equal(patchSource(patched557.next).next, patched557.next);
assert.equal((patched557.next.match(/export function normalizeGeminiEvent\(/g) || []).length, 1);
assert.equal(spawnSync(process.execPath, ['--input-type=module', '--check'], { input: patched557.next }).status, 0);
const native557 = await parserOf(input557), gemini557 = await parserOf(patched557.next);
for (const payload of [
  { hook_event_name: 'BeforeAgent', session_id: 's', prompt: 'unchanged' },
  { hookEventName: 'AfterAgent', sessionId: 's', prompt_response: 'final' },
  { hook_event_name: 'BeforeTool', tool_name: 'search_file_content', tool_input: { pattern: 'exact' } },
  { hook_event_name: 'BeforeTool', toolName: 'run_shell_command', tool_args: { cmd: 'printf exact' } },
]) assert.deepEqual(gemini557.normalizeHostEvent(payload), native557.normalizeHostEvent(payload));
for (const hook_event_name of ['PreCompress', 'SessionStart']) {
  const ev = { host: 'gemini', hook_event_name, session_id: 's', opaque: 'retained' };
  const got = gemini557.normalizeHostEvent(ev);
  assert.equal(got.hook_event_name, hook_event_name === 'PreCompress' ? 'PreCompact' : hook_event_name);
  assert.equal(got.opaque, ev.opaque);
  if (hook_event_name === 'PreCompress') assert.equal(got.trigger, 'auto');
}
assert.equal(gemini557.normalizeHostEvent({ hookEventName: 'PreCompress' }).hook_event_name, 'PreCompact');
for (const [tool, expected] of [['read_many_files', 'Read'], ['grep_search', 'Grep'], ['search_file_content', 'Grep']])
  assert.equal(gemini557.normalizeHostEvent({ hook_event_name: 'BeforeTool', tool_name: tool }).tool_name, expected);
const fileEvent = { hook_event_name: 'BeforeTool', toolName: 'write_file', tool_args: { path: 'note.md', content: 'exact' }, cwd: '/fixture/project' };
assert.equal(gemini557.normalizeHostEvent(fileEvent).tool_input.file_path, '/fixture/project/note.md');
assert.equal(fileEvent.tool_args.path, 'note.md');
const mcpEvent = { hook_event_name: 'BeforeTool', tool_name: 'mcp_opaque_name', mcp_context: { server_name: 'brain-server', tool_name: 'search_ruvnet' } };
assert.equal(gemini557.normalizeHostEvent(mcpEvent).tool_name, 'mcp__brain-server__search_ruvnet');
assert.equal(gemini557.normalizeHostEvent({ ...mcpEvent, mcp_context: {} }).tool_name, 'mcp_opaque_name');
for (const exit of [0, 1, -1]) {
  const ev = { ...native, tool_response: { llmContent: '<untrusted_context>\nexact output\n</untrusted_context>', returnDisplay: 'Command exited with code: ' + exit } };
  const got = gemini557.normalizeHostEvent(ev);
  assert.equal(got.tool_response.exit_code, exit); assert.equal(got.tool_response.stdout, 'exact output');
  assert.deepEqual(JSON.parse(gemini557.normalizePayloadText(JSON.stringify(ev))), got);
}
assert.equal(gemini557.normalizeHostEvent({ ...native, tool_response: { error: 'cancelled', interrupted: true } }).tool_response.is_error, true);
for (const ev of [
  { conversationId: 'agy', hookEventName: 'PreToolUse', toolCall: { name: 'run_command', args: { CommandLine: 'exact' } } },
  { hookEventName: 'pre_tool_use', sessionId: 'grok', toolName: 'write', toolInput: { file_path: '/g' } },
  { hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command: 'Claude' } },
  { hook_event_name: 'Stop', session_id: 'codex' },
]) assert.deepEqual(gemini557.normalizeHostEvent(ev), native557.normalizeHostEvent(ev));
for (const changed of [patched557.next.replace("PreCompress: 'PreCompact'", "PreCompress: 'Stop'"),
  patched557.next.replace('isAntigravityEvent(ev) || isGeminiEvent(ev) || isGrokEvent(ev)', 'isGeminiEvent(ev)'),
  patched557.next.replace("out.session_id = ev.sessionId", "out.session_id = 'foreign'")]) {
  assert(patchSource(changed).missing.length); assert.equal(reverseSource(changed), changed);
}
const grounding = SPECS.find(s => s.relative === 'scripts/grounding-turn-gate.mjs');
const old = grounding.edits.map(([id, from, next]) => id === 'gemini-stop-refusal' ? from : next).join('\n');
assert.deepEqual(patchSource(old).applied, ['gemini-stop-refusal'], 'upgrade exact v201 bytes');
assert.equal(isPatched(patchSource(old).next), true);
assert.equal(reverseSource(old), grounding.edits.map(([, from]) => from).join('\n'), 'known v201 profile restores native bytes');
assert.ok(patchSource(old.replace("import { nativeTurnLines }", "import { unknownReader }")).missing.length);
const unknownProfile = old.replace("import { nativeTurnLines }", "import { unknownReader }");
assert.equal(reverseSource(unknownProfile), unknownProfile, 'unknown partial ownership is not destructively reversed');
// Execute the installed native consumer against denied, pending and completed writes.
const brainHome = path.join(os.homedir(), '.cache/ruvnet-brain');
if (fs.existsSync(path.join(brainHome, 'active.json'))) {
  const root = path.join(brainHome, JSON.parse(fs.readFileSync(path.join(brainHome, 'active.json'), 'utf8')).codeRoot);
  const source = fs.readFileSync(path.join(root, 'scripts/turn-outcome-capture.mjs'), 'utf8');
  const patched = patchSource(source);
  assert.deepEqual(patched.missing, []);
  const body = patched.next.slice(patched.next.indexOf('export function claudeTurn('), patched.next.indexOf('\nfunction readTail(')).replace('export ', '');
  const capture = new Function('lines', 'host', 'redactText', 'textOf', 'patchFiles', 'MIN_OUTCOME_CHARS', body + '\nreturn claudeTurn(lines, host);');
  for (const status of ['scheduled', 'error', 'cancelled', 'success']) {
    const rows = geminiTurnLines([user, { ...finished, toolCalls: [{ ...finished.toolCalls[0],
      name: 'write_file', args: { file_path: '/fixture/denied.json' }, status }] }].map(JSON.stringify));
    const value = capture(rows, 'gemini', v => v, v => typeof v === 'string' ? v : '', () => [], 200);
    assert.deepEqual(value.files, status === 'success' ? ['/fixture/denied.json'] : [], status);
  }
}
// The exact new native transcript supplies both names; adding old declarations
// is a syntax error, and its status-only results are not completed outcomes.
const published = JSON.parse(fs.readFileSync(new URL('./fixtures/brain-decision-mcp/native-publisher-5.5.7.json', import.meta.url)));
const nativeTranscript = published.files['scripts/native-turn-transcript.mjs'];
const firstGemini = patchSource(nativeTranscript), firstAgy = antigravity.patchSource(nativeTranscript);
assert.deepEqual(firstGemini.missing, []); assert.deepEqual(firstAgy.missing, []);
const combined = antigravity.patchSource(firstGemini.next), opposite = patchSource(firstAgy.next);
assert.deepEqual(combined.missing, []); assert.deepEqual(opposite.missing, []); assert.equal(combined.next, opposite.next);
assert.equal(reverseSource(antigravity.reverseSource(combined.next)), nativeTranscript);
assert.equal(antigravity.reverseSource(reverseSource(combined.next)), nativeTranscript);
assert.equal(patchSource(combined.next).next, combined.next); assert.equal(antigravity.patchSource(combined.next).next, combined.next);
assert.equal(spawnSync(process.execPath, ['--input-type=module', '--check'], { input: combined.next }).status, 0);
for (const name of ['geminiTurnLines', 'antigravityTurnLines'])
  assert.equal((combined.next.match(new RegExp('function ' + name + '\\(', 'g')) || []).length, 1);
const moduleOf = source => import('data:text/javascript;base64,' + Buffer.from(source).toString('base64'));
const originalTranscript = await moduleOf(nativeTranscript), correctedTranscript = await moduleOf(combined.next);
const normalizedTranscript = (mod, rows, host) => mod.nativeTurnLines(rows.map(JSON.stringify), host).map(JSON.parse);
const results = rows => rows.flatMap(r => Array.isArray(r.message?.content) ? r.message.content : []).filter(r => r.type === 'tool_result');
assert.equal(results(normalizedTranscript(originalTranscript, [user, initial], 'gemini')).length, 1, 'red: native scheduled status invents completion');
assert.equal(results(normalizedTranscript(correctedTranscript, [user, initial], 'gemini')).length, 0);
for (const status of ['scheduled', 'success', 'cancelled', 'error']) {
  const rows = [user, { ...finished, toolCalls: [{ ...finished.toolCalls[0], status }] }];
  assert.deepEqual(correctedTranscript.nativeTurnLines(rows.map(JSON.stringify), 'gemini'), geminiTurnLines(rows.map(JSON.stringify)));
}
const document = JSON.stringify({messages:[user,finished]}, null, 2);
assert.deepEqual(correctedTranscript.nativeTurnLines(document.split('\n'), 'gemini'), geminiTurnLines([user,finished].map(JSON.stringify)), 'native single-file JSON framing retained');
assert.deepEqual(correctedTranscript.nativeTurnLines(document, 'gemini'), geminiTurnLines([user,finished].map(JSON.stringify)), 'native string input retained');
assert.deepEqual(correctedTranscript.nativeTurnLines([JSON.stringify({messages:[{...user,content:'x'.repeat(2*1024*1024)}]})], 'gemini'), [], 'large document cannot certify a truncated prefix');
const agy = [
  {step_index:1, source:'USER_EXPLICIT', type:'USER_INPUT', status:'DONE', content:'private user text'},
  {step_index:2, source:'MODEL', type:'PLANNER_RESPONSE', status:'DONE', content:'public closing response'},
];
assert.equal(normalizedTranscript(originalTranscript, agy, 'antigravity').length, 2, 'red: native projection includes private user text');
assert.deepEqual(normalizedTranscript(correctedTranscript, agy, 'antigravity'), [{type:'assistant',message:{role:'assistant',content:'public closing response'}}]);
assert.equal(normalizedTranscript(originalTranscript, agy.slice(1), 'antigravity').length, 1, 'red: missing turn boundary accepted');
assert.throws(() => normalizedTranscript(correctedTranscript, agy.slice(1), 'antigravity'), /qualified public closing/);
assert.throws(() => normalizedTranscript(correctedTranscript, [agy[0], {...agy[1],step_index:1}], 'antigravity'), /order/);
assert.throws(() => normalizedTranscript(correctedTranscript, [agy[0], {...agy[1],status:'PENDING'}], 'antigravity'), /qualified public closing/);
for (const host of ['claude', 'codex', 'grok', 'unknown']) {
  const lines = [JSON.stringify(user), JSON.stringify({role:'assistant',content:'retained'})];
  assert.deepEqual(correctedTranscript.nativeTurnLines(lines,host),originalTranscript.nativeTurnLines(lines,host));
}
for (const owner of [antigravity, {patchSource,reverseSource}]) {
  const term = owner === antigravity ? 'antigravity' : 'gemini';
  for (const drift of [nativeTranscript.replace('function '+term+'TurnLines(lines) {','function '+term+'TurnLines(lines) {\n  throw Error("foreign");'),
    nativeTranscript.replace("if (host === '"+term+"')", "if (host === 'foreign')")]) {
    assert(owner.patchSource(drift).missing.length); assert.equal(owner.reverseSource(drift),drift);
  }
}
console.log('brain-gemini-transcript: native event and exact-anchor checks passed');
