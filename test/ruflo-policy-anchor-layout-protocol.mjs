import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { makeProtocol, c, key, hash, nativeAuthentication } from './fixtures/ruflo-policy-anchor-layout/helpers.mjs';
const temporary = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'rsp-layout-protocol-')));
let cases = 0;
async function test(name, action) { await action(); cases++; console.log('PASS ' + name); }
async function settled(f) { const p = f.load(); try { await p.settle(); return p; } catch (e) { p.close(); throw e; } }
async function refused(f, error) { const p = f.load(); try { await assert.rejects(p.settle(), error); } finally { p.close(); } }
try {
  await test('settled E/M/full native history admits no evaluation or handler', async () => {
    const f = await makeProtocol(temporary), p = await settled(f);
    try { assert.equal([...p.entries()].length, 1); assert.equal(f.counters.evaluations + f.counters.handlers, 0); }
    finally { p.close(); }
    assert.equal(f.fds.size, 0);
  });
  await test('new exact entry publishes state pair before manifest and retains native timestamp/event', async () => {
    const trace = [], f = await makeProtocol(temporary, { stop: phase => trace.push(phase) }), p = await settled(f), next = f.next();
    try {
      await p.commit(next.state, next.entry);
      assert.deepEqual([...p.entries()].at(-1), next.entry);
      assert(trace.indexOf('after-state-pair') < trace.indexOf('before-ledger-anchors.json'));
      assert.equal(f.json('ledger-anchors.json').head, next.entry.hash);
      await assert.rejects(p.commit(next.state, next.entry), /consumed/);
    } finally { p.close(); }
  });
  for (const stopAt of ['after-state-pair', 'before-ledger-anchors.json', 'after-ledger-anchors.json']) {
    await test('exact pending publication recovery after ' + stopAt, async () => {
      let armed = true;
      const f = await makeProtocol(temporary, { stop: phase => { if (armed && phase === stopAt) { armed = false; throw Error('crash-point'); } } });
      const p = await settled(f), next = f.next();
      try { await assert.rejects(p.commit(next.state, next.entry), /crash-point/); } finally { p.close(); }
      const retained = fs.readFileSync(path.join(f.dir, 'tail-1.json'));
      const recovered = await settled(f);
      try {
        assert.deepEqual([...recovered.entries()].at(-1), next.entry);
        assert.deepEqual(fs.readFileSync(path.join(f.dir, 'tail-1.json')), retained);
        assert.equal(f.counters.evaluations + f.counters.handlers, 0);
        assert.equal(f.json('ledger-anchors.json').head, next.entry.hash);
      } finally { recovered.close(); }
      assert.equal(f.fds.size, 0);
    });
  }
  await test('old E/M preserves exact uncommitted tail and next no-anchor mutation leaves inactive absent', async () => {
    let armed = true;
    const f = await makeProtocol(temporary, { stop: phase => { if (armed && phase === 'before-state') { armed = false; throw Error('uncommitted'); } } });
    const p = await settled(f), next = f.next();
    try { await assert.rejects(p.commit(next.state, next.entry), /uncommitted/); } finally { p.close(); }
    const old = fs.readFileSync(path.join(f.dir, 'tail-1.json')), retainedName = 'uncommitted-' + hash(old) + '.json';
    const recovered = await settled(f);
    try {
      assert.equal([...recovered.entries()].length, 1);
      assert.deepEqual(fs.readFileSync(path.join(f.dir, retainedName)), old);
      assert(!fs.existsSync(path.join(f.dir, 'tail-1.json')));
      await recovered.commit({ ...f.state, unchangedLedgerMetadata: 'distinct authorized operation' });
      assert(!fs.existsSync(path.join(f.dir, 'tail-1.json')));
      assert.equal(f.counters.evaluations + f.counters.handlers, 0);
    } finally { recovered.close(); }
    const third = await settled(f); third.close();
  });
  await test('interrupted native state/HMAC pair refuses without choosing a tail', async () => {
    let armed = true;
    const f = await makeProtocol(temporary, { stop: phase => { if (armed && phase === 'after-state') { armed = false; throw Error('pair-interrupted'); } } });
    const p = await settled(f), next = f.next();
    try { await assert.rejects(p.commit(next.state, next.entry), /pair-interrupted/); } finally { p.close(); }
    const before = fs.readFileSync(path.join(f.root, 'ledger-anchors.json'));
    await refused(f, /state-pair/);
    assert.deepEqual(fs.readFileSync(path.join(f.root, 'ledger-anchors.json')), before);
  });
  for (const changed of ['missing-tail', 'tail-mac', 'tail-owner', 'manifest']) {
    await test('authenticated E cannot excuse changed ' + changed, async () => {
      const f = await makeProtocol(temporary);
      if (changed === 'missing-tail') fs.unlinkSync(path.join(f.dir, 'tail-0.json'));
      else if (changed === 'manifest') {
        const m = f.json('ledger-anchors.json'); m.generation++; f.put(path.join(f.root, 'ledger-anchors.json'), m);
      } else {
        const t = JSON.parse(fs.readFileSync(path.join(f.dir, 'tail-0.json')));
        if (changed === 'tail-mac') t.authentication = 'f'.repeat(64); else t.owner = 'f'.repeat(64);
        f.put(path.join(f.dir, 'tail-0.json'), t);
      }
      await refused(f); assert.equal(f.counters.writes, 0);
    });
  }
  await test('pending tail proposed state must match exact authenticated E', async () => {
    let armed = true;
    const f = await makeProtocol(temporary, { stop: phase => { if (armed && phase === 'after-state-pair') { armed = false; throw Error('stop'); } } });
    const p = await settled(f), next = f.next();
    try { await assert.rejects(p.commit(next.state, next.entry), /stop/); } finally { p.close(); }
    const e = f.json('state.json'); e.extraNative = 'different';
    f.put(path.join(f.root, 'state.json'), e); f.put(path.join(f.root, 'state.anchor.json'), { authentication: nativeAuthentication(e, key) });
    await refused(f, /pending-state/);
  });
  await test('prior committed oversized tail seals once; newly captured entry stays only in new tail', async () => {
    const f = await makeProtocol(temporary, { tailBy: 'x'.repeat(c.WINDOW) }), p = await settled(f), next = f.next();
    const committed = JSON.parse(fs.readFileSync(path.join(f.dir, 'tail-0.json'))).entries;
    try {
      await p.commit(next.state, next.entry);
      const chunk = JSON.parse(fs.readFileSync(path.join(f.dir, 'chunk-0.json')));
      assert.deepEqual(chunk.entries, committed); assert(!chunk.entries.some(e => e.hash === next.entry.hash));
      const tail = JSON.parse(fs.readFileSync(path.join(f.dir, 'tail-1.json')));
      assert.deepEqual(tail.entries, [next.entry]); assert.equal([...p.entries()].length, 3);
    } finally { p.close(); }
  });
  await test('existing unselected committed-prefix chunk is reused exactly after failed state publication', async () => {
    let armed = true;
    const f = await makeProtocol(temporary, { tailBy: 'x'.repeat(c.WINDOW), stop: phase => { if (armed && phase === 'before-state') { armed = false; throw Error('stop'); } } });
    const first = await settled(f), n = f.next();
    try { await assert.rejects(first.commit(n.state, n.entry), /stop/); } finally { first.close(); }
    const chunk = fs.readFileSync(path.join(f.dir, 'chunk-0.json')), inode = fs.statSync(path.join(f.dir, 'chunk-0.json')).ino;
    const second = await settled(f), distinct = f.next(); distinct.entry.ts += 100;
    // Recreate through the exact native entry algorithm, not the rejected bytes.
    const { entryHash } = await import('./fixtures/ruflo-policy-anchor-layout/helpers.mjs');
    distinct.entry.hash = entryHash(distinct.entry);
    try { await second.commit(distinct.state, distinct.entry); }
    finally { second.close(); }
    assert.deepEqual(fs.readFileSync(path.join(f.dir, 'chunk-0.json')), chunk);
    assert.equal(fs.statSync(path.join(f.dir, 'chunk-0.json')).ino, inode);
  });
  await test('conflicting unselected chunk refuses before state or new tail writes', async () => {
    const f = await makeProtocol(temporary, { tailBy: 'x'.repeat(c.WINDOW) }), p = await settled(f), next = f.next();
    f.put(path.join(f.dir, 'chunk-0.json'), Buffer.from('{}\n'));
    try { await assert.rejects(p.commit(next.state, next.entry)); } finally { p.close(); }
    assert.equal(f.counters.writes, 0); assert(!fs.existsSync(path.join(f.dir, 'tail-1.json')));
  });
  await test('large immutable base is read/authenticated but never recopied by ordinary publication', async () => {
    const f = await makeProtocol(temporary, { baseCount: 12000 }), p = await settled(f), next = f.next();
    const before = fs.statSync(path.join(f.dir, 'base-v1.json'));
    assert(before.size > 2 * 1024 * 1024);
    try { await p.commit(next.state, next.entry); assert.equal([...p.entries()].length, 12001); }
    finally { p.close(); }
    const after = fs.statSync(path.join(f.dir, 'base-v1.json'));
    assert.equal(after.ino, before.ino); assert.equal(after.mtimeMs, before.mtimeMs);
    assert(f.counters.writes < 16 * 1024, 'actual ordinary written bytes independent of immutable base');
    assert(f.counters.peakFDs <= 8); assert.equal(f.fds.size, 0);
  });
  for (const name of ['state.json', 'ledger-anchors.json']) await test('exact ' + name + ' selection rechecked after durable U before detaching I', async () => {
    let stopOnce = true, armed = false, changed = false, unlinks = 0, f;
    f = await makeProtocol(temporary, {
      stop(phase) { if (stopOnce && phase === 'before-state') { stopOnce = false; throw Error('uncommitted'); } },
      hooks: {
        fsyncSync(fd) {
          fs.fsyncSync(fd);
          if (armed && !changed && fs.fstatSync(fd).isDirectory()
              && fs.statSync(path.join(f.dir, 'tail-1.json')).nlink === 2) {
            const selected = path.join(f.root, name), exchange = path.join(f.root, 'exchange.json');
            fs.writeFileSync(exchange, fs.readFileSync(selected), { mode: 0o600 }); fs.renameSync(exchange, selected); changed = true;
          }
        },
        unlinkSync(...args) { unlinks++; return fs.unlinkSync(...args); },
      },
    });
    const p = await settled(f), next = f.next();
    try { await assert.rejects(p.commit(next.state, next.entry), /uncommitted/); } finally { p.close(); }
    const bytes = fs.readFileSync(path.join(f.dir, 'tail-1.json')); armed = true;
    await refused(f, /state-pair-refused|manifest-changed/);
    assert(changed); assert.equal(unlinks, 0);
    assert.deepEqual(fs.readFileSync(path.join(f.dir, 'tail-1.json')), bytes);
    assert.deepEqual(fs.readFileSync(path.join(f.dir, 'uncommitted-' + hash(bytes) + '.json')), bytes);
    assert.equal(f.fds.size, 0);
  });
  assert.equal(cases, 18);
  console.log('PASS anchor publication protocol: ' + cases + ' cases');
} finally { fs.rmSync(temporary, { recursive: true, force: true }); }
