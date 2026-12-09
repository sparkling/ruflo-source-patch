// Full normal incremental entrypoint in an isolated source installation. Native
// false verdicts are inert fixtures, not claims about any installed fleet.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'rsp-protected-continuation-')));
process.on('exit', () => fs.rmSync(root, { recursive: true, force: true }));
const home = path.join(root, 'account'), brain = path.join(home, '.cache/ruvnet-brain');
Object.assign(process.env, { RUFLO_SOURCE_PATCH_HOME: home, RUFLO_NPX_ROOT: path.join(root, 'npx'),
  RUFLO_GLOBAL_ROOT: path.join(root, 'global'), RSP_CODEX_HOME: path.join(home, '.codex'),
  RSP_RUVNET_BRAIN_HOME: brain, RSP_RUVNET_BRAIN_RUNTIME: path.join(home, '.claude/ruvnet-brain'),
  RSP_RUVNET_BRAIN_MARKETPLACE: path.join(home, '.claude/plugins/marketplaces/ruvnet-brain') });
const forge = await import('../lib/brain-forge-jsonl/patcher.mjs');
const retention = await import('../lib/gemini-session-retention/patcher.mjs');
const composer = await import('../lib/plugin-compose.mjs');
const { SUPERSEDED_BY, retireSuperseded } = await import('../lib/supersede.mjs');
const state = await import('../lib/cwd/state.mjs');
const paths = await import('../lib/cwd/paths.mjs');
const health = await import('../lib/installed-source-health.mjs');
const { readHealthProof } = await import('../lib/incremental-health.mjs');
const { reapply } = await import('../lib/cwd/commands.mjs');
const { captureSourceWrite, withProtectedMaintenance } = await import('../lib/protected-source-maintenance.mjs');
const inputs = await import('../lib/composition-inputs.mjs');
const { nativeOwnershipSatisfied } = await import('../lib/brain-wrapper-ownership/native.mjs');
const exportsOwner = await import('../lib/ruflo-codex-mod-exports/patcher.mjs');
const { nativeProfiles } = await import('../lib/ruflo-codex-mod-exports/artifacts.mjs');
const workflow = await import('../lib/ruflo-workflow-status/patcher.mjs');
const notification = await import('../lib/ruflo-mcp-notifications/patcher.mjs');
const member = path.join(brain, 'kb/forge-guard.mjs'), backup = member + '.rsp-backup';
const pristine = fs.readFileSync(new URL('./fixtures/brain-forge-jsonl/forge-guard.mjs', import.meta.url), 'utf8');
const patched = forge.patchSource(pristine).next;
const preload = fileURLToPath(new URL('./guard-real-runtime.mjs', import.meta.url));
const nodePreloads = process.env.NODE_OPTIONS ? [captureSourceWrite(preload)] : [];
const policy = files => ({ writableSources: files.map(captureSourceWrite), nodePreloads });
const nativeBody = `async function cleanupExpiredSessions(config, settings) {\n${retention.SWEEP}\n}\nasync function identifySessionsToDelete(allFiles, retentionConfig) {\n${retention.UNCLASSIFIED}\n}\n`;
const vendorRoot = path.join(root, 'global/@google/gemini-cli');
const vendorFiles = Array.from({ length: 14 }, (_, n) => path.join(vendorRoot, `bundle/chunk-NATIVE${n}.js`));
function put(file, text) { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); }
put(member, pristine);
put(path.join(vendorRoot, 'package.json'), '{"name":"@google/gemini-cli","version":"0.0.0-fixture"}');
for (const file of vendorFiles) put(file, nativeBody);
const eligible = composer.compositionDescriptors().filter(d =>
  ![forge.NAME, retention.NAME, 'brain-managed-memory-boundary', 'ruflo-codex-mod-exports'].includes(d.name)
  && !d.transactionOwner);
