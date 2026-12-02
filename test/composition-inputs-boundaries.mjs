import assert from 'node:assert/strict';
import fs, { readFileSync as namedRead } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync as namedSpawn } from 'node:child_process';
import { captureInputs, inputObservation, sourceBoundProbe, observeEnvironment } from '../lib/composition-inputs.mjs';
import { healthPass } from '../lib/incremental-health.mjs';
import { existingPathRelative } from '../lib/path-containment.mjs';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rsp-input-boundaries-'));
let failures = 0;
let pendingPromiseInput;
const check = (name, run) => {
  try { run(); console.log(`PASS ${name}`); }
  catch (error) { failures++; console.error(`FAIL ${name}: ${error.message}`); }
};
const file = (name, bytes = 'fixture-alpha') => {
  const target = path.join(root, name);
  fs.writeFileSync(target, bytes);
  return target;
};
const cannotReuseAfterChange = (proof, mutate) => {
  mutate();
  const observation = inputObservation();
  assert.ok(!proof.reusable || !observation.matches(proof.inputs) || !observation.finish(),
    'uncaptured input must not certify a reusable result');
};

try {
  check('final freshness identifies the first file, membership or selector mismatch privately', () => {
    const target = file('final-diagnostic', 'synthetic-private-source');
    const directory = path.join(root, 'final-membership'); fs.mkdirSync(directory);
    const saved = process.env.RUFLO_BIN;
    try {
      for (const [operation, subject, read, mutate] of [
        ['readFileSync', target, () => fs.readFileSync(target), () => fs.unlinkSync(target)],
        ['readdirSync', directory, () => fs.readdirSync(directory), () => fs.writeFileSync(path.join(directory, 'private-member'), '')],
        ['environment', 'RUFLO_BIN', () => observeEnvironment('RUFLO_BIN'), () => { process.env.RUFLO_BIN = 'synthetic-private-source'; }],
      ]) {
        const captured = captureInputs(() => { read(); return true; }), observed = inputObservation();
        assert.equal(observed.matches(captured.inputs, 'owner'), true);
        assert.equal(observed.matchesEnvironment(captured.environment, 'owner'), true);
        mutate();
        assert.equal(observed.finish(), false);
        assert.equal(observed.mismatch.stage, 'final');
        assert.equal(observed.mismatch.unit, 'owner');
        assert.equal(observed.mismatch.operation, operation);
        assert.equal(observed.mismatch[operation === 'environment' ? 'selector' : 'path'], subject);
        assert.ok(!JSON.stringify(observed.mismatch).includes('synthetic-private-source'));
        assert.ok(!JSON.stringify(observed.mismatch).includes('private-member'));
        const copy = observed.mismatch; copy.unit = 'caller mutation';
        assert.equal(observed.mismatch.unit, 'owner');
      }
    } finally { if (saved === undefined) delete process.env.RUFLO_BIN; else process.env.RUFLO_BIN = saved; }
  });
  check('limited selector evidence is hashed, validated and race checked', () => {
    const saved = process.env.PATH;
    try {
      const proof = captureInputs(() => { observeEnvironment('PATH'); return { ok: true }; });
      assert.deepEqual(Object.keys(proof.environment), ['PATH']);
      assert.match(proof.environment.PATH, /^[a-f0-9]{64}$/);
      const observed = inputObservation();
      assert.equal(observed.matchesEnvironment(proof.environment), true);
      process.env.PATH = root + path.delimiter + saved;
      assert.equal(observed.finish(), false);
      assert.equal(inputObservation().matchesEnvironment(proof.environment), false);
      assert.equal(inputObservation().matchesEnvironment({ SECRET: 'a'.repeat(64) }), false);
      assert.equal(inputObservation().matchesEnvironment({ PATH: saved }), false);
      assert.equal(inputObservation().matchesEnvironment(null), false);
      assert.throws(() => observeEnvironment('SECRET'), /Unsupported source selector/);
      const racing = captureInputs(() => { observeEnvironment('PATH'); process.env.PATH = saved; return true; });
      assert.equal(racing.reusable, false);
    } finally { process.env.PATH = saved; }
  });
  check('indirect source-bound child captures inherited PATH without arbitrary environment', () => {
    const indirect = () => namedSpawn(process.execPath, ['-e', 'process.exit(0)'],
      { env: { HOME: root, PATH: process.env.PATH, SECRET: 'synthetic-do-not-record' }, timeout: 1000 });
    const proof = captureInputs(() => sourceBoundProbe([process.execPath], () => ({ ok: indirect().status === 0 })));
    assert.equal(proof.reusable, true, proof.limitations.join('; '));
    assert.deepEqual(Object.keys(proof.environment), ['PATH']);
    assert.ok(!JSON.stringify(proof).includes('synthetic-do-not-record'));
  });
  check('absent PATH fallback invalidates before a later inherited child selection', () => {
    const saved = process.env.PATH; let children = 0;
    const run = previous => {
      const pass = healthPass({ previous });
      const result = pass.qualify('child', {}, () => sourceBoundProbe([process.execPath], () => {
        children++;
        const child = namedSpawn(process.execPath, ['-e', 'process.stdout.write(process.env.PATH)'],
          { env: { PATH: process.env.PATH || '' }, encoding: 'utf8', timeout: 1000 });
        assert.equal(child.status, 0);
        return { ok: true, path: child.stdout };
      }));
      return { proof: pass.finish(), value: result.value };
    };
    try {
      delete process.env.PATH;
      const first = run(); assert.equal(first.value.path, '');
      assert.deepEqual(Object.keys(first.proof.units.child.environment), ['PATH']);
      process.env.PATH = root;
      const second = run(first.proof); assert.equal(second.value.path, root);
      assert.equal(children, 2); assert.equal(run(second.proof).value.path, root); assert.equal(children, 2);
    } finally { if (saved === undefined) delete process.env.PATH; else process.env.PATH = saved; }
  });
  check('repeated returned stat snapshots share only their observed projection', () => {
    const target = file('repeated-stat');
    const proof = captureInputs(() => {
      for (let i = 0; i < 60000; i++) assert.equal(fs.statSync(target).isFile(), true);
      assert.equal(fs.statSync(target).size, 13);
      return true;
    });
    assert.equal(proof.reusable, true, proof.limitations.join('; '));
    const stats = proof.inputs.filter(fact => fact.op === 'statSync');
    assert.equal(stats.length, 1);
    assert.deepEqual(stats[0].result.value, { fields: { size: 13 }, methods: { isFile: true } });
  });
  check('one atomic sibling replacement does not invalidate independent containment', () => {
    const a = file('scoped-a'), b = file('scoped-b'), calls = [0, 0];
    const run = previous => {
      const pass = healthPass({ previous });
      [a, b].forEach((member, i) => pass.qualify(member, {}, () => {
        calls[i]++; assert.notEqual(existingPathRelative(root, member), null);
        return { ok: fs.readFileSync(member).length > 0 };
      }));
      return pass.finish();
    };
    const first = run();
    fs.renameSync(file('scoped-replacement'), a);
    const second = run(first);
    assert.deepEqual(calls, [2, 1]); assert.deepEqual(second.changed, [a]);
  });
  check('explicit directory timestamps remain observed', () => {
    const directory = fs.mkdtempSync(path.join(root, 'metadata-'));
    const proof = captureInputs(() => fs.statSync(directory).mtimeMs);
    cannotReuseAfterChange(proof, () => fs.utimesSync(directory, 1, 1));
  });
  check('derived fixture cannot hide an external alias input', () => {
    const external = file('external-input');
    const proof = captureInputs(() => sourceBoundProbe([], () => {
      const temporary = fs.mkdtempSync(path.join(root, 'derived-'));
      try { const alias = path.join(temporary, 'alias'); fs.symlinkSync(external, alias); return fs.readFileSync(alias).length; }
      finally { fs.rmSync(temporary, { recursive: true, force: true }); }
    }));
    assert.equal(proof.reusable, false);
  });
  check('source-bound child timeout remains non-reusable', () => {
    const proof = captureInputs(() => sourceBoundProbe([process.execPath], () => {
      const child = namedSpawn(process.execPath, ['-e', 'setInterval(()=>{},1000)'], { timeout: 50 });
      return { ok: child.status === 0 };
    }));
    assert.equal(proof.reusable, false);
  });
  check('derived fixture copy cannot hide an external alias input', () => {
    const external = file('external-copy');
    const proof = captureInputs(() => sourceBoundProbe([], () => {
      const temporary = fs.mkdtempSync(path.join(root, 'derived-copy-'));
      try {
        const alias = path.join(temporary, 'alias'), copy = path.join(temporary, 'copy');
        fs.symlinkSync(external, alias); fs.copyFileSync(alias, copy); return fs.readFileSync(copy).length;
      } finally { fs.rmSync(temporary, { recursive: true, force: true }); }
    }));
    assert.equal(proof.reusable, false);
  });
  check('regular input yields content-free reusable evidence', () => {
    const target = file('regular');
    const proof = captureInputs(() => fs.readFileSync(target, 'utf8'));
    assert.equal(proof.value, 'fixture-alpha');
    assert.equal(proof.reusable, true);
    assert.ok(!JSON.stringify(proof.inputs).includes('fixture-alpha'));
    const observation = inputObservation();
    assert.equal(observation.matches(proof.inputs), true);
    assert.equal(observation.finish(), true);
  });
  check('same-length retained-mtime edit invalidates evidence', () => {
    const target = file('same-size'), before = fs.statSync(target);
    const proof = captureInputs(() => fs.readFileSync(target));
    cannotReuseAfterChange(proof, () => {
      fs.writeFileSync(target, 'fixture-bravo');
      fs.utimesSync(target, before.atime, before.mtime);
    });
  });
  check('replacement between observation and final check refuses', () => {
    const target = file('replacement');
    const proof = captureInputs(() => fs.readFileSync(target));
    const observation = inputObservation();
    assert.equal(observation.matches(proof.inputs), true);
    const replacement = file('replacement-new');
    fs.renameSync(replacement, target);
    assert.equal(observation.finish(), false);
  });
  check('failed read becoming present before final check refuses', () => {
    const target = path.join(root, 'initially-absent');
    const proof = captureInputs(() => {
      try { fs.readFileSync(target); } catch (error) { assert.equal(error.code, 'ENOENT'); }
      return 'absent';
    });
    const observation = inputObservation();
    assert.equal(observation.matches(proof.inputs), true);
    fs.writeFileSync(target, 'new source');
    assert.equal(observation.finish(), false);
  });
  check('directory membership addition invalidates its owner', () => {
    const directory = path.join(root, 'members');
    fs.mkdirSync(directory);
    const proof = captureInputs(() => fs.readdirSync(directory, { withFileTypes: true }));
    const observation = inputObservation();
    assert.equal(observation.matches(proof.inputs), true);
    fs.writeFileSync(path.join(directory, 'new.js'), 'new source');
    assert.equal(observation.finish(), false);
  });
  check('symlink retarget invalidates the selected source', () => {
    const first = file('link-first'), second = file('link-second');
    const alias = path.join(root, 'selected');
    fs.symlinkSync(first, alias);
    const proof = captureInputs(() => fs.readFileSync(alias));
    cannotReuseAfterChange(proof, () => { fs.unlinkSync(alias); fs.symlinkSync(second, alias); });
  });
  check('aliases share one physical hash in an observation', () => {
    const target = file('physical'), alias = path.join(root, 'physical-alias');
    fs.symlinkSync(target, alias);
    const proof = captureInputs(() => [fs.readFileSync(target), fs.readFileSync(alias)]);
    const observation = inputObservation();
    assert.equal(observation.matches(proof.inputs), true);
    assert.equal(observation.finish(), true);
    assert.equal(observation.stats.files, 1);
  });
  check('named fs import cannot create an empty reusable proof', () => {
    const target = file('named-input');
    const proof = captureInputs(() => namedRead(target, 'utf8'));
    cannotReuseAfterChange(proof, () => fs.writeFileSync(target, 'fixture-bravo'));
  });
  check('subprocess input cannot create an empty reusable proof', () => {
    const target = file('child-input');
    const proof = captureInputs(() => {
      const child = namedSpawn(process.execPath, ['-e',
        'process.stdout.write(require("node:fs").readFileSync(process.argv[1]))', target],
      { encoding: 'utf8', timeout: 5000 });
      assert.equal(child.status, 0);
      return child.stdout;
    });
    cannotReuseAfterChange(proof, () => fs.writeFileSync(target, 'fixture-bravo'));
  });
  check('throwing qualification restores filesystem methods', () => {
    const before = { read: fs.readFileSync, real: fs.realpathSync, native: fs.realpathSync.native };
    assert.throws(() => captureInputs(() => { throw Error('expected fixture refusal'); }),
      /expected fixture refusal/);
    assert.equal(fs.readFileSync, before.read);
    assert.equal(fs.realpathSync, before.real);
    assert.equal(fs.realpathSync.native, before.native);
  });
  check('evidence binds metadata actually returned to the validator', () => {
    const target = file('stat-race');
    fs.chmodSync(target, 0o644);
    const original = fs.statSync;
    let changed = false, proof;
    fs.statSync = function(name, options) {
      const result = original(name, options);
      if (name === target && !changed && !options?.bigint) {
        changed = true;
        fs.chmodSync(target, 0o600);
      }
      return result;
    };
    try { proof = captureInputs(() => ({ acceptedMode: fs.statSync(target).mode & 0o777 })); }
    finally { fs.statSync = original; }
    assert.equal(proof.value.acceptedMode, 0o644);
    const observation = inputObservation();
    assert.ok(!proof.reusable || !observation.matches(proof.inputs) || !observation.finish());
  });
  check('returned verdict mutation cannot invent a cached success', () => {
    const first = healthPass();
    const result = first.qualify('refusal', {}, () => ({ ok: false, errors: ['known refusal'] }));
    result.value.ok = true;
    result.value.errors.length = 0;
    const proof = first.finish();
    const second = healthPass({ previous: proof });
    const reused = second.qualify('refusal', {}, () => { throw Error('unchanged unit reran'); });
    assert.deepEqual(reused.value, { ok: false, errors: ['known refusal'] });
    reused.value.ok = true;
    reused.value.errors.length = 0;
    assert.deepEqual(second.finish().units.refusal.value, { ok: false, errors: ['known refusal'] });
  });
  check('malformed proof cannot dispatch a filesystem mutation', () => {
    const target = file('not-unlinked');
    const observation = inputObservation();
    assert.equal(observation.matches([{ op: 'unlinkSync', path: target, options: {},
      result: { error: 'UNQUALIFIED' } }]), false);
    observation.finish();
    assert.equal(fs.readFileSync(target, 'utf8'), 'fixture-alpha');
  });
  check('proof read flags cannot truncate source input', () => {
    const target = file('not-truncated');
    const observation = inputObservation();
    assert.equal(observation.matches([{ op: 'readFileSync', path: target, options: { flag: 'w' },
      result: { error: 'UNQUALIFIED' } }]), false);
    observation.finish();
    assert.equal(fs.readFileSync(target, 'utf8'), 'fixture-alpha');
  });
  check('Promise-based filesystem input is explicitly uncacheable', () => {
    // A scheduled Promise-based read is not a captured synchronous source
    // read. Settle the owned read before fixture removal.
    const target = file('promises-input');
    const proof = captureInputs(() => {
      pendingPromiseInput = fs.promises.readFile(target, 'utf8');
      return 'read scheduled';
    });
    assert.equal(proof.reusable, false);
  });
} finally {
  await pendingPromiseInput;
  fs.rmSync(root, { recursive: true, force: true });
}
if (failures) process.exitCode = 1;
