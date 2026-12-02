import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { qualifyInstalledHealth } from '../lib/installed-source-health.mjs';

const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'rsp-health-scoping-')));
const name = 'brain-outbox-streaming';
const dependency = 'brain-transition-notice';
let failures = 0;
const check = (label, operation) => {
  try { operation(); console.log(`PASS ${label}`); }
  catch (error) { failures++; console.error(`FAIL ${label}: ${error.message}`); }
};
function fixture(label) {
  const directory = path.join(root, label);
  fs.mkdirSync(directory);
  const files = ['first.mjs', 'second.mjs'].map(part => path.join(directory, part));
  files.forEach((file, i) => fs.writeFileSync(file, `native fixture ${i}`));
  const selector = path.join(directory, 'members.json');
  fs.writeFileSync(selector, JSON.stringify(files));
  const count = { discovery: 0, preflight: 0, transform: 0 };
  const descriptor = {
    name,
    discover() { count.discovery++; return JSON.parse(fs.readFileSync(selector, 'utf8')); },
    hasPatch: () => false,
    patchSource(source) { count.transform++; return { next: source, applied: [], missing: [] }; },
    preflight() { count.preflight++; return { ok: true, errors: [] }; },
  };
  const state = { patchTargets: [], pluginTargets: [name], all: false, retired: {} };
  const run = (previous = null) => qualifyInstalledHealth(state,
    { previous, descriptors: [descriptor], cli: false, custom: false, extras: [] });
  return { directory, files, selector, count, descriptor, state, run };
}

try {
  check('installed qualification preserves its caller phase and actual failed input', () => {
    const f = fixture('phase');
    assert.throws(() => qualifyInstalledHealth(f.state, { previous: null, descriptors: [f.descriptor],
      cli: false, custom: false, phase: 'after-effects', extras: [{ key: 'inert-change', code: [], selection: true,
        run() { fs.appendFileSync(f.files[0], 'changed during qualification'); return { ok: true }; } }] }), error => {
      assert.equal(error.code, 'RSP_HEALTH_INPUT_CHANGED');
      assert.equal(error.diagnostic.phase, 'after-effects');
      assert.equal(error.diagnostic.path, f.files[0]);
      assert.equal(error.diagnostic.operation, 'readFileSync');
      return true;
    });
  });
  check('unchanged source invokes no discovery, preflight or transform', () => {
    const f = fixture('unchanged');
    const first = f.run();
    assert.equal(first.healthy, true);
    const calls = { ...f.count };
    const second = f.run(first.proof);
    assert.equal(second.healthy, true);
    assert.deepEqual(f.count, calls);
    assert.equal(second.files.size, 0);
    assert.equal(second.owners.size, 0);
  });
  check('project cwd and unrelated PATH changes do not rediscover independent owners', () => {
    const f = fixture('caller-context'), first = f.run(), before = { ...f.count };
    const cwd = process.cwd(), search = process.env.PATH;
    try {
      process.chdir(f.directory);
      process.env.PATH = `${path.join(root, 'unrelated-bin')}${path.delimiter}${search}`;
      const next = f.run(first.proof);
      assert.equal(next.healthy, true);
      assert.deepEqual(f.count, before);
      assert.deepEqual(next.proof.changed, []);
    } finally { process.chdir(cwd); process.env.PATH = search; }
  });
  check('one changed member does not dirty an independent same-owner member', () => {
    const f = fixture('one-member'), first = f.run();
    const before = { ...f.count };
    fs.appendFileSync(f.files[0], '\nnew native bytes');
    const second = f.run(first.proof);
    assert.equal(second.healthy, true);
    assert.deepEqual([...second.files].sort(), [f.files[0]]);
    assert.equal(f.count.discovery, before.discovery);
    assert.equal(f.count.preflight, before.preflight);
    assert.equal(f.count.transform, before.transform + 1);
  });
  check('preflight receives changed desired dependency selection', () => {
    const f = fixture('selection');
    f.state.pluginTargets.push(dependency);
    f.descriptor.preflight = (_, { selected }) => {
      f.count.preflight++;
      return selected.includes(dependency) ? { ok: true, errors: [] }
        : { ok: false, errors: ['required selected dependency missing'] };
    };
    const first = f.run();
    assert.equal(first.healthy, true);
    const calls = f.count.preflight;
    f.state.pluginTargets = [name];
    const second = f.run(first.proof);
    assert.equal(f.count.preflight, calls + 1);
    assert.equal(second.healthy, false);
    assert.ok(second.log.some(line => line.includes('required selected dependency missing')));
  });
  check('removed discovery members invalidate a prior nonempty preflight', () => {
    const f = fixture('removed'), first = f.run();
    assert.equal(first.healthy, true);
    fs.writeFileSync(f.selector, '[]');
    const second = f.run(first.proof);
    assert.equal(second.healthy, false);
    assert.ok(second.log.some(line => line.includes('no installed target members')));
  });
} finally { fs.rmSync(root, { recursive: true, force: true }); }
if (failures) process.exitCode = 1;
