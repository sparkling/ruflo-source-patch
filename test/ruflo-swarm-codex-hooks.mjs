import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'rsp-swarm-codex-hooks-'));
const home = path.join(temporary, 'home');
process.env.RUFLO_SOURCE_PATCH_HOME = home;
const mod = await import('../lib/ruflo-swarm-codex-hooks/patcher.mjs');
const write = (file, body) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, body); };
const original = `{\n  "description": ${JSON.stringify(mod.DESCRIPTION)},\n  "modules": ["./register.ts"]\n}\n`;
const module = "import type { EngineInterface, On, PluginOptions } from 'claude-code'\nexport default function register($: EngineInterface) {}\n";
const native = '{"description":"Native unsupported-host no-op","hooks":{}}\n';
const mixedHooks = { SessionStart: [{ hooks: [{ type: 'command',
  command: "node -e \"require(require('path').join(process.env.CLAUDE_PLUGIN_ROOT,'scripts','_secret-env.cjs')).bridge({openrouterApiKey:'OPENROUTER_API_KEY'})\"",
}] }] };
const mixed = JSON.stringify({
  description: 'MetaHarness as a mod (ADR-445): a tighten-only guard on the metaharness tools (promotion needs an explicit confirm, no secrets in inputs), a status file the console reads, and /metaharness-mod. The classic SessionStart hook hands the sensitive option openrouterApiKey to the Bash tool as OPENROUTER_API_KEY through CLAUDE_ENV_FILE, only when that variable is not already set, so a redblue run started from a skill can use a key kept in the credential store (scripts/_secret-env.cjs, ADR-506).',
  hooks: mixedHooks, modules: ['./register.ts'],
}, null, 2) + '\n';
const plugin = 'ruflo-swarm';
const roots = [path.join(home, '.codex/.tmp/marketplaces/ruflo/plugins', plugin),
  path.join(home, '.codex/plugins/cache/ruflo', plugin, '0.3.1')];
