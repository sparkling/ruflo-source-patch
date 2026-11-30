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
  console.log('ruflo-codex-mod-packaging: exact additive ownership, whole composer and refusal fixtures pass');
} finally { fs.rmSync(temp, { recursive: true, force: true }); }
