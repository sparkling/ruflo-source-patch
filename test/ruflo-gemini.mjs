import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { configure, installedCommands, mergeHooks } from '../lib/dual/ruflo-gemini.mjs';
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rsp-gemini-'));
const write = (file, value) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify(value)); };
const registry = { plugins: {} };
for (const id of ['ruflo-core@ruflo', 'ruvnet-brain@ruvnet-brain']) {
  const installPath = path.join(root, id);
  registry.plugins[id] = [{ scope: 'user', installPath }];
  write(path.join(installPath, 'hooks/hooks.json'), { hooks: {
    PostToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: id }] }],
    PostToolUseFailure: [{ matcher: 'Bash', hooks: [{ type: 'command', command: id }] }],
    SessionStart: [{ matcher: 'startup|resume', hooks: [{ type: 'command', command: id + '-restore' }] }],
  } });
}
write(path.join(root, '.claude/plugins/installed_plugins.json'), registry);
write(path.join(root, '.claude/settings.json'), { enabledPlugins: { 'ruflo-core@ruflo': true, 'ruvnet-brain@ruvnet-brain': true } });
const original = { model: { name: 'unchanged' }, security: { trust: 'unchanged' },
  mcpServers: { ruflo: { command: '/native/node', args: ['/native/ruflo.js', 'mcp', 'start'] },
    knowledge_ai_ba: { httpUrl: 'http://127.0.0.1:4392/mcp/ai-ba', trust: true } },
  hooks: { BeforeTool: [{ hooks: [{ name: 'existing', type: 'command', command: 'existing' },
    { name: 'ruflo-native-integration', type: 'command', command: 'old-adapter' }] }] } };
write(path.join(root, '.gemini/settings.json'), original);
const invocations = [];
const migrate = (executable, argv, options) => {
  invocations.push({ executable, argv });
  assert.deepEqual(argv, ['hooks', 'migrate', '--from-claude']);
  const source = JSON.parse(fs.readFileSync(path.join(options.cwd, '.claude/settings.json')));
  assert.equal(source.hooks.PostToolUseFailure, undefined);
  write(path.join(options.cwd, '.gemini/settings.json'), { hooks: {
    AfterTool: source.hooks.PostToolUse,
    SessionStart: source.hooks.SessionStart,
    BeforeTool: [{ hooks: [{ type: 'command', command: 'inherited-user-hook' }] }],
  } });
  return { status: 0 };
};
try {
  configure({ home: root, gemini: '/native/gemini', run: migrate, dryRun: true });
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(root, '.gemini/settings.json'))), original);
  const result = configure({ home: root, gemini: '/native/gemini', run: migrate });
  const text = fs.readFileSync(path.join(root, '.gemini/settings.json'), 'utf8');
  const settings = JSON.parse(text);
  assert.equal(result.nativeCommandHooks, 6);
  assert.deepEqual(settings.hooks.SessionStart.map(g => g.matcher), ['startup', 'resume', 'startup', 'resume']);
  for (const key of ['model', 'security', 'mcpServers']) assert.deepEqual(settings[key], original[key]);
  assert.deepEqual(settings.hooks.BeforeTool[0].hooks.map(h => h.name), ['existing']);
  assert.equal(JSON.stringify(settings).includes('inherited-user-hook'), false);
  for (const group of settings.hooks.AfterTool) {
    assert.equal(group.hooks[0].env.RUVNET_HOOK_HOST, 'gemini');
    assert.ok(group.hooks[0].env.CLAUDE_PLUGIN_ROOT.startsWith(root));
    assert.ok(!group.hooks[0].command.includes('ruflo-gemini'));
  }
  configure({ home: root, gemini: '/native/gemini', run: migrate });
  assert.equal(fs.readFileSync(path.join(root, '.gemini/settings.json'), 'utf8'), text);
  assert.deepEqual(mergeHooks(settings, { AfterTool: settings.hooks.AfterTool, SessionStart: settings.hooks.SessionStart }), settings);
  assert.throws(() => configure({ home: root, run: () => ({ status: 1, stderr: 'fixture failure' }) }), /migration failed/);
  assert.equal(fs.readFileSync(path.join(root, '.gemini/settings.json'), 'utf8'), text);
  const plugin = path.join(root, 'ruflo-core@ruflo/hooks/hooks.json');
  const bad = JSON.parse(fs.readFileSync(plugin)); bad.hooks.PostToolUseFailure[0].hooks[0].command = 'unmatched guard'; write(plugin, bad);
  assert.throws(() => installedCommands(root), /Unmatched failure hook/);
  settings.mcpServers.ruflo.args = ['/old/ruflo-gemini-mcp.mjs']; write(path.join(root, '.gemini/settings.json'), settings);
  assert.throws(() => configure({ home: root, run: migrate }), /native Ruflo MCP/);
  assert.ok(invocations.every(i => i.executable === '/native/gemini'));
  console.log('ruflo-gemini: native migration, preservation and failure checks passed');
} finally { fs.rmSync(root, { recursive: true, force: true }); }
