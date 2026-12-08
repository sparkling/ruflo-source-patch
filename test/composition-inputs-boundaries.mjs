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
  check('held content reads obey captured size, tolerate partial reads and reject growth or early EOF', () => {
    const helper = new URL('../lib/protected-source-maintenance.mjs', import.meta.url).href;
    const inputs = new URL('../lib/composition-inputs.mjs', import.meta.url).href;
    const code = `import fs from 'node:fs'; import assert from 'node:assert/strict';
const [target,kind,mode]=process.argv.slice(1); fs.writeFileSync(target,'abcdefghijkl');
const open=fs.openSync,read=fs.readSync,stat=fs.fstatSync,append=fs.appendFileSync,truncate=fs.truncateSync;
const ino=fs.statSync(target).ino; const requests=[]; let changed=false,bytes=0;
fs.readSync=function(fd,buffer,offset,length,position){
  if(stat(fd).ino!==ino || typeof position!=='number' || position<0) return read.apply(this,arguments);
  requests.push([position,length]);
  if(!changed && mode!=='partial'){changed=true;if(mode==='grow')append(target,'growth');else truncate(target,0);}
  const n=read(fd,buffer,offset,Math.min(length,3),position); bytes+=n; return n;
};
if(kind==='helper'){
  const h=await import(${JSON.stringify(helper)});
  if(mode==='partial')assert.match(h.captureSourceWrite(target).sha256,/^[a-f0-9]{64}$/);
  else assert.throws(()=>h.captureSourceWrite(target),/changed|short/);
}else{
  const h=await import(${JSON.stringify(inputs)});
  const proof=h.captureInputs(()=>{const fd=fs.openSync(target,'r');try{return fs.readSync(fd,Buffer.alloc(1),0,1,null);}finally{fs.closeSync(fd);}});
  assert.equal(proof.reusable,mode==='partial',proof.limitations.join('; '));
}
assert(requests.length>0); assert(requests.every(([at,n])=>at+n<=12),kind+' '+mode+' read request exceeds captured size: '+JSON.stringify(requests));
assert(bytes<=12,'reader followed growth beyond the original source');
if(mode==='partial'){assert.equal(bytes,12);assert.equal(requests.length,4);}
console.log('bounded '+kind+' '+mode);`;
    for (const kind of ['helper', 'capture']) for (const mode of ['partial', 'grow', 'truncate']) {
      const result = namedSpawn(process.execPath, ['--input-type=module', '-e', code,
        path.join(root, `bounded-${kind}-${mode}`), kind, mode], { encoding: 'utf8', timeout: 5000 });
      assert.equal(result.status, 0, result.stderr); assert.match(result.stdout, /bounded/);
    }
  });
  check('opened descriptor reads retain offsets and existing whole-file fact schema', () => {
    const target = file('descriptor-source', 'abcdef');
    const proof = captureInputs(() => {
      const fd = fs.openSync(target, 'r'), first = Buffer.alloc(2), at = Buffer.alloc(1);
      try {
        assert.equal(fs.readSync(fd, first, 0, 2, null), 2);
        assert.equal(fs.readSync(fd, at, { position: 4 }), 1);
        assert.equal(first.toString(), 'ab'); assert.equal(at.toString(), 'e');
        assert.equal(fs.readFileSync(fd, 'utf8'), 'cdef');
        return 'native read result';
      } finally { fs.closeSync(fd); }
    });
    assert.equal(proof.value, 'native read result');
    assert.equal(proof.reusable, true, proof.limitations.join('; '));
    const facts = proof.inputs.filter(f => f.path === target && f.op === 'readFileSync');
    assert.equal(facts.length, 1); assert.deepEqual(facts[0].options, {});
    const ordinary = captureInputs(() => fs.readFileSync(target));
    assert.deepEqual(facts[0], ordinary.inputs.find(f => f.op === 'readFileSync'));
    assert.equal(inputObservation().matches(proof.inputs), true);
    cannotReuseAfterChange(proof, () => fs.writeFileSync(target, 'ABCDEF'));
  });
  check('descriptor replacement and mutation cannot certify a different pathname inode', () => {
    for (const mode of ['replace-before', 'replace-after', 'mutate']) {
      const target = file('descriptor-' + mode, 'abcdef');
      const proof = captureInputs(() => {
        const fd = fs.openSync(target, 'r');
        const replace = () => { fs.renameSync(target, target + '.old'); fs.writeFileSync(target, 'abcdef'); };
        try {
          if (mode === 'replace-before') replace();
          const bytes = Buffer.alloc(2); assert.equal(fs.readSync(fd, bytes, 0, 2, null), 2);
          if (mode === 'replace-after') replace();
          if (mode === 'mutate') fs.writeFileSync(target, 'ABCDEF');
          return bytes.toString();
        } finally { fs.closeSync(fd); }
      });
      assert.equal(proof.value, 'ab'); assert.equal(proof.reusable, false, mode);
      assert.ok(proof.limitations.some(s => /descriptor|input changed/.test(s)), proof.limitations.join('; '));
    }
  });
  check('preexisting and writable descriptors remain explicit unobserved inputs', () => {
    const target = file('unknown-descriptor', 'abcdef'), fd = fs.openSync(target, 'r');
    try {
      const proof = captureInputs(() => fs.readFileSync(fd, 'utf8'));
      assert.equal(proof.value, 'abcdef'); assert.equal(proof.reusable, false);
      assert.ok(proof.limitations.some(s => /descriptor/.test(s)));
    } finally { fs.closeSync(fd); }
    const proof = captureInputs(() => {
      const writable = fs.openSync(target, 'r+');
      try { return fs.readSync(writable, Buffer.alloc(1), 0, 1, 0); } finally { fs.closeSync(writable); }
    });
    assert.equal(proof.value, 1); assert.equal(proof.reusable, false);
  });
  check('fd stat projects consumed metadata and readvSync keeps the native cursor', () => {
    const target = file('descriptor-stat', 'abcdef');
    const proof = captureInputs(() => {
      const fd = fs.openSync(target, 'r');
      try {
        const parts = [Buffer.alloc(1), Buffer.alloc(2)];
        assert.equal(fs.readvSync(fd, parts, null), 3); assert.equal(Buffer.concat(parts).toString(), 'abc');
        const stats = fs.fstatSync(fd);
        assert.equal(stats.isFile(), true); assert.equal(stats.size, 6);
        assert.equal(fs.readFileSync(fd, 'utf8'), 'def');
        return stats.atimeMs;
      } finally { fs.closeSync(fd); }
    });
    assert.equal(proof.reusable, true, proof.limitations.join('; '));
    const fact = proof.inputs.find(f => f.op === 'statSync' && f.path === target);
    assert.equal(fact.result.value.fields.atimeMs, proof.value);
    const before = fs.statSync(target); fs.utimesSync(target, new Date(before.atimeMs + 10000), before.mtime);
    assert.equal(inputObservation().matches(proof.inputs), false);
  });
  check('closing and reopening a descriptor never carries its earlier read authority', () => {
    const a = file('descriptor-a', 'aaa'), b = file('descriptor-b', 'bbb');
    const proof = captureInputs(() => {
      const fd = fs.openSync(a, 'r'); assert.equal(fs.readFileSync(fd, 'utf8'), 'aaa'); fs.closeSync(fd);
      assert.throws(() => fs.readSync(fd, Buffer.alloc(1), 0, 1, 0), { code: 'EBADF' });
      const next = fs.openSync(b, 'r');
      try { assert.equal(fs.readFileSync(next, 'utf8'), 'bbb'); } finally { fs.closeSync(next); }
    });
    assert.equal(proof.reusable, false, 'caught failed read is not certified by another descriptor');
    assert.ok(proof.inputs.some(f => f.path === a)); assert.ok(proof.inputs.some(f => f.path === b));
  });
  check('fd metadata-only observation returns the native snapshot without an unsolicited payload read', () => {
    const target = file('descriptor-metadata', 'metadata-only');
    fs.utimesSync(target, new Date('2000-01-01T00:00:00Z'), new Date('2001-01-01T00:00:00Z'));
    const expected = fs.statSync(target).atimeMs;
    const proof = captureInputs(() => {
      const fd = fs.openSync(target, 'r');
      try { return fs.fstatSync(fd).atimeMs; } finally { fs.closeSync(fd); }
    });
    assert.equal(proof.value, expected); assert.equal(fs.statSync(target).atimeMs, expected);
    assert.equal(proof.reusable, true, proof.limitations.join('; '));
    assert.equal(proof.inputs.some(f => f.op === 'readFileSync'), false);
  });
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
