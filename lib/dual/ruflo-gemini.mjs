#!/usr/bin/env node
// Installation only: Gemini migrates configuration and executes native plugin commands.
// This file is never a hook, MCP server, model executor or session dispatcher.
// Native installation scope: ruvnet/ruflo#5177; trigger migration: gemini-cli#30514.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const PREFIX = 'ruflo-native-command:';
const read = file => JSON.parse(fs.readFileSync(file, 'utf8'));
const groups = hooks => Object.values(hooks).flat();
const commands = hooks => groups(hooks).flatMap(g => g.hooks || []);

export function installedCommands(home) {
  const enabled = read(path.join(home, '.claude/settings.json')).enabledPlugins || {};
  const registry = read(path.join(home, '.claude/plugins/installed_plugins.json')).plugins || {};
  const plugins = [], modules = [];
  for (const [id, rows] of Object.entries(registry)) {
    if (!/^(ruflo[^@]*@ruflo|ruvnet-brain@ruvnet-brain)$/.test(id) || enabled[id] !== true) continue;
    const selected = rows.find(r => r.scope === 'user');
    if (!selected) continue;
    const root = selected.installPath;
    const file = path.join(root, 'hooks/hooks.json');
    if (!fs.existsSync(file)) continue;
    const manifest = read(file);
    if (manifest.modules?.length) modules.push(id);
    const hooks = structuredClone(manifest.hooks || {});
    if (!Object.keys(hooks).length) continue;
    for (const hook of commands(hooks)) {
      if (hook.type !== 'command' || typeof hook.command !== 'string') throw Error('Unsupported command hook in ' + id);
    }
    // Gemini emits AfterTool for both outcomes. The native Ruflo parser classifies them.
    for (const group of hooks.PostToolUseFailure || []) {
      if (!(hooks.PostToolUse || []).some(g => g.matcher === group.matcher
        && JSON.stringify(g.hooks) === JSON.stringify(group.hooks)))
        throw Error('Unmatched failure hook in ' + id + '; cannot omit it');
    }
    delete hooks.PostToolUseFailure;
    plugins.push({ id, root, hooks });
  }
  for (const id of ['ruflo-core@ruflo', 'ruvnet-brain@ruvnet-brain'])
    if (!plugins.some(p => p.id === id)) throw Error('Enabled user-level ' + id + ' required');
  return { plugins, modules };
}

export function mergeHooks(settings, migrated) {
  const result = structuredClone(settings);
  result.hooks ??= {};
  for (const [event, entries] of Object.entries(result.hooks)) {
    if (!Array.isArray(entries)) continue;
    result.hooks[event] = entries.map(g => ({ ...g, hooks: (g.hooks || []).filter(h =>
      h.name !== 'ruflo-native-integration' && !h.name?.startsWith(PREFIX)) })).filter(g => g.hooks.length);
  }
  for (const [event, entries] of Object.entries(migrated))
    result.hooks[event] = [...(result.hooks[event] || []), ...entries];
  return result;
}

export function configure({ home = os.homedir(), gemini = 'gemini', dryRun = false, run = spawnSync } = {}) {
  const file = path.join(home, '.gemini/settings.json');
  const before = fs.readFileSync(file, 'utf8');
  const settings = JSON.parse(before);
  if (JSON.stringify(settings.mcpServers?.ruflo || {}).includes('ruflo-gemini-mcp.mjs'))
    throw Error('Register the installed native Ruflo MCP with gemini mcp add before migrating hooks');
  const { plugins, modules } = installedCommands(home);
  const migrated = {};
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'ruflo-native-hook-migration-'));
  try {
    for (const plugin of plugins) {
      const cwd = path.join(directory, plugin.id);
      fs.mkdirSync(path.join(cwd, '.claude'), { recursive: true });
      fs.writeFileSync(path.join(cwd, '.claude/settings.json'), JSON.stringify({ hooks: plugin.hooks }));
      // Trust only this newly created administrative workspace for this settings operation.
      const result = run(gemini, ['hooks', 'migrate', '--from-claude'], { cwd, encoding: 'utf8', timeout: 30000,
        env: { ...process.env, GEMINI_CLI_TRUST_WORKSPACE: 'true' } });
      if (result.error || result.status !== 0) throw Error('Native Gemini migration failed for ' + plugin.id + ': ' + (result.error?.message || result.stderr));
      const outputFile = path.join(cwd, '.gemini/settings.json');
      if (!fs.existsSync(outputFile)) throw Error('Native migration produced no configuration: ' + result.stderr);
      const output = read(outputFile).hooks;
      // Migration includes inherited user hooks. Copy only this plugin's migrated commands.
      const owned = new Set(commands(plugin.hooks).map(h => h.command.replace(/\$CLAUDE_PROJECT_DIR/g, '$GEMINI_PROJECT_DIR')));
      for (const [event, entries] of Object.entries(output)) {
        if (!entries.length) continue;
        const selected = entries.map(g => ({ ...g, hooks: (g.hooks || []).filter(h => owned.has(h.command)) }))
          .filter(g => g.hooks.length).flatMap(g => {
            // Gemini trigger matchers are exact strings, unlike Claude's regex matchers.
            if (['SessionStart', 'SessionEnd', 'PreCompress', 'Notification'].includes(event)
              && /^[a-z]+(?:\|[a-z]+)+$/.test(g.matcher || ''))
              return g.matcher.split('|').map(matcher => ({ ...g, matcher, hooks: structuredClone(g.hooks) }));
            return [g];
          });
        for (const [index, group] of selected.entries()) {
          // This installed Brain matcher names Claude's MCP wire syntax; Gemini's is explicit.
          if (plugin.id === 'ruvnet-brain@ruvnet-brain' && group.matcher === '^(?:.*__)?search_ruvnet$')
            group.matcher = '^mcp_ruvnet-brain_search_ruvnet$';
          group.hooks.forEach((hook, number) => {
            hook.name = PREFIX + plugin.id + ':' + event + ':' + index + ':' + number;
            hook.env = { RUVNET_HOOK_HOST: 'gemini', CLAUDE_PLUGIN_ROOT: plugin.root };
          });
        }
        (migrated[event] ??= []).push(...selected);
      }
    }
    const next = JSON.stringify(mergeHooks(settings, migrated), null, 2) + '\n';
    if (!dryRun && next !== before) {
      if (fs.readFileSync(file, 'utf8') !== before) throw Error('Gemini settings changed concurrently');
      fs.writeFileSync(file + '.before-native-hooks-' + Date.now(), before, { mode: 0o600, flag: 'wx' });
      const temporary = file + '.native-' + process.pid;
      fs.writeFileSync(temporary, next, { mode: 0o600, flag: 'wx' });
      fs.renameSync(temporary, file);
    }
    return { dryRun, settings: file, nativeCommandHooks: commands(migrated).length,
      uniqueNativeCommands: new Set(commands(migrated).map(h => h.command)).size,
      plugins: plugins.map(p => p.id), claudeOnlyModules: modules,
      unchanged: ['MCP registrations', 'permissions', 'models', 'credentials', 'project owners', 'conversations'] };
  } finally { fs.rmSync(directory, { recursive: true, force: true }); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  if (process.argv.slice(2).some(a => a !== '--dry-run')) throw Error('usage: ruflo-gemini [--dry-run]');
  console.log(JSON.stringify(configure({ dryRun: process.argv.includes('--dry-run') })));
}
