import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { setup } from './fixtures/mcp-notifications/setup.mjs';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'rsp-notifications-')));
process.env.RUFLO_SOURCE_PATCH_HOME = tmp;
process.env.RUFLO_GLOBAL_ROOT = path.join(tmp, 'global');
process.env.RUFLO_NPX_ROOT = path.join(tmp, 'npx');
process.env.RSP_CODEX_HOME = path.join(tmp, '.codex');
const patch = await import('../lib/ruflo-mcp-notifications/patcher.mjs');
const compose = await import('../lib/plugin-compose.mjs');
const read = name => fs.readFileSync(new URL('./fixtures/' + name, import.meta.url), 'utf8');
const sourceFiles = {
  'bin/cli.js': read('mcp-notifications/cli.js'),
  'bin/mcp-server.js': read('mcp-notifications/server.js'),
  'dist/src/mcp-server.js': read('mcp-notifications/manager.js'),
};
const protocol = read('mcp-subscriptions/native-3.80.8.js');
const notifications = ['notifications/roots/list_changed', 'notifications/initialized', 'unknown/method'];
const cases = notifications.map(method => ({ jsonrpc: '2.0', method }));
for (const id of [0, '', null, 23, 'request']) cases.push({ jsonrpc: '2.0', id, method: 'notifications/roots/list_changed' });
cases.push({ jsonrpc: '2.0', id: 'ping', method: 'ping' });
const expected = cases.filter(x => x.id !== undefined).map(({ id }) => id === 'ping'
  ? { jsonrpc: '2.0', id, result: {} }
  : { jsonrpc: '2.0', id, error: { code: -32601, message: 'Method not found: notifications/roots/list_changed' } });

async function wire(root, entry, messages) {
  const child = spawn(process.execPath, [path.join(root, entry), ...(entry.endsWith('cli.js') ? ['mcp', 'start'] : [])],
    { cwd: root, stdio: ['pipe', 'pipe', 'pipe'] });
  let text = '', stderr = '';
  child.stderr.on('data', data => { stderr += data; });
  return await new Promise((resolve, reject) => {
    const timer = setTimeout(() => { child.kill(); reject(Error('stdio barrier timeout: ' + stderr)); }, 5000);
    child.on('error', reject);
    child.stdout.on('data', data => {
      text += data;
      const lines = text.split('\n').filter(Boolean);
      if (lines.some(line => { try { return JSON.parse(line).id === 'ping'; } catch { return false; } })) child.stdin.end();
    });
    child.on('close', code => {
      clearTimeout(timer);
      if (code !== 0) reject(Error('stdio exit ' + code + ': ' + stderr));
      else resolve(text.trim().split('\n').filter(Boolean).map(line => JSON.parse(line)));
    });
    child.stdin.write(messages.map(x => JSON.stringify(x)).join('\n') + '\n');
  });
}
try {
  for (const [file, source] of Object.entries(sourceFiles)) {
    const fixed = patch.patchSource(source);
    assert.deepEqual(fixed.missing, [], file);
    assert(patch.isPatched(fixed.next));
    assert.equal(patch.reverse(fixed.next), source);
    assert.equal(patch.patchSource(fixed.next).next, fixed.next);
    for (const drift of [source + source, source.replace('Method not found:', 'Unknown method:'),
      fixed.next.replace('message.id === undefined', '!message.id'), fixed.next.replace(patch.MARKER, patch.MARKER + ' changed')]) {
      assert(patch.patchSource(drift).missing.length, 'reject ambiguous or foreign edits');
      assert.equal(patch.reverse(drift), drift);
    }
  }
  for (const fixed of [false, true]) {
    const root = path.join(tmp, fixed ? 'fixed' : 'before');
    setup(root, { ...Object.fromEntries(Object.entries(sourceFiles).map(([file, source]) =>
      [file, fixed ? patch.patchSource(source).next : source])), 'dist/src/mcp-protocol.js': protocol });
    for (const entry of ['bin/cli.js', 'bin/mcp-server.js']) {
      const responses = await wire(root, entry, cases);
      if (fixed) assert.deepEqual(responses, expected, entry);
      else {
        assert.equal(responses.filter(x => x.id === undefined).length, 2, 'pristine reproduces two unsolicited errors');
        assert.deepEqual(responses.filter(x => x.id !== undefined), expected);
      }
    }
    const { NativeManager } = await import(pathToFileURL(path.join(root, 'dist/src/mcp-server.js')));
    const manager = new NativeManager();
    for (const modern of [false, true]) {
      const params = modern ? { _meta: { 'io.modelcontextprotocol/protocolVersion': '2026-07-28',
        'io.modelcontextprotocol/clientCapabilities': {} } } : {};
      for (const message of cases) {
        const response = await manager.handleMCPMessage({ ...message, params }, 'isolated');
        if (message.id === undefined) {
          if (fixed || message.method === 'notifications/initialized') assert.equal(response, null);
          else assert.equal(response.error.code, -32601);
        } else if (message.id !== 'ping') assert.equal(response.error.code, -32601);
        else assert.deepEqual(response.result, modern
          ? { resultType: 'complete', _meta: { 'io.modelcontextprotocol/serverInfo': { name: 'ruflo', version: '3.80.8' } } } : {});
      }
    }
  }
  const packageRoot = path.join(process.env.RUFLO_GLOBAL_ROOT, '@claude-flow/cli');
  setup(packageRoot, { ...sourceFiles, 'dist/src/mcp-protocol.js': protocol });
  const result = compose.applyComposed([patch.NAME]);
  assert.equal(result.errors, 0); assert.equal(result.incomplete, 0); assert.equal(result.patched, 3);
  for (const [file, source] of Object.entries(sourceFiles)) {
    assert(patch.isPatched(fs.readFileSync(path.join(packageRoot, file), 'utf8')));
    assert.equal(fs.readFileSync(path.join(packageRoot, file) + '.rsp-backup', 'utf8'), source);
  }
  assert.equal(compose.applyComposed([patch.NAME]).patched, 0);
  assert.equal(compose.reconcile([], [patch.NAME]).errors, 0);
  for (const [file, source] of Object.entries(sourceFiles)) assert.equal(fs.readFileSync(path.join(packageRoot, file), 'utf8'), source);
} finally { fs.rmSync(tmp, { recursive: true, force: true }); }
console.log('PASS MCP notifications: native stdio before/after, modern/legacy manager, preserved falsy request IDs, drift refusal and exact restoration');
