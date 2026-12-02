import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { captureInputs, inputObservation } from '../lib/composition-inputs.mjs';
import { healthPass, inspectHealthProof, readHealthProof, writeHealthProof } from '../lib/incremental-health.mjs';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rsp-incremental-health-'));
try {
  const a = path.join(root, 'a'), b = path.join(root, 'b'), absent = path.join(root, 'missing');
  fs.writeFileSync(a, 'first'); fs.writeFileSync(b, 'other');
  let calls = 0;
  const qualify = (previous = null) => {
    const pass = healthPass({ previous });
    for (const file of [a, b]) pass.qualify(file, {}, () => {
      calls++; return { ok: fs.readFileSync(file, 'utf8') !== 'false' };
    });
    return pass.finish();
  };
  const sharedPass = healthPass();
  const owners = Array.from({ length: 80 }, (_, i) => `shared:${i}`);
  for (const owner of owners) sharedPass.qualify(owner, {}, () => ({ bytes: fs.readFileSync(a).length }));
  sharedPass.qualify('independent', {}, () => ({ bytes: fs.readFileSync(b).length }));
  const shared = sharedPass.finish(), fact = shared.facts.find(f => f.path === a);
  const expected = fact.result; let comparisons = 0;
  Object.defineProperty(fact, 'result', { configurable: true, enumerable: true,
    get() { comparisons++; return expected; } });
  assert.equal(inspectHealthProof(shared, null).settled, true);
  assert.equal(comparisons, 2, 'one proof-integrity serialization and one comparison per interned fact');
  Object.defineProperty(fact, 'result', { configurable: true, enumerable: true, writable: true, value: expected });
  fs.writeFileSync(a, 'changed shared input');
  assert.deepEqual(inspectHealthProof(shared, null).changed, owners,
    'one changed shared fact invalidates all of its owners and no independent owner');
  fs.writeFileSync(a, 'first');
  console.log('✓ shared input compared once while every dependent owner remains covered');
  const first = qualify(); assert.equal(calls, 2);
  const unchanged = qualify(first); assert.equal(calls, 2);
  assert.equal(unchanged.changed.length, 0);
  assert.equal(unchanged.stats.files, 2, 'physical contents read once in a health observation');
  const times = fs.statSync(a); fs.writeFileSync(a, 'false'); fs.utimesSync(a, times.atime, times.mtime);
  const changed = qualify(unchanged); assert.equal(calls, 3);
  assert.deepEqual(changed.changed, [a]); assert.equal(changed.units[a].value.ok, false);
  const refused = qualify(changed); assert.equal(calls, 3); assert.equal(refused.units[a].value.ok, false);
  const captured = captureInputs(() => ({ missing: !fs.existsSync(absent), files: fs.readdirSync(root), source: fs.readFileSync(b).length }));
  assert.equal(captured.reusable, true);
  fs.writeFileSync(absent, 'new');
  assert.equal(inputObservation().matches(captured.inputs), false, 'negative and directory membership facts invalidate');
  const alias = path.join(root, 'alias'); fs.symlinkSync(a, alias);
  const linked = captureInputs(() => fs.readFileSync(alias, 'utf8').length);
  fs.unlinkSync(alias); fs.symlinkSync(b, alias);
  assert.equal(inputObservation().matches(linked.inputs), false, 'retargeting an alias invalidates its owner');
  const race = inputObservation(); assert.equal(race.matches(linked.inputs), false);
  const stable = captureInputs(() => fs.readFileSync(b, 'utf8').length), check = inputObservation();
  assert.equal(check.matches(stable.inputs), true); fs.renameSync(b, b + '.old'); fs.writeFileSync(b, 'other');
  assert.equal(check.finish(), false, 'replacement after a read cannot publish health');
  const proofFile = path.join(root, 'proof.json'); writeHealthProof(proofFile, refused);
  assert.equal(readHealthProof(proofFile).sha256, refused.sha256);
  fs.writeFileSync(proofFile, JSON.stringify({ ...refused, schema: 1 }));
  assert.equal(readHealthProof(proofFile), null, 'old proof lacks the explicit selector contract');
  writeHealthProof(proofFile, refused);
  fs.appendFileSync(proofFile, 'broken'); assert.equal(readHealthProof(proofFile), null);
  const read = fs.readFileSync;
  assert.throws(() => captureInputs(() => { throw Error('refused'); }), /refused/);
  assert.equal(fs.readFileSync, read, 'readers restored on exceptions');
  console.log('✓ health facts: unchanged, selective, known refusal, content, aliases, negatives, races, private atomic proof');
} finally { fs.rmSync(root, { recursive: true, force: true }); }
