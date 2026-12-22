// Current native hook retirement: exact additive manifest and detached telemetry.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(process.argv[2]);
fs.mkdirSync(root, { recursive: true });
process.env.RUFLO_SOURCE_PATCH_HOME = path.join(root, 'home');
process.env.RSP_CODEX_HOME = path.join(root, 'home', '.codex');
const { isNativeSchema, probeNativeShim, descriptor } = await import('../lib/ruflo-hooks-schema/patcher.mjs');
const { patchSource: addLogger } = await import('../lib/hook-failure-log/patcher.mjs');

const command = subcommand => `node -e "process.argv=[process.argv[0],'x',${subcommand}];require(require('path').join(process.env.CLAUDE_PLUGIN_ROOT,'scripts','ruflo-hook.cjs'))"`;
const group = (matcher, subcommand) => ({ matcher, hooks: [{ type: 'command', command: command(`'${subcommand}'`) }] });
const manifest = {
  description: 'Native Ruflo lifecycle',
  hooks: {
    PreToolUse: [group('Bash', 'modify-bash'), group('Write|Edit|MultiEdit', 'modify-file')],
    PostToolUse: [group('Bash', 'post-command'), group('Write|Edit|MultiEdit', 'post-edit')],
    PostToolUseFailure: [group('Bash', 'post-command'), group('Write|Edit|MultiEdit', 'post-edit')],
    PreCompact: [group('manual', 'precompact-manual'), group('auto', 'precompact-auto')],
    Stop: [{ hooks: [{ type: 'command', command: command("'session-end','--generate-summary','true','--persist-state','true','--export-metrics','true'") }] }],
  },
};
const source = JSON.stringify(manifest);
assert.equal(isNativeSchema(source), true, 'recognizes the exact native nine-handler manifest');
assert.equal(isNativeSchema(addLogger(source).next), true, 'preserves the separately owned failure logger');
assert.equal(descriptor.patchSource(source).next, source, 'native manifest is not rewritten');
const dualRoot = '[process.env.CLAUDE_PLUGIN_ROOT,process.env.PLUGIN_ROOT].find(Boolean)';
const dual = source.replaceAll('process.env.CLAUDE_PLUGIN_ROOT', dualRoot);
assert.equal(isNativeSchema(dual), true, 'native plugin-root fallback in all nine handlers');
assert.equal(isNativeSchema(addLogger(dual).next), true, 'with exact owned logger');
assert.equal(isNativeSchema(dual.replace(dualRoot, 'process.env.CLAUDE_PLUGIN_ROOT')), false, 'no mixed manifests');
assert.equal(isNativeSchema(dual.replaceAll('process.env.PLUGIN_ROOT', 'process.env.OTHER')), false);


for (const [name, change] of [
  ['unknown top-level key', value => { value.extra = true; }],
  ['same count with missing required event', value => { value.hooks.Unknown = value.hooks.PreToolUse; delete value.hooks.PreToolUse; }],
  ['wrong matcher', value => { value.hooks.PreToolUse[0].matcher = '*'; }],
  ['unknown handler option', value => { value.hooks.PreToolUse[0].hooks[0].extra = true; }],
  ['wrong command', value => { value.hooks.PreToolUse[0].hooks[0].command = 'node unrelated.cjs'; }],
  ['foreign preload', value => { value.hooks.PreToolUse[0].hooks[0].command = value.hooks.PreToolUse[0].hooks[0].command.replace('node ', 'node --require /foreign/runtime.cjs '); }],
  ['extra handler', value => { value.hooks.Stop[0].hooks.push({ type: 'command', command: 'node extra.cjs' }); }],
]) {
  const changed = structuredClone(manifest);
  change(changed);
  assert.equal(isNativeSchema(JSON.stringify(changed)), false, name);
}
const legacy = structuredClone(manifest);
delete legacy.hooks.PostToolUseFailure;
assert.equal(isNativeSchema(JSON.stringify(legacy)), true, 'retains the seven-handler native predecessor');
const invalidHeader = JSON.stringify({ _note: 'legacy', _platform_note: 'legacy', hooks: manifest.hooks }, null, 2);
assert.ok(descriptor.patchSource(invalidHeader).missing.includes('known-invalid-header-with-seven-handlers'),
  'new native shape never broadens the legacy invalid-header rewrite');

const shim = path.join(root, 'ruflo-hook.cjs');
const detachedChild = `setTimeout(() => {
  const args = [...process.env.RUFLO_HOOK_CLI_OVERRIDE.matchAll(/"([^"]*)"|(\\S+)/g)].map(m => m[1] ?? m[2]);
  require('node:child_process').spawnSync(args[0], [...args.slice(1), 'hooks', process.argv[1]], { env: process.env });
}, 120);`;
fs.writeFileSync(shim, `const child = require('node:child_process').spawn(process.execPath,
  ['-e', ${JSON.stringify(detachedChild)}, process.argv[2]],
  { env: process.env, stdio: 'ignore', detached: true });
child.unref();
`);
assert.equal(probeNativeShim(shim).valid, true, 'waits for both owned detached CLI receipts');

