import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'rsp-discovery-'));
process.env.RUFLO_SOURCE_PATCH_HOME = sandbox;
process.env.RUFLO_NPX_ROOT = path.join(sandbox, 'npx');
process.env.RUFLO_GLOBAL_ROOT = path.join(sandbox, 'global');
const { discover } = await import('../lib/cwd/package-discovery.mjs');
function pkg(root, name) {
  fs.mkdirSync(root, { recursive: true });
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name }));
  return path.join(root, 'package.json');
}
try {
  const nm = path.join(process.env.RUFLO_NPX_ROOT, 'fixture', 'node_modules');
  const hoisted = pkg(path.join(nm, '@claude-flow/cli'), '@claude-flow/cli');
  const wrapper = path.join(nm, 'ruflo');
  pkg(wrapper, 'ruflo');
  const nestedRoot = path.join(wrapper, 'node_modules/@claude-flow/cli');
  const nested = pkg(nestedRoot, '@claude-flow/cli');
  const dependency = pkg(path.join(nestedRoot, 'node_modules/agentdb'), 'agentdb');
  const global = pkg(path.join(process.env.RUFLO_GLOBAL_ROOT,
    'ruflo/node_modules/@claude-flow/cli'), '@claude-flow/cli');
  pkg(path.join(nm, 'unrelated/node_modules/@claude-flow/cli'), '@claude-flow/cli');
  assert.deepEqual(new Set(discover(['@claude-flow', 'cli', 'package.json'])),
    new Set([hoisted, nested, global]), 'cover both wrapper-selected and hoisted CLI copies only');
  assert.ok(discover(['agentdb', 'package.json']).includes(dependency),
    'nested CLI native dependencies must also be inventoried');
  const separate = path.join(sandbox, '.local/lib/node_modules');
  const gemini = path.join(separate, '@google/gemini-cli');
  pkg(gemini, '@google/gemini-cli');
  const chunk = path.join(gemini, 'bundle/chunk-ONE.js');
  fs.mkdirSync(path.dirname(chunk));
  fs.writeFileSync(chunk, [
    'async function cleanupExpiredSessions(config, settings) {',
    'var McpClientManager = class {', 'var ChatCompressionService = class {',
  ].join('\n'));
  const check = (expected, override = '') => execFileSync(process.execPath, ['--input-type=module', '-e', `
    import assert from 'node:assert/strict';
    import { GLOBAL_ROOTS } from './lib/cwd/paths.mjs';
    assert(!GLOBAL_ROOTS.includes(${JSON.stringify(separate)}));
    for (const target of ['gemini-session-retention','gemini-mcp-diagnostics','gemini-precompress']) {
      const m = await import('./lib/' + target + '/patcher.mjs');
      assert.deepEqual(m.discover().filter(f => f.startsWith(process.env.RUFLO_SOURCE_PATCH_HOME + '/')),
        ${JSON.stringify(expected)}, target);
    }
  `], { env: { ...process.env, RUFLO_GLOBAL_ROOT: override, PATH: sandbox } });
  check([fs.realpathSync(chunk)]);
  check([], process.env.RUFLO_GLOBAL_ROOT);
  pkg(gemini, 'unrelated');
  check([]);
  console.log('Bounded npx/global wrapper and separate Gemini package discovery passed');
} finally {
  fs.rmSync(sandbox, { recursive: true, force: true });
}
