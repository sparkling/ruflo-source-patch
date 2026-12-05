// The existing native writer owns state/HMAC serialization and ordering.
// This descriptor lease adds custody, not a new authentication algorithm.
export function createAnchorLayoutPair(deps) {
  const { fs, path, crypto, codec: c, createIO, mutable, paths, trustPaths,
    stateAuthentication, verifyStateAnchor, writeStateFiles, writeAtomic } = deps;
  const digest = text => crypto.createHash('sha256').update(text).digest('hex');
  function read(root, expected) {
    const io = createIO(fs, path, crypto, paths(root).dir);
    const trustIO = createIO(fs, path, crypto, path.dirname(trustPaths(root).anchor));
    const anchorName = path.basename(trustPaths(root).anchor);
    const state = io.read('state.json', Number.MAX_SAFE_INTEGER);
    const anchor = trustIO.read(anchorName, 8192), key = trustIO.read('anchor.key', 32);
    if (key.bytes !== 32) c.fail('trust-key');
    const envelope = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(state.body));
    if (expected && JSON.stringify(envelope) !== JSON.stringify(expected)) c.fail('state-observation');
    const authentication = JSON.parse(anchor.body).authentication;
    const correct = stateAuthentication(envelope, key.body);
    if (typeof authentication !== 'string' || !/^[a-f0-9]{64}$/.test(authentication)
        || !crypto.timingSafeEqual(Buffer.from(authentication, 'hex'), Buffer.from(correct, 'hex'))) c.fail('state-authentication');
    verifyStateAnchor(root, envelope);
    for (const [owner, name, proof] of [[io, 'state.json', state], [trustIO, anchorName, anchor], [trustIO, 'anchor.key', key]]) {
      const h = owner.open(name);
      try { if (owner.identity(h.before) !== proof.identity) c.fail('state-pair-race'); owner.check(h); }
      finally { owner.close(h); }
    }
    return { root, io, trustIO, state, anchor, key, envelope };
  }
  function open(root, observed) {
    let current = read(root, observed?.envelope), held, closed = false;
    if (observed) for (const name of ['state', 'anchor', 'key']) {
      if (current[name].identity !== observed[name].identity || current[name].digest !== observed[name].digest)
        c.fail('loaded-owner-changed');
    }
    const { io, trustIO } = current, anchorName = path.basename(trustPaths(root).anchor);
    held = io.open('state.json');
    if (io.identity(held.before) !== current.state.identity) { io.close(held); c.fail('state-pair-race'); }
    function assert(expected = current.envelope) {
      if (closed) c.fail('state-pair-closed');
      io.check(held); const value = read(root, expected);
      for (const name of ['state', 'anchor', 'key']) if (value[name].identity !== current[name].identity
        || value[name].digest !== current[name].digest) c.fail('owner-source-changed');
    }
    function same(owner, name, proof) {
      const value = owner.read(name, Number.MAX_SAFE_INTEGER);
      if (value.identity !== proof.identity || value.digest !== proof.digest) c.fail('state-dependency-changed');
    }
    async function publish(next, guard = () => {}) {
      assert(); guard();
      let phase = 0, nextState, nextAnchor;
      await writeStateFiles(root, paths(root).state, next, async (file, value) => {
        const isState = phase === 0, owner = isState ? io : trustIO, name = isState ? 'state.json' : anchorName;
        if (phase > 1 || file !== owner.file(name)
            || (isState ? value !== next : value.authentication !== stateAuthentication(next, current.key.body))) c.fail('state-pair-route');
        const before = isState ? current.state : current.anchor;
        const bytes = Buffer.from(JSON.stringify(value, null, 2) + '\n'); let publishedIdentity;
        await writeAtomic(file, mutable.prepare(owner, name, bytes, before.identity, handle => {
          guard(); same(trustIO, 'anchor.key', current.key);
          if (isState) same(trustIO, anchorName, current.anchor); else same(io, 'state.json', nextState);
          if (handle.name === name) publishedIdentity = owner.identity(handle.before);
        }));
        const actual = owner.read(name, Number.MAX_SAFE_INTEGER);
        if (!publishedIdentity || actual.identity !== publishedIdentity || actual.digest !== digest(bytes)) c.fail('state-pair-publication-changed');
        if (isState) nextState = actual; else nextAnchor = actual;
        phase++;
      });
      if (phase !== 2) c.fail('state-pair-incomplete');
      const updated = read(root, next);
      if (updated.key.identity !== current.key.identity || updated.key.digest !== current.key.digest) c.fail('trust-key-changed');
      if (updated.state.identity !== nextState.identity || updated.anchor.identity !== nextAnchor.identity) c.fail('state-pair-readback-changed');
      io.close(held); held = io.open('state.json');
      if (io.identity(held.before) !== updated.state.identity) c.fail('published-state-changed');
      current = updated; assert(); guard();
    }
    return { io, trustIO, assert, publish, current: () => current,
      close() { if (!closed) { closed = true; io.close(held); } } };
  }
  return { read, open };
}
