import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { isKnownComposition } from '../lib/composition-proof.mjs';
import { applyComposed } from '../lib/plugin-compose.mjs';
const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const names = ['brain-gemini-generations', 'gemini-mcp-diagnostics', 'gemini-precompress', 'gemini-session-retention'];
const targets = await Promise.all(names.map(name => import(`../lib/${name}/patcher.mjs`)));
const published = path.join(root, '.local/upgrade-audit-20261129/gemini/package/bundle');
const candidates = fs.existsSync(published)
  ? fs.readdirSync(published).filter(name => name.endsWith('.js')).map(name => path.join(published, name))
  : [...new Set(targets.flatMap(target => target.discover()))].filter(file => file.includes('/@google/gemini-cli/'));
let exercised = 0;
let nativeExample;
for (const file of candidates) {
  let native = fs.readFileSync(file, 'utf8');
  for (const target of [...targets].reverse()) native = target.reverse(native);
  const owners = targets.filter(target => !target.historicalPatchSource(native).missing.length);
  if (!owners.length) continue;
  nativeExample ||= { native, owners };
  for (let mask = 0; mask < 2 ** owners.length; mask++) {
    let prior = native;
    for (let i = 0; i < owners.length; i++) if (mask & (1 << i)) prior = owners[i].historicalPatchSource(prior).next;
    if (prior !== native) assert(isKnownComposition(native, prior, owners.map(target => target.descriptor), file));
    let restored = prior;
    for (const owner of owners) {
      assert.equal(owner.descriptor.restorationOnly, true);
      const result = owner.patchSource(restored);
      assert.deepEqual(result.missing, [], `${owner.NAME} withdrawal`);
      restored = result.next;
      assert(!owner.hasPatch(restored));
      assert.equal(owner.patchSource(restored).next, restored, 'reapplication cannot recreate a client patch');
    }
    assert.equal(restored, native, 'exact upstream bytes restored for every known composition');
    exercised++;
  }
}
assert(exercised >= 2, 'installed or published Gemini source required');
const fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'rsp-native-client-withdrawal-'));
const nativeFile = path.join(fixture, 'chunk-NATIVE.js');
const discoveries = targets.map(target => target.descriptor.discover);
try {
  fs.writeFileSync(nativeFile, nativeExample.native, { flag: 'wx', mode: 0o600 });
  fs.chmodSync(nativeFile, 0o444);
  assert.equal(fs.statSync(nativeFile).mode & 0o777, 0o444, 'fixture starts read-only under a restrictive umask');
  for (const target of targets) target.descriptor.discover = () =>
    nativeExample.owners.includes(target) ? [nativeFile] : [];
  const result = applyComposed(nativeExample.owners.map(target => target.NAME), { files: [nativeFile], cliTargets: [] });
  assert.equal(result.errors, 0);
  assert.equal(result.incomplete, 0);
  assert.equal(result.patched, 0);
  assert.equal(result.unchanged, 1);
  assert.equal(fs.readFileSync(nativeFile, 'utf8'), nativeExample.native);
  assert.equal(fs.existsSync(nativeFile + '.rsp-backup'), false,
    'qualified native client restoration must not create a backup or require write access');
  assert.equal(fs.statSync(nativeFile).mode & 0o777, 0o444);
} finally {
  targets.forEach((target, index) => { target.descriptor.discover = discoveries[index]; });
  fs.rmSync(fixture, { recursive: true, force: true });
}
for (const target of targets) {
  const unknown = '// unrecognized vendor revision\n' + target.MARKER;
  assert(target.patchSource(unknown).missing.length);
  assert.equal(target.patchSource(unknown).next, unknown, 'unproved bytes preserved');
}
console.log(`vendor-client-withdrawal: ${exercised} native/subset restorations, no reapplication, unknown edits preserved`);
