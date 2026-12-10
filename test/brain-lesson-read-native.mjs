import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as patcher from '../lib/brain-lesson-read-diagnostics/patcher.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const fixtures = JSON.parse(fs.readFileSync(path.join(here, 'fixtures/brain-lesson-input/native.json')));
const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'rsp-native-lesson-read-')));
const home = path.join(dir, 'home'), config = path.join(home, '.config/ruvnet-brain');
const store = path.join(config, 'lessons.json');
const env = { HOME: home, PATH: '/usr/bin:/bin', RUVNET_CONFIG_ROOT: config,
  RUVNET_LESSON_STORE: store, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' };
const lesson = { id: 'fixture-valid', statement: 'Verify fixture evidence.', trigger: 'assert-fact',
  enforcement: 'review', evidence: ['synthetic'], origin: 'user-stated', status: 'active', projects: [] };
let cases = 0;
const readFileSync = fs.readFileSync;
try {
  fs.mkdirSync(config, { recursive: true });
  for (const kind of ['native', 'patched']) {
    const root = path.join(dir, kind); fs.mkdirSync(root);
    for (const name of fs.readdirSync(path.join(here, 'fixtures/brain-lesson-read-diagnostics'))
      .filter(name => name.endsWith('.mjs'))) {
      const source = name === 'lesson-store.mjs' ? fixtures['store-557'] : name === 'lesson-gate.mjs'
        ? fixtures['gate-557'] : readFileSync(path.join(here, 'fixtures/brain-lesson-read-diagnostics', name), 'utf8');
      const result = ['lesson-store.mjs', 'lesson-gate.mjs'].includes(name) ? patcher.patchSource(source) : null;
      if (result) {
        assert.deepEqual(result.missing, []); assert(patcher.isPatched(result.next));
        assert.equal(patcher.reverseSource(result.next), source);
        assert.equal(patcher.patchSource(result.next).next, result.next);
        assert(patcher.patchSource(source + '\n// foreign').missing.length);
        if (name === 'lesson-gate.mjs') assert.equal(result.next, source, 'retain native gate byte for byte');
      }
      fs.writeFileSync(path.join(root, name), kind === 'patched' && result ? result.next : source);
    }
  }
  const native = await import(pathToFileURL(path.join(dir, 'native/lesson-store.mjs')));
  const patched = await import(pathToFileURL(path.join(dir, 'patched/lesson-store.mjs')));
  const rows = [
    ['empty', { lessons: [] }, 'ok', true, 0, 0],
    ['valid', { lessons: [lesson] }, 'ok', true, 1, 0],
    ['partial', { lessons: [lesson, { id: 'bad' }] }, 'ok', false, 1, 1],
    ['missing', undefined, 'missing', false, 0, 0],
    ['wrong-shape', { lessons: {} }, 'invalid_shape', false, 0, 0],
    ['null', 'null', 'invalid_shape', false, 0, 0],
    ['array', '[]', 'invalid_shape', false, 0, 0],
    ['malformed', '{"PRIVATE-PAYLOAD":', 'parse_error', false, 0, 0],
  ];
  for (const [name, value, status, complete, count, dropped] of rows) {
    fs.rmSync(store, { force: true });
    if (value !== undefined) fs.writeFileSync(store, typeof value === 'string' ? value : JSON.stringify(value));
    const before = native.loadLessonsWithStatus(store);
    let reads = 0;
    fs.readFileSync = function (file, ...args) { if (String(file) === store) reads++; return readFileSync.call(this, file, ...args); };
    const after = patched.loadLessonsWithStatus(store);
    fs.readFileSync = readFileSync;
    assert.equal(reads, 1, name);
    assert.deepEqual(after.lessons, before.lessons); assert.deepEqual(after.dropped, before.dropped);
    assert.equal(after.status, status); assert.equal(after.complete, complete);
    assert.equal(after.lessons.length, count); assert.equal(after.dropped.length, dropped);
    assert.deepEqual(patched.loadLessons(store), native.loadLessons(store), 'legacy array contract');
    const child = spawnSync(process.execPath, ['--import', path.join(here, 'guard-real-runtime.mjs'),
      path.join(dir, 'patched/lesson-gate.mjs'), '--json', '--trigger', 'assert-fact'],
    { env, cwd: dir, encoding: 'utf8', timeout: 5000 });
    assert.equal(child.error, undefined); assert.equal(child.signal, null); assert.equal(child.status, 0, child.stderr);
    const diagnostic = JSON.parse(child.stdout).storeRead;
    assert.equal(diagnostic.status, status); assert.equal(diagnostic.complete, complete);
    assert.equal(diagnostic.totalLoaded, count); assert.equal(diagnostic.droppedCount, dropped);
    assert(!JSON.stringify(diagnostic).includes('PRIVATE')); assert(!JSON.stringify(diagnostic).includes(dir));
    cases++;
  }
  for (const code of ['ENOENT', 'ENOTDIR', 'EACCES', 'EPERM', 'EISDIR', 'ELOOP', 'EMFILE', 'ENFILE', 'EIO', 'PRIVATE-CODE']) {
    fs.readFileSync = function (file, ...args) {
      if (String(file) === store) throw Object.assign(Error('PRIVATE-PATH-AND-PAYLOAD'), { code });
      return readFileSync.call(this, file, ...args);
    };
    const before = native.loadLessonsWithStatus(store), after = patched.loadLessonsWithStatus(store);
    assert.equal(after.status, before.status); assert.equal(after.complete, false);
    assert.deepEqual(after.lessons, []); assert.deepEqual(after.dropped, []);
    assert(!JSON.stringify(after).includes('PRIVATE'));
    if (!['ENOENT', 'ENOTDIR'].includes(code)) assert(before.error.includes('PRIVATE'), 'native residual reproduced');
    fs.readFileSync = readFileSync; cases++;
  }
  const spec = patcher.NATIVE_STORE_SPEC, source = fixtures['store-557'];
  const next = patcher.patchSource(source).next;
  for (const [, from, to] of spec.edits) {
    assert(patcher.patchSource(next.replace(to, () => from)).missing.length, 'partial overlay refused'); cases++;
  }
  assert.equal(next.slice(next.indexOf('function acquireLock(lock)')),
    source.slice(source.indexOf('function acquireLock(lock)')), 'native writer/locking untouched');
  console.log(`PASS native 5.5.7 lesson diagnostics: ${cases} cases; same read/native schema, private errors, exact gate and legacy writer`);
} finally { fs.readFileSync = readFileSync; fs.rmSync(dir, { recursive: true, force: true }); }
