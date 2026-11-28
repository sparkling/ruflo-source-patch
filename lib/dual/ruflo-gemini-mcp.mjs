#!/usr/bin/env node
// Resolve the current installed native Ruflo plugin; never freeze a version or select another store.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
const home = os.homedir();
const registry = JSON.parse(fs.readFileSync(path.join(home, '.claude/plugins/installed_plugins.json'), 'utf8'));
const cwd = fs.realpathSync(process.cwd());
const rows = registry.plugins?.['ruflo-core@ruflo'] || [];
const installed = rows.find(r => r.scope === 'project' && r.projectPath === cwd) || rows.find(r => r.scope === 'user');
if (!installed) throw Error('Installed native Ruflo core plugin required');
const env = { ...process.env, CLAUDE_PLUGIN_ROOT: installed.installPath,
  CLAUDE_PROJECT_DIR: cwd, CLAUDE_FLOW_CWD: cwd, CLAUDE_FLOW_MCP_TRANSPORT: 'stdio' };
// Inherited pins from another host are not this project's configured authority.
// An explicit caller pin is rejected rather than silently redirected.
if (env.CLAUDE_FLOW_DB_PATH) throw Error('Project Ruflo connection cannot inherit an explicit database pin');
const child = spawn(process.execPath, [path.join(installed.installPath, 'scripts/mcp-launch.cjs')], { cwd, env, stdio: 'inherit' });
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => child.kill(signal));
child.on('error', e => { console.error(e.message); process.exitCode = 1; });
child.on('exit', (code, signal) => { process.exitCode = code ?? (signal ? 1 : 0); });
