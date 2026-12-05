import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { createAnchorLayoutIO } from '../lib/ruflo-policy-anchor-copy/layout-io.mjs';
import { createAnchorMutableWrites, mutableWriterEdits } from '../lib/ruflo-policy-anchor-copy/layout-mutable.mjs';
import { applyLayoutEdits } from '../lib/ruflo-policy-anchor-copy/layout-reader.mjs';
const f = JSON.parse(fs.readFileSync(new URL('./fixtures/ruflo-policy-anchor-layout/native-3.82.1.json', import.meta.url)));
const runtime = f.files['services/policy-runtime.js'];
assert.equal(crypto.createHash('sha256').update(runtime.source).digest('hex'), runtime.sha256);
const native = runtime.source.slice(runtime.source.indexOf('export async function writeJsonAtomic('), runtime.source.indexOf('// #3164: a writer killed'));
const patched = applyLayoutEdits(native, mutableWriterEdits);
const primitive = runtime.source.slice(runtime.source.indexOf('const RENAME_RETRY_DELAYS_MS'), runtime.source.indexOf('/** Recover only an incomplete'));
const temporary = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'rsp-layout-mutable-')));
const body = Buffer.from('synthetic exact layout bytes\n'), symbol = Symbol('native-atomic');
let cases = 0;
async function test(name, action) { await action(); cases++; console.log('PASS ' + name); }
function fixture(hooks = {}) {
  const root = fs.mkdtempSync(path.join(temporary, 'case-')), adapter = { ...fs, ...hooks };
  const io = createAnchorLayoutIO(adapter, path, crypto, root), rspLayoutMutable = createAnchorMutableWrites(adapter, path, symbol);
  const compile = Function('fs', 'path', 'crypto', 'ATOMIC_JSON_WRITER', 'rspLayoutMutable', `
    const {openSync,closeSync,writeFileSync,fsyncSync,renameSync,unlinkSync,existsSync,mkdirSync,constants:fsConstants}=fs;
    const {dirname,join}=path, {randomUUID}=crypto, delays=[];
    async function sleep(ms) { delays.push(ms); }
    ${primitive}
    ${patched.replace('export async function', 'async function')}
    return {writeJsonAtomic,delays};`);
  const owner = compile(adapter, path, crypto, symbol, rspLayoutMutable);
  const value = (before = null, validate = () => {}) => rspLayoutMutable.prepare(io, 'tail-0.json', body, before,
    h => { assert.equal(io.scan(h).digest, io.digest(body)); validate(h); });
  return { root, io, ...owner, value };
}
try {
  await test('exact native function inverse and plain JSON behavior remain', async () => {
    assert.equal(applyLayoutEdits(patched, mutableWriterEdits, true), native);
    const f = fixture(); await f.writeJsonAtomic(path.join(f.root, 'native.json'), { value: 1 });
    assert.equal(fs.readFileSync(path.join(f.root, 'native.json'), 'utf8'), '{\n  "value": 1\n}\n');
  });
  await test('layout publication uses native file sync/rename/checked directory sync and exact bytes', async () => {
    const trace = [];
    const f = fixture({ fsyncSync(fd) { trace.push(fs.fstatSync(fd).isDirectory() ? 'dir' : 'file'); fs.fsyncSync(fd); },
      renameSync(...args) { trace.push('rename'); fs.renameSync(...args); } });
    await f.writeJsonAtomic(path.join(f.root, 'tail-0.json'), f.value());
    assert.deepEqual(trace, ['file', 'rename', 'dir']);
    assert.deepEqual(fs.readFileSync(path.join(f.root, 'tail-0.json')), body);
  });
  for (const code of ['EPERM', 'EBUSY', 'EACCES']) await test('native transient retry remains ' + code, async () => {
    let attempts = 0;
    const f = fixture({ renameSync(...args) {
      if (attempts++ < 2) throw Object.assign(Error('transient'), { code });
      return fs.renameSync(...args);
    } });
    await f.writeJsonAtomic(path.join(f.root, 'tail-0.json'), f.value());
    assert.equal(attempts, 3); assert.deepEqual(f.delays, [25, 50]);
  });
  await test('native exhausted retry refuses and retains new layout candidate', async () => {
    let attempts = 0;
    const f = fixture({ renameSync() { attempts++; throw Object.assign(Error('busy'), { code: 'EBUSY' }); } });
    await assert.rejects(f.writeJsonAtomic(path.join(f.root, 'tail-0.json'), f.value()), /busy/);
    assert.equal(attempts, 8); assert.deepEqual(f.delays, [25, 50, 100, 150, 250, 300, 400]);
    assert.equal(fs.readdirSync(f.root).length, 1); assert(fs.readdirSync(f.root)[0].startsWith('rsp-layout-'));
  });
  await test('plain native failed temporary still uses native cleanup', async () => {
    const f = fixture({ renameSync() { throw Object.assign(Error('io'), { code: 'EIO' }); } });
    await assert.rejects(f.writeJsonAtomic(path.join(f.root, 'native.json'), { value: 1 }), /io/);
    assert.deepEqual(fs.readdirSync(f.root), []);
  });
  await test('post-rename sync failure refuses without retry or unlink', async () => {
    let renames = 0, unlinks = 0;
    const f = fixture({ renameSync(...args) { renames++; fs.renameSync(...args); },
      unlinkSync(...args) { unlinks++; fs.unlinkSync(...args); },
      fsyncSync(fd) { if (fs.fstatSync(fd).isDirectory()) throw Object.assign(Error('directory-sync'), { code: 'EPERM' }); fs.fsyncSync(fd); },
    });
    await assert.rejects(f.writeJsonAtomic(path.join(f.root, 'tail-0.json'), f.value()), /directory-sync/);
    assert.equal(renames, 1); assert.equal(unlinks, 0); assert.deepEqual(f.delays, []);
    assert.deepEqual(fs.readFileSync(path.join(f.root, 'tail-0.json')), body);
  });
  for (const boundary of ['opened-parent', 'file-synced', 'renamed']) await test('native-owned custody refuses same-byte/parent race ' + boundary, async () => {
    let f, candidate, writes = 0, renames = 0, swapped = false;
    const exchange = file => { const other = path.join(f.root, 'replacement'); fs.writeFileSync(other, body, { mode: 0o600 }); fs.renameSync(other, file); };
    f = fixture({
      openSync(file, flags, ...rest) {
        if (typeof flags === 'number' && (flags & fs.constants.O_EXCL)) {
          if (boundary === 'opened-parent') { fs.renameSync(f.root, f.root + '-old'); fs.mkdirSync(f.root, { mode: 0o700 }); }
          candidate = file;
        }
        return fs.openSync(file, flags, ...rest);
      },
      writeSync(...args) { writes++; return fs.writeSync(...args); },
      fsyncSync(fd) {
        fs.fsyncSync(fd);
        if (boundary === 'file-synced' && !swapped && candidate && fs.fstatSync(fd).isFile()) { swapped = true; exchange(candidate); }
      },
      renameSync(from, to) { fs.renameSync(from, to); renames++; if (boundary === 'renamed') exchange(to); },
    });
    await assert.rejects(f.writeJsonAtomic(path.join(f.root, 'tail-0.json'), f.value()), /parent-changed|changed|publication-race/);
    assert.equal(renames, boundary === 'renamed' ? 1 : 0);
    if (boundary === 'opened-parent') { assert.equal(writes, 0); assert.equal(fs.statSync(candidate).size, 0); }
  });
  await test('exact predecessor and destination prevent broad mutable capability', async () => {
    const f = fixture(); fs.writeFileSync(path.join(f.root, 'tail-0.json'), body, { mode: 0o600 });
    await assert.rejects(f.writeJsonAtomic(path.join(f.root, 'tail-0.json'), f.value()), /predecessor/);
    const before = f.io.read('tail-0.json', 1000).identity;
    await assert.rejects(f.writeJsonAtomic(path.join(f.root, 'other.json'), f.value(before)), /destination/);
    await f.writeJsonAtomic(path.join(f.root, 'tail-0.json'), f.value(before));
  });
  for (const dependency of ['E', 'M', 'key', 'history']) for (const boundary of ['fsync', 'retry']) {
    await test('dependency ' + dependency + ' exchanged during ' + boundary + ' refuses before next rename', async () => {
      let f, changed = false, renames = 0;
      const exchange = () => {
        if (changed) return; changed = true;
        const other = path.join(f.root, 'replacement');
        fs.writeFileSync(other, 'same authenticated bytes\n', { mode: 0o600 });
        fs.renameSync(other, path.join(f.root, dependency));
      };
      f = fixture({ fsyncSync(fd) {
        fs.fsyncSync(fd);
        if (boundary === 'fsync' && fs.fstatSync(fd).isFile()) exchange();
      }, renameSync(...args) {
        renames++;
        if (boundary === 'retry' && renames === 1) { exchange(); throw Object.assign(Error('transient'), { code: 'EBUSY' }); }
        return fs.renameSync(...args);
      } });
      fs.writeFileSync(path.join(f.root, dependency), 'same authenticated bytes\n', { mode: 0o600 });
      const observed = f.io.read(dependency, 1000);
      const value = f.value(null, () => {
        const now = f.io.read(dependency, 1000);
        assert.equal(now.identity, observed.identity, 'dependency custody');
        assert.equal(now.digest, observed.digest);
      });
      await assert.rejects(f.writeJsonAtomic(path.join(f.root, 'tail-0.json'), value), /dependency custody/);
      assert.equal(renames, boundary === 'retry' ? 1 : 0);
      assert.deepEqual(f.delays, boundary === 'retry' ? [25] : []);
      assert.equal(fs.existsSync(path.join(f.root, 'tail-0.json')), false);
      assert.equal(fs.readdirSync(f.root).filter(n => n.startsWith('rsp-layout-')).length, 1);
    });
  }
  await test('required validator follows file sync and precedes every native retry attempt', async () => {
    const trace = []; let attempts = 0;
    const f = fixture({ fsyncSync(fd) {
      trace.push(fs.fstatSync(fd).isDirectory() ? 'directory-sync' : 'file-sync'); fs.fsyncSync(fd);
    }, renameSync(...args) {
      trace.push('rename'); if (attempts++ === 0) throw Object.assign(Error('busy'), { code: 'EBUSY' });
      fs.renameSync(...args);
    } });
    await f.writeJsonAtomic(path.join(f.root, 'tail-0.json'), f.value(null, () => trace.push('validate')));
    assert.deepEqual(trace, ['validate', 'file-sync', 'validate', 'rename', 'validate', 'rename', 'directory-sync', 'validate']);
    assert.deepEqual(f.delays, [25]);
  });
  assert.equal(cases, 21);
  console.log('PASS native anchor mutable writer: ' + cases + ' cases');
} finally { fs.rmSync(temporary, { recursive: true, force: true }); }
