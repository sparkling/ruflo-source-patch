// Serialized into the four-member native bundle; no installed helper module.
// Filesystem custody only. Authentication and publication selection stay with
// the layout protocol and the unchanged native policy/receipt validators.
export function createAnchorLayoutIO(fs, path, crypto, root) {
  const fail = reason => { throw new Error('policy-anchor-layout-' + reason); };
  const uid = process.getuid?.();
  const rootStat = fs.lstatSync(root, { bigint: true });
  const fixed = s => [s.dev, s.ino, s.mode, s.uid, s.gid].map(String).join(':');
  const identity = s => [fixed(s), s.size, s.nlink, s.mtimeNs, s.ctimeNs].map(String).join(':');
  const regular = (s, links) => s.isFile() && !s.isSymbolicLink()
    && (uid === undefined || s.uid === BigInt(uid)) && s.gid === rootStat.gid
    && (s.mode & 0o777n) === 0o600n && links.includes(Number(s.nlink));
  function parent() {
    const s = fs.lstatSync(root, { bigint: true });
    if (!s.isDirectory() || s.isSymbolicLink() || fixed(s) !== fixed(rootStat)
        || (uid !== undefined && s.uid !== BigInt(uid)) || (s.mode & 0o022n)
        || fs.realpathSync(root) !== root) fail('parent-changed');
    return s;
  }
  parent();
  const file = name => {
    if (typeof name !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(name)) fail('name');
    return path.join(root, name);
  };
  const digest = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
  function optionalStat(name) {
    parent();
    try { return fs.lstatSync(file(name), { bigint: true }); }
    catch (error) { if (error.code === 'ENOENT') return; throw error; }
  }
  function open(name, { optional = false, links = [1], maxBytes = Number.MAX_SAFE_INTEGER } = {}) {
    const before = optionalStat(name);
    if (!before) { if (optional) return; fail('missing'); }
    if (!regular(before, links) || before.size > BigInt(maxBytes)) fail('file-shape');
    let fd;
    try {
      fd = fs.openSync(file(name), fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0)
        | (fs.constants.O_NONBLOCK ?? 0));
      const opened = fs.fstatSync(fd, { bigint: true });
      if (identity(before) !== identity(opened)) fail('replaced');
      const handle = { name, fd, before: opened, links: [...links], closed: false };
      check(handle); return handle;
    } catch (error) { if (fd !== undefined) fs.closeSync(fd); throw error; }
  }
  function check(handle) {
    parent();
    if (handle.closed) fail('closed');
    const named = optionalStat(handle.name), held = fs.fstatSync(handle.fd, { bigint: true });
    if (!named || !regular(named, handle.links) || identity(named) !== identity(held)
        || identity(held) !== identity(handle.before)) fail('changed');
  }
  function close(handle) {
    if (handle && !handle.closed) { handle.closed = true; fs.closeSync(handle.fd); }
  }
  function scan(handle, visit = () => {}) {
    check(handle);
    const buffer = Buffer.allocUnsafe(64 * 1024), hash = crypto.createHash('sha256');
    let offset = 0;
    for (;;) {
      const n = fs.readSync(handle.fd, buffer, 0, buffer.length, offset);
      if (!n) break;
      if (offset + n > Number(handle.before.size)) fail('grew');
      const bytes = buffer.subarray(0, n); hash.update(bytes); visit(bytes, offset); offset += n;
    }
    check(handle);
    if (offset !== Number(handle.before.size)) fail('short-read');
    return { digest: hash.digest('hex'), bytes: offset };
  }
  function read(name, maxBytes, options = {}) {
    const handle = open(name, { ...options, maxBytes });
    if (!handle) return;
    try {
      const bytes = Buffer.alloc(Number(handle.before.size));
      const proof = scan(handle, (part, offset) => part.copy(bytes, offset));
      return { body: bytes, ...proof, identity: identity(handle.before) };
    } finally { close(handle); }
  }
  function syncDirectory() {
    const before = parent();
    const fd = fs.openSync(root, fs.constants.O_RDONLY | (fs.constants.O_DIRECTORY ?? 0)
      | (fs.constants.O_NOFOLLOW ?? 0));
    try {
      if (fixed(fs.fstatSync(fd, { bigint: true })) !== fixed(before)) fail('parent-replaced');
      fs.fsyncSync(fd); parent();
    } finally { fs.closeSync(fd); }
  }
  function writeAll(fd, bytes) {
    for (let offset = 0; offset < bytes.length;) {
      const n = fs.writeSync(fd, bytes, offset, bytes.length - offset);
      if (!n) fail('short-write'); offset += n;
    }
  }
  function candidate(name, parts) {
    parent();
    const fd = fs.openSync(file(name), fs.constants.O_RDWR | fs.constants.O_CREAT
      | fs.constants.O_EXCL | (fs.constants.O_NOFOLLOW ?? 0), 0o600);
    let handle;
    try {
      const created = fs.fstatSync(fd, { bigint: true });
      if (!regular(created, [1]) || created.size !== 0n) fail('created-file-shape');
      handle = { name, fd, before: created, links: [1], closed: false };
      // An exchanged parent may leave an empty candidate, but must never
      // receive payload bytes before parent, named path and fd qualification.
      check(handle);
      let written = 0;
      for (const bytes of parts) {
        check(handle); writeAll(fd, bytes); written += bytes.length;
        parent();
        const held = fs.fstatSync(fd, { bigint: true }), named = optionalStat(name);
        if (!named || !regular(held, [1]) || fixed(held) !== fixed(created)
            || held.size !== BigInt(written) || identity(named) !== identity(held)) fail('write-race');
        handle.before = held;
      }
      fs.fsyncSync(fd); check(handle); return handle;
    } catch (error) {
      if (handle) close(handle); else fs.closeSync(fd);
      // Failed/partial candidates are retained; never reap by age.
      throw error;
    }
  }
  // Only metadata changed by our successful link/rename/unlink may advance.
  // The already-open inode, bytes, ownership and mode never change custody.
  function transitioned(handle, name, links) {
    parent();
    const old = handle.before, held = fs.fstatSync(handle.fd, { bigint: true }), named = optionalStat(name);
    if (!named || !regular(held, links) || fixed(held) !== fixed(old)
        || held.size !== old.size || held.mtimeNs !== old.mtimeNs
        || identity(named) !== identity(held)) fail('publication-race');
    handle.name = name; handle.links = links; handle.before = held; check(handle);
  }
  function matches(handle, expected) {
    const actual = scan(handle);
    if (actual.digest !== expected.digest || actual.bytes !== expected.bytes) fail('bytes-changed');
    return actual;
  }
  function removeExact(handle) {
    check(handle); fs.unlinkSync(file(handle.name)); syncDirectory();
    if (optionalStat(handle.name)) fail('detach-changed');
  }
  // Exact final + authenticated, caller-derived alias only; no directory scan.
  function preserve(aliasName, finalName, expected, authenticate, ownedAlias, beforeDetach = () => {}) {
    if (aliasName === finalName) fail('alias');
    let alias = ownedAlias ?? open(aliasName, { links: [1, 2] }), final;
    try {
      matches(alias, expected); authenticate(alias);
      final = open(finalName, { optional: true, links: [1, 2] });
      if (!final) {
        if (alias.before.nlink !== 1n) fail('unexplained-link');
        fs.fsyncSync(alias.fd); syncDirectory(); check(alias);
        fs.linkSync(file(aliasName), file(finalName));
        // Keep the synced descriptor through the link; never adopt another
        // same-byte inode by closing and reopening the candidate.
        transitioned(alias, aliasName, [2]);
        final = open(finalName, { links: [2] });
      }
      const same = alias.before.dev === final.before.dev && alias.before.ino === final.before.ino;
      if (same ? alias.before.nlink !== 2n || final.before.nlink !== 2n
        : alias.before.nlink !== 1n || final.before.nlink !== 1n) fail('unexplained-link');
      matches(alias, expected); matches(final, expected); authenticate(alias); authenticate(final);
      fs.fsyncSync(final.fd); syncDirectory(); check(alias); check(final);
      // U is durable before detaching I. If this throws, no blind repeat unlink.
      // The protocol rechecks its exact E/M/history selection here, after
      // durable preservation and immediately before the alias is detached.
      beforeDetach(); check(final);
      removeExact(alias); close(alias); alias = undefined;
      transitioned(final, finalName, [1]);
      matches(final, expected); authenticate(final); check(final);
    } finally { close(alias); close(final); }
  }
  function immutable(name, temporary, parts, expected, authenticate) {
    const final = open(name, { optional: true, links: [1, 2] });
    if (final) {
      try {
        matches(final, expected); authenticate(final);
        if (final.before.nlink === 1n && !optionalStat(temporary)) {
          fs.fsyncSync(final.fd); syncDirectory(); check(final); return;
        }
      } finally { close(final); }
      // Only the authenticated exact temporary alias may explain nlink=2.
      preserve(temporary, name, expected, authenticate); return;
    }
    const made = optionalStat(temporary) ? open(temporary) : candidate(temporary, parts);
    try {
      matches(made, expected); authenticate(made);
      preserve(temporary, name, expected, authenticate, made);
    } finally { close(made); }
  }
  function replace(name, bytes, before, validate) {
    parent();
    const now = optionalStat(name);
    if (before === null ? now !== undefined : !now || identity(now) !== before) fail('replace-before');
    const temporary = 'tmp-' + crypto.randomUUID() + '.json';
    const made = candidate(temporary, [bytes]);
    try {
      matches(made, { digest: digest(bytes), bytes: bytes.length }); validate(made);
      const finalBefore = optionalStat(name);
      if (before === null ? finalBefore !== undefined : !finalBefore || identity(finalBefore) !== before)
        fail('replace-race');
      check(made); fs.renameSync(file(temporary), file(name));
      transitioned(made, name, [1]); syncDirectory(); check(made);
      matches(made, { digest: digest(bytes), bytes: bytes.length }); validate(made);
    } finally { close(made); }
  }
  return { root, file, parent, identity, digest, open, check, close, scan, read,
    optionalStat, syncDirectory, preserve, immutable, replace };
}