// Keep all 39 inert refusals even as real targets gain native retirement.
// These fixtures exercise continuation, not the installed retirement catalogue.
const negatives = eligible.slice(0, 39);
const savedRetirements = new Map();
for (const descriptor of negatives) {
  const prior = SUPERSEDED_BY[descriptor.name];
  if (!prior) continue;
  savedRetirements.set(descriptor.name, prior);
  SUPERSEDED_BY[descriptor.name] = { ...prior, check: () => ({ state: 'live', evidence: 'inert negative fixture' }) };
}
const extra = negatives.find(d => savedRetirements.has(d.name));
assert.ok(extra, 'retirement refusal has a selected fixture owner');
assert.equal(negatives.length, 39);
const saved = negatives.map(d => [d, { ...d }]); let negativeCalls = 0;
for (const d of negatives) Object.assign(d, { discover: () => [], prepare: undefined,
  preflight: () => { negativeCalls++; return { ok: false, errors: ['retained native fixture refusal'] }; } });
const selected = [forge.NAME, retention.NAME, ...negatives.map(d => d.name)];
state.writeState({ patchTargets: [], pluginTargets: selected, all: false });
let failures = 0, checks = 0;
function check(name, operation) {
  checks++;
  try { operation(); console.log(`PASS ${name}`); }
  catch (error) { failures++; console.error(`FAIL ${name}: ${error.stack}`); }
}
const negativeIds = proof => Object.keys(proof.units).filter(id => id.startsWith('preflight:')
  && negatives.some(d => id.startsWith(`preflight:${d.name}:`)) && proof.units[id].value.ok === false);
