// Locked publication only. The caller supplies native state-HMAC custody,
// receipt/archive/mirror audit and the native atomic writer. No evaluation,
// request, handler, receipt generation or clock lives in recovery below.
export function createAnchorLayoutProtocol(deps, envelope) {
  const { fs, crypto, codec: c, io, epochIO, key, binding, history, mutable,
    assertState, writeState, writeAtomic, audit, refreshMirror } = deps;
  let current = c.unwrap(envelope), selected, selectedProof, selectedHistory, inactiveIdentity;
  let settlementAttempted = false, commitAttempted = false;
  const nativeDigest = value => c.hash(Buffer.from(JSON.stringify(value)));
  const mName = 'ledger-anchors.json';
  const fail = c.fail;
  function stateGuard() { assertState(envelope); io.parent(); epochIO.parent(); }
  function selectionGuard() {
    io.parent(); epochIO.parent();
    const now = io.read(mName, 8192);
    if (now.identity !== selectedProof.identity || now.digest !== selectedProof.digest) fail('manifest-changed');
    selectedHistory.verify();
  }
  function manifestGuard() { stateGuard(); selectionGuard(); }
  function tailRead(name, links = [1]) {
    const proof = epochIO.read(name, c.LIMIT, { optional: true, links });
    if (!proof) return;
    return { ...proof, value: c.tail(c.parse(proof.body), binding, key, deps.validEntry) };
  }
  function archiveInactive() {
    const name = 'tail-' + (1 - selected.tail.slot) + '.json', observed = tailRead(name, [1, 2]);
    if (!observed) { epochIO.syncDirectory(); inactiveIdentity = null; return; }
    const tail = observed.value;
    if (tail.parentDigest === selectedProof.digest) {
      if (tail.oldStateDigest !== nativeDigest(current.state)) fail('uncommitted-state');
      const final = 'uncommitted-' + observed.digest + '.json';
      // E/M/current history are checked again by the explicit pre-detach hook.
      const validate = handle => {
        const result = epochIO.scan(handle);
        if (result.digest !== observed.digest || result.bytes !== observed.bytes) fail('uncommitted-bytes');
        manifestGuard();
      };
      const held = epochIO.open(name, { links: [1, 2] });
      try {
        if (epochIO.identity(held.before) !== observed.identity) fail('uncommitted-changed');
        epochIO.preserve(name, final, observed, validate, held, manifestGuard);
      } finally { epochIO.close(held); }
      inactiveIdentity = null; return;
    }
    // A preceding acknowledged slot is replaceable only if every exact
    // native entry is redundant in selected, fully authenticated history.
    if (tail.start + tail.count > selected.count) fail('inactive-boundary');
    let compared = 0;
    for (const entry of selectedHistory.entries()) {
      if (entry.seq >= tail.start && entry.seq < tail.start + tail.count) {
        if (JSON.stringify(entry) !== JSON.stringify(tail.entries[compared++])) fail('inactive-not-redundant');
      }
    }
    if (compared !== tail.count) fail('inactive-incomplete');
    const handle = epochIO.open(name);
    try {
      if (epochIO.identity(handle.before) !== observed.identity) fail('inactive-changed');
      epochIO.check(handle); inactiveIdentity = observed.identity;
    } finally { epochIO.close(handle); }
  }
  function extension(parent, target) {
    if (JSON.stringify(parent.manifest.base) !== JSON.stringify(target.manifest.base)
        || target.manifest.generation !== parent.manifest.generation + 1
        || target.manifest.tail.slot !== 1 - parent.manifest.tail.slot
        || target.manifest.count !== parent.manifest.count + 1
        || target.manifest.sealed.count < parent.manifest.sealed.count
        || target.manifest.sealed.count > parent.manifest.sealed.count + 1) fail('pending-boundary');
    const a = parent.entries(), b = target.entries();
    try {
      for (;;) {
        const old = a.next();
        if (old.done) break;
        const next = b.next();
        if (next.done || JSON.stringify(old.value) !== JSON.stringify(next.value)) fail('pending-prefix');
      }
      if (b.next().done || !b.next().done) fail('pending-extension');
    } finally { a.return(); b.return(); }
  }
  async function publishManifest(target, targetHistory, before) {
    stateGuard(); targetHistory.sync(fs.fsyncSync);
    const bytes = Buffer.from(current.publication.targetText);
    let publishedIdentity;
    const publication = mutable.prepare(io, mName, bytes, before, handle => {
      const proof = io.scan(handle);
      if (proof.digest !== current.publication.targetDigest || proof.bytes !== bytes.length) fail('manifest-bytes');
      stateGuard(); targetHistory.verify();
      if (handle.name === mName) publishedIdentity = io.identity(handle.before);
    });
    await writeAtomic(io.file(mName), publication);
    const actual = io.read(mName, 8192);
    if (!publishedIdentity || actual.identity !== publishedIdentity
        || actual.digest !== current.publication.targetDigest || !actual.body.equals(bytes)) fail('manifest-readback');
    return actual;
  }
  async function settle() {
    if (settlementAttempted) fail('settlement-reused');
    settlementAttempted = true;
    stateGuard();
    const held = io.open(mName);
    let observed;
    try {
      observed = { ...io.scan(held), identity: io.identity(held.before) };
      if (observed.bytes <= 8192) {
        observed.body = Buffer.alloc(observed.bytes);
        io.scan(held, (part, offset) => part.copy(observed.body, offset));
      }
    } finally { io.close(held); }
    const target = current.target;
    let oldHistory, targetHistory;
    try {
      if (observed.digest !== current.publication.targetDigest
          && observed.digest !== current.publication.parentDigest) fail('state-manifest-mismatch');
      targetHistory = history(target); targetHistory.verify();
      if (observed.digest === current.publication.parentDigest && observed.digest !== current.publication.targetDigest) {
        const conversion = target.generation === 0 && target.sealed.count === 0
          && target.tail.count === 0 && target.count === target.base.count
          && target.base.digest === observed.digest && target.base.bytes === observed.bytes;
        if (!conversion) {
          const disk = c.manifest(c.parse(observed.body, 8192)); c.binding(disk, binding);
          oldHistory = history(disk); oldHistory.verify(); extension(oldHistory, targetHistory);
        }
        if (targetHistory.tail.stateDigest !== nativeDigest(current.state)
            || targetHistory.tail.parentDigest !== observed.digest
            || (conversion && targetHistory.tail.oldStateDigest !== nativeDigest(current.state))) fail('pending-state');
        if (oldHistory) audit(current.state, oldHistory, false);
        audit(current.state, targetHistory, true);
        stateGuard(); oldHistory?.verify(); targetHistory.verify();
        const handle = io.open(mName); let now;
        try { now = { ...io.scan(handle), identity: io.identity(handle.before) }; } finally { io.close(handle); }
        if (now.identity !== observed.identity || now.digest !== observed.digest) fail('pending-manifest-changed');
        selectedProof = await publishManifest(target, targetHistory, observed.identity);
      } else {
        if (!observed.body.equals(Buffer.from(current.publication.targetText))) fail('selected-text');
        audit(current.state, targetHistory, true); targetHistory.sync(fs.fsyncSync);
        selectedProof = observed;
      }
      selected = target; selectedHistory = targetHistory; targetHistory = undefined;
      manifestGuard(); archiveInactive(); manifestGuard();
      await refreshMirror(selectedHistory.verify().last);
      return { pendingPublicationSettled: observed.digest !== selectedProof.digest, state: current.state };
    } finally { oldHistory?.close(); targetHistory?.close(); }
  }
  function sealCommittedTail() {
    const old = selectedHistory.tail;
    if (!old.count || c.encode(old).length < c.WINDOW) return { sealed: selected.sealed, entries: old.entries,
      start: old.start, prefixHead: old.prefixHead };
    const ordinal = selected.sealed.count, name = 'chunk-' + ordinal + '.json';
    let proof = epochIO.read(name, c.LIMIT, { optional: true, links: [1, 2] }), chunk;
    if (proof) {
      chunk = c.chunk(c.parse(proof.body), binding, key, deps.validEntry);
      if (chunk.ordinal !== ordinal || chunk.previousDigest !== selected.sealed.digest
          || chunk.sourceTailDigest !== selected.tail.digest || chunk.start !== old.start
          || chunk.count !== old.count || chunk.prefixHead !== old.prefixHead || chunk.head !== old.head
          || JSON.stringify(chunk.entries) !== JSON.stringify(old.entries)) fail('unselected-chunk-conflict');
    } else {
      chunk = c.sign('chunk', { version: c.FORMAT, ...binding, ordinal, previousDigest: selected.sealed.digest,
        sourceTailDigest: selected.tail.digest, publication: crypto.randomUUID(), start: old.start,
        count: old.count, prefixHead: old.prefixHead, head: old.head, entries: old.entries }, key);
      const body = c.encode(chunk); proof = { body, digest: c.hash(body), bytes: body.length };
    }
    manifestGuard(); selectedHistory.verify();
    epochIO.immutable(name, 'tmp-chunk-' + chunk.publication + '.json', [proof.body], proof, handle => {
      const actual = epochIO.scan(handle);
      if (actual.digest !== proof.digest || actual.bytes !== proof.bytes) fail('chunk-bytes');
      manifestGuard();
    });
    return { sealed: { count: ordinal + 1, digest: proof.digest }, entries: [], start: selected.count, prefixHead: selected.head };
  }
  async function commit(nextState, capturedEntry) {
    if (!selectedHistory || commitAttempted) fail('unsettled-or-consumed');
    commitAttempted = true;
    c.nativeState(nextState); manifestGuard(); selectedHistory.verify();
    if (!capturedEntry) {
      // No new anchor does not refresh or regenerate T; its selected history
      // still has to agree with the new native state under native predicates.
      audit(nextState, selectedHistory, true);
      const next = c.envelope(nextState, current.publication);
      await writeState(next, selectionGuard); envelope = next; current = c.unwrap(next);
      manifestGuard(); await refreshMirror(selectedHistory.verify().last); return;
    }
    const entry = JSON.parse(JSON.stringify(capturedEntry));
    if (Buffer.byteLength(JSON.stringify(entry)) > c.ENTRY_LIMIT
        || !deps.validEntry(entry, selected.count, selected.head)) fail('native-new-entry');
    const prefix = sealCommittedTail(), slot = 1 - selected.tail.slot;
    const tail = c.sign('tail', { version: c.FORMAT, ...binding, parentDigest: selectedProof.digest,
      oldStateDigest: nativeDigest(current.state), stateDigest: nativeDigest(nextState), start: prefix.start,
      count: prefix.entries.length + 1, prefixHead: prefix.prefixHead, head: entry.hash, entries: [...prefix.entries, entry] }, key);
    const bytes = c.encode(tail); if (bytes.length > c.LIMIT) fail('tail-too-large');
    const name = 'tail-' + slot + '.json';
    await writeAtomic(epochIO.file(name), mutable.prepare(epochIO, name, bytes, inactiveIdentity, handle => {
      const proof = epochIO.scan(handle);
      if (proof.digest !== c.hash(bytes) || proof.bytes !== bytes.length) fail('prepared-tail-bytes');
      c.tail(tail, binding, key, deps.validEntry); manifestGuard();
    }));
    const target = c.manifest({ ...selected, generation: selected.generation + 1, sealed: prefix.sealed,
      tail: { slot, digest: c.hash(bytes), bytes: bytes.length, start: tail.start, count: tail.count, head: tail.head },
      count: selected.count + 1, head: tail.head });
    const targetText = c.encode(target).toString(), publication = { owner: binding.owner, trust: binding.trust,
      epoch: binding.epoch, parentDigest: selectedProof.digest, targetText, targetDigest: c.hash(Buffer.from(targetText)),
      tailDigest: target.tail.digest, tailBytes: target.tail.bytes };
    const next = c.envelope(nextState, publication), proposed = history(target);
    try {
      proposed.verify(); audit(nextState, proposed, true); manifestGuard(); selectedHistory.verify();
      await writeState(next, () => { selectionGuard(); proposed.verify(); }); envelope = next; current = c.unwrap(next);
      // Old M still has its exact identity; no new state-pair guessing on failure.
      const before = io.read(mName, 8192);
      if (before.identity !== selectedProof.identity || before.digest !== selectedProof.digest) fail('post-state-manifest');
      selectedHistory.verify(); proposed.verify();
      selectedProof = await publishManifest(target, proposed, before.identity);
      selectedHistory.close(); selectedHistory = proposed; selected = target;
      inactiveIdentity = null; // refreshed only by a new locked settlement
      manifestGuard(); await refreshMirror(entry);
    } catch (error) { if (selectedHistory !== proposed) proposed.close(); throw error; }
  }
  function close() { selectedHistory?.close(); selectedHistory = undefined; }
  function check() { if (!selectedHistory) fail('unsettled'); manifestGuard(); selectedHistory.verify(); }
  return { settle, commit, close, check, entries: function* () {
    if (!selectedHistory) fail('unsettled'); yield* selectedHistory.entries();
  } };
}