fs.writeFileSync(shim, "process.exit(0);\n");
const before = Date.now();
assert.equal(probeNativeShim(shim).valid, false, 'empty success cannot substitute for telemetry');
assert.ok(Date.now() - before < 5000, 'missing telemetry remains bounded');
fs.writeFileSync(shim, `require('node:fs').appendFileSync(process.env.RSP_HOOK_PROBE_LOG, 'hooks ' + process.argv[2] + '\\n');
process.stdout.write('{"permission":"allow"}');
`);
assert.equal(probeNativeShim(shim).valid, false, 'telemetry cannot excuse an invalid Codex verdict');
fs.writeFileSync(shim, `require('node:fs').appendFileSync(process.env.RSP_HOOK_PROBE_LOG, 'hooks ' + process.argv[2] + '\\n');
process.exit(1);
`);
assert.equal(probeNativeShim(shim).valid, false, 'telemetry cannot excuse a failed shim');
console.log('Current Ruflo hook retirement proof passed');

// The old output is still present in a non-Codex branch. Two other owners
// share each shim and the logger has a separate claim on each manifest.
const schema = await import('../lib/ruflo-hooks-schema/patcher.mjs');
const gemini = await import('../lib/ruflo-gemini-outcomes/patcher.mjs');
const wrapper = await import('../lib/ruflo-wrapper-guard/patcher.mjs');
const { HOOK_ANCHOR_029 } = await import('../lib/ruflo-wrapper-guard/hooks.mjs');
const { applyComposed } = await import('../lib/plugin-compose.mjs');
const market = path.join(process.env.RSP_CODEX_HOME, '.tmp/marketplaces/ruflo/plugins/ruflo-core');
const cache = path.join(process.env.RSP_CODEX_HOME, 'plugins/cache/ruflo/ruflo-core/0.3.1');
const code = `function parseEventJson(stdinData) {
    const trimmed = stdinData.trim();
${gemini.FROM}
}
function invokeHook() {}
function invokeCli(hookSubcommand, hookArgs, stdinData, options) {
${HOOK_ANCHOR_029}
if (JSON.parse(require('node:fs').readFileSync(0, 'utf8')).cursor) {
    process.stdout.write('{"permission":"allow"}');
}
require('node:fs').appendFileSync(process.env.RSP_HOOK_PROBE_LOG, 'hooks ' + process.argv[2] + '\\n');
`;
const composed = wrapper.patchSource(gemini.patchSource(code).next).next;
assert(wrapper.isPatched(composed) && gemini.isPatched(composed));
const identity = JSON.stringify({ name: 'ruflo-core', version: '0.3.1' });
const hook = dir => path.join(dir, 'scripts/ruflo-hook.cjs');
const metadata = dir => path.join(dir, '.claude-plugin/plugin.json');
for (const dir of [market, cache]) {
  for (const child of ['scripts', '.claude-plugin', 'hooks']) fs.mkdirSync(path.join(dir, child), { recursive: true });
  fs.writeFileSync(metadata(dir), identity);
  fs.writeFileSync(hook(dir), composed);
  fs.writeFileSync(hook(dir) + '.rsp-backup', code);
  fs.writeFileSync(path.join(dir, 'hooks/hooks.json'), addLogger(dual).next);
  fs.writeFileSync(path.join(dir, 'hooks/hooks.json.rsp-backup'), dual);
}
const retirement = schema.rufloHooksSchemaSupersession;
assert.equal(retirement.check().state, 'superseded');
assert.deepEqual(schema.discover(), [], 'telemetry and output proof also govern discovery');
const cleaned = retirement.retire();
assert.equal(cleaned.errors + cleaned.unresolved, 0, cleaned.log.join('\n'));
for (const dir of [market, cache]) {
  assert.equal(fs.readFileSync(hook(dir) + '.rsp-backup', 'utf8'), code);
  assert.equal(fs.readFileSync(path.join(dir, 'hooks/hooks.json.rsp-backup'), 'utf8'), dual);
}
const restore = () => applyComposed([gemini.NAME, wrapper.descriptor.name], { files: [hook(market)], cliTargets: [] });
const backup = hook(market) + '.rsp-backup';
fs.unlinkSync(backup);
fs.writeFileSync(metadata(cache), identity.replace('0.3.1', '0.3.2'));
assert(restore().incomplete > 0 && !fs.existsSync(backup));
fs.writeFileSync(metadata(cache), identity);
fs.writeFileSync(hook(cache) + '.rsp-backup', code + '// edited');
assert(restore().incomplete > 0 && !fs.existsSync(backup));
fs.writeFileSync(hook(cache) + '.rsp-backup', code);
const proof = schema.recoverMarketplaceShim(hook(market), composed);
assert.equal(proof.candidate, code);
fs.writeFileSync(hook(cache), composed + '// drift');
assert.notEqual(proof.verify(code), composed);
assert(restore().incomplete > 0 && !fs.existsSync(backup));
fs.writeFileSync(hook(cache), composed);
fs.renameSync(hook(cache) + '.rsp-backup', hook(cache) + '.indirect');
fs.symlinkSync(hook(cache) + '.indirect', hook(cache) + '.rsp-backup');
assert(restore().incomplete > 0 && !fs.existsSync(backup));
fs.unlinkSync(hook(cache) + '.rsp-backup');
fs.renameSync(hook(cache) + '.indirect', hook(cache) + '.rsp-backup');
const repaired = restore();
assert.equal(repaired.incomplete + repaired.errors + repaired.patched, 0, repaired.log.join('\n'));
assert.equal(fs.readFileSync(backup, 'utf8'), code);
assert.equal(fs.readFileSync(hook(market), 'utf8'), composed);
