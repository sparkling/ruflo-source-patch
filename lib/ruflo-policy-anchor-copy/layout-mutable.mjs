// Custody callbacks for the native writeJsonAtomic owner. This module neither
// creates a temporary nor performs a rename/retry; those stay native.
export function createAnchorMutableWrites(fs, path, atomicSymbol) {
  const publications = new WeakMap();
  const fail = reason => { throw new Error('policy-anchor-layout-' + reason); };
  const fixed = s => [s.dev, s.ino, s.mode, s.uid, s.gid, s.nlink].map(String).join(':');
  function prepare(io, name, input, before, validate) {
    if (!Buffer.isBuffer(input) || typeof validate !== 'function') fail('mutable-input');
    const bytes = Buffer.from(input), expected = io.digest(bytes);
    let handle, destination, attempted = false;
    function predecessor() {
      const now = io.optionalStat(name);
      if (before === null ? now !== undefined : !now || io.identity(now) !== before) fail('mutable-predecessor');
    }
    function payload() {
      const observed = io.scan(handle);
      if (observed.digest !== expected || observed.bytes !== bytes.length) fail('mutable-bytes');
      validate(handle);
    }
    const value = { [atomicSymbol](fd) {
      if (!handle || fd !== handle.fd) fail('mutable-descriptor');
      io.check(handle);
      for (let offset = 0; offset < bytes.length;) {
        const n = fs.writeSync(fd, bytes, offset, bytes.length - offset);
        if (!n) fail('short-write'); offset += n;
      }
    } };
    const custody = {
      begin(file) {
        if (attempted || file !== io.file(name)) fail('mutable-destination');
        attempted = true; destination = file; predecessor(); io.parent();
      },
      opened(fd, temporary) {
        if (handle || path.dirname(temporary) !== io.root || path.basename(temporary) === name) fail('mutable-temporary');
        const created = fs.fstatSync(fd, { bigint: true });
        handle = { fd, name: path.basename(temporary), before: created, links: [1], closed: false };
        if (created.size !== 0n) fail('mutable-created-size');
        io.check(handle); predecessor();
      },
      written() {
        io.parent();
        const held = fs.fstatSync(handle.fd, { bigint: true });
        if (fixed(held) !== fixed(handle.before) || held.size !== BigInt(bytes.length)) fail('mutable-write-race');
        handle.before = held; io.check(handle); payload();
      },
      synced() { io.check(handle); predecessor(); },
      beforeRename(temporary, file) {
        if (file !== destination || temporary !== io.file(handle.name)) fail('mutable-rename-route');
        io.check(handle); predecessor(); payload(); io.check(handle); predecessor();
      },
      renamed(file) {
        if (file !== destination) fail('mutable-destination');
        const held = fs.fstatSync(handle.fd, { bigint: true });
        if (fixed(held) !== fixed(handle.before) || held.size !== handle.before.size
            || held.mtimeNs !== handle.before.mtimeNs) fail('mutable-publication-race');
        handle.name = name; handle.before = held; io.check(handle);
      },
      syncDirectory() { io.check(handle); io.syncDirectory(); io.check(handle); },
      completed() { io.check(handle); payload(); },
      closed() { if (handle) handle.closed = true; publications.delete(value); },
    };
    publications.set(value, custody); return value;
  }
  return { prepare, lookup: value => publications.get(value) };
}

// Applied only inside the exact native atomic-writer function, not other
// opens/fsyncs/retries in policy-runtime. Original behavior is retained for
// every value not privately registered by the layout owner.
export const mutableWriterEdits = [
  ['    mkdirDurably(dirname(file));\n    const temporary = `${file}.${process.pid}.${randomUUID()}.tmp`;\n    let renamed = false;',
    `    const rspCustody = rspLayoutMutable.lookup(value);
    rspCustody?.begin(file);
    mkdirDurably(dirname(file));
    const temporary = rspCustody ? join(dirname(file), 'rsp-layout-' + randomUUID() + '.tmp')
        : \\PLACEHOLDER;
    let rspHeldFd;
    let renamed = false;`.replace('\\PLACEHOLDER', '`${file}.${process.pid}.${randomUUID()}.tmp`')],
  ["        const fd = openSync(temporary, 'wx', 0o600);\n        try {", `        const fd = openSync(temporary, rspCustody
            ? fsConstants.O_RDWR | fsConstants.O_CREAT | fsConstants.O_EXCL | (fsConstants.O_NOFOLLOW ?? 0)
            : 'wx', 0o600);
        if (rspCustody) rspHeldFd = fd;
        try {
            rspCustody?.opened(fd, temporary);`],
  ['            fsyncSync(fd);\n        }\n        finally {\n            closeSync(fd);\n        }\n        for (let attempt = 0;; attempt++) {',
    `            rspCustody?.written();
            fsyncSync(fd);
            rspCustody?.synced();
        }
        finally {
            if (!rspCustody) closeSync(fd);
        }
        for (let attempt = 0;; attempt++) {`],
  ['                renameSync(temporary, file);\n                renamed = true;\n                break;',
    `                rspCustody?.beforeRename(temporary, file);
                renameSync(temporary, file);
                renamed = true;
                break;`],
  ['        syncDirectory(dirname(file));\n    }\n    finally {\n        if (!renamed) {',
    `        rspCustody?.renamed(file);
        if (rspCustody) rspCustody.syncDirectory(); else syncDirectory(dirname(file));
        rspCustody?.completed();
    }
    finally {
        if (rspHeldFd !== undefined) { closeSync(rspHeldFd); rspCustody.closed(); }
        if (!renamed && !rspCustody) {`],
];
