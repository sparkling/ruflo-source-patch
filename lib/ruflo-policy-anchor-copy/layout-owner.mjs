// Native runtime bridge. Loaded JSON has no capability until exact canonical
// state/key/HMAC custody is verified and rechecked under the native policy lock.
export function createAnchorLayoutOwner(deps) {
  const { fs, path, crypto, codec: c, createIO, createHistory, createProtocol, mutable,
    paths, trustPaths, policyTrustRoot, nativeEntries, validEntry, openContext,
    pairOwner, writeAtomic, control, resumeReverse,
    verifyLedger, assessAnchors, stageAnchor, writeMirror } = deps;
  const loaded = new WeakMap(), active = new Map();
  const canonical = root => {
    const named = path.resolve(root), real = fs.realpathSync(named);
    if (named !== real) c.fail('noncanonical-owner'); return real;
  };
  const digest = text => crypto.createHash('sha256').update(text).digest('hex');
  function load(projectRoot, envelope) {
    const root = canonical(projectRoot), pair = pairOwner.read(root, envelope), decoded = control.decode(pair.envelope);
    const trust = fs.realpathSync(policyTrustRoot());
    if (trust !== path.resolve(policyTrustRoot())) c.fail('noncanonical-trust');
    const binding = { version: c.FORMAT, owner: digest(root), trust: digest(trust), epoch: decoded.publication.epoch };
    c.binding(decoded.target, binding);
    loaded.set(decoded.state, { ...pair, binding, reversal: decoded.reversal }); return decoded.state;
  }
  async function enter(projectRoot, state) {
    const record = loaded.get(state);
    if (!record) return;
    loaded.delete(state);
    const root = canonical(projectRoot);
    if (record.root !== root || active.has(root)) c.fail('owner-scope');
    if (record.reversal) {
      await resumeReverse(root, record);
      c.fail('reversal-settled-no-request-replay');
    }
    const epochIO = createIO(fs, path, crypto, path.join(paths(root).dir, 'anchor-epoch-' + record.binding.epoch));
    const lease = pairOwner.open(root, record), pair = lease.current();
    let context, protocol, closed = false;
    const scope = { close() {
      if (closed) return; closed = true;
      try { protocol?.close(); } finally { context?.close(); lease.close(); active.delete(root); }
    }, check() { if (closed) c.fail('owner-scope-closed'); protocol.check(); }, protocol: undefined };
    try {
      context = openContext(path.join(paths(root).dir, 'ledger-anchors.json'));
      protocol = createProtocol({ fs, crypto, codec: c, io: pair.io, epochIO, key: pair.key.body,
        binding: record.binding, mutable, validEntry,
        history: m => createHistory(epochIO, c, pair.key.body, record.binding, nativeEntries, validEntry, m),
        assertState: lease.assert,
        writeState: lease.publish,
        writeAtomic,
        audit(nextState, history, exact) {
          const prior = context.select(history);
          try {
            const verified = verifyLedger(nextState);
            if (!verified.valid) c.fail('native-ledger-verification');
            const anchor = assessAnchors(root, nextState, false);
            if (anchor.kind !== 'ok' || (exact && anchor.behind)) c.fail('native-anchor-verification');
          } finally { context.select(prior); }
        },
        refreshMirror: tip => writeMirror(root, tip, writeAtomic),
      }, pair.envelope);
      scope.protocol = protocol; active.set(root, scope);
      await protocol.settle(); context.select(protocol); return scope;
    } catch (error) { scope.close(); throw error; }
  }
  async function write(projectRoot, statePath, nextState, event, by, assessedTip) {
    const root = path.resolve(projectRoot), scope = active.get(root);
    if (!scope) return false;
    if (statePath !== paths(root).state) c.fail('state-destination');
    const entry = await stageAnchor(root, nextState, event, by, assessedTip);
    await scope.protocol.commit(nextState, entry); return true;
  }
  return { load, enter, write };
}
