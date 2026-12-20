import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { captureInputs, inputObservation, observeEnvironment } from '../lib/composition-inputs.mjs';
import { healthPass, inspectHealthProof, pendingHealthRepair, readHealthProof, writeHealthProof, encodeHealthProof } from '../lib/incremental-health.mjs';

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
    const bins = ['context-a', 'context-b', 'context-c', 'context-d'].map(name => path.join(root, name));
    const code = path.join(root, 'owner.mjs'), missing = path.join(root, 'earlier-bin');
    fs.writeFileSync(code, 'qualified owner');
    for (const [i, dir] of bins.entries()) { fs.mkdirSync(dir); fs.writeFileSync(path.join(dir, 'probe'), i === 1 ? 'false' : 'true'); }
    const contexts = [missing + path.delimiter + bins[0], ...bins.slice(1)];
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
    const [keyA] = Object.keys(second.contexts), sparseA = second.contexts[keyA];
    assert.equal(sparseA.units.independent, undefined, 'unchanged units are shared');
    assert.deepEqual(sparseA.removed, ['other-only']);
    const freshLegacy = { schema: 3, units: structuredClone(second.units), facts: structuredClone(second.facts),
      selection: select, prior: structuredClone(sparseA) };
    freshLegacy.sha256 = createHash('sha256').update(JSON.stringify({ units: freshLegacy.units,
      facts: freshLegacy.facts, selection: select, prior: freshLegacy.prior })).digest('hex');
    const legacyFile = path.join(root, 'legacy.json'); writeHealthProof(legacyFile, freshLegacy);
    for (const context of contexts.slice(0, 2)) {
      process.env.PATH = context;
      assert.equal(inspectHealthProof(readHealthProof(legacyFile), select).settled, true,
        'untouched schema3 current/prior still receive complete freshness checks');
    }
    process.env.PATH = contexts[2]; const third = qualifyContext(second);
    process.env.PATH = contexts[3]; const fourth = qualifyContext(third);
    assert.equal(Object.keys(fourth.contexts).length, 3);
    const serialized = path.join(root, 'contexts.json'); writeHealthProof(serialized, second);
    writeHealthProof(serialized, fourth);
    const roundtrip = readHealthProof(serialized), bytes = fs.readFileSync(serialized);
    for (const index of [0, 1, 2, 0, 2, 1, 3, 1, 0, 2, 3]) {
      process.env.PATH = contexts[index];
      const observed = inspectHealthProof(roundtrip, select);
      assert.equal(observed.settled, true); assert.equal(observed.units.dependent.value.ok, index !== 1);
      assert.equal(Object.hasOwn(observed.units, 'a-only'), index === 0);
      assert.equal(Object.hasOwn(observed.units, 'other-only'), index !== 0);
    }
    assert.deepEqual(calls, { dependent: 4, independent: 1 });
    assert.deepEqual(fs.readFileSync(serialized), bytes, 'observations never rotate or rewrite admitted views');
    const same = qualifyContext(fourth);
    assert.equal(same.sha256, fourth.sha256, 'same-context requalification deduplicates exactly');
    assert.equal(inspectHealthProof(roundtrip, { desired: [] }).settled, false);
    process.env.PATH = contexts[0];
    const pending = pendingHealthRepair(fourth, { files: [], owners: [], errors: ['retry maintenance'], maintenance: ['stable'] });
    assert.equal(pending.contexts, undefined);
    assert.equal(inspectHealthProof(pending, select).settled, false);
    const retried = qualifyContext(pending);
    assert.equal(retried.contexts, undefined, 'pending work cannot preserve any alternate settlement');
    assert.equal(calls.dependent, 5); assert.equal(calls.independent, 1);
    fs.mkdirSync(missing); fs.writeFileSync(path.join(missing, 'probe'), 'false');
    assert.deepEqual(inspectHealthProof(fourth, select).changed, ['dependent'], 'old negative candidates remain binding');
    fs.rmSync(missing, { recursive: true });
    fs.writeFileSync(code, 'changed owner');
    for (const context of contexts) {
      process.env.PATH = context;
      assert.deepEqual(inspectHealthProof(fourth, select).changed, ['dependent'], 'every context binds shared implementation');
    }
    process.env.PATH = contexts[0]; const updated = qualifyContext(fourth);
    assert.equal(calls.independent, 1);
    for (const context of contexts.slice(1)) {
      process.env.PATH = context;
      assert.deepEqual(inspectHealthProof(updated, select).changed, ['dependent'], 'refreshing A cannot certify B/C/D');
    }
    let refreshed = updated;
    for (const context of contexts.slice(1)) { process.env.PATH = context; refreshed = qualifyContext(refreshed); }
    const oldCode = fs.readFileSync(code);
    fs.writeFileSync(code, oldCode); // Content unchanged; observed metadata is still authoritative.
    for (const context of contexts) {
      process.env.PATH = context;
      assert.deepEqual(inspectHealthProof(refreshed, select).changed, ['dependent']);
    }
    let fresh = refreshed;
    for (const context of contexts) { process.env.PATH = context; fresh = qualifyContext(fresh); }
    assert.equal(Object.keys(fresh.contexts).length, 3);
    assert.equal(fresh.facts.filter(f => f.path === code).length, 1, 'superseded facts are pruned after all contexts refresh');
    const changedSelection = healthPass({ previous: fresh, selection: { desired: [] } }).finish();
    assert.equal(changedSelection.contexts, undefined, 'a new full selection cannot retain prior contexts');
    const checksum = proof => {
      proof.sha256 = encodeHealthProof(proof).hash;
      return proof;
    };
    const legacy = checksum({ ...structuredClone(second), schema: 3, contexts: undefined, prior: structuredClone(sparseA) });
    const legacyBefore = JSON.stringify(legacy);
    process.env.PATH = contexts[1];
    const migrated = qualifyContext(legacy);
    assert.equal(migrated.schema, 5); assert.ok(migrated.contexts);
    assert.equal(JSON.stringify(legacy), legacyBefore, 'validated legacy migration never changes its caller');
    const legacy4 = checksum({ ...structuredClone(fourth), schema: 4 });
    writeHealthProof(legacyFile, legacy4);
    assert.deepEqual(readHealthProof(legacyFile).contexts, legacy4.contexts);
    assert.equal(qualifyContext(readHealthProof(legacyFile)).schema, 5);
    assert.equal(inspectHealthProof({ ...legacy, sha256: '0'.repeat(64) }, select).settled, false);
    const malformed = mutate => {
      const copy = JSON.parse(JSON.stringify(second)); mutate(copy);
      assert.equal(inspectHealthProof(checksum(copy), select).settled, false);
    };
    malformed(p => p.contexts[keyA].removed.push('other-only'));
    malformed(p => p.contexts[keyA].removed.push('dependent'));
    malformed(p => p.contexts[keyA].contexts = {});
    malformed(p => p.contexts[keyA].units.dependent.inputs.push(p.facts.length));
    malformed(p => p.contexts[keyA].units.dependent.environment.SECRET = '0'.repeat(64));
    malformed(p => { p.contexts['0'.repeat(64)] = p.contexts[keyA]; });
    malformed(p => { p.units.independent.environment.PATH = p.contexts[keyA].units.dependent.environment.PATH; });
    console.log('✓ coherent context collection: four-context reuse, refusals, sparse keys, invalidation, pruning, legacy and pending');
  } finally { if (originalPath === undefined) delete process.env.PATH; else process.env.PATH = originalPath; }
  {
    const desired = ['resolver'], roots = ['node', 'user', 'system'].map(dir => path.join(root, dir));
    const select = globalRoots => ({ desired, context: { globalRoots, recordedRoots: roots } });
    const cli = select(roots), timer = select([roots[0], roots[2], roots[1]]);
    const third = select([...roots].reverse()), proofPath = path.join(root, 'orders.json');
    let calls = 0;
    const qualify = (previous, selection) => {
      const pass = healthPass({ previous, selection });
      pass.qualify('resolver', { selection: selection.context }, () => {
        calls++;
        return { first: selection.context.globalRoots[1], ok: selection === cli, source: fs.readFileSync(b, 'utf8') };
      });
      return pass.finish();
    };
    const first = qualify(null, cli);
    assert.equal(inspectHealthProof(first, timer).settled, false, 'an unseen order must qualify even under identical PATH');
    const second = qualify(first, timer);
    writeHealthProof(proofPath, second);
    const admitted = readHealthProof(proofPath);
    for (const selection of [cli, timer, cli, timer]) {
      const result = inspectHealthProof(admitted, selection);
      assert.equal(result.settled, true, 'both independently qualified root orders must survive');
      assert.equal(result.units.resolver.value.ok, selection === cli);
      assert.equal(result.units.resolver.value.first, selection.context.globalRoots[1]);
    }
    assert.equal(inspectHealthProof(admitted, third).settled, false);
    const back = qualify(admitted, cli);
    assert.equal(calls, 2, 'switching to the admitted order never invokes the resolver');
    assert.equal(inspectHealthProof(back, timer).units.resolver.value.ok, false);
    for (const selection of [select(roots.slice(1)), select([...roots, root]), { ...timer, desired: [] },
      { ...cli, context: { ...cli.context, recordedRoots: [] } }]) {
      assert.equal(inspectHealthProof(admitted, selection).settled, false);
      assert.equal(qualify(admitted, selection).contexts, undefined, 'only permutations can retain earlier scope');
    }
    const pending = pendingHealthRepair(admitted, { files: [b], owners: [], errors: ['retry'], maintenance: [] });
    assert.equal(inspectHealthProof(pending, cli).settled, false);
    assert.equal(qualify(pending, timer).contexts, undefined);
    const bad = structuredClone(admitted);
    Object.values(bad.contexts)[0].globalRoots = [...roots].reverse();
    bad.sha256 = encodeHealthProof(bad).hash;
    assert.equal(inspectHealthProof(bad, timer).settled, false, 'an order must match its context key');
    fs.writeFileSync(b, 'altered');
    for (const selection of [cli, timer]) assert.deepEqual(inspectHealthProof(admitted, selection).changed, ['resolver']);
    fs.writeFileSync(b, 'other');
    console.log('✓ exact ordered root views, negative verdicts, scope boundaries, pending, invalidation and wire binding');
  }
  const tablePass = healthPass({ selection: { desired: ['one', 'two'] } });
  for (const name of ['one', 'two']) tablePass.qualify(name, {}, () => ({
    ok: false, error: { optional: null, nested: [false, 0, 'historical diagnostic'] },
    bytes: fs.readFileSync(b).length + fs.readFileSync(a).length,
  }));
  const tableProof = tablePass.finish();
  for (const unit of Object.values(tableProof.units)) unit.inputs.push(...unit.inputs);
  tableProof.sha256 = encodeHealthProof(tableProof).hash;
  const tableFile = path.join(root, 'tables.json'); writeHealthProof(tableFile, tableProof);
  const wireTables = JSON.parse(fs.readFileSync(tableFile));
  assert.equal(wireTables.schema, 5);
  assert.equal(wireTables.inputSets.length, 1); assert.equal(wireTables.verdicts.length, 1);
  const unpacked = readHealthProof(tableFile);
  const expectedUnits = JSON.parse(JSON.stringify(tableProof.units));
  assert.deepEqual(unpacked.units, expectedUnits, 'ordered duplicate fact indices and optional diagnostics roundtrip');
  unpacked.units.one.value.error.nested[0] = true; unpacked.units.one.inputs.reverse();
  assert.deepEqual(unpacked.units.two, expectedUnits.two, 'one decoded unit cannot mutate another shared verdict/input list');
  const reused = healthPass({ previous: readHealthProof(tableFile), selection: tableProof.selection });
  const firstValue = reused.qualify('one', {}, () => { throw Error('must reuse negative'); }).value;
  firstValue.error.nested[0] = true;
  const secondValue = reused.qualify('two', {}, () => { throw Error('must reuse negative'); }).value;
  assert.equal(secondValue.error.nested[0], false);
  assert.equal(reused.finish().units.one.value.error.nested[0], false, 'returned verdict mutation cannot promote saved refusal');
  const invalidWire = mutate => {
    const copy = structuredClone(wireTables); mutate(copy);
    const { schema: version, sha256: ignored, ...body } = copy;
    copy.sha256 = createHash('sha256').update(JSON.stringify(body)).digest('hex');
    fs.writeFileSync(tableFile, JSON.stringify(copy));
    assert.equal(readHealthProof(tableFile), null);
  };
  for (const reference of [-1, 0.5, '0', 1, Number.MAX_SAFE_INTEGER]) {
    invalidWire(p => { p.units.one.inputs = reference; });
    invalidWire(p => { p.units.one.value = reference; });
  }
  invalidWire(p => { p.inputSets[0][0] = p.facts.length; });
  invalidWire(p => { p.inputSets[0] = { 0: 0 }; });
  invalidWire(p => { delete p.verdicts; });
  invalidWire(p => { p.inputSets.push([...p.inputSets[0]]); p.units.one.inputs = 1; });
  invalidWire(p => { p.verdicts.push(structuredClone(p.verdicts[0])); });
  invalidWire(p => { p.units.one.inputs = [0]; });
  writeHealthProof(tableFile, tableProof);
  const corrupt = JSON.parse(fs.readFileSync(tableFile)); corrupt.verdicts[0].ok = true;
  fs.writeFileSync(tableFile, JSON.stringify(corrupt)); assert.equal(readHealthProof(tableFile), null);
  console.log('✓ compact tables: exact duplicate order, optional errors, isolated verdicts and bounded/canonical references');
  const capacityFile = path.join(root, 'capacity', 'proof.json');
  const checksum = proof => {
    proof.sha256 = encodeHealthProof(proof).hash;
    return proof;
  };
  const smallPass = healthPass(); smallPass.qualify('size', {}, () => ({ padding: '' }));
  const small = smallPass.finish();
  writeHealthProof(capacityFile, small);
  for (const malformed of [null, {}, { facts: [] }, { facts: [], units: {} }])
    assert.throws(() => writeHealthProof(capacityFile, malformed), /Invalid health proof/);
  const hugePass = healthPass({ previous: small });
  hugePass.qualify('size', { selection: 'larger' }, () => ({ padding: 'é'.repeat(16 * 1024 * 1024) }));
  assert.throws(() => hugePass.finish(), error => error.code === 'RSP_HEALTH_CAPACITY');
  assert.equal(readHealthProof(capacityFile).sha256, small.sha256, 'candidate capacity refusal preserves old proof');
  const boundary = structuredClone(small), limit = 32 * 1024 * 1024;
  const wire = proof => encodeHealthProof(proof).text;
  const padding = limit - Buffer.byteLength(wire(boundary));
  boundary.units.size.value.padding = 'é'.repeat(Math.floor(padding / 2)) + (padding % 2 ? 'x' : '');
  checksum(boundary);
  assert.equal(Buffer.byteLength(wire(boundary)), limit);
  writeHealthProof(capacityFile, boundary);
  assert.equal(fs.statSync(capacityFile).size, limit);
  assert.equal(readHealthProof(capacityFile).sha256, boundary.sha256, 'exact UTF-8 byte bound is admitted');
  boundary.units.size.value.padding += 'x'; checksum(boundary);
  const beforeCapacity = fs.statSync(capacityFile);
  assert.throws(() => writeHealthProof(capacityFile, boundary), error => error.code === 'RSP_HEALTH_CAPACITY' && error.bytes === limit + 1);
  assert.equal(fs.statSync(capacityFile).ino, beforeCapacity.ino);
  assert.equal(fs.statSync(capacityFile).ctimeMs, beforeCapacity.ctimeMs);
  assert.deepEqual(fs.readdirSync(path.dirname(capacityFile)), ['proof.json'], 'over-capacity publication creates no temporary');
  fs.appendFileSync(capacityFile, 'x'); assert.equal(readHealthProof(capacityFile), null, 'over-limit reads refuse');
  writeHealthProof(capacityFile, small);
  const facts = structuredClone(small); facts.facts = Array.from({ length: 50000 }, () => stable.inputs[0]);
  checksum(facts); writeHealthProof(capacityFile, facts);
  assert.equal(readHealthProof(capacityFile).facts.length, 50000);
  facts.facts.push(stable.inputs[0]); checksum(facts);
  assert.throws(() => writeHealthProof(capacityFile, facts), error => error.code === 'RSP_HEALTH_CAPACITY' && error.facts === 50001);
  assert.equal(readHealthProof(capacityFile).facts.length, 50000);
  console.log('✓ candidate/publication capacity: exact UTF-8 and fact bounds, one-over preserves old proof without a temporary');
} finally { fs.rmSync(root, { recursive: true, force: true }); }
