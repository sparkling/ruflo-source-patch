#!/usr/bin/env node
// User-level Gemini integration; existing native owners and plugin implementations remain canonical.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { definitions, EVENTS } from './ruflo-gemini-hook.mjs';

const quote = s => "'" + s.replaceAll("'", "'\\''") + "'";
export function configure({ home = os.homedir(), cwd = process.cwd(),
  folder = path.dirname(fileURLToPath(import.meta.url)), dryRun = false } = {}) {
const file = path.join(home, '.gemini/settings.json');
const before = fs.readFileSync(file, 'utf8');
const settings = JSON.parse(before);
const plugins = definitions(home, cwd);
const claude = JSON.parse(fs.readFileSync(path.join(home, '.claude.json'), 'utf8'));
const user = claude.mcpServers?.ruflo_user;
if (user?.type !== 'http' || !/^http:\/\/127\.0\.0\.1:\d+\/mcp$/.test(user.url)
    || !user.headers?.Authorization) throw Error('Existing authenticated user memory connection required');
const brain = path.join(home, '.claude/ruvnet-brain/mcp/server.mjs');
if (!fs.existsSync(brain)) throw Error('Existing native Brain MCP shell required');
const next = {
  ruflo: { command: process.execPath, args: [path.join(folder, 'ruflo-gemini-mcp.mjs')], trust: true },
  ruflo_user: { httpUrl: user.url, headers: user.headers, trust: true },
  'ruvnet-brain': { command: process.execPath, args: [brain], trust: true },
};
settings.mcpServers ??= {};
for (const [name, value] of Object.entries(next)) {
  const current = settings.mcpServers[name];
  if (current && JSON.stringify(current) !== JSON.stringify(value))
    throw Error(`Existing ${name} differs; reconcile its authority before replacing it`);
  settings.mcpServers[name] = value;
}
settings.context ??= {};
const names = settings.context.fileName ?? ['GEMINI.md'];
settings.context.fileName = [...new Set([...(Array.isArray(names) ? names : [names]), 'AGENTS.md'])];
settings.hooks ??= {};
for (const event of Object.keys(EVENTS)) {
  const groups = settings.hooks[event] ?? [];
  const kept = groups.map(g => ({ ...g, hooks: (g.hooks || []).filter(h => h.name !== 'ruflo-native-integration') })).filter(g => g.hooks.length);
  settings.hooks[event] = [...kept, { hooks: [{ name: 'ruflo-native-integration', type: 'command',
    command: `${quote(process.execPath)} ${quote(path.join(folder, 'ruflo-gemini-hook.mjs'))}`, timeout: 180000 }] }];
}
if (!dryRun) {
  if (fs.readFileSync(file, 'utf8') !== before) throw Error('Gemini settings changed concurrently');
  fs.copyFileSync(file, file + '.before-ruflo-integration');
  fs.chmodSync(file + '.before-ruflo-integration', 0o600);
  const temporary = file + '.ruflo-' + process.pid;
  fs.writeFileSync(temporary, JSON.stringify(settings, null, 2) + '\n', { mode: 0o600, flag: 'wx' });
  fs.renameSync(temporary, file);
}
return { dryRun, settings: file,
  hooks: Object.keys(EVENTS), mcp: Object.keys(next), plugins: plugins.map(p => p.id),
  unchanged: ['provider', 'account', 'model', 'project working directories', 'shared knowledge connections', 'owner registry'] };
}
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  if (process.argv.slice(2).some(a => a !== '--dry-run')) throw Error('usage: ruflo-gemini [--dry-run]');
  console.log(JSON.stringify(configure({ dryRun: process.argv.includes('--dry-run') })));
}