const claudeRoot = path.join(home, '.claude/plugins/cache/ruflo', plugin, '0.3.1');
const populate = (root, body = original, name = plugin) => {
  write(path.join(root, '.claude-plugin/plugin.json'), JSON.stringify({ name, version: '0.3.1' }));
  write(path.join(root, 'hooks/hooks.json'), body);
  write(path.join(root, 'hooks/register.ts'), module);
};
try {
  const fixed = mod.patchSource(original);
  assert.deepEqual(fixed.missing, []);
  assert.equal(mod.isPatched(fixed.next), true);
  const parsed = JSON.parse(fixed.next);
  assert.deepEqual(Object.keys(parsed), ['description', 'hooks']);
  assert.deepEqual(parsed.hooks, {});
  assert.ok(parsed.description.startsWith(mod.DESCRIPTION));
  assert.equal(mod.reverseSource(fixed.next), original);
  assert.deepEqual(mod.patchSource(fixed.next), { next: fixed.next, applied: [], missing: [] });
  assert.equal(mod.hasPatch(native), false);
  assert.equal(mod.isPatched(native), true, 'native empty manifests satisfy the bounded requirement');
  assert.deepEqual(mod.patchSource(native), { next: native, applied: [], missing: [] });
  for (const bad of [
    original.replace('./register.ts', './different.ts'),
    original.replace('"modules":', '"hooks": {}, "modules":'),
    original.replace('"modules":', '"metadata": {}, "modules":'),
    original.replace('"description":', '"description": "duplicate", "description":'),
    original.replace('"modules":', '"modules": [], "modules":'),
    original.replace(mod.DESCRIPTION, 'unknown module intent'),
    original.replace('  "modules":', ' "modules":'),
    fixed.next.replace('commands, skills, agents', 'changed notice'),
    '{"hooks":{},"hooks":{}}',
    '{"description":"x","description":"y","hooks":{}}',
    '{"hooks":{"Stop":[{"hooks":[{"type":"command","command":"unreviewed"}]}]}}',
    '{"hooks":{"SessionStart":[{"hooks":{}}]}}',
  ]) {
    const refused = mod.patchSource(bad);
    assert.equal(refused.next, bad);
    assert.equal(refused.missing.length, 1, `unknown manifest must remain unchanged: ${bad}`);
  }
  const mixedFixed = mod.patchSource(mixed);
  assert.deepEqual(mixedFixed.missing, [], 'the exact MetaHarness 0.4.0 mixed manifest is supported');
  assert.deepEqual(Object.keys(JSON.parse(mixedFixed.next)), ['description', 'hooks']);
  assert.deepEqual(JSON.parse(mixedFixed.next).hooks, mixedHooks, 'existing command hooks must survive unchanged');
  assert.equal(mod.reverseSource(mixedFixed.next), mixed);
  assert.deepEqual(mod.patchSource(mixedFixed.next), { next: mixedFixed.next, applied: [], missing: [] });
  assert.equal(mod.isNativeSchema(mixedFixed.next), false, 'our mixed projection is never native retirement evidence');
  for (const bad of [mixed, mixedFixed.next].flatMap(source => [
    source.replace("openrouterApiKey:'OPENROUTER_API_KEY'", "openrouterApiKey:'DIFFERENT_VARIABLE'"),
    source.replace('"SessionStart":', '"SessionEnd":'),
    source.replace('"hooks": {', '"hooks": {}, "hooks": {'),
    source.replace('"hooks": {', '"metadata": {}, "hooks": {'),
    source.replace('"type": "command"', '"type": "prompt"'),
  ]).concat(mixed.replace('./register.ts', './unknown.ts'))) {
    const refused = mod.patchSource(bad);
    assert.equal(refused.next, bad);
    assert.equal(refused.missing.length, 1, 'unknown mixed declarations and edited projections stay untouched');
  }
  roots.forEach((root) => populate(root)); populate(claudeRoot);
  fs.mkdirSync(path.join(roots[1], '.codex-plugin/migrated-command-skills'), { recursive: true });
  const files = roots.map((root) => path.join(root, 'hooks/hooks.json'));
  assert.deepEqual(mod.discover(), files);
  assert.deepEqual(mod.preflight(), { ok: true, errors: [] });
  assert.equal(mod.probeNativeSwarmHooksReplacement().state, 'live');
  populate(roots[1], original, 'other-plugin');
  assert.equal(mod.preflight().ok, false, 'wrong plugin identity blocks the entire bundle');
  populate(roots[1]);
  write(path.join(roots[1], 'hooks/register.ts'), 'export default function unknownEngine() {}');
  assert.equal(mod.preflight().ok, false, 'missing Claude engine evidence cannot project the module');
  populate(roots[1]);
  const outside = path.join(temporary, 'outside'); populate(outside);
  fs.rmSync(roots[1], { recursive: true }); fs.symlinkSync(outside, roots[1]);
  assert.equal(mod.preflight().ok, false, 'plugin root symlink escaping the Codex cache is refused');
  fs.unlinkSync(roots[1]); populate(roots[1]);
  const alias = path.join(temporary, 'home-alias'); fs.symlinkSync(home, alias);
  const { existingPathRelative } = await import('../lib/path-containment.mjs');
  assert.equal(existingPathRelative(alias, files[0]), path.relative(home, files[0]), 'physical home aliases are accepted');
  // The shared composition engine, rather than this target, owns writes/backups.
  const compose = await import('../lib/plugin-compose.mjs');
  assert.ok(compose.COMPOSE_TARGETS.includes(mod.NAME), 'new target must be registered with the shared composition owner');
  const applied = compose.applyComposed([mod.NAME]);
  assert.equal(applied.errors, 0); assert.equal(applied.incomplete, 0); assert.equal(applied.patched, 2);
  for (const file of files) {
    assert.equal(fs.readFileSync(file, 'utf8'), fixed.next);
    assert.equal(fs.readFileSync(`${file}.rsp-backup`, 'utf8'), original);
  }
  assert.equal(fs.readFileSync(path.join(claudeRoot, 'hooks/hooks.json'), 'utf8'), original, 'Claude retains its function-hook manifest');
  for (const root of [...roots, claudeRoot]) assert.equal(fs.readFileSync(path.join(root, 'hooks/register.ts'), 'utf8'), module);
  assert.equal(mod.probeNativeSwarmHooksReplacement().state, 'live', 'our projection cannot prove upstream retirement');
  const restored = compose.reconcile([], [mod.NAME]); assert.equal(restored.errors, 0);
  for (const file of files) assert.equal(fs.readFileSync(file, 'utf8'), original);
  for (const file of files) write(file, native);
  assert.equal(mod.probeNativeSwarmHooksReplacement().state, 'superseded');
  assert.equal(compose.applyComposed([mod.NAME]).errors, 0);
  assert.deepEqual(compose.statusComposed([mod.NAME])[mod.NAME], { files: 2, patched: 2 });
  for (const file of files) assert.equal(fs.readFileSync(file, 'utf8'), native);
  const { MANIFESTS } = await import('../lib/ruflo-swarm-codex-hooks/manifests.mjs');
  const extraFiles = [];
  assert.ok(MANIFESTS['agentic-qe-fleet'], 'include the Claude-only AQE module in Codex');
  const { swarmHooksRegression } = await import('../lib/retirement-regression.mjs');
  assert.equal(swarmHooksRegression().state, 'native');
  for (const [name, source] of Object.entries(MANIFESTS)) {
    const projected = mod.patchSource(source);
    assert.deepEqual(projected.missing, []);
    assert.equal(mod.isPatched(projected.next), true);
    assert.equal(mod.reverseSource(projected.next), source);
    assert.deepEqual(JSON.parse(projected.next).hooks, {});
    assert.equal(mod.patchSource(source.replace('./register.ts', './unknown.ts')).missing.length, 1);
    const root = path.join(home, '.codex/plugins/cache/ruflo', name, '0.3.1');
    populate(root, source, name);
    write(path.join(root, 'hooks/register.ts'), "import type { Hook, Register } from 'claude-code'\n");
    extraFiles.push(path.join(root, 'hooks/hooks.json'));
  }
  assert.equal(mod.preflight().ok, true);
  assert.equal(mod.probeNativeSwarmHooksReplacement().state, 'live', 'new affected plugins prevent premature retirement');
  assert.equal(swarmHooksRegression().state, 'regressed');
  const expanded = compose.applyComposed([mod.NAME]);
  assert.equal(expanded.errors, 0); assert.equal(expanded.incomplete, 0);
  for (const file of extraFiles) {
    assert.equal(mod.isPatched(fs.readFileSync(file, 'utf8')), true);
    assert.equal(fs.readFileSync(`${file}.rsp-backup`, 'utf8'), MANIFESTS[path.basename(path.dirname(path.dirname(path.dirname(file))))]);
  }
  assert.equal(compose.reconcile([], [mod.NAME]).errors, 0);
  for (const file of extraFiles) assert.equal(mod.hasPatch(fs.readFileSync(file, 'utf8')), false);
  const mixedRoot = path.join(home, '.codex/plugins/cache/ruflo/ruflo-metaharness/0.4.0');
  const mixedClaude = path.join(home, '.claude/plugins/cache/ruflo/ruflo-metaharness/0.4.0');
  for (const root of [mixedRoot, mixedClaude]) {
    populate(root, mixed, 'ruflo-metaharness');
    write(path.join(root, '.claude-plugin/plugin.json'), JSON.stringify({ name: 'ruflo-metaharness', version: '0.4.0' }));
  }
  assert.equal(mod.preflight().ok, true, 'old and current MetaHarness renditions coexist');
  const mixedApplied = compose.applyComposed([mod.NAME]);
  assert.equal(mixedApplied.errors, 0); assert.equal(mixedApplied.incomplete, 0);
  const mixedFile = path.join(mixedRoot, 'hooks/hooks.json');
  assert.equal(fs.readFileSync(mixedFile, 'utf8'), mixedFixed.next);
  assert.equal(fs.readFileSync(`${mixedFile}.rsp-backup`, 'utf8'), mixed);
  // Codex documents CLAUDE_PLUGIN_ROOT as its compatibility alias alongside PLUGIN_ROOT.
  const helper = path.join(mixedRoot, 'scripts/_secret-env.cjs');
  write(helper, `module.exports.bridge = options => {
    require('node:assert/strict').deepEqual(options, { openrouterApiKey: 'OPENROUTER_API_KEY' });
    if (process.env.CLAUDE_ENV_FILE) throw Error('the Codex fixture has no Claude env-file');
    process.stdout.write('resolved plugin helper');
  };\n`);
  const command = JSON.parse(mixedFixed.next).hooks.SessionStart[0].hooks[0].command;
  const invocation = /^node -e "([\s\S]*)"$/.exec(command);
  assert.ok(invocation, 'the reviewed Node bootstrap keeps its exact invocation shape');
  const hookRun = spawnSync(process.execPath, ['-e', invocation[1]], { encoding: 'utf8', timeout: 3000,
    cwd: temporary, env: { PLUGIN_ROOT: mixedRoot, CLAUDE_PLUGIN_ROOT: mixedRoot } });
  assert.equal(hookRun.error, undefined);
  assert.equal(hookRun.status, 0, hookRun.stderr);
  assert.equal(hookRun.stdout, 'resolved plugin helper', 'the preserved command resolves from a different working directory');
  assert.equal(hookRun.stderr, '');
  assert.equal(mod.preflight().ok, true, 'the mixed projection retains its exact plugin identity');
  for (const root of [mixedRoot, mixedClaude]) assert.equal(fs.readFileSync(path.join(root, 'hooks/register.ts'), 'utf8'), module);
  assert.equal(fs.readFileSync(path.join(mixedClaude, 'hooks/hooks.json'), 'utf8'), mixed);
  assert.equal(compose.reconcile([], [mod.NAME]).errors, 0);
  assert.equal(fs.readFileSync(mixedFile, 'utf8'), mixed);
  const logger = await import('../lib/hook-failure-log/patcher.mjs');
  // Existing descriptor APIs may use optional parameters for something other
  // than file context. They must keep their original argument contracts.
  for (const method of ['patchSource', 'isPatched', 'reverse']) {
    const originalMethod = logger.descriptor[method];
    logger.descriptor[method] = (...args) => {
      assert.equal(args.length, 1, `non-opted-in ${method} retains its source-only contract`);
      return originalMethod(...args);
    };
  }
  logger.descriptor.historicalPatchSource = (...args) => {
    assert.equal(args.length, 2, 'non-opted-in history retains (source, current)');
    return logger.patchSource(args[0]);
  };
  const loggedOriginal = logger.patchSource(mixed).next;
  const loggedProjection = logger.patchSource(mixedFixed.next).next;
  assert.equal(mod.isPatched(loggedProjection), true, 'status recognizes the exact sibling logger composition');
  assert.deepEqual(mod.patchSource(loggedProjection), { next: loggedProjection, applied: [], missing: [] });
  assert.equal(mod.patchSource(loggedOriginal).next, loggedProjection, 'projection preserves an existing owned logger');
  assert.equal(mod.reverseSource(loggedProjection), loggedOriginal, 'selective projection reversal preserves the logger');
  assert.equal(logger.reverseSource(loggedProjection), mixedFixed.next);
  for (const bad of [
    loggedProjection.replaceAll(home, '/foreign-owner'),
    loggedProjection.replace("openrouterApiKey:'OPENROUTER_API_KEY'", "openrouterApiKey:'DIFFERENT_VARIABLE'"),
    loggedProjection.replace(' --require ', ' --trace-warnings --require '),
    loggedProjection.replace(' -e ', ' --require /foreign/preload.cjs -e '),
  ]) {
    assert.equal(mod.isPatched(bad), false, 'foreign wrappers and altered commands never satisfy the projection');
    assert.equal(mod.patchSource(bad).next, bad);
    assert.equal(mod.patchSource(bad).missing.length, 1);
    assert.equal(mod.reverseSource(bad), bad, 'unproved compositions cannot be selectively reversed');
    write(mixedFile, bad);
    assert.equal(mod.preflight().ok, false);
    const refused = compose.applyComposed([mod.NAME, logger.NAME], { files: [mixedFile] });
    assert.ok(refused.errors + refused.incomplete > 0, 'composition cannot overwrite an unproved hook');
    assert.equal(fs.readFileSync(mixedFile, 'utf8'), bad);
    assert.equal(fs.existsSync(`${mixedFile}.rsp-backup`), false, 'unproved bytes never become pristine');
  }
  write(mixedFile, mixed);
  for (const removedFirst of [logger.NAME, mod.NAME]) {
    const both = [mod.NAME, logger.NAME];
    const combined = compose.applyComposed(both);
    assert.equal(combined.errors, 0); assert.equal(combined.incomplete, 0);
    assert.equal(fs.readFileSync(mixedFile, 'utf8'), loggedProjection);
    assert.equal(fs.readFileSync(`${mixedFile}.rsp-backup`, 'utf8'), mixed, 'composition retains the true vendor pristine');
    assert.equal(mod.preflight().ok, true);
    for (const status of Object.values(compose.statusComposed(both))) assert.equal(status.patched, status.files);
    const repeated = compose.applyComposed([...both].reverse());
    assert.equal(repeated.errors, 0); assert.equal(repeated.incomplete, 0); assert.equal(repeated.patched, 0);
    assert.equal(fs.readFileSync(mixedFile, 'utf8'), loggedProjection);
    const survivor = both.find(name => name !== removedFirst);
    const selective = compose.reconcile([survivor], [removedFirst]);
    assert.equal(selective.errors, 0); assert.equal(selective.incomplete, 0);
    assert.equal(fs.readFileSync(mixedFile, 'utf8'), survivor === logger.NAME ? loggedOriginal : mixedFixed.next);
    assert.equal(fs.readFileSync(`${mixedFile}.rsp-backup`, 'utf8'), mixed);
    assert.equal(mod.preflight().ok, true);
    const status = compose.statusComposed([survivor])[survivor];
    assert.equal(status.patched, status.files);
    const final = compose.reconcile([], [survivor]);
    assert.equal(final.errors, 0); assert.equal(final.incomplete, 0);
    assert.equal(fs.readFileSync(mixedFile, 'utf8'), mixed, 'either removal order recovers exact pristine bytes');
    assert.equal(fs.readFileSync(path.join(mixedClaude, 'hooks/hooks.json'), 'utf8'), mixed);
    assert.equal(fs.existsSync(`${mixedFile}.rsp-backup`), false);
  }
  // A native selector retires only that physical surface, even when another
  // installed version has identical module bytes and still needs projection.
  const select = (root, selected = native, name = plugin, selector = './hooks/codex-hooks.json') => {
    write(path.join(root, '.codex-plugin/plugin.json'), JSON.stringify({ name, version: '0.3.1', hooks: selector }));
    write(path.join(root, 'hooks/codex-hooks.json'), selected);
  };
  roots.forEach(root => populate(root));
  assert.equal(compose.applyComposed([mod.NAME]).errors, 0);
  select(roots[0]);
  assert.equal(compose.isKnownFileComposition(original, fixed.next, files[0], [mod.NAME]), true,
    'native selection preserves exact historical composition recognition');
  assert.equal(compose.composeSource(original, [mod.NAME], { file: files[0] }), original);
  assert.equal(compose.composeSource(original, [mod.NAME]), fixed.next, 'source-only composition remains compatible');
  assert.equal(compose.statusComposed([mod.NAME])[mod.NAME].patched, mod.discover().length - 1,
    'native selection reports the still-present unused projection as drift');
  const selectiveNative = compose.applyComposed([mod.NAME]);
  assert.equal(selectiveNative.errors + selectiveNative.incomplete, 0, selectiveNative.log.join('\n'));
  assert.equal(fs.readFileSync(files[0], 'utf8'), original);
  assert.equal(fs.readFileSync(files[1], 'utf8'), fixed.next, 'same bytes on an unselected surface still require projection');
  for (const file of extraFiles) assert.equal(mod.hasPatch(fs.readFileSync(file, 'utf8')), true);
  assert.equal(mod.probeNativeSwarmHooksReplacement().state, 'live', 'remaining modules prevent whole-target retirement');

  const adrRoot = path.dirname(path.dirname(extraFiles.find(file => file.includes('/ruflo-adr/'))));
  const nativeCommands = JSON.stringify({
    description: 'Native Codex ADR secret guard and session status; Claude module hooks remain separate.',
    hooks: Object.fromEntries(['SessionStart', 'PreToolUse'].map(event => [event, [{ hooks: [{
      type: 'command', command: `node "${'${PLUGIN_ROOT}'}/hooks/codex-hook.cjs" ${event}`, timeout: 5,
    }] }]])),
  }, null, 2) + '\n';
  const loggedNative = logger.patchSource(nativeCommands).next;
  select(adrRoot, loggedNative, 'ruflo-adr');
  write(path.join(adrRoot, 'hooks/codex-hook.cjs'), '// existing native guard/status helper\n');
  const nativeResult = compose.applyComposed([mod.NAME, logger.NAME]);
  assert.equal(nativeResult.errors + nativeResult.incomplete, 0, nativeResult.log.join('\n'));
  assert.equal(fs.readFileSync(path.join(adrRoot, 'hooks/hooks.json'), 'utf8'), MANIFESTS['ruflo-adr']);
  assert.equal(fs.readFileSync(path.join(adrRoot, 'hooks/codex-hooks.json'), 'utf8'), loggedNative,
    'selected native guard/status commands and exact logger stay unchanged');
  assert.equal(fs.readFileSync(path.join(adrRoot, 'hooks/register.ts'), 'utf8'), "import type { Hook, Register } from 'claude-code'\n");
  assert.equal(compose.statusComposed([mod.NAME])[mod.NAME].patched, mod.discover().length);

  for (const badSelector of [undefined, null, [], './hooks/unknown.json', '../outside.json', '/tmp/hooks.json']) {
    select(roots[0], native, plugin, badSelector === undefined ? './hooks/codex-hooks.json' : badSelector);
    if (badSelector === undefined) write(path.join(roots[0], '.codex-plugin/plugin.json'), JSON.stringify({ name: plugin, version: '0.3.1' }));
    const before = fs.readFileSync(files[1], 'utf8');
    assert.equal(mod.preflight().ok, false, 'missing, unknown, malformed and escaping selectors refuse');
    assert.ok(compose.statusComposed([mod.NAME])[mod.NAME].patched < mod.discover().length);
    const refused = compose.applyComposed([mod.NAME]);
    assert.ok(refused.errors + refused.incomplete > 0);
    assert.equal(fs.readFileSync(files[1], 'utf8'), before);
  }
  select(roots[0]);
  fs.rmSync(path.join(roots[0], 'hooks/codex-hooks.json'));
  assert.equal(mod.preflight().ok, false, 'a selector requires its native file');
  write(path.join(temporary, 'native-outside.json'), native);
  fs.symlinkSync(path.join(temporary, 'native-outside.json'), path.join(roots[0], 'hooks/codex-hooks.json'));
  assert.equal(mod.preflight().ok, false, 'selected native symlink escape refuses');
  fs.unlinkSync(path.join(roots[0], 'hooks/codex-hooks.json')); select(roots[0]);
  write(path.join(roots[0], 'hooks/codex-hooks.json'), '{"hooks":{"Stop":[{"hooks":[{"type":"command","command":"unknown"}]}]}}');
  assert.equal(mod.preflight().ok, false, 'unreviewed native command shape refuses');
  select(roots[0]);
  write(files[0], fixed.next);
  write(`${files[0]}.rsp-backup`, original.replace(mod.DESCRIPTION, 'unrelated saved source'));
  assert.equal(mod.preflight().ok, false, 'a mismatched saved pristine cannot restore marked bytes');
  write(`${files[0]}.rsp-backup`, original);
  assert.equal(compose.reconcile([logger.NAME], [mod.NAME]).errors, 0,
    'selective uninstall recognizes historical projection after native selector appeared');
  assert.equal(fs.readFileSync(files[0], 'utf8'), original);
  assert.equal(fs.readFileSync(path.join(adrRoot, 'hooks/codex-hooks.json'), 'utf8'), loggedNative);
  assert.equal(compose.reconcile([], [logger.NAME]).errors, 0);
  assert.equal(fs.readFileSync(path.join(adrRoot, 'hooks/codex-hooks.json'), 'utf8'), nativeCommands);

  const wrongMixedOwner = path.join(home, '.codex/plugins/cache/ruflo/ruflo-agent/0.3.1');
  populate(wrongMixedOwner, mixed, 'ruflo-agent');
  const wrongMixedProof = mod.preflight();
  assert.equal(wrongMixedProof.ok, false, 'reviewed mixed bytes do not authorize a different plugin owner');
  assert.ok(wrongMixedProof.errors.some(error => error.includes('module manifest identity mismatch')));
  console.log('✓ Swarm #3688: strict Codex projection, preserved mixed command hooks and Claude modules, exact restoration, drift refusal and bounded native retirement');
} finally { fs.rmSync(temporary, { recursive: true, force: true }); }
