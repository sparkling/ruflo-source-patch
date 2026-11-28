import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { normalize, translate, dispatch, definitions, matches } from '../lib/dual/ruflo-gemini-hook.mjs';
import { configure } from '../lib/dual/ruflo-gemini.mjs';
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rsp-gemini-'));
const write = (f, v) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(v)); };
const cwd = path.join(root, 'project'); fs.mkdirSync(cwd);
const registry = { plugins: {} };
for (const id of ['ruflo-core@ruflo', 'ruvnet-brain@ruvnet-brain']) {
  const installPath = path.join(root, id);
  registry.plugins[id] = [{ scope: 'user', installPath }];
  write(path.join(installPath, 'hooks/hooks.json'), { hooks: { BeforeTool: [],
    PreToolUse: [{ matcher: 'Write', hooks: [{ type: 'command', command: id }] }],
    Stop: [{ hooks: [{ type: 'command', command: id }] }] } });
}
write(path.join(root, '.claude/plugins/installed_plugins.json'), registry);
write(path.join(root, '.claude/settings.json'), { enabledPlugins: { 'ruflo-core@ruflo': true, 'ruvnet-brain@ruvnet-brain': true } });
try {
  const base = { cwd, session_id: 'native-test-session', hook_event_name: 'BeforeTool' };
  assert.throws(() => normalize({ ...base, cwd: 'relative' }), /absolute/);
  assert.equal(normalize({ ...base, tool_name: 'write_file', tool_input: { file_path: 'a' } }).tool_name, 'Write');
  assert.equal(normalize({ ...base, tool_name: 'search', mcp_context: { server_name: 'ruvnet-brain', tool_name: 'search_ruvnet' } }).tool_name, 'mcp__ruvnet-brain__search_ruvnet');
  const failed = normalize({ ...base, hook_event_name: 'AfterTool', tool_name: 'run_shell_command', tool_response: { error: { message: 'failed' }, llmContent: 'failed' } });
  assert.equal(failed.tool_response.is_error, true);
  assert.equal(failed.tool_response.exit_code, undefined, 'failed execution is never normalized to exit 0');
  assert.equal(normalize({ ...base, hook_event_name: 'AfterAgent', prompt_response: 'actual final text' }).last_assistant_message, 'actual final text');
  assert.equal(matches('^(Write|Edit)$', { tool_name: 'Write' }), true);
  assert.equal(matches('startup|resume', { source: 'startup' }), true);
  assert.equal(translate('{"hookSpecificOutput":{"permissionDecision":"deny","permissionDecisionReason":"real guard"}}', 0).decision, 'deny');
  assert.deepEqual(translate('{"permission":"allow"}', 0), {}, 'advisory allow never bypasses Gemini permissions');
  assert.deepEqual(translate('native context', 0), { hookSpecificOutput: { additionalContext: 'native context' } });
  assert.equal(translate('', 2, 'blocked').reason, 'blocked');
  const calls = [];
  const result = dispatch({ ...base, tool_name: 'write_file' }, { home: root, env: {}, run: (command, options) => {
    calls.push({ command, options }); return { status: 2, stdout: '', stderr: '' };
  } });
  assert.equal(result.decision, 'deny'); assert.equal(calls.length, 1, 'denial stops later hooks');
  assert.equal(calls[0].options.cwd, cwd);
  assert.equal(calls[0].options.env.CLAUDE_PROJECT_DIR, cwd);
  assert.equal(calls[0].options.env.CLAUDE_SESSION_ID, base.session_id);
  assert.equal(calls[0].options.env.RUVNET_HOOK_HOST, 'gemini');
  assert.throws(() => dispatch({ ...base, tool_name: 'write_file' }, { home: root, run: () => ({ status: 1 }) }), /failed/);
  write(path.join(root, '.gemini/settings.json'), { model: { name: 'unchanged' }, mcpServers: {
    knowledge_ai_ba: { httpUrl: 'http://127.0.0.1:4392/mcp/ai-ba', trust: true } },
    hooks: { BeforeTool: [{ hooks: [{ name: 'existing', type: 'command', command: 'existing' }] }] } });
  write(path.join(root, '.claude.json'), { mcpServers: { ruflo_user: {
    type: 'http', url: 'http://127.0.0.1:19872/mcp', headers: { Authorization: 'Bearer fixture-only' } } } });
  write(path.join(root, '.claude/ruvnet-brain/mcp/server.mjs'), {});
  configure({ home: root, cwd, folder: '/stable/integration' });
  const configured = fs.readFileSync(path.join(root, '.gemini/settings.json'), 'utf8');
  const settings = JSON.parse(configured);
  assert.equal(settings.model.name, 'unchanged');
  assert.equal(settings.mcpServers.knowledge_ai_ba.httpUrl, 'http://127.0.0.1:4392/mcp/ai-ba');
  assert.equal(settings.hooks.BeforeTool[0].hooks[0].name, 'existing');
  assert.ok(settings.context.fileName.includes('AGENTS.md'));
  configure({ home: root, cwd, folder: '/stable/integration' });
  assert.equal(fs.readFileSync(path.join(root, '.gemini/settings.json'), 'utf8'), configured);
  settings.mcpServers.ruflo_user.httpUrl = 'http://127.0.0.1:9999/mcp';
  write(path.join(root, '.gemini/settings.json'), settings);
  assert.throws(() => configure({ home: root, cwd, folder: '/stable/integration' }), /reconcile/);
  write(path.join(cwd, '.claude/settings.json'), { enabledPlugins: { 'ruvnet-brain@ruvnet-brain': false } });
  assert.throws(() => definitions(root, cwd), /required/);
  assert.equal(translate('{"hookSpecificOutput":{"hookEventName":"Stop","additionalContext":"Finish the check"}}', 0, '', 'Stop').decision, 'deny');
  assert.equal(normalize({ ...base, transcript_path: '/native/transcript.jsonl' }).transcript_path, '/native/transcript.jsonl');
  console.log('ruflo-gemini: focused checks passed');
} finally { fs.rmSync(root, { recursive: true, force: true }); }