try {
  check('cold normal pass repairs allowed plugin beside 14 protected native no-ops and 39 refusals', () => {
    const result = reapply({ observe: true, protection: policy([member, backup]) });
    assert.equal(result.errors, 0, result.log.join('\n'));
    assert.equal(fs.readFileSync(member, 'utf8'), patched);
    const proof = readHealthProof(health.HEALTH_PROOF);
    assert.equal(proof.schema, 5);
    assert.deepEqual([...proof.selection.pluginTargets].sort(), [...selected].sort());
    assert.equal(negativeIds(proof).length, 39);
    for (const file of vendorFiles) {
      assert.equal(proof.units[`file:${file}`].value.ok, true);
      assert.equal(fs.readFileSync(file, 'utf8'), nativeBody);
      assert.equal(fs.existsSync(file + '.rsp-backup'), false);
    }
  });
  check('same context reuses exact success and genuine negative proof without writer or deep calls', () => {
    const proof = fs.readFileSync(health.HEALTH_PROOF), count = negativeCalls;
    const result = reapply({ observe: true, protection: policy([]) });
    assert.equal(result.observed, true, JSON.stringify(result));
    assert.equal(result.healthy, false, '39 genuine negatives remain visible');
    assert.equal(negativeCalls, count);
    assert.deepEqual(fs.readFileSync(health.HEALTH_PROOF), proof);
  });
  check('empty source grant qualifies actual native helper and fd inputs beside the full selected negatives', () => {
    const original = forge.descriptor.preflight;
    const body = fs.readFileSync(new URL('./fixtures/brain-wrapper-ownership/native-4.7.14.mjs', import.meta.url), 'utf8')
      + "\n// The bridge's previous bytes";
    const next = patched; put(member, next); // New inode metadata, exact unchanged desired bytes.
    let calls = 0;
    forge.descriptor.preflight = () => {
      calls++;
      return inputs.sourceBoundProbe([process.execPath], () => {
        const fd = fs.openSync(member, 'r');
        try {
          const bytes = Buffer.alloc(8); assert.equal(fs.readSync(fd, bytes, 0, 8, 0), 8);
          assert.equal(fs.fstatSync(fd).size, Buffer.byteLength(next));
          assert.equal(fs.readFileSync(fd, 'utf8'), next);
        } finally { fs.closeSync(fd); }
        return { ok: nativeOwnershipSatisfied(body) };
      });
    };
    try {
      const count = negativeCalls, result = reapply({ observe: true, protection: policy([]) });
      assert.equal(result.errors, 0, result.log.join('\n'));
      assert.equal(calls, 2, 'before-effects qualification plus the composer all-file preflight');
      const proof = readHealthProof(health.HEALTH_PROOF), unit = proof.units[`preflight:${forge.NAME}:${member}`];
      assert.equal(unit.value.ok, true); assert.equal(unit.reusable, true, JSON.stringify(unit.limitations));
      assert.equal(proof.pending, undefined); assert.equal(negativeIds(proof).length, 39);
      assert.deepEqual([...proof.selection.pluginTargets].sort(), [...selected].sort());
      assert.equal(negativeCalls, count); assert.equal(fs.readFileSync(member, 'utf8'), next);
      for (const file of vendorFiles) assert.equal(fs.readFileSync(file, 'utf8'), nativeBody);
      const again = reapply({ observe: true, protection: policy([]) });
      assert.equal(again.observed, true); assert.equal(again.healthy, false); assert.equal(calls, 2);
    } finally { forge.descriptor.preflight = original; }
  });
  check('new denied required plugin write remains pending, then exact custody repairs only affected work', () => {
    fs.writeFileSync(member, pristine);
    const count = negativeCalls;
    const refused = reapply({ observe: true, protection: policy([]) });
    assert.ok(refused.errors > 0, JSON.stringify(refused));
    let proof = readHealthProof(health.HEALTH_PROOF);
    assert.ok(proof.pending.files.includes(member));
    assert.equal(health.inspectInstalledHealth(state.readState()).settled, false);
    assert.equal(fs.readFileSync(member, 'utf8'), pristine);
    assert.equal(negativeIds(proof).length, 39);
    const recovered = reapply({ observe: true, protection: policy([member, backup]) });
    assert.equal(recovered.errors, 0, recovered.log.join('\n'));
    proof = readHealthProof(health.HEALTH_PROOF);
    assert.equal(proof.pending, undefined);
    assert.equal(fs.readFileSync(member, 'utf8'), patched);
    assert.equal(negativeCalls, count, 'unchanged unrelated negative qualifiers must not rerun');
    assert.equal(negativeIds(proof).length, 39);
  });
  check('policy-derived qualification failure cannot become a reusable negative', () => {
    const original = forge.descriptor.preflight;
    let calls = 0;
    forge.descriptor.preflight = () => {
      calls++;
      // A native helper can catch a prohibited effect internally.
      try { fs.writeFileSync(path.join(root, 'ungranted-helper-output'), 'unexpected'); } catch { /* retained below */ }
      return { ok: true };
    };
    try {
      let first;
      withProtectedMaintenance(policy([]), paths.STABLE_DIR, () => {
        first = health.qualifyInstalledHealth(state.readState(), { previous: null, descriptors: [forge.descriptor], cli: false, custom: false });
      });
      const id = `preflight:${forge.NAME}:${member}`;
      assert.equal(first.proof.units[id].value.ok, false);
      assert.equal(first.proof.units[id].reusable, false);
      const next = health.qualifyInstalledHealth(state.readState(), { previous: first.proof, descriptors: [forge.descriptor], cli: false, custom: false });
      assert.equal(calls, 2, 'ordinary permitted qualification must reopen the restricted unit');
      assert.equal(next.proof.units[id].value.ok, true);
      assert.equal(fs.readFileSync(path.join(root, 'ungranted-helper-output'), 'utf8'), 'unexpected');
    } finally { forge.descriptor.preflight = original; }
  });
  check('sourceBoundProbe resolves a lazy file list exactly once under protection', () => {
    let calls = 0;
    withProtectedMaintenance(policy([]), paths.STABLE_DIR, () => inputs.sourceBoundProbe(() => {
      calls++; return [member];
    }, () => assert.equal(fs.readFileSync(member, 'utf8'), patched)));
    assert.equal(calls, 1);
  });
  check('required preparation helper refusal stays pending and exact admitted helper reopens only its repair', () => {
    const original = forge.descriptor.prepare, helper = path.join(root, 'prepare-fixture.mjs');
    const config = path.join(root, 'prepare-fixture-context');
    put(helper, "console.log('bounded preparation passed');\n"); put(config, 'unbound'); put(member, pristine);
    let calls = 0;
    forge.descriptor.prepare = () => {
      calls++;
      try {
        inputs.sourceBoundProbe([helper, config], () => {
          const env = { ...process.env };
          if (fs.readFileSync(config, 'utf8') === 'unbound') env.NODE_OPTIONS = '--trace-warnings';
          const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rsp-preparation-proof-'));
          try {
            const entry = path.join(dir, 'fixture.mjs'); fs.copyFileSync(helper, entry);
            const result = spawnSync(process.execPath, [entry], { env, encoding: 'utf8', timeout: 5000 });
            assert.equal(result.status, 0, result.stderr);
            assert.match(result.stdout, /bounded preparation passed/);
          } finally { fs.rmSync(dir, { recursive: true }); }
        });
        return { errors: [] };
      } catch (error) { return { errors: [error.message] }; }
    };
    try {
      const count = negativeCalls;
      const refused = reapply({ observe: true, protection: policy([member, backup]) });
      assert.ok(refused.errors > 0, JSON.stringify(refused));
      assert.match(refused.log.join('\n'), /unqualified helper environment/);
      let proof = readHealthProof(health.HEALTH_PROOF);
      assert.ok(proof.pending.files.includes(member));
      assert.ok(proof.pending.owners.includes(forge.NAME));
      assert.equal(fs.readFileSync(member, 'utf8'), pristine);
      assert.equal(negativeIds(proof).length, 39);
      put(config, 'bound');
      const recovered = reapply({ observe: true, protection: policy([member, backup]) });
      assert.equal(recovered.errors, 0, recovered.log.join('\n'));
      assert.equal(calls, 2, 'pending required preparation is executed again');
      proof = readHealthProof(health.HEALTH_PROOF);
      assert.equal(proof.pending, undefined);
      assert.equal(fs.readFileSync(member, 'utf8'), patched);
      assert.equal(negativeCalls, count, '39 unchanged negative qualifiers are not repeated');
      assert.equal(negativeIds(proof).length, 39);
    } finally { forge.descriptor.prepare = original; }
  });
  check('actual coupled export transaction stays pending without one backup, then exact custody repairs and reverses', () => {
    const plugin = 'ruflo-intelligence', current = nativeProfiles[plugin];
    const published = current.alternatives?.at(-1) || current;
    const data = JSON.parse(fs.readFileSync(new URL('./fixtures/ruflo-codex-mod-exports/source-profiles.json', import.meta.url)))[plugin];
    const owner = path.join(home, '.codex/plugins/cache/ruflo', plugin), dir = path.join(owner, published.version);
    for (const [relative, body] of Object.entries(data.files)) put(path.join(dir, relative),
      relative === '.claude-plugin/plugin.json' ? body.replace(`"version": "${data.version}"`, `"version": "${published.version}"`) : body);
    for (const [relative, body] of Object.entries(published.artifacts)) put(path.join(dir, relative), body);
    const surface = { root: dir, owner, plugin, version: published.version }, plan = exportsOwner.prepare(surface);
    const writes = plan.artifacts.flatMap(item => [item.file, ...(item.needsBackup ? [item.file + '.rsp-backup'] : [])]);
    const denied = writes.filter(file => file.endsWith('.rsp-backup')).at(-1); assert.ok(denied);
    const snapshot = () => writes.map(file => fs.existsSync(file)
      ? { file, body: fs.readFileSync(file, 'utf8'), identity: String(fs.statSync(file, { bigint: true }).ino), mode: fs.statSync(file).mode }
      : { file, absent: true });
    const before = snapshot(), full = [...selected, exportsOwner.NAME];
    state.writeState({ ...state.readState(), pluginTargets: full });
    const refused = reapply({ observe: true, protection: policy(writes.filter(file => file !== denied)) });
    assert.ok(refused.errors > 0, refused.log.join('\n')); assert.equal(refused.patched, 0);
    assert.deepEqual(snapshot(), before, 'missing late companion cannot strand any earlier export or backup');
    let proof = readHealthProof(health.HEALTH_PROOF);
    assert.ok(proof.pending.owners.includes(exportsOwner.NAME));
    assert.ok(proof.pending.files.some(file => plan.artifacts.some(item => item.file === file)));
    assert.equal(negativeIds(proof).length, 39); const count = negativeCalls;
    const repaired = reapply({ observe: true, protection: policy(writes) });
    assert.equal(repaired.errors, 0, repaired.log.join('\n')); assert.ok(repaired.patched >= 3);
    proof = readHealthProof(health.HEALTH_PROOF);
    assert.equal(proof.pending, undefined); assert.equal(negativeIds(proof).length, 39); assert.equal(negativeCalls, count);
    assert.deepEqual([...proof.selection.pluginTargets].sort(), [...full].sort());
    for (const item of plan.artifacts) {
      assert.equal(fs.readFileSync(item.file, 'utf8'), item.body);
      if (item.needsBackup) assert.equal(fs.readFileSync(item.file + '.rsp-backup', 'utf8'), item.pristine);
    }
    withProtectedMaintenance(policy(writes), paths.STABLE_DIR, () => {
      const inverse = exportsOwner.restore([surface]); assert.equal(inverse.incomplete, 0, inverse.log.join('\n'));
    });
    for (const entry of before) {
      if (entry.absent) assert.equal(fs.existsSync(entry.file), false);
      else assert.equal(fs.readFileSync(entry.file, 'utf8'), entry.body);
    }
  });
  const workflowFixture = JSON.parse(fs.readFileSync(new URL('./fixtures/workflow-status/native.json', import.meta.url)));
  // The prior negative catalogue fixture intentionally replaced this descriptor.
  // Restore the real bundle owner for the preparation/inverse assertions.
  const originalWorkflow = saved.find(([descriptor]) => descriptor === workflow.descriptor)?.[1];
  if (originalWorkflow) {
    for (const key of Object.keys(workflow.descriptor)) if (!Object.hasOwn(originalWorkflow, key)) delete workflow.descriptor[key];
    Object.assign(workflow.descriptor, originalWorkflow);
  }
  const cliRoot = path.join(root, 'global/@claude-flow/cli');
  const workflowFiles = workflow.MEMBERS.map(member => path.join(cliRoot, 'dist/src', member));
  const resetWorkflow = () => {
    put(path.join(cliRoot, 'package.json'), '{"name":"@claude-flow/cli","version":"3.85.0"}');
    for (const file of workflowFiles) {
      put(file, workflowFixture.sources[path.relative(cliRoot, file)]);
      fs.rmSync(file + '.rsp-backup', { force: true });
    }
  };
  const preparing = notification.descriptor, originalPreparing = { ...preparing };
  let preparationCalls = 0;
  const archive = workflowFiles[0] + '.prepare-archive';
  Object.assign(preparing, { discover: () => [workflowFiles[0]], preflight: () => ({ ok: true }),
    prepare: () => { preparationCalls++; fs.writeFileSync(archive, 'native handoff'); },
    patchSource: source => ({ next: source, applied: [], missing: [] }), hasPatch: () => false, isPatched: () => true });
  try {
    check('late shared bundle refusal blocks earlier preparation while independent permitted plugin repairs', () => {
      resetWorkflow(); put(member, pristine);
      const allowed = [workflowFiles[0], workflowFiles[0] + '.rsp-backup', archive, member, backup];
      const before = workflowFiles.map(file => fs.readFileSync(file));
      let result;
      withProtectedMaintenance(policy(allowed), paths.STABLE_DIR, () => {
        result = composer.applyComposed([preparing.name, workflow.NAME, forge.NAME],
          { files: new Set([workflowFiles[0], member]), cliTargets: [] });
      });
      assert.equal(preparationCalls, 0, result.log.join('\n'));
      assert.equal(fs.existsSync(archive), false);
      assert.ok(result.incomplete > 0); assert.equal(fs.readFileSync(member, 'utf8'), patched);
      workflowFiles.forEach((file, n) => assert.deepEqual(fs.readFileSync(file), before[n]));
      workflowFiles.forEach(file => assert.equal(fs.existsSync(file + '.rsp-backup'), false));
    });
    check('removed orphan refusal propagates before surviving shared-owner preparation', () => {
      preparationCalls = 0;
      resetWorkflow();
      for (const file of workflowFiles) {
        const source = fs.readFileSync(file, 'utf8'); put(file + '.rsp-backup', source); put(file, workflow.patchSource(source).next);
      }
      const before = workflowFiles.map(file => fs.readFileSync(file));
      let result;
      withProtectedMaintenance(policy([workflowFiles[0], workflowFiles[0] + '.rsp-backup', archive]), paths.STABLE_DIR, () => {
        result = composer.reconcile([preparing.name], [workflow.NAME]);
      });
      assert.equal(preparationCalls, 0, result.log.join('\n'));
      assert.ok(result.incomplete > 0); assert.equal(fs.existsSync(archive), false);
      workflowFiles.forEach((file, n) => assert.deepEqual(fs.readFileSync(file), before[n]));
    });
    check('new earlier preflight refusal closes a later granted preparation before its archive', () => {
      resetWorkflow(); put(member, pristine);
      const originalPrepare = workflow.descriptor.prepare, early = { ...preparing };
      let preflightCalls = 0, laterPreparationCalls = 0;
      Object.assign(preparing, { prepare: undefined, preflight: () => {
        preflightCalls++; return { ok: false, errors: ['inert earlier shared claimant preflight refusal'] };
      } });
      workflow.descriptor.prepare = () => {
        laterPreparationCalls++; fs.writeFileSync(archive, 'must not precede failed group qualification');
        return { errors: [] };
      };
      try {
        const before = workflowFiles.map(file => fs.readFileSync(file));
        const allowed = [...workflowFiles.flatMap(file => [file, file + '.rsp-backup']), archive, member, backup];
        let result;
        withProtectedMaintenance(policy(allowed), paths.STABLE_DIR, () => {
          result = composer.applyComposed([preparing.name, workflow.NAME, forge.NAME],
            { files: new Set([workflowFiles[0], member]), cliTargets: [] });
        });
        assert.equal(preflightCalls, 1, 'the new refusal arises inside the real preflight loop');
        assert.equal(laterPreparationCalls, 0, result.log.join('\n'));
        assert.equal(fs.existsSync(archive), false, 'even a granted archive belongs to the refused group');
        workflowFiles.forEach((file, n) => assert.deepEqual(fs.readFileSync(file), before[n]));
        workflowFiles.forEach(file => assert.equal(fs.existsSync(file + '.rsp-backup'), false));
        assert.equal(fs.readFileSync(member, 'utf8'), patched, 'independent admitted repair proceeds');
      } finally {
        workflow.descriptor.prepare = originalPrepare; Object.assign(preparing, early);
        fs.rmSync(archive, { force: true });
      }
    });
  } finally {
    for (const key of Object.keys(preparing)) if (!Object.hasOwn(originalPreparing, key)) delete preparing[key];
    Object.assign(preparing, originalPreparing);
  }
  check('a caught retirement write refusal preserves selected target and exact retirement history', () => {
    const prior = SUPERSEDED_BY[extra.name], target = path.join(root, 'retirement-source.mjs');
    put(target, 'retained native source');
    const beforeState = fs.readFileSync(paths.STATE_PATH);
    SUPERSEDED_BY[extra.name] = { ...prior, check: () => ({ state: 'superseded', evidence: 'inert native replacement proof' }),
      retire: () => { try { fs.writeFileSync(target, 'ungranted inverse'); } catch {} return { errors: 0 }; } };
    try {
      let result;
      withProtectedMaintenance(policy([]), paths.STABLE_DIR, () => {
        result = retireSuperseded(state.readState(), { targets: [extra.name] });
      });
      assert.equal(result.errors, 1); assert.equal(result.retired, 0);
      assert.deepEqual(result.failed, [extra.name]);
      assert.match(result.log.join('\n'), /protected maintenance refused/);
      assert.deepEqual(fs.readFileSync(paths.STATE_PATH), beforeState);
      assert.equal(fs.readFileSync(target, 'utf8'), 'retained native source');
    } finally { SUPERSEDED_BY[extra.name] = prior; }
  });
} finally {
  for (const [name, prior] of savedRetirements) SUPERSEDED_BY[name] = prior;
  for (const [descriptor, original] of saved) {
    for (const key of Object.keys(descriptor)) if (!Object.hasOwn(original, key)) delete descriptor[key];
    Object.assign(descriptor, original);
  }
  fs.rmSync(root, { recursive: true, force: true });
}
console.log(`${checks - failures}/${checks} protected continuation checks passed`);
if (failures) process.exitCode = 1;
