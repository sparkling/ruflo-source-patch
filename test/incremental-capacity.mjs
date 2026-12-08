// Actual maintenance and source-effect paths, isolated from installed owners.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// The native suite runner supplies one existing sandbox; retained evidence is
// an explicit separate mode. Reject malformed calls before fixture effects.
const args = process.argv.slice(2);
let retainedProofPath;
if (args[0] === '--retained-proof') {
  assert.equal(args.length, 2, 'usage: --retained-proof FILE');
  assert.ok(args[1] && !args[1].startsWith('-'), 'retained proof file is required');
  retainedProofPath = args[1];
} else {
  assert.ok(args.length <= 1, 'usage: [RUNNER_SANDBOX] or --retained-proof FILE');
  if (args.length) assert.ok(path.isAbsolute(args[0]) && fs.statSync(args[0]).isDirectory(),
    'runner sandbox must be an existing absolute directory');
}

const temporary = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'rsp-capacity-')));
const isolatedHome = path.join(temporary, 'account'), brainRoot = path.join(isolatedHome, '.cache/ruvnet-brain');
Object.assign(process.env, {
  RUFLO_SOURCE_PATCH_HOME: isolatedHome, RUFLO_NPX_ROOT: path.join(temporary, 'npx'),
  RUFLO_GLOBAL_ROOT: path.join(temporary, 'global'), RSP_CODEX_HOME: path.join(isolatedHome, '.codex'),
  RSP_RUVNET_BRAIN_HOME: brainRoot, RSP_RUVNET_BRAIN_RUNTIME: path.join(isolatedHome, '.claude/ruvnet-brain'),
  RSP_RUVNET_BRAIN_MARKETPLACE: path.join(isolatedHome, '.claude/plugins/marketplaces/ruvnet-brain'),
  RSP_NO_LAUNCHCTL: '1', RSP_NO_HOST_AUTO_UPDATE: '1', RSP_NO_SELF_UPDATE: '1',
});
const patcher = await import('../lib/brain-forge-jsonl/patcher.mjs');
const state = await import('../lib/cwd/state.mjs');
const health = await import('../lib/installed-source-health.mjs');
const { maintenanceChecks } = await import('../lib/cwd/incremental-reapply.mjs');
const { healthPass, readHealthProof, writeHealthProof, encodeHealthProof } = await import('../lib/incremental-health.mjs');
const { observeEnvironment } = await import('../lib/composition-inputs.mjs');
const { runOnce } = await import('../lib/cwd/monitor.mjs');
const { reapply, problemsIn } = await import('../lib/cwd/commands.mjs');
const { PROBLEMS_PATH } = await import('../lib/cwd/paths.mjs');
const { SUPERSEDED_BY } = await import('../lib/supersede.mjs');
const members = ['kb/forge-guard.mjs', 'other/forge-guard.mjs'].map(file => path.join(brainRoot, file));
const marker = path.join(temporary, 'qualification-size'), retirement = path.join(temporary, 'retirement');
const source = fs.readFileSync(new URL('./fixtures/brain-forge-jsonl/forge-guard.mjs', import.meta.url), 'utf8');
const desired = patcher.patchSource(source).next;
const original = { discover: patcher.descriptor.discover, preflight: patcher.descriptor.preflight };
const originalRetirement = SUPERSEDED_BY.daemon, originalPath = process.env.PATH;
let allowOverflow = true, retirementCalls = 0;
const reset = targets => {
  fs.rmSync(health.HEALTH_PROOF, { force: true });
  for (const member of members) {
    fs.mkdirSync(path.dirname(member), { recursive: true });
    fs.writeFileSync(member, desired); fs.writeFileSync(member + '.rsp-backup', source);
  }
  fs.writeFileSync(marker, 'small'); fs.writeFileSync(retirement, 'live');
  state.writeState({ patchTargets: targets, pluginTargets: [patcher.NAME], all: false, retired: {} });
};
function qualify() {
  const selected = state.readState();
  const out = health.qualifyInstalledHealth(selected, { extras: maintenanceChecks(selected, { monitor: true }) });
  const release = state.acquirePatchMutationLock();
  try { health.publishInstalledHealth(out.proof); } finally { release(); }
  return out;
}
function seedContexts() {
  process.env.PATH = path.join(temporary, 'context-a'); qualify();
  process.env.PATH = path.join(temporary, 'context-b'); qualify();
  assert.equal(Object.keys(readHealthProof(health.HEALTH_PROOF).contexts).length, 1);
}
const assertPending = () => {
  const proof = readHealthProof(health.HEALTH_PROOF);
  assert.deepEqual(proof.units, {}); assert.deepEqual(proof.facts, []);
  assert.equal(proof.contexts, undefined, 'no historical healthy view survives unresolved effects');
  assert.equal(health.inspectInstalledHealth(state.readState()).settled, false);
  assert.ok(proof.pending.errors.some(error => error.includes('qualification evidence unavailable')));
  return proof.pending;
};

