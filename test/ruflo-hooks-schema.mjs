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
const { applyComposed, reconcile } = await import('../lib/plugin-compose.mjs');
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

// An interruption during removal leaves the prior selected owners on disk.
// A subsequent recovery must not erase a marked edit or apply a changed backup.
const pair = [market, cache].map(hook);
const originals = pair.map(file => file + '.rsp-backup');
const members = [...pair, ...originals];
const snapshot = () => members.map(file => fs.readFileSync(file, 'utf8'));
const partial = gemini.patchSource(code).next;
const resume = (files = pair) => applyComposed([gemini.NAME, wrapper.descriptor.name], { files, cliTargets: [] });
const findings = [];
for (const edited of members) for (const scoped of [false, true]) {
  for (const file of pair) fs.writeFileSync(file, partial);
  for (const file of originals) fs.writeFileSync(file, code);
  fs.appendFileSync(edited, '\n// other writer\n');
  const prior = snapshot();
  const result = resume(scoped ? [pair[1 - members.indexOf(edited) % 2]] : pair);
  if (!result.incomplete || result.patched || JSON.stringify(snapshot()) !== JSON.stringify(prior))
    findings.push({ edited: members.indexOf(edited), scoped, patched: result.patched, incomplete: result.incomplete });
}
assert.deepEqual(findings, []);
// Withdrawal can restore one or both hooks before removing their backups.
// A later writer's change to that backup is not permission to replace it.
const conflicts = [];
for (const peer of [composed, code]) for (const i of [0, 1]) {
  const j = 1 - i;
  for (const [scope, files] of [['pair', pair], ['clean', [pair[i]]], ['peer', [pair[j]]], ['all', undefined]]) {
    fs.writeFileSync(pair[i], code);
    fs.writeFileSync(pair[j], peer);
    fs.writeFileSync(originals[i], code + '\n// other writer\n');
    fs.writeFileSync(originals[j], code);
    const before = snapshot();
    const result = files ? resume(files) : applyComposed([gemini.NAME, wrapper.descriptor.name], { cliTargets: [] });
    if (!result.incomplete || result.patched || result.errors || !result.log.join('\n').includes('saved original disagree')
        || JSON.stringify(snapshot()) !== JSON.stringify(before))
      conflicts.push({ i, scope, bothRestored: peer === code, changed: snapshot().map((value, k) => value !== before[k]) });
  }
  for (const surviving of [[], [gemini.NAME]]) {
    const before = snapshot();
    const removed = [gemini.NAME, wrapper.descriptor.name].filter(name => !surviving.includes(name));
    assert.ok(reconcile(surviving, removed).unresolved);
    assert.deepEqual(snapshot(), before);
  }
  for (const saved of [true, false]) {
    fs.writeFileSync(pair[i], code);
    fs.writeFileSync(pair[j], peer);
    if (saved) fs.writeFileSync(originals[i], code);
    else fs.unlinkSync(originals[i]);
    const repaired = resume();
    assert.equal(repaired.incomplete + repaired.errors, 0, repaired.log.join('\n'));
    assert.deepEqual(snapshot(), [composed, composed, code, code]);
  }
}
for (const i of [0, 1]) {
  const j = 1 - i;
  for (const file of pair) fs.writeFileSync(file, partial);
  const before = snapshot();
  for (const dir of i ? [cache, path.dirname(cache)] : [market]) {
    const moved = path.join(root, 'absent-core');
    fs.renameSync(dir, moved);
    let result;
    try { result = resume(pair); } finally { fs.renameSync(moved, dir); }
    if (!result.incomplete || result.patched || result.errors || !result.log.join('\n').includes('directory missing')
        || JSON.stringify(snapshot()) !== JSON.stringify(before))
      conflicts.push({ i, scope: path.basename(dir), patched: result.patched });
    fs.renameSync(dir, moved);
    try {
      const single = resume([pair[j]]);
      assert.equal(single.incomplete + single.errors, 0, single.log.join('\n'));
      assert.equal(fs.readFileSync(pair[j], 'utf8'), composed);
    } finally { fs.renameSync(moved, dir); }
    for (const file of pair) fs.writeFileSync(file, partial);
  }
}
assert.deepEqual(conflicts, []);
console.log('Shared recovery preserved 16 disputed backups and refused three missing requested directories');
for (const file of originals) fs.writeFileSync(file, code);
fs.writeFileSync(pair[0], partial);
fs.writeFileSync(pair[1], composed);
const resumed = resume();
assert.equal(resumed.errors + resumed.incomplete, 0, resumed.log.join('\n'));
assert.deepEqual(snapshot(), [composed, composed, code, code]);
for (const member of [pair[1], path.join(cache, 'hooks/hooks.json')]) {
  fs.writeFileSync(pair[0], partial);
  fs.renameSync(member, member + '.hidden');
  try {
    assert.ok(resume([pair[0]]).incomplete);
    assert.equal(fs.readFileSync(pair[0], 'utf8'), partial);
  } finally { fs.renameSync(member + '.hidden', member); }
}
fs.writeFileSync(pair[0], composed);
fs.appendFileSync(pair[1], '\n// other writer\n');
const beforeRemoval = snapshot();
for (const surviving of [[], [gemini.NAME]]) {
  const removed = [gemini.NAME, wrapper.descriptor.name].filter(name => !surviving.includes(name));
  assert.ok(reconcile(surviving, removed).unresolved);
  assert.deepEqual(snapshot(), beforeRemoval);
}
const other = path.join(path.dirname(cache), '0.2.6');
for (const child of ['scripts', '.claude-plugin', 'hooks']) fs.mkdirSync(path.join(other, child), { recursive: true });
fs.writeFileSync(metadata(other), identity.replace('0.3.1', '0.2.6'));
fs.writeFileSync(hook(other), code);
fs.writeFileSync(path.join(other, 'hooks/hooks.json'), dual);
const separate = resume([...pair, hook(other)]);
assert.ok(separate.incomplete);
assert.deepEqual(snapshot(), beforeRemoval);
assert.equal(fs.readFileSync(hook(other), 'utf8'), composed);
console.log('Shared hook recovery retained competing writes and restored a known partial pair');
