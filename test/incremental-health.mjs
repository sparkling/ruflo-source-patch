import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { captureInputs, inputObservation, observeEnvironment } from '../lib/composition-inputs.mjs';
import { healthPass, inspectHealthProof, pendingHealthRepair, readHealthProof, writeHealthProof } from '../lib/incremental-health.mjs';

const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'rsp-incremental-health-')));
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
  const diagnostic = (prepare, mutate, expected) => {
    const pass = healthPass({ phase: 'before-effects' });
    pass.qualify('fixture-owner', {}, prepare);
    mutate();
    assert.throws(() => pass.finish(), error => {
      assert.equal(error.code, 'RSP_HEALTH_INPUT_CHANGED');
      assert.equal(error.diagnostic.phase, 'before-effects');
      assert.equal(error.diagnostic.unit, 'fixture-owner');
      for (const [key, value] of Object.entries(expected)) assert.equal(error.diagnostic[key], value);
      assert.match(error.diagnostic.expectedSha256, /^[a-f0-9]{64}$/);
      assert.match(error.diagnostic.actualSha256, /^[a-f0-9]{64}$/);
      assert.ok(!error.message.includes('synthetic-private-source'));
      return true;
    });
  };
  const input = path.join(root, 'diagnostic-source'), directory = path.join(root, 'diagnostic-directory');
  fs.writeFileSync(input, 'synthetic-private-source'); fs.mkdirSync(directory);
  diagnostic(() => { fs.readFileSync(input); return true; }, () => fs.writeFileSync(input, 'changed'),
    { operation: 'readFileSync', path: input, stage: 'compare' });
  diagnostic(() => { fs.readdirSync(directory); return true; }, () => fs.writeFileSync(path.join(directory, 'new'), ''),
    { operation: 'readdirSync', path: directory, stage: 'compare' });
  const selector = process.env.RUFLO_BIN;
  try {
    diagnostic(() => { observeEnvironment('RUFLO_BIN'); return true; }, () => { process.env.RUFLO_BIN = 'synthetic-private-source'; },
      { operation: 'environment', selector: 'RUFLO_BIN', stage: 'compare' });
  } finally { if (selector === undefined) delete process.env.RUFLO_BIN; else process.env.RUFLO_BIN = selector; }
  const baseline = qualify();
  fs.appendFileSync(a, 'legitimate prior difference');
  const later = healthPass({ previous: baseline, phase: 'after-effects' });
  later.qualify(a, {}, () => ({ ok: fs.readFileSync(a, 'utf8') !== 'false' }));
  later.qualify(b, {}, () => { throw Error('unchanged unit must reuse'); });
  fs.appendFileSync(b, 'actual later change');
  assert.throws(() => later.finish(), error => {
    assert.equal(error.diagnostic.phase, 'after-effects');
    assert.equal(error.diagnostic.stage, 'final');
    assert.equal(error.diagnostic.unit, b);
    assert.equal(error.diagnostic.path, b, 'a harmless prior-context mismatch must not replace the later failure');
    return true;
  });
  fs.writeFileSync(b, 'other');
  const final = healthPass({ phase: 'after-maintenance' });
  final.qualify('final-owner', {}, () => { fs.readFileSync(input); return true; });
  const realpath = fs.realpathSync.native; let reads = 0;
  fs.realpathSync.native = function(file, ...args) {
    if (file === input && ++reads === 2) fs.appendFileSync(input, 'concurrent change');
    return realpath.call(this, file, ...args);
  };
  try {
    assert.throws(() => final.finish(), error => {
      assert.equal(error.diagnostic.phase, 'after-maintenance');
      assert.equal(error.diagnostic.unit, 'final-owner');
      assert.equal(error.diagnostic.stage, 'final');
      assert.equal(error.diagnostic.path, input);
      return true;
    });
  } finally { fs.realpathSync.native = realpath; }
  console.log('✓ first qualified mismatch names owner, input and phase without source or selector values');

  const owned = path.join(root, 'physical-stable'), link = path.join(root, 'stable-link');
  fs.mkdirSync(owned, { mode: 0o700 }); fs.symlinkSync(owned, link);
  fs.chmodSync(owned, 0o775); // Exact approved guest layout, independent of the fixture umask.
  const linkedProof = path.join(link, 'source-health.json');
  assert.throws(() => writeHealthProof(linkedProof, refused), /Foreign health proof directory/,
    'an arbitrary symlink is not an approved stable root');
  writeHealthProof(linkedProof, refused, { stableRoot: link });
  assert.equal(readHealthProof(linkedProof).sha256, refused.sha256);
  assert.equal(fs.lstatSync(link).isSymbolicLink(), true);
  assert.equal(fs.statSync(path.join(owned, 'source-health.json')).mode & 0o777, 0o600);
  assert.throws(() => writeHealthProof(linkedProof, refused, { stableRoot: root }), /Foreign health proof directory/);
  const linkedFile = path.join(owned, 'source-health.json');
  fs.linkSync(linkedFile, path.join(owned, 'hardlink'));
  assert.throws(() => writeHealthProof(linkedProof, refused, { stableRoot: link }), /Foreign health proof/);
  fs.unlinkSync(path.join(owned, 'hardlink'));
  fs.chmodSync(owned, 0o777);
  assert.throws(() => writeHealthProof(linkedProof, refused, { stableRoot: link }), /Foreign health proof directory/);
  fs.chmodSync(owned, 0o775);
  const other = path.join(root, 'other-stable'); fs.mkdirSync(other, { mode: 0o700 });
  const write = fs.writeFileSync;
  let changedRoot = false;
  fs.writeFileSync = function(file, ...args) {
    const out = write.call(this, file, ...args);
    if (!changedRoot && (typeof file === 'number' || String(file).endsWith('.tmp'))) {
      changedRoot = true; fs.unlinkSync(link); fs.symlinkSync(other, link);
    }
    return out;
  };
  try { assert.throws(() => writeHealthProof(linkedProof, refused, { stableRoot: link }), /Health proof directory changed/); }
  finally { fs.writeFileSync = write; }
  assert.equal(fs.existsSync(path.join(other, 'source-health.json')), false);
  assert.equal(fs.readdirSync(owned).some(name => name.endsWith('.tmp')), false);
  fs.unlinkSync(link); fs.symlinkSync(owned, link);
  for (const foreign of [link, owned]) {
    const lstat = fs.lstatSync;
    fs.lstatSync = function(file, ...args) {
      const result = lstat.call(this, file, ...args);
      if (file !== foreign) return result;
      return Object.assign(Object.create(result), { uid: typeof result.uid === 'bigint' ? result.uid + 1n : result.uid + 1 });
    };
    try { assert.throws(() => writeHealthProof(linkedProof, refused, { stableRoot: link }), /Foreign health proof directory/); }
    finally { fs.lstatSync = lstat; }
  }
  fs.unlinkSync(linkedFile); fs.symlinkSync(proofFile, linkedFile);
  assert.throws(() => writeHealthProof(linkedProof, refused, { stableRoot: link }), /Foreign health proof/);
  fs.unlinkSync(linkedFile); writeHealthProof(linkedProof, refused, { stableRoot: link });
  const replacement = '{"foreignReplacement":true}';
  fs.writeFileSync = function(file, ...args) {
    const out = write.call(this, file, ...args);
    if (typeof file === 'number') {
      fs.unlinkSync(linkedFile); write.call(this, linkedFile, replacement, { mode: 0o600 });
    }
    return out;
  };
  try { assert.throws(() => writeHealthProof(linkedProof, refused, { stableRoot: link }), /Health proof replaced before publication/); }
  finally { fs.writeFileSync = write; }
  assert.equal(fs.readFileSync(linkedFile, 'utf8'), replacement, 'a concurrent proof replacement is never overwritten');
  fs.writeFileSync = function(file, ...args) {
    const out = write.call(this, file, ...args);
    if (typeof file === 'number') { fs.renameSync(owned, owned + '.replaced'); fs.mkdirSync(owned, { mode: 0o700 }); }
    return out;
  };
  try { assert.throws(() => writeHealthProof(linkedProof, refused, { stableRoot: link }), /Health proof directory changed/); }
  finally { fs.writeFileSync = write; }
  assert.equal(fs.existsSync(linkedFile), false, 'replacement physical directory receives no proof');
  console.log('✓ approved stable alias publishes privately; arbitrary links, unsafe roots, hardlinks and retargets refuse');
  const originalPath = process.env.PATH;
  try {
    const bins = ['context-a', 'context-b', 'context-c'].map(name => path.join(root, name));
    const code = path.join(root, 'owner.mjs'), missing = path.join(root, 'earlier-bin');
    fs.writeFileSync(code, 'qualified owner');
    for (const [i, dir] of bins.entries()) { fs.mkdirSync(dir); fs.writeFileSync(path.join(dir, 'probe'), i === 1 ? 'false' : 'true'); }
    const contexts = [missing + path.delimiter + bins[0], bins[1], bins[2]];
    const calls = { dependent: 0, independent: 0 };
    const select = { desired: ['dependent', 'independent'] };
    const qualifyContext = previous => {
      const pass = healthPass({ previous, selection: select });
      pass.qualify('dependent', { code: [code] }, () => {
        calls.dependent++; observeEnvironment('PATH');
        const file = process.env.PATH.split(path.delimiter).map(dir => path.join(dir, 'probe')).find(file => fs.existsSync(file));
        return { ok: fs.readFileSync(file, 'utf8') === 'true' };
      });
      pass.qualify('independent', {}, () => { calls.independent++; return { ok: fs.readFileSync(b, 'utf8') === 'other' }; });
      const scope = process.env.PATH === contexts[0] ? 'a-only' : 'other-only';
      pass.qualify(scope, {}, () => { observeEnvironment('PATH'); return { ok: true }; });
      return pass.finish();
    };
    process.env.PATH = contexts[0]; const first = qualifyContext();
    process.env.PATH = contexts[1]; const second = qualifyContext(first);
    assert.deepEqual(calls, { dependent: 2, independent: 1 });
    assert.ok(second.prior); assert.equal(second.prior.units.independent, undefined, 'unchanged units are shared');
    assert.deepEqual(second.prior.removed, ['other-only']);
    const serialized = path.join(root, 'contexts.json'); writeHealthProof(serialized, second);
    const roundtrip = readHealthProof(serialized);
    for (let i = 0; i < 3; i++) for (const [index, value] of [true, false].entries()) {
      process.env.PATH = contexts[index];
      const observed = inspectHealthProof(roundtrip, select);
      assert.equal(observed.settled, true); assert.equal(observed.units.dependent.value.ok, value);
      assert.equal(Object.hasOwn(observed.units, 'a-only'), index === 0);
      assert.equal(Object.hasOwn(observed.units, 'other-only'), index === 1);
    }
    assert.deepEqual(calls, { dependent: 2, independent: 1 });
    assert.equal(inspectHealthProof(roundtrip, { desired: [] }).settled, false);
    process.env.PATH = contexts[0];
    const pending = pendingHealthRepair(second, { files: [], owners: [], errors: ['retry maintenance'], maintenance: ['stable'] });
    assert.equal(pending.prior, undefined);
    assert.equal(inspectHealthProof(pending, select).settled, false);
    const retried = qualifyContext(pending);
    assert.equal(retried.prior, undefined, 'pending work cannot preserve an alternate settlement');
    assert.equal(calls.dependent, 3); assert.equal(calls.independent, 1);
    fs.mkdirSync(missing); fs.writeFileSync(path.join(missing, 'probe'), 'false');
    assert.deepEqual(inspectHealthProof(second, select).changed, ['dependent'], 'old negative candidates remain binding');
    fs.rmSync(missing, { recursive: true });
    fs.writeFileSync(code, 'changed owner');
    assert.deepEqual(inspectHealthProof(second, select).changed, ['dependent'], 'old context binds its owner implementation');
    const updated = qualifyContext(second);
    assert.equal(calls.independent, 1);
    process.env.PATH = contexts[1]; assert.deepEqual(inspectHealthProof(updated, select).changed, ['dependent']);
    const refreshed = qualifyContext(updated);
    process.env.PATH = contexts[2]; const third = qualifyContext(refreshed);
    assert.ok(third.prior); assert.equal(third.prior.prior, undefined);
    assert.ok(!third.facts.some(f => f.path === path.join(bins[0], 'probe')), 'evicted context facts are pruned');
    process.env.PATH = contexts[1]; assert.equal(inspectHealthProof(third, select).settled, true);
    process.env.PATH = contexts[0]; assert.equal(inspectHealthProof(third, select).settled, false);
    const malformed = mutate => {
      const copy = JSON.parse(JSON.stringify(second)); mutate(copy);
      copy.sha256 = createHash('sha256').update(JSON.stringify({ units: copy.units, facts: copy.facts,
        selection: copy.selection, prior: copy.prior })).digest('hex');
      assert.equal(inspectHealthProof(copy, select).settled, false);
    };
    malformed(p => p.prior.removed.push('other-only'));
    malformed(p => p.prior.removed.push('dependent'));
    malformed(p => p.prior.prior = {});
    malformed(p => p.prior.units.dependent.inputs.push(p.facts.length));
    malformed(p => p.prior.units.dependent.environment.SECRET = '0'.repeat(64));
    console.log('✓ bounded coherent contexts: alternation, refusals, key scope, negatives, code, pending veto, eviction and parsing');
  } finally { if (originalPath === undefined) delete process.env.PATH; else process.env.PATH = originalPath; }
} finally { fs.rmSync(root, { recursive: true, force: true }); }