try {
  const selected = Array.from({ length: 190 }, (_, n) => `retained-owner:${n}`);
  const repeated = healthPass({ selection: { desired: selected } });
  for (const [n, name] of selected.entries()) repeated.qualify(name, {}, () => ({
    ok: n >= 39, errors: n < 39 ? ['genuine retained refusal'] : [], padding: 'x'.repeat(190000),
  }));
  const complete = repeated.finish();
  const file = path.join(temporary, 'complete-proof.json'); writeHealthProof(file, complete);
  const decoded = readHealthProof(file);
  assert.equal(JSON.stringify(decoded.units), JSON.stringify(complete.units));
  assert.deepEqual(decoded.selection.desired, selected);
  assert.equal(Object.values(decoded.units).filter(unit => !unit.value.ok).length, 39);
  assert.ok(Buffer.byteLength(JSON.stringify(complete.units)) > 32 * 1024 * 1024);
  assert.ok(fs.statSync(file).size < 32 * 1024 * 1024);
  console.log('PASS full-content proof exceeds old representation but fits without dropping units or 39 refusals');

  // Optional exact retained evidence is parsed/serialized only. Never inspect its
  // facts or invoke its qualifiers; all publications below are owned temp files.
  if (retainedProofPath !== undefined) {
    const retained = JSON.parse(fs.readFileSync(retainedProofPath, 'utf8'));
    assert.equal(retained.schema, 4);
    const originalBytes = encodeHealthProof(retained).text;
    const legacyFile = path.join(temporary, 'retained-v4.json'); writeHealthProof(legacyFile, retained);
    assert.equal(fs.readFileSync(legacyFile, 'utf8'), originalBytes);
    const admitted = readHealthProof(legacyFile); assert.ok(admitted);
    const next = { ...admitted, schema: 5 }; next.sha256 = encodeHealthProof(next).hash;
    const nextFile = path.join(temporary, 'retained-v5.json'); writeHealthProof(nextFile, next);
    const roundtrip = readHealthProof(nextFile); assert.ok(roundtrip);
    for (const key of ['units', 'facts', 'selection', 'contexts', 'pending'])
      assert.deepEqual(roundtrip[key], admitted[key], `complete retained ${key}`);
    assert.equal(fs.readFileSync(legacyFile, 'utf8'), originalBytes);
    assert.ok(fs.statSync(nextFile).size < fs.statSync(legacyFile).size);
    console.log(`PASS retained complete-content roundtrip: ${fs.statSync(legacyFile).size} -> ${fs.statSync(nextFile).size} bytes; `
      + `${Object.keys(admitted.units).length} current units, ${admitted.facts.length} facts, ${Object.keys(admitted.contexts).length} alternate contexts`);
  }

  patcher.descriptor.discover = () => members;
  patcher.descriptor.preflight = (...args) => {
    const native = original.preflight(...args); if (!native.ok) return native;
    observeEnvironment('PATH');
    const value = fs.readFileSync(marker, 'utf8');
    if (value === 'many-refusals') return { ok: false, errors: Array(50000).fill('fixture refusal ' + 'x'.repeat(584)) };
    return allowOverflow && value === 'large' ? { ok: false, errors: ['x'.repeat(32 * 1024 * 1024)] }
      : { ok: true, errors: [] };
  };
  reset([]); seedContexts();
  const prior = fs.readFileSync(health.HEALTH_PROOF), old = fs.statSync(health.HEALTH_PROOF);
  fs.writeFileSync(marker, 'large');
  let writes = 0;
  const rename = fs.renameSync;
  fs.renameSync = function(from, to) { if (members.includes(to)) writes++; return rename.call(this, from, to); };
  try { assert.throws(runOnce, error => error.code === 'RSP_HEALTH_CAPACITY'); }
  finally { fs.renameSync = rename; }
  assert.equal(writes, 0);
  assert.deepEqual(fs.readFileSync(health.HEALTH_PROOF), prior);
  assert.equal(fs.statSync(health.HEALTH_PROOF).ctimeMs, old.ctimeMs);
  console.log('PASS before-effects capacity refusal preserves old coherent proof and performs no source action');

  reset([]); seedContexts();
  const oldEnvelopeProof = fs.readFileSync(health.HEALTH_PROOF);
  fs.writeFileSync(marker, 'many-refusals');
  assert.throws(runOnce, error => error.code === 'RSP_HEALTH_CAPACITY' && error.facts === 0,
    'a fitting qualification whose complete emergency diagnostics cannot fit refuses before effects');
  assert.deepEqual(fs.readFileSync(health.HEALTH_PROOF), oldEnvelopeProof);
  for (const member of members) assert.equal(fs.readFileSync(member, 'utf8'), desired);
  console.log('PASS complete emergency envelope is capacity-checked before any effect; no diagnostic truncation');

  reset([]); seedContexts();
  for (const member of members) fs.writeFileSync(member, source);
  let attempts = 0;
  fs.renameSync = function(from, to) {
    if (members.includes(to)) {
      attempts++;
      if (to === members[1]) {
        fs.writeFileSync(marker, 'large');
        throw Object.assign(Error('fixture partial source repair busy'), { code: 'EBUSY' });
      }
    }
    return rename.call(this, from, to);
  };
  let partial;
  try { partial = reapply({ observe: true }); } finally { fs.renameSync = rename; }
  assert.equal(attempts, 2);
  assert.equal(fs.readFileSync(members[0], 'utf8'), desired);
  assert.equal(fs.readFileSync(members[1], 'utf8'), source);
  assert.ok(partial.errors >= 2);
  assert.ok(partial.log.some(line => line.includes('after-effects') && line.includes('capacity exceeded')));
  assert.ok(problemsIn(partial).some(line => line.includes('after-effects') && line.includes('capacity exceeded')),
    'SessionStart uses the same problemsIn projection to report the capacity failure');
  assert.ok(partial.log.some(line => line.includes('fixture partial source repair busy')));
  const pendingFiles = assertPending();
  assert.deepEqual(pendingFiles.files.sort(), [...members].sort());
  assert.ok(pendingFiles.owners.includes(patcher.NAME));
  allowOverflow = false; // Clear the disposable admission fault; no source/input/state change.
  const recovered = runOnce();
  assert.equal(recovered.errors, 0, recovered.log.join('\n'));
  for (const member of members) assert.equal(fs.readFileSync(member, 'utf8'), desired);
  assert.equal(readHealthProof(health.HEALTH_PROOF).pending, undefined);
  assert.equal(runOnce().observed, true);
  console.log('PASS partial file repair plus after-effects capacity preserves full retry scope and then completes');

  reset([]); seedContexts();
  for (const member of members) fs.writeFileSync(member, source);
  fs.renameSync = function(from, to) {
    if (to === members[1]) throw Object.assign(Error('fixture large write failure ' + 'x'.repeat(32 * 1024 * 1024)), { code: 'EBUSY' });
    return rename.call(this, from, to);
  };
  let pendingOverflow;
  try { pendingOverflow = runOnce(); } finally { fs.renameSync = rename; }
  assert.ok(pendingOverflow.errors >= 2);
  assert.ok(pendingOverflow.log.some(line => line.includes('after-effects:publication') && line.includes('capacity exceeded')));
  assert.ok(problemsIn(pendingOverflow).some(line => line.includes('after-effects:publication') && line.includes('capacity exceeded')));
  assert.ok(JSON.parse(fs.readFileSync(PROBLEMS_PATH, 'utf8')).problems.some(line =>
    line.includes('after-effects:publication') && line.includes('capacity exceeded')), 'monitor persists the specific capacity failure');
  assertPending();
  assert.equal(fs.readFileSync(members[0], 'utf8'), desired);
  assert.equal(fs.readFileSync(members[1], 'utf8'), source);
  assert.equal(runOnce().errors, 0);
  assert.equal(fs.readFileSync(members[1], 'utf8'), desired);
  assert.equal(runOnce().observed, true);
  console.log('PASS pending diagnostics overflow after a fitting qualification preserves pending custody and retries');

  allowOverflow = true;
  SUPERSEDED_BY.daemon = {
    issue: originalRetirement.issue, replacement: 'disposable qualified replacement',
    check: () => ({ state: fs.readFileSync(retirement, 'utf8'), evidence: 'disposable retirement marker' }),
    retire: () => { retirementCalls++; fs.writeFileSync(marker, 'large'); return { errors: 0, incomplete: 0, log: [] }; },
  };
  reset(['daemon']); seedContexts();
  fs.writeFileSync(retirement, 'superseded');
  const retired = runOnce();
  assert.equal(retirementCalls, 1);
  assert.equal(retired.retired, 1); assert.equal(retired.errors, 1);
  assert.ok(retired.log.some(line => line.includes('after-maintenance') && line.includes('capacity exceeded')));
  assert.ok(JSON.parse(fs.readFileSync(PROBLEMS_PATH, 'utf8')).problems.some(line =>
    line.includes('after-maintenance') && line.includes('capacity exceeded')));
  assert.deepEqual(state.readState().patchTargets, []);
  assert.ok(state.readState().retired.daemon, 'the actual completed state effect is preserved');
  const pendingMaintenance = assertPending();
  assert.deepEqual(readHealthProof(health.HEALTH_PROOF).selection.patchTargets, ['daemon'],
    'pre-effect selection preserves removal provenance while current state records the completed retirement');
  assert.ok(pendingMaintenance.maintenance.includes('retirement:daemon'));
  assert.ok(pendingMaintenance.errors.some(line => line.includes('no installed target files')),
    'last qualified refusal diagnostics remain visible beside unavailable current evidence');
  allowOverflow = false;
  const next = runOnce();
  assert.equal(next.errors, 0, next.log.join('\n'));
  assert.equal(retirementCalls, 1, 'completed retirement is reconciled from current state, not replayed');
  assert.equal(readHealthProof(health.HEALTH_PROOF).pending, undefined);
  assert.equal(runOnce().observed, true);
  console.log('PASS maintenance state effect plus capacity publishes pending custody, then requalifies without replay');
} finally {
  Object.assign(patcher.descriptor, original); SUPERSEDED_BY.daemon = originalRetirement;
  if (originalPath === undefined) delete process.env.PATH; else process.env.PATH = originalPath;
  fs.rmSync(temporary, { recursive: true, force: true });
}
