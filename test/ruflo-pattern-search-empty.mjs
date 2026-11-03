import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const temporary = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'rsp-pattern-search-empty-test-')));
process.env.RUFLO_SOURCE_PATCH_HOME = path.join(temporary, 'state');
process.env.RUFLO_GLOBAL_ROOT = path.join(temporary, 'global');
process.env.RUFLO_NPX_ROOT = path.join(temporary, 'npx');
process.env.RSP_CODEX_HOME = path.join(temporary, '.codex');
const patch = await import('../lib/ruflo-pattern-search-empty/patcher.mjs');
const { exercisePatternSearchEmpty, probePatternSearchEmptyReplacement } = await import('../lib/ruflo-pattern-search-empty/probe.mjs');
const receipt = await import('../lib/ruflo-pattern-receipt/patcher.mjs');
const compose = await import('../lib/plugin-compose.mjs');
const fixture = fs.readFileSync(new URL('./fixtures/ruflo-pattern-search-empty/agentdb-pattern-search.js', import.meta.url), 'utf8');
const store = fs.readFileSync(new URL('./fixtures/ruflo-pattern-receipt/agentdb-tools.js', import.meta.url), 'utf8');
const combined = store + '\n' + fixture.slice(fixture.indexOf('export const agentdbPatternSearch'));
const file = path.join(process.env.RUFLO_GLOBAL_ROOT, '@claude-flow/cli/dist/src/mcp-tools/agentdb-tools.js');
const write = (file, text) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); };
const healthy = result => {
  assert.equal(result.errors, 0, JSON.stringify(result));
  assert.equal(result.incomplete, 0, JSON.stringify(result));
};
try {
  await assert.rejects(exercisePatternSearchEmpty(fixture), /healthy native search/, 'healthy empty misclassification reproduced');
  const fixed = patch.patchSource(fixture);
  assert.deepEqual(fixed.missing, []);
  assert.equal(patch.isPatched(fixed.next), true);
  assert.deepEqual(patch.patchSource(fixed.next), { next: fixed.next, applied: [], missing: [] });
  assert.equal(patch.reverseSource(fixed.next), fixture);
  assert.equal((await exercisePatternSearchEmpty(fixed.next)).cases, 10);
  for (const broken of [fixture + fixture, fixture.replace(patch.ANCHOR, '// anchor drift\n'),
    fixed.next + fixed.next, fixed.next.replace('&& !result.degraded', '&& false')]) {
    assert.equal(patch.patchSource(broken).next, broken);
    assert.ok(patch.patchSource(broken).missing.length);
  }
  for (const guard of ['!result.degraded', '!result.error', 'result.success !== false', 'Array.isArray(result.results)']) {
    await assert.rejects(exercisePatternSearchEmpty(fixed.next.replace(guard, 'true')), undefined,
      `${guard}: mutation must not classify failed/malformed responses as healthy`);
  }
  write(file, combined);
  assert.deepEqual(patch.discover(), [file]);
  assert.equal(patch.preflight().ok, true);
  assert.equal(probePatternSearchEmptyReplacement({ files: [file], installed: [] }).state, 'live');
  const names = [receipt.NAME, patch.NAME];
  healthy(compose.applyComposed(names));
  const expected = patch.patchSource(receipt.patchSource(combined).next).next;
  assert.equal(fs.readFileSync(file, 'utf8'), expected);
  assert.equal(fs.readFileSync(file + '.rsp-backup', 'utf8'), combined, 'siblings retain one exact pristine');
  assert.equal(compose.applyComposed(names).patched, 0, 'reapplication is idempotent');
  assert.equal(probePatternSearchEmptyReplacement({ files: [file], installed: names }).state, 'live', 'patch cannot retire itself');
  healthy(compose.reconcile([receipt.NAME], [patch.NAME]));
  assert.equal(fs.readFileSync(file, 'utf8'), receipt.patchSource(combined).next, 'search removal preserves receipt sibling');
  healthy(compose.applyComposed(names));
  healthy(compose.reconcile([patch.NAME], [receipt.NAME]));
  assert.equal(fs.readFileSync(file, 'utf8'), patch.patchSource(combined).next, 'receipt removal preserves search sibling');
  healthy(compose.reconcile([], [patch.NAME]));
  assert.equal(fs.readFileSync(file, 'utf8'), combined, 'last removal restores exact original');
  write(file, fixed.next.replace(patch.PATCH_MARKER, 'upstream native healthy-empty behavior'));
  assert.equal(probePatternSearchEmptyReplacement({ files: [file], installed: [] }).state, 'superseded', 'only native behavior retires repair');
  write(file, fixture.replace(patch.ANCHOR, '// unsupported drift\n'));
  assert.equal(patch.preflight().ok, false);
  assert.ok(compose.applyComposed([patch.NAME]).incomplete > 0);
  console.log('ruflo-pattern-search-empty: healthy zero hits, degraded/error preservation, mutation guards, composition, exact restoration and native retirement passed');
} finally { fs.rmSync(temporary, { recursive: true, force: true }); }
