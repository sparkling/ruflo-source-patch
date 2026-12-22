import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'rsp-native-retire-')));
process.env.RUFLO_SOURCE_PATCH_HOME = tmp;
process.env.RUFLO_NPX_ROOT = path.join(tmp, 'npx');
process.env.RUFLO_GLOBAL_ROOT = path.join(tmp, 'global');
process.env.RSP_CODEX_HOME = path.join(tmp, '.codex');
process.env.RSP_RUVNET_BRAIN_HOME = path.join(tmp, '.cache/ruvnet-brain');
const { checkNativeFiles, nativeTargetSupersessions, brainRetirementFiles } = await import('../lib/native-retirements.mjs');
const { evaluate, retireSuperseded, SUPERSEDED_BY } = await import('../lib/supersede.mjs');
const { rufloSqliteOwnerSupersession } = await import('../lib/ruflo-sqlite-owner/supersede.mjs');
const { readState, addPluginTargets } = await import('../lib/cwd/state.mjs');
const { exerciseSharedSqliteSources } = await import('../lib/ruflo-sqlite-owner/native-shared.mjs');
const { nativeFunction } = await import('../lib/cwd/native-root-contract.mjs');
const { findVendorRootWith, pristineBytes } = await import('./fixtures.mjs');
const write = (file, source) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, source); };
try {
  assert.equal(Object.hasOwn(nativeTargetSupersessions, 'ruflo-sqlite-owner'), false);
  assert.equal(SUPERSEDED_BY['ruflo-sqlite-owner'], rufloSqliteOwnerSupersession,
    'SQLite keeps its existing registry owner as other targets retire');
  const file = path.join(tmp, 'native.js'); write(file, 'native');
  const check = options => checkNativeFiles({ name: 'fixture', files: [file], native: s => s === 'native', ...options });
  assert.equal(check({}).state, 'superseded');
  assert.equal(check({ files: [] }).state, 'unknown');
  assert.equal(check({ hasPatch: () => true }).state, 'live', 'an owned edit is never native proof');
  assert.equal(check({ preflight: () => ({ ok: false, errors: ['missing sibling'] }) }).state, 'unknown');
  const old = path.join(tmp, 'old.js'); write(old, 'old');
  assert.equal(check({ files: [file, old] }).state, 'live', 'one older claimant blocks whole-target retirement');
  const link = path.join(tmp, 'link.js'); fs.symlinkSync(file, link);
  assert.equal(check({ files: [link] }).state, 'unknown');
  assert.equal(check({ native: () => { write(file, 'changed'); return true; } }).state, 'unknown');

  // Full published protocol, real discovery, native preservation and terminal
  // state. Only fixture source/state may change; a sibling target stays selected.
  const patch = await import('../lib/ruflo-mcp-subscriptions/patcher.mjs');
  const current = fs.readFileSync(new URL('./fixtures/mcp-subscriptions/native-3.80.12.js', import.meta.url), 'utf8');
  const legacy = fs.readFileSync(new URL('./fixtures/mcp-subscriptions/native-3.80.8.js', import.meta.url), 'utf8');
  const root = path.join(process.env.RUFLO_GLOBAL_ROOT, '@claude-flow/cli');
  const protocol = path.join(root, 'dist/src/mcp-protocol.js');
  const caller = "import './mcp-protocol.js';\nconst caps={ tools: { listChanged: true }, resources: {} };\nprotocolPreflight(message,caps);\n";
  for (const name of ['bin/cli.js', 'bin/mcp-server.js', 'dist/src/mcp-server.js']) write(path.join(root, name), caller);
  write(protocol, patch.patchSource(legacy).next); write(protocol + '.rsp-backup', legacy);
  addPluginTargets([patch.NAME, 'brain-scratch-preservation']);
  assert.equal(evaluate(patch.NAME).state, 'live');
  assert.equal(retireSuperseded(readState()).retired, 0);
  assert(readState().pluginTargets.includes(patch.NAME));
  // Native package replacement: an unknown old backup cannot overwrite it.
  write(protocol, current); write(protocol + '.rsp-backup', '// unrelated old evidence\n');
  assert.equal(evaluate(patch.NAME).state, 'superseded');
  const result = retireSuperseded(readState());
  assert.equal(result.retired, 1, JSON.stringify(result));
  assert.equal(fs.readFileSync(protocol, 'utf8'), current);
  assert.equal(fs.readFileSync(protocol + '.rsp-backup', 'utf8'), '// unrelated old evidence\n');
  assert.deepEqual(readState().pluginTargets, ['brain-scratch-preservation']);
  assert(readState().retired[patch.NAME].evidence.includes('1 physical'));
  assert.equal(retireSuperseded(readState()).retired, 0);

  // No npx copy, only a user installation. Never expose it to a writer.
  const fakeHome = path.join(tmp, 'fixture-user');
  const prefix = path.join(fakeHome, '.npm-global/lib/node_modules');
  const userFile = path.join(prefix, '@claude-flow/cli/dist/src/fixture.js');
  const select = () => spawnSync(process.execPath, ['--input-type=module', '-e', `
    import { findVendorRootWith } from './test/fixtures.mjs';
    import { GLOBAL_ROOTS } from './lib/cwd/paths.mjs';
    console.log(JSON.stringify([findVendorRootWith('dist/src/fixture.js', ['original']), GLOBAL_ROOTS]));
  `], { cwd: new URL('../', import.meta.url), env: { ...process.env, HOME: fakeHome }, encoding: 'utf8' });
  write(userFile, 'original');
  const selected = select();
  assert.equal(selected.status, 0, selected.stderr);
  assert.deepEqual(JSON.parse(selected.stdout), [prefix, [process.env.RUFLO_GLOBAL_ROOT]]);
  write(userFile, 'original /* ruflo-source-patch:patched */');
  assert.match(select().stderr, /required pristine anchors/);
  const vendor = findVendorRootWith('dist/src/memory/shared-sqlite.js', ['export function resolveSqliteOwnerEntry(']);
  const memory = path.join(vendor, '@claude-flow/cli/dist/src/memory');
  const sources = Object.fromEntries([['shared', 'shared-sqlite.js'], ['graph', 'graph-edge-writer.js'],
    ['bridge', 'memory-bridge.js'], ['initializer', 'memory-initializer.js']]
    .map(([key, name]) => [key, pristineBytes(path.join(memory, name)).toString('utf8')]));
  assert.deepEqual(exerciseSharedSqliteSources(sources), { ok: true });
  for (const mutant of [
    { shared: sources.shared.replace('return entry;', 'return null;') },
    { graph: sources.graph.replace('BetterSqlite3 = await loadBetterSqlite3();', 'BetterSqlite3 = null;') },
    { initializer: sources.initializer.replaceAll('Database = await loadBetterSqlite3();', 'Database = null;') },
    { bridge: sources.bridge.replace('resolveAgentdbBetterSqlite3() ??', 'null ??') },
  ]) assert.equal(exerciseSharedSqliteSources({ ...sources, ...mutant }).ok, false);

  // Execute the published bounded skill materialization, with no filesystem or
  // process access. Both native opt-outs and idempotence remain available.
  const init = pristineBytes(path.join(vendor, '@claude-flow/cli/dist/src/commands/init.js')).toString('utf8');
  const fn = nativeFunction(init, 'maybeInstallSkillsSh');
  let exists = false; const writes = [];
  const context = vm.createContext({ path, process: { env: {} }, RUFLO_PLATFORM_SKILL_MD: 'native skill',
    fs: { existsSync: () => exists, mkdirSync() {}, writeFileSync: (...args) => writes.push(args) },
    isBloatedRufloSkillDir: () => false,
    output: { writeln() {}, printInfo() {}, dim: x => x, success: x => x },
  }, { microtaskMode: 'afterEvaluate' });
  const run = code => vm.runInContext(code, context, { timeout: 1000 }); run(fn);
  run("maybeInstallSkillsSh({cwd:'/proof',flags:{skillsSh:false}})"); assert.equal(writes.length, 0);
  run("maybeInstallSkillsSh({cwd:'/proof',flags:{'no-skills-sh':true}})"); assert.equal(writes.length, 0);
  run("maybeInstallSkillsSh({cwd:'/proof',flags:{}})"); assert.equal(writes.length, 1);
  assert.equal(writes[0][0], '/proof/.agents/skills/ruflo/SKILL.md'); assert.equal(writes[0][1], 'native skill');
  exists = true; run("maybeInstallSkillsSh({cwd:'/proof',flags:{}})"); assert.equal(writes.length, 1);
  // A registered host shell is a claimant even when active.json is absent or
  // points elsewhere. Missing native members cannot silently drop that shell.
  const shell = path.join(tmp, '.claude/plugins/cache/ruvnet-brain/ruvnet-brain/5.5.0');
  write(path.join(shell, '.claude-plugin/plugin.json'), JSON.stringify({ name: 'ruvnet-brain', version: '5.5.0' }));
  write(path.join(shell, 'scripts/hook-shim.mjs'), '// registered native shell');
  const member = path.join(shell, 'scripts/proof.mjs'); write(member, 'native');
  write(path.join(tmp, '.claude/plugins/installed_plugins.json'), JSON.stringify({
    plugins: { 'ruvnet-brain@ruvnet-brain': [{ installPath: shell }] },
  }));
  assert.deepEqual(brainRetirementFiles({ discover: () => [] }, ['scripts/proof.mjs']), [member]);
  fs.unlinkSync(member);
  assert.throws(() => brainRetirementFiles({ discover: () => [] }, ['scripts/proof.mjs']), /Incomplete registered/);

  // The same native manifest can dispatch to an older stable wrapper. Only
  // exact shipped AND stable dependencies permit retirement, for every shell.
  const capture = await import('../lib/brain-capture-budget/patcher.mjs');
  const captureNative = JSON.parse(fs.readFileSync(new URL('./fixtures/brain-native-5.4.1.json', import.meta.url)))
    .sources['hooks/codex-hooks.json'].source;
  const wrapper = fs.readFileSync(new URL('./fixtures/brain-capture-budget/codex-wrapper-5.5.6.mjs', import.meta.url), 'utf8');
  const olderWrapper = fs.readFileSync(new URL('./fixtures/brain-codex-input/native-4.7.28.mjs', import.meta.url), 'utf8');
  const manifest = path.join(shell, 'hooks/codex-hooks.json');
  const shipped = path.join(shell, 'scripts/codex-hook-wrapper.mjs');
  const stable = path.join(tmp, '.cache/ruvnet-brain/codex-hook.mjs');
  write(manifest, captureNative); write(shipped, wrapper); write(stable, wrapper);
  assert.equal(evaluate(capture.NAME).state, 'superseded');
  write(stable, olderWrapper);
  assert.equal(evaluate(capture.NAME).state, 'live', 'an older stable dispatcher still needs its compatibility contribution');
  write(stable, wrapper + '\n// unknown');
  assert.equal(evaluate(capture.NAME).state, 'unknown', 'a foreign stable dependency must refuse');
  write(stable, wrapper);
  const secondShell = path.join(tmp, '.claude/plugins/cache/ruvnet-brain/ruvnet-brain/4.7.28');
  write(path.join(secondShell, '.claude-plugin/plugin.json'), JSON.stringify({ name: 'ruvnet-brain', version: '4.7.28' }));
  write(path.join(secondShell, 'scripts/hook-shim.mjs'), '// registered older shell');
  write(path.join(secondShell, 'hooks/codex-hooks.json'), captureNative);
  const secondWrapper = path.join(secondShell, 'scripts/codex-hook-wrapper.mjs');
  write(secondWrapper, olderWrapper);
  write(path.join(tmp, '.claude/plugins/installed_plugins.json'), JSON.stringify({
    plugins: { 'ruvnet-brain@ruvnet-brain': [{ installPath: shell }, { installPath: secondShell }] },
  }));
  assert.equal(evaluate(capture.NAME).state, 'live', 'one older registered shell prevents blanket retirement');
  fs.unlinkSync(secondWrapper);
  assert.equal(evaluate(capture.NAME).state, 'unknown', 'missing dependency is not an omitted claimant');
  write(secondWrapper, wrapper);
  addPluginTargets([capture.NAME]);
  const captureResult = retireSuperseded(readState());
  assert.equal(captureResult.retired, 1, JSON.stringify(captureResult));
  assert(!readState().pluginTargets.includes(capture.NAME));
  assert(readState().pluginTargets.includes('brain-scratch-preservation'));
  assert.equal(fs.readFileSync(manifest, 'utf8'), captureNative);
  assert.equal(fs.readFileSync(stable, 'utf8'), wrapper);
  console.log('Native retirement: all-claimant and host-shell refusal, retained source/backups/co-owners, terminal state, current SQLite owner and bounded native init passed.');
} finally { fs.rmSync(tmp, { recursive: true, force: true }); }
