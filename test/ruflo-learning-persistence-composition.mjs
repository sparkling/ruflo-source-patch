import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const temporary = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'rsp-learning-composition-')));
process.env.RUFLO_SOURCE_PATCH_HOME = temporary;
process.env.RUFLO_GLOBAL_ROOT = path.join(temporary, 'global');
process.env.RUFLO_NPX_ROOT = path.join(temporary, 'npx');
process.env.RSP_CODEX_HOME = path.join(temporary, '.codex');
const patch = await import('../lib/ruflo-learning-persistence/patcher.mjs');
const compose = await import('../lib/plugin-compose.mjs');
const fixture = n => fs.readFileSync(new URL(`./fixtures/ruflo-learning-persistence/${n}.js`, import.meta.url), 'utf8');
const sources = { 'memory/intelligence.js': fixture('intelligence'),
  'memory/memory-bridge.js': fixture('bridge-pattern'),
  'mcp-tools/hooks-tools.js': fixture('post-command') + '\n' + fixture('other-callers') };
try {
  const paths = Object.entries(sources).map(([relative, source]) => {
    const file = path.join(process.env.RUFLO_GLOBAL_ROOT, '@claude-flow/cli/dist/src', relative);
    fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, source);
    return [file, source];
  });
  fs.writeFileSync(path.join(process.env.RUFLO_GLOBAL_ROOT, '@claude-flow/cli/package.json'), JSON.stringify({ name: '@claude-flow/cli', version: '3.75.0' }));
  assert.equal(patch.discover().length, 3);
  assert.equal(patch.preflight().ok, true);
  const installed = compose.applyComposed([patch.NAME]);
  assert.equal(installed.errors, 0, JSON.stringify(installed));
  assert.equal(installed.incomplete, 0, JSON.stringify(installed));
  assert.equal(installed.patched, 3);
  assert.equal(compose.applyComposed([patch.NAME]).patched, 0);
  for (const [file, source] of paths) {
    assert.equal(fs.readFileSync(file + '.rsp-backup', 'utf8'), source);
    assert(patch.isPatched(fs.readFileSync(file, 'utf8')));
  }
  assert.equal(compose.reconcile([], [patch.NAME]).errors, 0);
  for (const [file, source] of paths) assert.equal(fs.readFileSync(file, 'utf8'), source);
  // The composer, not a copied sibling predicate, owns propagation of a
  // selected sibling's existing refusal through this complete learning bundle.
  const { descriptor: sibling } = await import('../lib/ruflo-hook-id-schema/patcher.mjs');
  const original = { ...sibling };
  const roots = [path.join(process.env.RUFLO_GLOBAL_ROOT, '@claude-flow/cli'),
    path.join(process.env.RUFLO_NPX_ROOT, 'second/node_modules/@claude-flow/cli')];
  const memberFiles = root => Object.keys(sources).map(relative => path.join(root, 'dist/src', relative));
  const snapshot = files => files.flatMap(file => [file, file + '.rsp-backup'])
    .map(file => [file, fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null]);
  const reset = () => {
    fs.rmSync(process.env.RUFLO_GLOBAL_ROOT, { recursive: true, force: true });
    fs.rmSync(process.env.RUFLO_NPX_ROOT, { recursive: true, force: true });
    for (const root of roots) {
      fs.mkdirSync(root, { recursive: true });
      fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: '@claude-flow/cli', version: '3.80.12' }));
      for (const [relative, source] of Object.entries(sources)) {
        const file = path.join(root, 'dist/src', relative);
        fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, source);
      }
    }
  };
  const selected = [patch.NAME, sibling.name];
  const good = memberFiles(roots[0]), refused = memberFiles(roots[1]);
  Object.assign(sibling, {
    discover: () => [good[1], good[2], refused[1], refused[2]],
    preflight: () => ({ ok: false, errors: [refused[2] + ': fixture native sibling refusal'], blockedFiles: [refused[2]] }),
    patchSource: source => ({ next: source, applied: [], missing: [] }),
    hasPatch: () => false, isPatched: () => true, reverse: source => source,
  });
  try {
    for (const blockedMember of [1, 2]) for (const route of ['full-monitor-compose', 'narrow-intelligence', 'narrow-hook', 'reconcile-sibling']) {
      sibling.preflight = () => ({ ok: false, errors: [refused[blockedMember] + ': fixture native sibling refusal'], blockedFiles: [refused[blockedMember]] });
      reset();
      const before = snapshot(refused);
      const result = route === 'full-monitor-compose' ? compose.applyComposed(selected, { cliTargets: [] })
        : route === 'reconcile-sibling' ? compose.reconcile(selected, ['ruflo-pattern-receipt'])
        : compose.applyComposed(selected, { cliTargets: [], files: new Set(
          [good[route === 'narrow-intelligence' ? 0 : 2], refused[route === 'narrow-intelligence' ? 0 : 2]]) });
      assert.equal(result.errors, 0, result.log.join('\n'));
      assert(result.incomplete > 0, route);
      assert.equal(result.patched, 3, route + ': one whole independent package, never two members of its refused peer');
      assert.deepEqual(snapshot(refused), before, route + ': preserve all refused source and backup bytes');
      good.forEach(file => assert(patch.isPatched(fs.readFileSync(file, 'utf8')), route));
      assert.equal(compose.applyComposed(selected, { cliTargets: [] }).patched, 0, route + ': repeated monitor remains inert');
    }
    // Canonical aliases cannot split a package's refusal into independent files.
    reset();
    const alias = path.join(process.env.RUFLO_NPX_ROOT, 'alias/node_modules/@claude-flow/cli');
    fs.mkdirSync(path.dirname(alias), { recursive: true }); fs.symlinkSync(roots[1], alias);
    const before = snapshot(refused);
    const aliased = compose.applyComposed(selected, { cliTargets: [], files: new Set([good[0], memberFiles(alias)[0]]) });
    assert.equal(aliased.patched, 3); assert(aliased.incomplete > 0);
    assert.deepEqual(snapshot(refused), before);
    // Removing the learning target itself still uses the existing exact inverse.
    sibling.preflight = () => ({ ok: true, errors: [] });
    assert.equal(compose.applyComposed(selected, { cliTargets: [] }).patched, 3);
    const beforeRemoval = snapshot(refused);
    sibling.preflight = () => ({ ok: false, errors: [refused[2] + ': fixture native sibling refusal'], blockedFiles: [refused[2]] });
    const heldRemoval = compose.reconcile([sibling.name], [patch.NAME]);
    assert(heldRemoval.incomplete > 0); assert.equal(heldRemoval.unresolved, 1);
    assert.deepEqual(snapshot(refused), beforeRemoval, 'refused removal preserves the entire affected learning package');
    sibling.preflight = () => ({ ok: true, errors: [] });
    const removed = compose.reconcile([sibling.name], [patch.NAME]);
    assert.equal(removed.errors, 0, removed.log.join('\n'));
    for (const root of roots) memberFiles(root).forEach((file, index) =>
      assert.equal(fs.readFileSync(file, 'utf8'), Object.values(sources)[index]));
    // An unscoped/thrown learning refusal protects every learning package,
    // but is never a provenance claim over an unrelated selected target.
    const learningPreflight = patch.descriptor.preflight;
    const unrelated = path.join(temporary, 'unrelated-owner.mjs');
    const native = 'export const unrelated = false;\n', changed = 'export const unrelated = true;\n';
    Object.assign(sibling, {
      discover: () => [unrelated], preflight: () => ({ ok: true, errors: [] }),
      patchSource: source => ({ next: source === native ? changed : source, applied: [], missing: [] }),
      hasPatch: source => source === changed, isPatched: source => source === changed,
      reverse: source => source === changed ? native : source,
    });
    try {
      for (const failure of ['thrown', 'unscoped']) {
        reset();
        fs.writeFileSync(unrelated, native); fs.rmSync(unrelated + '.rsp-backup', { force: true });
        const allLearningBefore = snapshot([...good, ...refused]);
        patch.descriptor.preflight = () => {
          if (failure === 'thrown') throw new Error('fixture whole-learning preflight failure');
          return { ok: false, errors: ['fixture whole-learning refusal'] };
        };
        const result = compose.applyComposed(selected, { cliTargets: [] });
        assert.equal(result.errors, 0, result.log.join('\n')); assert(result.incomplete > 0);
        assert.equal(result.patched, 1, failure + ': unrelated selected owner remains eligible');
        assert.equal(result.skipped, 6, failure + ': all learning packages stay protected');
        assert.deepEqual(snapshot([...good, ...refused]), allLearningBefore);
        assert.equal(fs.readFileSync(unrelated, 'utf8'), changed);
        assert.equal(fs.readFileSync(unrelated + '.rsp-backup', 'utf8'), native);
      }
    } finally { patch.descriptor.preflight = learningPreflight; }
  } finally { Object.assign(sibling, original); }
  console.log('PASS learning persistence composition: package closure, sibling refusals, aliases, narrow/reconcile paths, exact restore');
} finally { fs.rmSync(temporary, { recursive: true, force: true }); }
