// Sequential full-history authentication. The native v1 reader and native
// validEntry are injected; no second anchor grammar or hash algorithm lives here.
export function createAnchorLayoutHistory(io, codec, key, binding, nativeEntries, validEntry, manifest) {
  const { fail, encode, hash } = codec;
  manifest = codec.manifest(codec.parse(encode(manifest), 8192)); codec.binding(manifest, binding);
  const tailHandle = io.open('tail-' + manifest.tail.slot + '.json', { maxBytes: codec.LIMIT });
  let baseline, closed = false;
  function body(handle, limit = codec.LIMIT) {
    if (handle.before.size > BigInt(limit)) fail('record-too-large');
    const bytes = Buffer.alloc(Number(handle.before.size));
    const observed = io.scan(handle, (part, offset) => part.copy(bytes, offset));
    return { ...observed, body: bytes, identity: io.identity(handle.before) };
  }
  let tail;
  try {
    const observed = body(tailHandle);
    if (observed.digest !== manifest.tail.digest || observed.bytes !== manifest.tail.bytes) fail('tail-bytes');
    tail = codec.tail(codec.parse(observed.body), binding, key, validEntry);
    if (tail.start !== manifest.tail.start || tail.count !== manifest.tail.count || tail.head !== manifest.head)
      fail('tail-boundary');
  } catch (error) { io.close(tailHandle); throw error; }
  function check() {
    if (closed) fail('history-closed');
    io.check(tailHandle);
  }
  function* entries(syncDescriptor) {
    check();
    if (hash(encode(tail)) !== manifest.tail.digest) fail('tail-memory-changed');
    let count = 0, head = null, chain = manifest.base.digest;
    let fingerprint = hash(encode({ manifest, tailIdentity: io.identity(tailHandle.before) }));
    function observe(name, proof, identity) {
      fingerprint = hash(encode({ previous: fingerprint, name, digest: proof.digest, bytes: proof.bytes, identity }));
    }
    const base = io.open('base-v1.json');
    try {
      const proof = io.scan(base);
      if (proof.digest !== manifest.base.digest || proof.bytes !== manifest.base.bytes) fail('base-bytes');
      for (const entry of nativeEntries(base.fd)) {
        if (!validEntry(entry, count, head)) fail('native-entry');
        count++; head = entry.hash; yield entry;
      }
      io.check(base);
      if (count !== manifest.base.count || head !== manifest.base.head) fail('base-boundary');
      if (syncDescriptor) { syncDescriptor(base.fd); io.check(base); }
      observe('base-v1.json', proof, io.identity(base.before));
    } finally { io.close(base); }
    for (let ordinal = 0; ordinal < manifest.sealed.count; ordinal++) {
      const name = 'chunk-' + ordinal + '.json', handle = io.open(name, { maxBytes: codec.LIMIT });
      try {
        const proof = body(handle), chunk = codec.chunk(codec.parse(proof.body), binding, key, validEntry);
        if (chunk.ordinal !== ordinal || chunk.previousDigest !== chain || chunk.start !== count
            || chunk.prefixHead !== head) fail('chunk-boundary');
        for (const entry of chunk.entries) { count++; head = entry.hash; yield entry; }
        if (syncDescriptor) syncDescriptor(handle.fd);
        io.check(handle); chain = proof.digest; observe(name, proof, io.identity(handle.before));
      } finally { io.close(handle); }
    }
    if (chain !== manifest.sealed.digest || count !== tail.start || head !== tail.prefixHead) fail('history-boundary');
    for (const entry of tail.entries) { count++; head = entry.hash; yield entry; }
    check();
    if (count !== manifest.count || head !== manifest.head) fail('history-head');
    if (baseline !== undefined && fingerprint !== baseline) fail('history-source-changed');
    baseline = fingerprint;
    if (syncDescriptor) { syncDescriptor(tailHandle.fd); check(); }
  }
  function verify(syncDescriptor) {
    let last;
    for (const entry of entries(syncDescriptor)) last = entry;
    return { count: manifest.count, last, fingerprint: baseline };
  }
  function sync(syncDescriptor) {
    if (typeof syncDescriptor !== 'function') fail('sync-owner');
    verify(syncDescriptor);
    // Immutables were published with file+directory durability. Pending tails
    // are re-synced through their pinned descriptor before selecting M.
    io.check(tailHandle);
    io.syncDirectory();
  }
  function close() { if (!closed) { closed = true; io.close(tailHandle); } }
  return { manifest, tail, tailHandle, entries, verify, check, sync, close };
}
