import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'rsp-workflow-composition-')));
process.env.RUFLO_SOURCE_PATCH_HOME = tmp;
process.env.RUFLO_GLOBAL_ROOT = path.join(tmp, 'global');
process.env.RUFLO_NPX_ROOT = path.join(tmp, 'npx');
process.env.RSP_CODEX_HOME = path.join(tmp, '.codex');
const patch = await import('../lib/ruflo-workflow-status/patcher.mjs');
const compose = await import('../lib/plugin-compose.mjs');
const registry = await import('../lib/plugin-registry.mjs');
const { nativeTargetSupersessions } = await import('../lib/native-retirements.mjs');
const fixture = JSON.parse(fs.readFileSync(new URL('./fixtures/workflow-status/native.json', import.meta.url), 'utf8'));
const roots = [path.join(process.env.RUFLO_GLOBAL_ROOT, '@claude-flow/cli'),
  path.join(process.env.RUFLO_NPX_ROOT, 'second/node_modules/@claude-flow/cli')];
const members = root => patch.MEMBERS.map(member => path.join(root, 'dist/src', member));
const snapshot = files => files.flatMap(file => [file, file + '.rsp-backup']).map(file =>
  [file, fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null]);
const reset = () => {
  fs.rmSync(process.env.RUFLO_GLOBAL_ROOT, { recursive: true, force: true });
  fs.rmSync(process.env.RUFLO_NPX_ROOT, { recursive: true, force: true });
  for (const root of roots) {
    fs.mkdirSync(root, { recursive: true });
    fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: '@claude-flow/cli', version: '3.85.0' }));
    for (const [relative, source] of Object.entries(fixture.sources)) {
      const file = path.join(root, relative);
      fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, source);
    }
  }
};
let passed = 0;
const check = (name, run) => { run(); passed++; console.log('PASS ' + name); };
try {
  const selected = [patch.NAME], good = members(roots[0]), other = members(roots[1]);
  const replaceNative = root => {
    fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: '@claude-flow/cli', version: '3.85.1' }));
    for (const [relative, source] of Object.entries(fixture.nativeReplacement.sources)) fs.writeFileSync(path.join(root, relative), source);
  };
  check('every native 3.85.1 copy retires without source or backup writes', () => {
    reset(); roots.forEach(replaceNative);
    assert.equal(nativeTargetSupersessions[patch.NAME].check().state, 'superseded');
    const before = snapshot([...good, ...other]);
    assert.equal(nativeTargetSupersessions[patch.NAME].retire().errors, 0);
    assert.deepEqual(snapshot([...good, ...other]), before);
    fs.writeFileSync(good[0] + '.rsp-backup', 'historical backup is preserved');
    const retained = snapshot([...good, ...other]);
    assert.equal(nativeTargetSupersessions[patch.NAME].retire().errors, 0);
    assert.deepEqual(snapshot([...good, ...other]), retained);
  });
  check('native copy cannot retire an older runnable copy', () => {
    reset(); replaceNative(roots[0]);
    assert.equal(nativeTargetSupersessions[patch.NAME].check().state, 'live');
    const before = snapshot(good), result = compose.applyComposed(selected, { cliTargets: [] });
    assert.equal(result.errors, 0); assert.equal(result.incomplete, 0); assert.equal(result.patched, 2);
    // Mixed generations keep the target selected. The ordinary composer may
    // preserve a pristine backup, but contributes no edit to native members.
    assert.deepEqual(snapshot(good).filter((_, i) => i % 2 === 0), before.filter((_, i) => i % 2 === 0));
    for (const file of good) assert.equal(fs.readFileSync(file + '.rsp-backup', 'utf8'), fs.readFileSync(file, 'utf8'));
    other.forEach(file => assert(patch.hasPatch(fs.readFileSync(file, 'utf8'))));
    assert.equal(nativeTargetSupersessions[patch.NAME].check().state, 'live');
  });
  check('mixed native and legacy members refuse the complete package', () => {
    reset(); replaceNative(roots[0]);
    fs.writeFileSync(good[1], fixture.sources['dist/src/commands/workflow.js']);
    const before = snapshot(good), result = compose.applyComposed(selected, { files: new Set([good[0]]), cliTargets: [] });
    assert(result.incomplete > 0); assert.equal(result.patched, 0);
    assert.deepEqual(snapshot(good), before);
    assert.notEqual(nativeTargetSupersessions[patch.NAME].check().state, 'superseded');
  });
  check('unknown native mutation and absent companion block retirement', () => {
    for (const mutation of ['changed', 'absent']) {
      reset(); roots.forEach(replaceNative);
      if (mutation === 'changed') fs.appendFileSync(other[1], '\n// unqualified change');
      else fs.unlinkSync(other[1]);
      const before = snapshot(other);
      assert.notEqual(nativeTargetSupersessions[patch.NAME].check().state, 'superseded');
      const result = compose.applyComposed(selected, { files: new Set([other[0]]), cliTargets: [] });
      assert(result.incomplete > 0); assert.equal(result.patched, 0); assert.deepEqual(snapshot(other), before);
    }
  });
  check('target registrations and complete source application', () => {
    reset();
    assert(registry.PLUGIN_TARGETS.includes(patch.NAME)); assert(compose.COMPOSE_TARGETS.includes(patch.NAME));
    assert(registry.PLUGIN_INFO[patch.NAME].includes('#5303'));
    assert.equal(patch.discover().length, 4); assert.equal(patch.preflight().ok, true);
    const result = compose.applyComposed(selected, { cliTargets: [] });
    assert.equal(result.errors, 0, result.log.join('\n')); assert.equal(result.incomplete, 0, result.log.join('\n'));
    assert.equal(result.patched, 4);
    for (const file of [...good, ...other]) {
      assert(patch.isPatched(fs.readFileSync(file, 'utf8')));
      assert.equal(fs.readFileSync(file + '.rsp-backup', 'utf8'), fixture.sources[path.relative(roots.find(root => file.startsWith(root)), file)]);
    }
    assert.equal(compose.applyComposed(selected, { cliTargets: [] }).patched, 0);
    const restored = compose.reconcile([], selected);
    assert.equal(restored.errors, 0, restored.log.join('\n'));
    for (const root of roots) for (const file of members(root)) assert.equal(fs.readFileSync(file, 'utf8'), fixture.sources[path.relative(root, file)]);
  });
  for (const chosen of [0, 1]) check('narrow member selection closes entire package ' + chosen, () => {
    reset();
    const untouched = snapshot(other);
    const result = compose.applyComposed(selected, { cliTargets: [], files: new Set([good[chosen]]) });
    assert.equal(result.errors, 0, result.log.join('\n')); assert.equal(result.incomplete, 0, result.log.join('\n'));
    assert.equal(result.patched, 2); good.forEach(file => assert(patch.isPatched(fs.readFileSync(file, 'utf8'))));
    assert.deepEqual(snapshot(other), untouched);
  });
  for (const broken of [0, 1]) for (const kind of ['missing', 'foreign', 'symlink', 'swapped']) {
    check(`whole package refusal for ${kind} companion ${broken}`, () => {
      reset();
      if (kind === 'missing') fs.unlinkSync(other[broken]);
      else if (kind === 'foreign') fs.appendFileSync(other[broken], '\n// unknown source');
      else if (kind === 'symlink') { fs.unlinkSync(other[broken]); fs.symlinkSync(good[broken], other[broken]); }
      else fs.writeFileSync(other[broken], fs.readFileSync(other[1 - broken], 'utf8'));
      const before = snapshot(other), goodBefore = snapshot(good);
      const result = compose.applyComposed(selected, { cliTargets: [], files: new Set([good[0], other[1 - broken]]) });
      assert.equal(result.errors, 0, result.log.join('\n')); assert(result.incomplete > 0);
      assert.equal(result.patched, kind === 'symlink' ? 0 : 2,
        'physical alias coupling protects both packages; independent healthy package may change');
      assert.deepEqual(snapshot(other), before, 'both source members and backups of refused package stay unchanged');
      if (kind === 'symlink') assert.deepEqual(snapshot(good), goodBefore);
      else good.forEach(file => assert(patch.isPatched(fs.readFileSync(file, 'utf8'))));
    });
  }
  check('foreign manifest cannot authorize either member', () => {
    reset(); fs.writeFileSync(path.join(roots[1], 'package.json'), JSON.stringify({ name: 'unrelated-package' }));
    const before = snapshot(other), result = compose.applyComposed(selected, { cliTargets: [] });
    assert(result.incomplete > 0); assert.equal(result.patched, 2); assert.deepEqual(snapshot(other), before);
  });
  check('unknown modified installed member refuses entire inverse', () => {
    reset(); assert.equal(compose.applyComposed(selected, { cliTargets: [] }).patched, 4);
    fs.appendFileSync(other[1], '\n// unknown active edit');
    const before = snapshot([...good, ...other]), result = compose.reconcile([], selected);
    assert.equal(result.unresolved, 1); assert(result.errors > 0);
    assert.deepEqual(snapshot([...good, ...other]), before);
  });
  const { descriptor: sibling } = await import('../lib/ruflo-mcp-notifications/patcher.mjs');
  const original = { ...sibling };
  try {
    Object.assign(sibling, { discover: () => [good[1], other[1]],
      patchSource: source => ({ next: source, applied: [], missing: [] }),
      hasPatch: () => false, isPatched: () => true, reverse: source => source });
    check('selected shared-owner refusal protects both producer and consumer', () => {
      reset();
      sibling.preflight = () => ({ ok: false, errors: ['inert sibling refusal'], blockedFiles: [other[1]] });
      const before = snapshot(other);
      const result = compose.applyComposed([...selected, sibling.name], { cliTargets: [], files: new Set([good[0], other[0]]) });
      assert.equal(result.errors, 0, result.log.join('\n')); assert(result.incomplete > 0);
      assert.equal(result.patched, 2); assert.deepEqual(snapshot(other), before);
    });
    check('removed owner still couples restoration to surviving claimant refusal', () => {
      reset(); sibling.preflight = () => ({ ok: true });
      assert.equal(compose.applyComposed([...selected, sibling.name], { cliTargets: [] }).patched, 4);
      sibling.preflight = () => ({ ok: false, errors: ['inert surviving claimant refusal'], blockedFiles: [other[1]] });
      const before = snapshot(other), result = compose.reconcile([sibling.name], selected);
      assert.equal(result.unresolved, 1); assert(result.incomplete > 0); assert.deepEqual(snapshot(other), before);
    });
  } finally {
    for (const key of Object.keys(sibling)) if (!Object.hasOwn(original, key)) delete sibling[key];
    Object.assign(sibling, original);
  }
  console.log(`PASS workflow status composition: ${passed} checks; complete bundle, partial selection, refusal propagation, exact restoration`);
} finally { fs.rmSync(tmp, { recursive: true, force: true }); }
