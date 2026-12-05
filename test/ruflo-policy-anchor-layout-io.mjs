import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { createAnchorLayoutIO } from '../lib/ruflo-policy-anchor-copy/layout-io.mjs';

const temporary = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'rsp-anchor-io-')));
const hash = b => crypto.createHash('sha256').update(b).digest('hex');
const body = Buffer.from(`{"synthetic":"original timestamp/event retained"}
`);
const expected = { digest: hash(body), bytes: body.length };
let cases = 0;
function fixture(extra = {}, factory = createAnchorLayoutIO) {
  const root = fs.mkdtempSync(path.join(temporary, 'case-'));
  const adapter = { ...fs, ...extra };
  const io = factory(adapter, path, crypto, root);
  const put = (name, bytes = body) => fs.writeFileSync(path.join(root, name), bytes, { mode: 0o600 });
  const exists = name => fs.existsSync(path.join(root, name));
  const authentic = handle => {
    assert.equal(io.scan(handle).digest, expected.digest, 'exact authenticated custody body');
  };
  return { root, io, put, exists, authentic };
}
function test(name, action) {
  action(); cases++; console.log('PASS ' + name);
}
try {
  test('inactive slot is the exact archive alias, durably detached', () => {
    const f = fixture(); f.put('tail-1.json');
    f.io.preserve('tail-1.json', 'uncommitted-' + expected.digest + '.json', expected, f.authentic);
    assert(!f.exists('tail-1.json'));
    const retained = f.io.read('uncommitted-' + expected.digest + '.json', 1024);
    assert.deepEqual(retained.body, body); assert.equal(retained.bytes, body.length);
  });
  test('existing exact two-link alias settles without a directory search', () => {
    const f = fixture({ readdirSync() { throw Error('directory search forbidden'); } });
    f.put('tail-1.json'); fs.linkSync(path.join(f.root, 'tail-1.json'), path.join(f.root, 'uncommitted.json'));
    f.io.preserve('tail-1.json', 'uncommitted.json', expected, f.authentic);
    assert(!f.exists('tail-1.json')); assert.equal(fs.statSync(path.join(f.root, 'uncommitted.json')).nlink, 1);
  });
  test('separate identical single-link evidence is reused without a new link', () => {
    const f = fixture({ linkSync() { throw Error('unnecessary link'); } });
    f.put('tail-1.json'); f.put('uncommitted.json');
    const before = fs.statSync(path.join(f.root, 'uncommitted.json')).ino;
    f.io.preserve('tail-1.json', 'uncommitted.json', expected, f.authentic);
    assert.equal(fs.statSync(path.join(f.root, 'uncommitted.json')).ino, before);
  });
  for (const kind of ['conflicting-body', 'third-link', 'unexplained-final-link', 'unexplained-alias-link', 'symlink', 'partial', 'mode', 'auth']) {
    test('retains and refuses ' + kind, () => {
      const f = fixture(); f.put('tail-1.json');
      if (kind === 'conflicting-body') f.put('uncommitted.json', Buffer.from('different'));
      if (kind === 'third-link') {
        fs.linkSync(path.join(f.root, 'tail-1.json'), path.join(f.root, 'uncommitted.json'));
        fs.linkSync(path.join(f.root, 'tail-1.json'), path.join(f.root, 'unknown.json'));
      }
      if (kind === 'unexplained-final-link') {
        f.put('uncommitted.json'); fs.linkSync(path.join(f.root, 'uncommitted.json'), path.join(f.root, 'unknown.json'));
      }
      if (kind === 'unexplained-alias-link') fs.linkSync(path.join(f.root, 'tail-1.json'), path.join(f.root, 'unknown.json'));
      if (kind === 'symlink') fs.symlinkSync(path.join(f.root, 'tail-1.json'), path.join(f.root, 'uncommitted.json'));
      if (kind === 'partial') f.put('tail-1.json', Buffer.from('{'));
      if (kind === 'mode') fs.chmodSync(path.join(f.root, 'tail-1.json'), 0o644);
      const before = fs.readFileSync(path.join(f.root, 'tail-1.json'));
      assert.throws(() => f.io.preserve('tail-1.json', 'uncommitted.json', expected,
        kind === 'auth' ? () => { throw Error('MAC failure'); } : f.authentic));
      assert.deepEqual(fs.readFileSync(path.join(f.root, 'tail-1.json')), before);
    });
  }
  // Stop after each real durability/link/detachment operation. This is an
  // exception model; it does not claim a hardware power-loss filesystem model.
  const trace = [];
  const watched = ['fsyncSync', 'linkSync', 'unlinkSync'];
  const baseline = Object.fromEntries(watched.map(name => [name, (...args) => {
    const event = name === 'fsyncSync' ? (fs.fstatSync(args[0]).isDirectory() ? 'sync-dir' : 'sync-file') : name;
    const result = fs[name](...args); trace.push(event); return result;
  }]));
  const b = fixture(baseline); b.put('tail-1.json');
  b.io.preserve('tail-1.json', 'uncommitted.json', expected, b.authentic);
  const mandatory = ['sync-file', 'sync-dir', 'linkSync', 'sync-file', 'sync-dir', 'unlinkSync', 'sync-dir'];
  test('independent durability specification precedes detachment and follows it', () => {
    assert.deepEqual(trace, mandatory);
  });
  // Mutations of each required sync must fail this independent specification,
  // even if the resulting visible bytes and link counts still look correct.
  const mutations = [
    ['fs.fsyncSync(alias.fd); syncDirectory(); check(alias);', 'syncDirectory(); check(alias);'],
    ['fs.fsyncSync(alias.fd); syncDirectory(); check(alias);', 'fs.fsyncSync(alias.fd); check(alias);'],
    ['fs.fsyncSync(final.fd); syncDirectory(); check(alias); check(final);', 'syncDirectory(); check(alias); check(final);'],
    ['fs.fsyncSync(final.fd); syncDirectory(); check(alias); check(final);', 'fs.fsyncSync(final.fd); check(alias); check(final);'],
    ['check(handle); fs.unlinkSync(file(handle.name)); syncDirectory();', 'check(handle); fs.unlinkSync(file(handle.name));'],
    ['check(handle); fs.unlinkSync(file(handle.name)); syncDirectory();', 'check(handle); syncDirectory(); fs.unlinkSync(file(handle.name));'],
  ];
  for (const [from, to] of mutations) test('missing/reordered mandatory sync is detected', () => {
    const source = createAnchorLayoutIO.toString(); assert.equal(source.split(from).length, 2);
    const mutated = Function('return (' + source.replace(from, to) + ')')();
    const observed = [];
    const hooks = Object.fromEntries(watched.map(name => [name, (...args) => {
      observed.push(name === 'fsyncSync' ? (fs.fstatSync(args[0]).isDirectory() ? 'sync-dir' : 'sync-file') : name);
      return fs[name](...args);
    }]));
    const f = fixture(hooks, mutated); f.put('tail-1.json');
    f.io.preserve('tail-1.json', 'uncommitted.json', expected, f.authentic);
    assert.throws(() => assert.deepEqual(observed, mandatory));
  });
  for (let at = 0; at < trace.length; at++) {
    test('interruption after custody syscall ' + at + ' ' + trace[at], () => {
      let count = 0;
      const hooks = Object.fromEntries(watched.map(name => [name, (...args) => {
        const result = fs[name](...args);
        if (count++ === at) throw Error('injected-stop'); return result;
      }]));
      const f = fixture(hooks); f.put('tail-1.json');
      assert.throws(() => f.io.preserve('tail-1.json', 'uncommitted.json', expected, f.authentic), /injected-stop/);
      const clean = createAnchorLayoutIO(fs, path, crypto, f.root);
      const authentic = handle => assert.equal(clean.scan(handle).digest, expected.digest);
      if (f.exists('tail-1.json')) clean.preserve('tail-1.json', 'uncommitted.json', expected, authentic);
      else { clean.syncDirectory(); assert.equal(clean.read('uncommitted.json', 1024).digest, expected.digest); }
      assert(!f.exists('tail-1.json'));
      assert.deepEqual(fs.readFileSync(path.join(f.root, 'uncommitted.json')), body);
      assert.equal(fs.statSync(path.join(f.root, 'uncommitted.json')).nlink, 1);
    });
  }
  test('archive destination race is no-replace and never detaches source', () => {
    let f;
    f = fixture({ linkSync(a, b) { fs.writeFileSync(b, 'foreign', { mode: 0o600 }); return fs.linkSync(a, b); } });
    f.put('tail-1.json');
    assert.throws(() => f.io.preserve('tail-1.json', 'uncommitted.json', expected, f.authentic), /EEXIST/);
    assert(f.exists('tail-1.json')); assert.equal(fs.readFileSync(path.join(f.root, 'uncommitted.json'), 'utf8'), 'foreign');
  });
  test('failed required sync refuses before link or detachment', () => {
    let changes = 0;
    const f = fixture({ fsyncSync() { throw Error('sync-failed'); },
      linkSync(...args) { changes++; return fs.linkSync(...args); },
      unlinkSync(...args) { changes++; return fs.unlinkSync(...args); } });
    f.put('tail-1.json');
    assert.throws(() => f.io.preserve('tail-1.json', 'uncommitted.json', expected, f.authentic), /sync-failed/);
    assert.equal(changes, 0); assert(f.exists('tail-1.json')); assert(!f.exists('uncommitted.json'));
  });
  test('immutable publication and exact redundant reuse', () => {
    const f = fixture();
    f.io.immutable('chunk-0.json', 'tmp-identity.json', [body], expected, f.authentic);
    const before = fs.statSync(path.join(f.root, 'chunk-0.json')).ino;
    f.io.immutable('chunk-0.json', 'tmp-identity.json', [body], expected, f.authentic);
    assert.equal(fs.statSync(path.join(f.root, 'chunk-0.json')).ino, before);
    assert(!f.exists('tmp-identity.json'));
  });
  test('partial exact immutable candidate is retained and refused', () => {
    const f = fixture(); f.put('tmp-identity.json', Buffer.from('{'));
    assert.throws(() => f.io.immutable('chunk-0.json', 'tmp-identity.json', [body], expected, f.authentic));
    assert(!f.exists('chunk-0.json')); assert.equal(fs.readFileSync(path.join(f.root, 'tmp-identity.json'), 'utf8'), '{');
  });
  test('mutable replacement binds exact predecessor identity and new body', () => {
    const f = fixture(); f.put('tail-1.json');
    const before = f.io.read('tail-1.json', 1024).identity;
    const next = Buffer.from('next bytes');
    f.io.replace('tail-1.json', next, before, h => assert.equal(f.io.scan(h).digest, hash(next)));
    assert.deepEqual(f.io.read('tail-1.json', 1024).body, next);
    assert.throws(() => f.io.replace('tail-1.json', body, before, f.authentic), /replace-before/);
  });
  test('unused absent slot creates once and no existing slot is overwritten from absence', () => {
    const f = fixture(); f.io.replace('tail-1.json', body, null, f.authentic);
    assert.throws(() => f.io.replace('tail-1.json', body, null, f.authentic), /replace-before/);
  });
  test('changed parent identity and unsafe parent mode refuse', () => {
    const f = fixture(); f.put('tail-1.json'); fs.chmodSync(f.root, 0o770);
    assert.throws(() => f.io.read('tail-1.json', 1024), /parent-changed/);
    fs.chmodSync(f.root, 0o700);
    fs.renameSync(f.root, f.root + '-old'); fs.mkdirSync(f.root, { mode: 0o700 });
    assert.throws(() => f.io.read('tail-1.json', 1024), /parent-changed/);
  });
  test('same-size replacement does not inherit read custody', () => {
    const f = fixture(); f.put('tail-1.json'); const held = f.io.open('tail-1.json');
    try {
      f.put('replacement.json'); fs.renameSync(path.join(f.root, 'replacement.json'), path.join(f.root, 'tail-1.json'));
      assert.throws(() => f.io.scan(held), /changed/);
    } finally { f.io.close(held); }
  });
  test('in-place edit does not inherit read custody', () => {
    const f = fixture(); f.put('tail-1.json'); const held = f.io.open('tail-1.json');
    try {
      fs.writeFileSync(path.join(f.root, 'tail-1.json'), Buffer.alloc(body.length, 120));
      assert.throws(() => f.io.scan(held), /changed/);
    } finally { f.io.close(held); }
  });
  for (const kind of ['immutable', 'mutable']) test('same-byte candidate substitution after fsync refuses ' + kind, () => {
    let f, candidate, swapped = false, publications = 0;
    f = fixture({
      openSync(file, flags, ...rest) {
        const fd = fs.openSync(file, flags, ...rest);
        if (typeof flags === 'number' && (flags & fs.constants.O_EXCL)) candidate = file;
        return fd;
      },
      fsyncSync(fd) {
        fs.fsyncSync(fd);
        if (!swapped && candidate && fs.fstatSync(fd).isFile()) {
          swapped = true; f.put('exchange.json'); fs.renameSync(path.join(f.root, 'exchange.json'), candidate);
        }
      },
      linkSync(...args) { publications++; return fs.linkSync(...args); },
      renameSync(...args) { publications++; return fs.renameSync(...args); },
    });
    assert.throws(() => kind === 'immutable'
      ? f.io.immutable('chunk-0.json', 'tmp-identity.json', [body], expected, f.authentic)
      : f.io.replace('tail-1.json', body, null, f.authentic), /changed/);
    assert.equal(publications, 0); assert.equal(swapped, true);
    assert(!f.exists(kind === 'immutable' ? 'chunk-0.json' : 'tail-1.json'));
  });
  test('same-byte replacement after rename refuses with one publication attempt', () => {
    let f, attempts = 0;
    f = fixture({ renameSync(from, to) {
      fs.renameSync(from, to); attempts++;
      f.put('exchange.json'); fs.renameSync(path.join(f.root, 'exchange.json'), to);
    } });
    assert.throws(() => f.io.replace('tail-1.json', body, null, f.authentic), /publication-race/);
    assert.equal(attempts, 1); assert.deepEqual(fs.readFileSync(path.join(f.root, 'tail-1.json')), body);
  });
  for (const kind of ['root-exchanged', 'root-mode', 'candidate-mode']) test('post-open qualification precedes payload writes ' + kind, () => {
    let f, writes = 0, created;
    f = fixture({
      openSync(file, flags, ...rest) {
        if (typeof flags === 'number' && (flags & fs.constants.O_EXCL)) {
          if (kind === 'root-exchanged') { fs.renameSync(f.root, f.root + '-old'); fs.mkdirSync(f.root, { mode: 0o700 }); }
          if (kind === 'root-mode') fs.chmodSync(f.root, 0o770);
          const fd = fs.openSync(file, flags, ...rest); created = file;
          if (kind === 'candidate-mode') fs.fchmodSync(fd, 0o644);
          return fd;
        }
        return fs.openSync(file, flags, ...rest);
      },
      writeSync(...args) { writes++; return fs.writeSync(...args); },
    });
    assert.throws(() => f.io.replace('tail-1.json', body, null, f.authentic), /parent-changed|created-file-shape/);
    assert.equal(writes, 0); assert.equal(fs.statSync(created).size, 0);
    assert(!f.exists('tail-1.json'));
  });
  test('partial read/write system calls preserve all exact bytes', () => {
    const f = fixture({ readSync(fd, b, off, len, pos) { return fs.readSync(fd, b, off, Math.min(len, 3), pos); },
      writeSync(fd, b, off, len) { return fs.writeSync(fd, b, off, Math.min(len, 2)); } });
    f.io.immutable('chunk-0.json', 'tmp-identity.json', [body], expected, f.authentic);
    assert.deepEqual(f.io.read('chunk-0.json', 1024).body, body);
  });
  for (const bad of ['../outside', '/absolute', 'nested/name', '', 'a\0b']) {
    test('rejects structural path ' + JSON.stringify(bad), () => {
      const f = fixture(); assert.throws(() => f.io.open(bad), /name/);
    });
  }
  test('selection guard runs after durable archive and before alias detachment', () => {
    const events = [];
    const f = fixture({ fsyncSync(fd) {
      fs.fsyncSync(fd); events.push(fs.fstatSync(fd).isDirectory() ? 'sync-dir' : 'sync-file');
    }, unlinkSync(...args) { events.push('unlink'); return fs.unlinkSync(...args); } });
    f.put('tail-1.json');
    f.io.preserve('tail-1.json', 'uncommitted.json', expected, f.authentic, undefined, () => {
      events.push('selection'); assert(f.exists('tail-1.json')); assert(f.exists('uncommitted.json'));
    });
    assert.deepEqual(events.slice(-4), ['sync-dir', 'selection', 'unlink', 'sync-dir']);
  });
  test('failed final selection guard retains both exact aliases without detach', () => {
    let unlinks = 0;
    const f = fixture({ unlinkSync(...args) { unlinks++; return fs.unlinkSync(...args); } });
    f.put('tail-1.json');
    assert.throws(() => f.io.preserve('tail-1.json', 'uncommitted.json', expected, f.authentic,
      undefined, () => { throw Error('changed-E-or-M'); }), /changed-E-or-M/);
    assert.equal(unlinks, 0); assert.equal(fs.statSync(path.join(f.root, 'tail-1.json')).nlink, 2);
    assert.deepEqual(fs.readFileSync(path.join(f.root, 'uncommitted.json')), body);
  });
  test('alias custody is rechecked after the selection callback', () => {
    let unlinks = 0;
    const f = fixture({ unlinkSync(...args) { unlinks++; return fs.unlinkSync(...args); } });
    f.put('tail-1.json');
    assert.throws(() => f.io.preserve('tail-1.json', 'uncommitted.json', expected, f.authentic,
      undefined, () => {
        f.put('replacement.json'); fs.renameSync(path.join(f.root, 'replacement.json'), path.join(f.root, 'tail-1.json'));
      }), /changed/);
    assert.equal(unlinks, 0); assert(f.exists('tail-1.json')); assert(f.exists('uncommitted.json'));
  });
  assert.equal(cases, 49, 'all specified IO cases executed');
  console.log('PASS anchor layout I/O: ' + cases + ' cases');
} finally { fs.rmSync(temporary, { recursive: true, force: true }); }
