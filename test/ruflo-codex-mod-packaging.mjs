import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = JSON.parse(fs.readFileSync(path.join(repo, 'test/fixtures/ruflo-codex-mod-exports/source-profiles.json')));
const temp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'native-mod-package-')));
process.env.RUFLO_SOURCE_PATCH_HOME = temp;
process.env.RSP_CODEX_HOME = path.join(temp, '.codex');
const hash = b => crypto.createHash('sha256').update(b).digest('hex');
function put(file, bytes) { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, bytes); }
try {
  const before = new Map();
  for (const [plugin, data] of Object.entries(source)) {
    for (const host of ['.codex', '.claude']) {
      const root = path.join(temp, host, 'plugins/cache/ruflo', plugin, data.version);
      for (const [relative, bytes] of Object.entries(data.files)) {
        const file = path.join(root, relative); put(file, bytes); before.set(file, hash(bytes));
      }
    }
  }
  const target = await import('../lib/ruflo-codex-mod-exports/patcher.mjs');
  const legacy = await import('../lib/ruflo-swarm-codex-hooks/patcher.mjs');
  const logger = await import('../lib/hook-failure-log/patcher.mjs');
  const { applyComposed, statusComposed } = await import('../lib/plugin-compose.mjs');
  const surfaces = target.discover(); assert.equal(surfaces.length, 23);
  const settings = path.join(temp,'.ruflo-source-patch/package-maintenance.json');
  const { default: child } = await import('node:child_process');
  const { syncBuiltinESMExports } = await import('node:module');
  const originalExec = child.execFileSync;
  const { observeBundles } = await import('../lib/cwd/codex-marketplace.mjs');
  const snapshot = () => observeBundles([process.env.RSP_CODEX_HOME],{},[]);
  function withReader(fn) {
    const prior = snapshot();
    put(settings,JSON.stringify({enabled:true,codexMarketplace:{revision:'a'.repeat(40)}}));
    child.execFileSync = (exe,...args) => exe === '/bin/ps' ? 'S codex\n' : originalExec(exe,...args);
    syncBuiltinESMExports();
    try { fn(); assert.deepEqual(snapshot(),prior); } finally {
      child.execFileSync=originalExec; syncBuiltinESMExports(); fs.unlinkSync(settings);
    }
  }
  withReader(() => {
    const frozen = target.apply([surfaces[0]]);
    assert.equal(frozen.errors,1); assert.equal(frozen.patched,0); assert.equal(frozen.backups,0);
    assert.match(frozen.log.join(' '),/Codex still running/);
  });
  const first = target.apply(); assert.equal(first.errors, 0, first.log.join('\n'));
  assert.equal(first.patched, 69); assert.equal(first.incomplete, 0);
  assert.equal(target.status().patched, 69); assert.equal(target.status().files, 69);
  for (const [file, digest] of before) assert.equal(hash(fs.readFileSync(file)), digest, file);
  for (const s of surfaces) {
    const manifest = JSON.parse(fs.readFileSync(path.join(s.root, '.codex-plugin/plugin.json')));
    assert.equal(manifest.version, s.version); assert.equal(manifest.hooks, './hooks/codex-hooks.json');
    assert.ok(!('userConfig' in manifest)); assert.ok(!('mcpServers' in manifest));
    const hooks = JSON.parse(fs.readFileSync(path.join(s.root, manifest.hooks)));
    assert.deepEqual(Object.keys(hooks).sort(), ['description', 'hooks']);
    assert.ok(hooks.hooks.PreToolUse[0].hooks[0].command.includes('codex-hook.cjs'));
    assert.ok(legacy.isPatched(fs.readFileSync(path.join(s.root, 'hooks/hooks.json'), 'utf8'), path.join(s.root, 'hooks/hooks.json')));
  }
  const repeat = target.apply(); assert.equal(repeat.patched, 0); assert.equal(repeat.unchanged, 69);
  withReader(() => {
    assert.equal(target.apply().unchanged,69);
    assert.equal(target.restore([surfaces[0]]).incomplete,1);
    assert.equal(target.status().patched,69);
  });

  // Reconstruct exact released .223 bundles, verified by their immutable per-plugin digests.
  // This is executable upgrade proof, not a marker-based historical approximation.
  const profiles = JSON.parse(fs.readFileSync(path.join(repo, 'lib/ruflo-codex-mod-exports/profiles.json')));
  const currentCatch = 'catch{process.stderr.write(`${plugin.name}: ${plugin.authoritative?"authoritative counters unavailable; guarded worker tools remain blocked":"courtesy status unavailable"}\n`)}return}';
  const releasedCatch = 'catch(error){if(plugin.authoritative)throw error;process.stderr.write(`${plugin.name}: courtesy status unavailable\n`)}return}';
  const exactArtifacts = new Map();
  for (const surface of surfaces) {
    const file = path.join(surface.root, 'hooks/codex-hook.cjs'), current = fs.readFileSync(file, 'utf8');
    const old = current.replace(currentCatch, releasedCatch);
    assert.notEqual(old, current); assert.equal(hash(old), profiles[surface.plugin].bundle223Sha256);
    fs.writeFileSync(file, old);
    const plan = target.prepare(surface);
    assert.equal(plan.artifacts.filter(a => a.upgrade).length, 1);
    for (const item of plan.artifacts.filter(a => !a.upgrade)) exactArtifacts.set(item.file, hash(item.current));
  }
  assert.equal(target.status().patched, 46); assert.equal(target.preflight().ok, true);
  assert.equal(applyComposed(['ruflo-swarm-codex-hooks']).incomplete, 0);
  const historical = surfaces[0], historicalFile = path.join(historical.root, 'hooks/codex-hook.cjs');
  const oldExact = fs.readFileSync(historicalFile, 'utf8');
  fs.appendFileSync(historicalFile, '\n// foreign\n');
  const foreign = fs.readFileSync(historicalFile, 'utf8');
  assert.equal(target.apply([historical]).incomplete, 1); assert.equal(target.restore([historical]).incomplete, 1);
  assert.equal(fs.readFileSync(historicalFile, 'utf8'), foreign); fs.writeFileSync(historicalFile, oldExact);
  const upgrade = target.apply(); assert.equal(upgrade.patched, 23); assert.equal(upgrade.unchanged, 46);
  assert.equal(upgrade.errors, 0); assert.equal(upgrade.incomplete, 0); assert.equal(target.status().patched, 69);
  for (const [file, digest] of exactArtifacts) assert.equal(hash(fs.readFileSync(file)), digest);
  const stable = target.apply(); assert.equal(stable.patched, 0); assert.equal(stable.unchanged, 69);
  for (const [file, digest] of before) assert.equal(hash(fs.readFileSync(file)), digest, file);

  // Genuine whole-composer proof: legacy projection/logger and new native selector coexist.
  const composed = applyComposed(['ruflo-swarm-codex-hooks', 'hook-failure-log']);
  assert.equal(composed.errors, 0, JSON.stringify(composed)); assert.equal(composed.incomplete, 0, JSON.stringify(composed));
  const health = statusComposed(['ruflo-swarm-codex-hooks', 'hook-failure-log']);
  assert.equal(health['ruflo-swarm-codex-hooks'].files, health['ruflo-swarm-codex-hooks'].patched);
  assert.equal(health['hook-failure-log'].files, health['hook-failure-log'].patched);
  assert.equal(target.apply().patched, 0); assert.equal(target.status().patched, 69);
  const chosen = surfaces.find(s => s.plugin === 'ruflo-agent');
  const hooksFile = path.join(chosen.root, 'hooks/codex-hooks.json');
  const wrapped = fs.readFileSync(hooksFile, 'utf8'); assert.ok(logger.hasPatch(wrapped));
  assert.equal(target.prepare(chosen).artifacts.find(x => x.file === hooksFile).current, wrapped);
  const backup = fs.readFileSync(`${hooksFile}.rsp-backup`); assert.equal(logger.hasPatch(backup.toString()), false);

  // Foreign commands, manifest identity and bundles are refused before any artifact replacement/removal.
  fs.writeFileSync(hooksFile, wrapped.replace('PreToolUse"', 'PreToolUse --foreign"'));
  assert.throws(() => target.prepare(chosen), /collision/);
  const damaged = hash(fs.readFileSync(hooksFile)); assert.equal(target.apply([chosen]).incomplete, 1);
  assert.equal(hash(fs.readFileSync(hooksFile)), damaged);
  assert.equal(target.restore([chosen]).incomplete, 1); fs.writeFileSync(hooksFile, wrapped);
  const code = path.join(chosen.root, 'hooks/codex-hook.cjs'), exact = fs.readFileSync(code);
  fs.appendFileSync(code, '\n// foreign\n'); assert.throws(() => target.prepare(chosen), /collision/); fs.writeFileSync(code, exact);
  const guard = path.join(chosen.root, 'hooks/guard.ts'), guardBytes = fs.readFileSync(guard);
  fs.appendFileSync(guard, '\n// unqualified source\n'); assert.equal(target.apply([chosen]).incomplete, 1); fs.writeFileSync(guard, guardBytes);
  const sentinel = path.join(chosen.root, '.codex-plugin/unrelated.txt'); put(sentinel, 'preserve');
  const removed = target.restore([chosen]); assert.equal(removed.incomplete, 0); assert.equal(removed.restored, 3);
  assert.equal(fs.readFileSync(sentinel, 'utf8'), 'preserve'); assert.ok(!fs.existsSync(`${hooksFile}.rsp-backup`));
  assert.equal(target.apply([chosen]).patched, 3);
  assert.equal(hash(fs.readFileSync(guard)), hash(guardBytes));
  for (const [file, digest] of before) if (file.includes('/.claude/')) {
    const current = fs.readFileSync(file, 'utf8');
    assert.equal(hash(file.endsWith('/hooks/hooks.json') ? logger.reverseSource(current) : current), digest);
  }

  // An existing native replacement is an unresolved qualification, never overwritten on a marker guess.
  const manifest = path.join(chosen.root, '.codex-plugin/plugin.json'), original = fs.readFileSync(manifest);
  fs.writeFileSync(manifest, JSON.stringify({ name: chosen.plugin, version: chosen.version, hooks: './hooks/upstream.json' }));
  assert.equal(target.apply([chosen]).incomplete, 1); assert.equal(target.restore([chosen]).incomplete, 1);
  fs.writeFileSync(manifest, original);
  const symlinked = surfaces.find(s => s.plugin === 'ruflo-autopilot');
  assert.equal(target.restore([symlinked]).incomplete, 0);
  fs.symlinkSync(path.dirname(manifest), path.join(symlinked.root, '.codex-plugin'));
  assert.equal(target.apply([symlinked]).incomplete, 1);
  fs.unlinkSync(path.join(symlinked.root, '.codex-plugin'));
  assert.equal(target.apply([symlinked]).errors, 0);

  // Exact 623d7b6a profiles: only the Claude manifest version changed. Native Codex
  // declarations now exist and select an empty hook map; their bytes are pristine.
  const { nativeProfiles, desired, profileFor } = await import('../lib/ruflo-codex-mod-exports/artifacts.mjs');
  const { isKnownComposition } = await import('../lib/composition-proof.mjs');
  const nativeInputs = new Map();
  const nativeRows = Object.entries(nativeProfiles).flatMap(([plugin, native]) =>
    [native, ...(native.alternatives || [])].map(profile => [plugin, profile]));
  for (const [plugin, native] of nativeRows) {
    const old = source[plugin];
    const roots = [path.join(temp, '.codex/plugins/cache/ruflo', plugin, native.version),
      path.join(temp, '.codex/.tmp/marketplaces/ruflo/plugins', plugin)];
    for (const root of roots) {
      for (const [relative, bytes] of Object.entries(old.files)) {
        const next = relative === '.claude-plugin/plugin.json'
          ? bytes.replace(`"version": "${old.version}"`, `"version": "${native.version}"`) : bytes;
        if (relative === '.claude-plugin/plugin.json') assert.equal(hash(next), native.claudeManifestSha256);
        put(path.join(root, relative), next); nativeInputs.set(path.join(root, relative), hash(next));
      }
      for (const [relative, bytes] of Object.entries(native.artifacts)) put(path.join(root, relative), bytes);
    }
  }
  const current = target.discover().filter(s => s.version !== profiles[s.plugin].version);
  const qualifiedNative = new Map(current.map(s => [s.root, profileFor(s.root, s.plugin, s.version)]));
  assert.equal(current.length, 49); assert.equal(target.discover().length, 72);
  // Public c2949a38 changes only intelligence's two manifest versions; all eight
  // reviewed hook sources and its generated executable remain byte-identical.
  const intelligence = current.filter(s => s.plugin === 'ruflo-intelligence');
  assert.deepEqual(intelligence.map(s => qualifiedNative.get(s.root).version).sort(), ['0.6.1', '0.6.2', '0.6.2']);
  assert.equal(surfaces.find(s => s.plugin === 'ruflo-intelligence').version, '0.6.0');
  const modern = intelligence.find(s => s.version === '0.6.2');
  assert.equal(hash(fs.readFileSync(path.join(modern.root, '.claude-plugin/plugin.json'))),
    '3892a775f8ca951471178aa6a39a3757894e0689ad0cc4cb0c33c7e76e6540f9');
  assert.equal(hash(fs.readFileSync(path.join(modern.root, '.codex-plugin/plugin.json'))),
    '4801f96b95bfd5ad5afe4f4e6b8bf3b153c3468bc9663df348f48499854d26d6');
  assert.equal(hash(fs.readFileSync(path.join(modern.root, 'hooks/codex-hooks.json'))),
    '668c520d8079943b14e4eee15c087bd76019eceb3fdad72e12fb1d0a0b4d22fd');
  assert.throws(() => target.prepare({ ...modern, version: '0.6.1' }), /identity/);
  const modernInputs = new Map(Object.keys(source['ruflo-intelligence'].files)
    .concat(['hooks/codex-hooks.json', '.codex-plugin/plugin.json'])
    .map(relative => { const file = path.join(modern.root, relative); return [file, fs.readFileSync(file)]; }));
  for (const [relative, mutate] of [
    ['.claude-plugin/plugin.json', bytes => bytes.replace('"version": "0.6.2"', '"version": "0.6.3"')],
    ['.claude-plugin/plugin.json', bytes => bytes + '\n'],
    ['hooks/guard.ts', bytes => bytes + '\n// foreign\n'],
    ['.codex-plugin/plugin.json', bytes => bytes.replace('./hooks/codex-hooks.json', './hooks/foreign.json')],
    ['hooks/codex-hooks.json', bytes => bytes.replace('"hooks": {}', '"hooks": {"PreToolUse": []}')],
  ]) {
    const file = path.join(modern.root, relative), bytes = modernInputs.get(file), changed = mutate(bytes.toString());
    assert.notEqual(changed, bytes.toString()); put(file, changed);
    assert.equal(target.apply([modern]).incomplete, 1); assert.equal(target.restore([modern]).incomplete, 1);
    for (const [member, original] of modernInputs)
      assert.equal(fs.readFileSync(member, 'utf8'), member === file ? changed : original.toString());
    assert.ok(!fs.existsSync(path.join(modern.root, 'hooks/codex-hook.cjs')));
    for (const artifact of ['hooks/codex-hooks.json', '.codex-plugin/plugin.json'])
      assert.ok(!fs.existsSync(path.join(modern.root, artifact + '.rsp-backup')));
    put(file, bytes);
  }
  const initial = target.preflight(current); assert.equal(initial.ok, true, initial.errors.join('\n'));
  assert.equal(initial.plans.flatMap(p => p.artifacts).filter(a => a.upgrade).length, 98);
  assert.equal(initial.plans.flatMap(p => p.artifacts).filter(a => a.absent).length, 49);
  for (const plan of initial.plans) for (const item of plan.artifacts.filter(a => a.pristine)) {
    const forward = target.descriptor.patchSource(item.pristine, item.file);
    assert.deepEqual(forward.missing, []); assert.equal(forward.next, item.body);
    assert.equal(target.descriptor.reverse(forward.next, item.file), item.pristine);
    const logged = logger.patchSource(forward.next).next;
    assert.ok(isKnownComposition(item.pristine, logged, [target.descriptor, logger.descriptor], item.file));
    assert.equal(target.descriptor.patchSource(item.pristine + '\n', item.file).missing.length, 1);
    assert.equal(target.descriptor.isPatched(item.body + '\n', item.file), false);
  }
  // A sibling install can call the composer directly. It must not select a missing
  // additive executable; only the custom exporter owns creating/upgrading bundles.
  assert.equal(target.descriptor.preflight().ok, false);
  const premature = applyComposed(['ruflo-codex-mod-exports', 'ruflo-swarm-codex-hooks', 'hook-failure-log']);
  assert.ok(premature.incomplete > 0);
  for (const plan of initial.plans) for (const item of plan.artifacts) {
    if (item.pristine) {
      assert.equal(fs.readFileSync(item.file, 'utf8'), item.pristine);
      assert.ok(!fs.existsSync(item.file + '.rsp-backup'));
    } else assert.ok(!fs.existsSync(item.file));
  }
  const nativeFirst = target.apply(current);
  assert.equal(nativeFirst.errors, 0, nativeFirst.log.join('\n')); assert.equal(nativeFirst.incomplete, 0);
  assert.equal(nativeFirst.patched, 147); assert.equal(nativeFirst.backups, 98);
  assert.equal(target.descriptor.preflight().ok, true);
  assert.equal(target.status(current).patched, 147);
  const nativeRepeat = target.apply(current);
  assert.equal(nativeRepeat.patched, 0); assert.equal(nativeRepeat.backups, 0); assert.equal(nativeRepeat.unchanged, 147);
  for (const s of current) {
    const entries = desired(s.root, s.plugin), native = qualifiedNative.get(s.root);
    assert.equal(hash(fs.readFileSync(path.join(s.root, entries[0].relative))),
      hash(fs.readFileSync(path.join(surfaces.find(p => p.plugin === s.plugin).root, 'hooks/codex-hook.cjs'))));
    for (const item of entries.filter(a => a.pristine)) assert.equal(fs.readFileSync(path.join(s.root, item.relative + '.rsp-backup'), 'utf8'), item.pristine);
    const selected = JSON.parse(fs.readFileSync(path.join(s.root, '.codex-plugin/plugin.json')));
    assert.equal(selected.version, native.version); assert.equal(selected.hooks, './hooks/codex-hooks.json');
    const declaration = JSON.parse(fs.readFileSync(path.join(s.root, selected.hooks)));
    assert.equal(declaration.hooks.SessionStart.length, 1); // No retired Claude-only environment bridge.
    assert.ok(!JSON.stringify(declaration).includes('CLAUDE_ENV_FILE'));
  }
  // Parent-owned registry integration puts this exact native transform before logger.
  const selectedTargets = ['ruflo-codex-mod-exports', 'ruflo-swarm-codex-hooks', 'hook-failure-log'];
  const nativeCompose = applyComposed(selectedTargets);
  assert.equal(nativeCompose.errors, 0, nativeCompose.log.join('\n'));
  assert.equal(nativeCompose.incomplete, 0, nativeCompose.log.join('\n'));
  const { inspectPlugins } = await import('../lib/plugin-registry.mjs');
  assert.equal(inspectPlugins(['ruflo-codex-mod-exports'])['ruflo-codex-mod-exports'].files, 216);
  assert.equal(inspectPlugins(['ruflo-codex-mod-exports'])['ruflo-codex-mod-exports'].patched, 216);
  for (const s of current) for (const item of desired(s.root, s.plugin).filter(a => a.pristine)) {
    assert.equal(fs.readFileSync(path.join(s.root, item.relative), 'utf8'), logger.patchSource(item.body).next);
    assert.equal(fs.readFileSync(path.join(s.root, item.relative + '.rsp-backup'), 'utf8'), item.pristine);
  }
  assert.equal(target.apply(current).patched, 0); assert.equal(target.status(current).patched, 147);

  // A delayed cache update cannot hold every independent, installed plugin.
  const held = current.find(s => s.plugin === 'ruflo-metaharness' && s.version === '0.5.6');
  const members = target.prepare(held).artifacts;
  const executable = members.find(item => item.relative === 'hooks/codex-hook.cjs');
  assert.equal(target.restore([held]).restored, 3);
  const emptyHooks = snapshot();
  const scope = target.descriptor.preflight();
  assert.equal(scope.ok, false);
  assert.deepEqual(scope.blockedFiles?.sort(), members.filter(a => a.pristine).map(a => a.file).sort());
  const subset = applyComposed(selectedTargets);
  assert.equal(subset.log.filter(s => s.startsWith('skip:bundle-preflight')).length, 2,
    subset.log.filter(s => s.startsWith('INCOMPLETE')).slice(0, 3).join('\n'));
  assert.equal(subset.patched, 0);
  const { retryableCodexExports } = await import('../lib/cwd/incremental-reapply.mjs');
  const { applyPlugins } = await import('../lib/plugin-registry.mjs');
  const units = { ['custom:exports:' + held.root]: { value: { ok: false, installable: true } } };
  assert.equal(target.status([held]).installable, true);
  withReader(() => {
    const blocked = applyPlugins(selectedTargets, { files: new Set(members.map(a => a.file)) });
    assert.deepEqual(blocked.busyCodex, [held.root]);
    assert.equal(blocked.errors, 1);
    assert.equal(retryableCodexExports(units), false);
    assert(!fs.existsSync(executable.file));
  });
  assert.equal(retryableCodexExports(units), true);
  assert.equal(target.apply([held]).patched, 3);
  assert.equal(applyComposed(selectedTargets).incomplete, 0);
  assert.equal(target.status([held]).installable, undefined);

  // An operator can reconcile a native first install with the observed
  // empty declaration. Never accept changes on an ordinary monitor tick.
  const installedHooks = snapshot();
  withReader(() => {
    function checkInstall(prior, to) {
      const warnings = [];
      const receipt = to && new Map([[held.root, { from: prior[held.root], to }]]);
      const digests = observeBundles([process.env.RSP_CODEX_HOME], prior, warnings, receipt);
      assert.equal(digests[held.root], warnings.length ? prior[held.root] : installedHooks[held.root]);
      return warnings.length;
    }
    assert.equal(checkInstall(emptyHooks), 1);
    assert.equal(checkInstall(emptyHooks, installedHooks[held.root]), 0);
    assert.equal(checkInstall(emptyHooks, '0'.repeat(64)), 1);
    assert.equal(checkInstall({ ...emptyHooks, [held.root]: 'a'.repeat(64) }, installedHooks[held.root]), 1);
    const unexpected = path.join(held.root, 'unrelated');
    put(unexpected, 'foreign');
    assert.equal(checkInstall(emptyHooks, snapshot()[held.root]), 1);
    fs.unlinkSync(unexpected);
    const saved = fs.readFileSync(executable.file);
    put(executable.file, 'foreign');
    assert.equal(checkInstall(emptyHooks, snapshot()[held.root]), 1);
    put(executable.file, saved);
  });

  const fresh = current.find(s => s.plugin === 'ruflo-agent'), freshPlan = target.prepare(fresh);
  const pristineFiles = new Map(freshPlan.artifacts.map(a => [a.file, fs.readFileSync(a.file)]));
  const freshHook = freshPlan.artifacts.find(a => a.relative === 'hooks/codex-hooks.json');
  const freshBackup = `${freshHook.file}.rsp-backup`, backupBytes = fs.readFileSync(freshBackup);
  put(freshBackup, freshHook.body); // Adopting our own output as native pristine is forbidden.
  assert.equal(target.apply([fresh]).incomplete, 1); assert.equal(target.restore([fresh]).incomplete, 1);
  for (const [file, bytes] of pristineFiles) assert.deepEqual(fs.readFileSync(file), bytes);
  put(freshBackup, backupBytes); fs.unlinkSync(freshBackup);
  assert.equal(target.restore([fresh]).incomplete, 1); // No partially restored manifest before this refusal.
  for (const [file, bytes] of pristineFiles) assert.deepEqual(fs.readFileSync(file), bytes);
  const recoveredBackup = target.apply([fresh]); assert.equal(recoveredBackup.patched, 0); assert.equal(recoveredBackup.backups, 1);
  assert.deepEqual(fs.readFileSync(freshBackup), backupBytes);
  for (const member of ['hooks/codex-hooks.json', '.codex-plugin/plugin.json', 'hooks/codex-hook.cjs']) {
    const file = path.join(fresh.root, member), bytes = fs.readFileSync(file);
    put(file, bytes.toString() + '\n// foreign\n');
    assert.equal(target.apply([fresh]).incomplete, 1); assert.equal(target.restore([fresh]).incomplete, 1);
    assert.equal(target.descriptor.patchSource(fs.readFileSync(file, 'utf8'), file).missing.length, 1);
    put(file, bytes);
  }
  assert.throws(() => target.prepare({ ...fresh, version: '99.0.0' }), /identity/);
  for (const [file, digest] of nativeInputs) {
    const bytes = fs.readFileSync(file, 'utf8');
    assert.equal(hash(file.endsWith('/hooks/hooks.json') ? logger.reverseSource(legacy.reverseSource(bytes)) : bytes), digest, file);
  }
  const nativeRestore = target.restore(current);
  assert.equal(nativeRestore.incomplete, 0, nativeRestore.log.join('\n')); assert.equal(nativeRestore.restored, 147);
  const withoutNativeExports = applyComposed(['ruflo-swarm-codex-hooks', 'hook-failure-log']);
  assert.equal(withoutNativeExports.errors, 0, withoutNativeExports.log.join('\n'));
  assert.equal(withoutNativeExports.incomplete, 0, withoutNativeExports.log.join('\n'));
  for (const s of current) {
    assert.ok(!fs.existsSync(path.join(s.root, 'hooks/codex-hook.cjs')));
    for (const [relative, bytes] of Object.entries(qualifiedNative.get(s.root).nativeArtifacts)) {
      assert.equal(fs.readFileSync(path.join(s.root, relative), 'utf8'), bytes);
      assert.ok(!fs.existsSync(path.join(s.root, relative + '.rsp-backup')));
    }
  }
  assert.equal(target.restore(current).restored, 0);
  // A missing upstream declaration is not permission to reconstruct native assets.
  fs.unlinkSync(freshHook.file); assert.equal(target.apply([fresh]).incomplete, 1);
  assert.ok(!fs.existsSync(path.join(fresh.root, 'hooks/codex-hook.cjs')));
  put(freshHook.file, freshHook.pristine);
  const nativeManifest = path.join(fresh.root, '.codex-plugin/plugin.json');
  const nativeManifestBytes = fs.readFileSync(nativeManifest);
  put(nativeManifest, nativeManifestBytes.toString().replace('./hooks/codex-hooks.json', './hooks/new-native.json'));
  assert.equal(target.apply([fresh]).incomplete, 1); put(nativeManifest, nativeManifestBytes);
  fs.symlinkSync(nativeManifest, freshBackup); assert.equal(target.apply([fresh]).incomplete, 1); fs.unlinkSync(freshBackup);
  // A concurrent writer wins; no blind retry, manifest/backup writes or hidden rollback.
  const link = fs.linkSync, bundlePath = path.join(fresh.root, 'hooks/codex-hook.cjs');
  try {
    fs.linkSync = (from, to) => { if (to === bundlePath) put(to, 'foreign concurrent bundle'); return link(from, to); };
    assert.equal(target.apply([fresh]).errors, 1);
  } finally { fs.linkSync = link; }
  assert.equal(fs.readFileSync(bundlePath, 'utf8'), 'foreign concurrent bundle');
  assert.equal(fs.readFileSync(nativeManifest, 'utf8'), nativeManifestBytes.toString());
  assert.ok(!fs.existsSync(freshBackup)); assert.equal(target.apply([fresh]).incomplete, 1);
  console.log('ruflo-codex-mod-packaging: exact additive ownership, whole composer and refusal fixtures pass');
} finally { fs.rmSync(temp, { recursive: true, force: true }); }
