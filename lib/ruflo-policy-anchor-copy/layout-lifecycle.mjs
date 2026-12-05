// Explicit format maintenance under the existing native policy lock. Framework
// callers supply durable adoption custody; ordinary calls never convert v1.
export function createAnchorLayoutLifecycle(deps) {
  const { fs, path, crypto, codec: c, control, createIO, createHistory, pairOwner, mutable,
    paths, policyTrustRoot, nativeEntries, validEntry, openContext, owner,
    verifyLedger, assessAnchors, fullAudit, writeAtomic, writeMirror } = deps;
  const logName = 'ledger-anchors.json';
  function canonical(root) {
    const named = path.resolve(root);
    if (fs.realpathSync(named) !== named) c.fail('noncanonical-owner'); return named;
  }
  function binding(root, epoch) {
    const trust = canonical(policyTrustRoot());
    const result = { version: c.FORMAT, owner: c.hash(root), trust: c.hash(trust), epoch };
    c.owner(result); return result;
  }
  function adoptionOwner(value) {
    if (!value || !['prepare', 'assert', 'resume', 'complete'].every(name => typeof value[name] === 'function'))
      c.fail('framework-adoption-required'); return value;
  }
  function fileProof(io, name) {
    const h = io.open(name);
    try { return { ...io.scan(h), identity: io.identity(h.before) }; } finally { io.close(h); }
  }
  function exact(io, name, proof) {
    const now = fileProof(io, name);
    if (now.identity !== proof.identity || now.digest !== proof.digest || now.bytes !== proof.bytes)
      c.fail('lifecycle-source-changed'); return now;
  }
  function nativeHistory(io, handle) {
    let baseline;
    function* entries() {
      io.check(handle); let count = 0, head = null;
      for (const entry of nativeEntries(handle.fd)) {
        if (!validEntry(entry, count++, head)) c.fail('native-entry');
        head = entry.hash; yield entry;
      }
      io.check(handle);
    }
    function verify() {
      let count = 0, last;
      for (const entry of entries()) { count++; last = entry; }
      const proof = io.scan(handle), observed = { ...proof, count, head: last?.hash ?? null };
      if (!count) c.fail('empty-base');
      if (baseline && JSON.stringify(baseline) !== JSON.stringify(observed)) c.fail('native-history-changed');
      baseline = observed; return { ...observed, last };
    }
    return { entries, verify, check() { io.check(handle); } };
  }
  async function audit(root, state, history) {
    const context = openContext(path.join(paths(root).dir, logName));
    try {
      context.select(history); history.verify();
      if (!verifyLedger(state).valid) c.fail('native-ledger-verification');
      const anchor = assessAnchors(root, state, false);
      if (anchor.kind !== 'ok' || anchor.behind) c.fail('native-anchor-verification');
      await fullAudit(root, state); history.verify();
    } finally { context.close(); }
  }
  function epochIO(root, b) { return createIO(fs, path, crypto, path.join(paths(root).dir, 'anchor-epoch-' + b.epoch)); }
  function history(io, key, b, manifest) { return createHistory(io, c, key, b, nativeEntries, validEntry, manifest); }
  function* copy(io, held) {
    io.check(held); const bytes = Buffer.allocUnsafe(64 * 1024); let offset = 0;
    while (offset < Number(held.before.size)) {
      const n = fs.readSync(held.fd, bytes, 0, Math.min(bytes.length, Number(held.before.size) - offset), offset);
      if (!n) c.fail('short-read'); offset += n; yield bytes.subarray(0, n);
    }
    io.check(held);
  }
  function* v1(history) {
    yield Buffer.from('{"version":1,"entries":[\n'); let count = 0;
    for (const entry of history.entries()) {
      const text = JSON.stringify(entry);
      if (Buffer.byteLength(text) > c.ENTRY_LIMIT) c.fail('entry-too-large');
      yield Buffer.from((count++ ? ',\n' : '') + text);
    }
    yield Buffer.from('\n]}\n');
  }
  function measure(parts) {
    const digest = crypto.createHash('sha256'); let bytes = 0;
    for (const part of parts) { bytes += part.length; if (!Number.isSafeInteger(bytes)) c.fail('size'); digest.update(part); }
    return { digest: digest.digest('hex'), bytes };
  }
  async function convert(root, adoption) {
    root = canonical(root); adoption = adoptionOwner(adoption);
    const observed = pairOwner.read(root);
    if (observed.envelope.version === c.STATE) {
      const decoded = control.decode(observed.envelope);
      if (decoded.reversal) c.fail('conversion-reverse-ready');
      const record = adoption.resume('convert', { root, epoch: decoded.publication.epoch,
        logDigest: decoded.target.base.digest, logBytes: decoded.target.base.bytes });
      adoption.assert(record, record.inputs);
      const scope = await owner.enter(root, owner.load(root, observed.envelope)); scope.close();
      const result = await status(root); adoption.assert(record, record.inputs);
      adoption.complete(record, 'active', result); return result;
    }
    const lease = pairOwner.open(root, observed), pair = lease.current(), io = pair.io;
    let source, selected;
    try {
      const state = c.nativeState(pair.envelope);
      source = io.open(logName); const old = nativeHistory(io, source), base = old.verify();
      await audit(root, state, old); lease.assert(); old.verify();
      const inputs = { root, trustRoot: canonical(policyTrustRoot()), stateDigest: pair.state.digest,
        anchorDigest: pair.anchor.digest, keyDigest: pair.key.digest,
        logDigest: base.digest, logBytes: base.bytes, logIdentity: io.identity(source.before) };
      const record = adoption.prepare('convert', inputs);
      const b = binding(root, record.epoch);
      if (typeof record.publication !== 'string' || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(record.publication))
        c.fail('conversion-publication');
      const guard = () => { adoption.assert(record, inputs); lease.assert(); old.verify(); };
      guard(); io.parent(); const dir = path.join(io.root, 'anchor-epoch-' + b.epoch);
      try { fs.mkdirSync(dir, { mode: 0o700 }); io.syncDirectory(); }
      catch (error) { if (error.code !== 'EEXIST') throw error; }
      const eio = epochIO(root, b); guard();
      eio.immutable('base-v1.json', 'tmp-base-' + record.publication + '.json', copy(io, source), base, h => {
        const actual = eio.scan(h);
        if (actual.digest !== base.digest || actual.bytes !== base.bytes) c.fail('base-copy'); guard();
      });
      const stateDigest = c.hash(JSON.stringify(state));
      const tail = c.sign('tail', { ...b, parentDigest: base.digest, oldStateDigest: stateDigest, stateDigest,
        start: base.count, count: 0, prefixHead: base.head, head: base.head, entries: [] }, pair.key.body);
      const bytes = c.encode(tail), tailDigest = c.hash(bytes), existing = eio.read('tail-0.json', c.LIMIT, { optional: true });
      if (existing) {
        if (!existing.body.equals(bytes)) c.fail('conversion-tail-conflict');
        const h = eio.open('tail-0.json'); try { fs.fsyncSync(h.fd); eio.check(h); } finally { eio.close(h); }
        eio.syncDirectory();
      } else await writeAtomic(eio.file('tail-0.json'), mutable.prepare(eio, 'tail-0.json', bytes, null, guard));
      const manifest = c.manifest({ ...b, generation: 0,
        base: { digest: base.digest, bytes: base.bytes, count: base.count, head: base.head },
        sealed: { count: 0, digest: base.digest }, tail: { slot: 0, digest: tailDigest, bytes: bytes.length,
          start: base.count, count: 0, head: base.head }, count: base.count, head: base.head });
      const targetText = c.encode(manifest).toString(), envelope = c.envelope(state, { owner: b.owner, trust: b.trust,
        epoch: b.epoch, parentDigest: base.digest, targetText, targetDigest: c.hash(targetText), tailDigest, tailBytes: bytes.length });
      selected = history(eio, pair.key.body, b, manifest); selected.sync(fs.fsyncSync);
      await audit(root, state, selected); guard();
      const afterStateGuard = () => { adoption.assert(record, inputs); old.verify(); selected.verify(); };
      await lease.publish(envelope, afterStateGuard);
      let publishedIdentity;
      await writeAtomic(io.file(logName), mutable.prepare(io, logName, Buffer.from(targetText), io.identity(source.before), h => {
        // The predecessor may have been replaced by our successful rename.
        adoption.assert(record, inputs); lease.assert(envelope); selected.verify();
        if (h.name !== logName) io.check(source); else publishedIdentity = io.identity(h.before);
      }));
      io.close(source); source = undefined;
      const actual = io.read(logName, 8192);
      if (actual.identity !== publishedIdentity || actual.digest !== c.hash(targetText)
          || !actual.body.equals(Buffer.from(targetText))) c.fail('conversion-readback');
      lease.assert(envelope); selected.verify(); await audit(root, state, selected);
      await writeMirror(root, selected.verify().last, writeAtomic);
      adoption.complete(record, 'active', { stateDigest: lease.current().state.digest, logDigest: actual.digest });
      return { format: c.FORMAT, status: 'active', epoch: b.epoch, count: manifest.count, head: manifest.head };
    } finally { selected?.close(); io.close(source); lease.close(); }
  }
  async function finishReverse(root, observed) {
    root = canonical(root);
    const lease = pairOwner.open(root, observed), pair = lease.current(), decoded = control.decode(pair.envelope);
    let selected;
    try {
      if (!decoded.reversal) c.fail('reversal-required');
      const b = binding(root, decoded.publication.epoch); c.binding(decoded.target, b);
      const eio = epochIO(root, b); selected = history(eio, pair.key.body, b, decoded.target);
      await audit(root, decoded.state, selected);
      const target = decoded.reversal, name = 'reverse-' + target.digest + '.json';
      const proof = fileProof(eio, name);
      if (proof.digest !== target.digest || proof.bytes !== target.bytes
          || JSON.stringify(measure(v1(selected))) !== JSON.stringify({ digest: target.digest, bytes: target.bytes })) c.fail('reverse-candidate');
      let before = fileProof(pair.io, logName);
      if (![target.manifestDigest, target.digest].includes(before.digest)) c.fail('reverse-selection');
      const guard = () => { lease.assert(); selected.verify(); exact(eio, name, proof); };
      guard();
      if (before.digest !== target.digest) {
        await writeAtomic(pair.io.file(logName), mutable.prepareCopy(pair.io, logName, eio, name, proof, before.identity, guard));
        before = fileProof(pair.io, logName);
      }
      if (before.digest !== target.digest || before.bytes !== target.bytes) c.fail('reverse-readback');
      guard();
      await lease.publish(decoded.state, () => { selected.verify(); exact(eio, name, proof); exact(pair.io, logName, before); });
      await audit(root, decoded.state, selected); lease.assert(); exact(pair.io, logName, before);
      return { format: 'native-v1', status: 'reversed', epoch: b.epoch, stateDigest: lease.current().state.digest,
        anchorDigest: lease.current().anchor.digest, keyDigest: lease.current().key.digest,
        logDigest: before.digest, count: target.count, head: target.head };
    } finally { selected?.close(); lease.close(); }
  }
  async function reverse(root, adoption) {
    root = canonical(root); adoption = adoptionOwner(adoption);
    let pair = pairOwner.read(root), scope;
    if (pair.envelope.version !== c.STATE) {
      const result = await status(root), record = adoption.resume('reverse', { root, targetDigest: result.logDigest });
      adoption.assert(record, record.inputs); adoption.complete(record, 'reversed', result); return result;
    }
    let decoded = control.decode(pair.envelope);
    if (decoded.reversal) {
      const inputs = { root, epoch: decoded.publication.epoch, logDigest: decoded.reversal.manifestDigest,
        targetDigest: decoded.reversal.digest, targetBytes: decoded.reversal.bytes };
      const record = adoption.prepare('reverse', inputs); adoption.assert(record, inputs);
      const result = await finishReverse(root, pair);
      adoption.complete(record, 'reversed', result); return result;
    }
    // Settle prior publication only; no policy request or receipt generation.
    scope = await owner.enter(root, owner.load(root, pair.envelope)); scope.close();
    pair = pairOwner.read(root); decoded = control.decode(pair.envelope);
    const lease = pairOwner.open(root, pair), b = binding(root, decoded.publication.epoch), eio = epochIO(root, b);
    const selected = history(eio, pair.key.body, b, decoded.target);
    try {
      await audit(root, decoded.state, selected); const before = fileProof(pair.io, logName);
      if (before.digest !== decoded.publication.targetDigest) c.fail('reverse-unsettled');
      const proof = measure(v1(selected)), inputs = { root, epoch: b.epoch,
        logDigest: before.digest, targetDigest: proof.digest, targetBytes: proof.bytes };
      const record = adoption.prepare('reverse', inputs);
      const guard = () => { adoption.assert(record, inputs); lease.assert(); selected.verify(); exact(pair.io, logName, before); };
      guard(); eio.immutable('reverse-' + proof.digest + '.json', 'tmp-reverse-' + proof.digest + '.json', v1(selected), proof, guard);
      await lease.publish(control.ready(pair.envelope, proof), () => {
        adoption.assert(record, inputs); selected.verify(); exact(pair.io, logName, before);
      });
      selected.close(); lease.close();
      const result = await finishReverse(root); adoption.complete(record, 'reversed', result); return result;
    } finally { selected.close(); lease.close(); }
  }
  async function status(root) {
    root = canonical(root); const pair = pairOwner.read(root), lease = pairOwner.open(root, pair);
    let selected, held;
    try {
      const log = fileProof(pair.io, logName);
      if (pair.envelope.version !== c.STATE) {
        const state = c.nativeState(pair.envelope); held = pair.io.open(logName);
        const native = nativeHistory(pair.io, held); await audit(root, state, native);
        lease.assert(); exact(pair.io, logName, log);
        const result = native.verify();
        return { format: 'native-v1', requiresCapability: false, stateDigest: pair.state.digest,
          anchorDigest: pair.anchor.digest, keyDigest: pair.key.digest,
          logDigest: log.digest, logBytes: log.bytes, count: result.count, head: result.head };
      }
      const decoded = control.decode(pair.envelope), b = binding(root, decoded.publication.epoch);
      c.binding(decoded.target, b); selected = history(epochIO(root, b), pair.key.body, b, decoded.target);
      await audit(root, decoded.state, selected); lease.assert(); exact(pair.io, logName, log);
      if (![decoded.publication.targetDigest, decoded.publication.parentDigest, decoded.reversal?.digest].includes(log.digest))
        c.fail('status-selection');
      return { format: c.FORMAT, requiresCapability: true, epoch: b.epoch, stateDigest: pair.state.digest,
        logDigest: log.digest, status: decoded.reversal ? 'reverse-ready' : log.digest === decoded.publication.targetDigest ? 'active' : 'pending-publication',
        count: decoded.target.count, head: decoded.target.head };
    } finally { selected?.close(); pair.io.close(held); lease.close(); }
  }
  async function confirmReversal(root, adoption) {
    const result = await status(root);
    if (result.requiresCapability || result.format !== 'native-v1' || typeof adoption?.confirmNative !== 'function')
      c.fail('native-reversal-confirmation');
    adoption.confirmNative(result); return result;
  }
  return { convert, reverse, finishReverse, status, confirmReversal };
}
