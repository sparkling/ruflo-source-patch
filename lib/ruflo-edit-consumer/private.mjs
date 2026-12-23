// Outside the worktree. The native lookup key can contain a full path. Keep it sealed
// between processes and bind it to this exact state directory and recipient.
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { constants, closeSync, fstatSync, lstatSync, openSync, readFileSync, realpathSync, renameSync,
  unlinkSync, writeFileSync } from 'node:fs';
import { join, sep } from 'node:path';

export const sha = input => createHash('sha256').update(input).digest('hex');
export const digest = parts => sha(JSON.stringify(parts));
export function requireProof(ok) {
  if (!ok) throw Error('unverified edit evidence');
}
const owned = (s, mode) => s.uid === process.getuid() && (s.mode & 0o7777) === mode;

function read(path) {
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const s = fstatSync(fd);
    requireProof(s.isFile() && owned(s, 0o600) && s.nlink === 1 && s.size <= 524288);
    return readFileSync(fd);
  } finally { closeSync(fd); }
}

function exclusive(path, bytes = '') {
  try {
    writeFileSync(path, bytes, { flag: 'wx', mode: 0o600 });
    return true;
  } catch (e) { if (e.code === 'EEXIST') return false; throw e; }
}
function sealKey(state) {
  const path = join(state, 'seal');
  if (!lstatSync(path, { throwIfNoEntry: false })) exclusive(path, randomBytes(32));
  const key = read(path);
  requireProof(key.length === 32);
  return key;
}

function decode(file, key) {
  if (!lstatSync(file, { throwIfNoEntry: false })) return null;
  const data = read(file);
  const aes = createDecipheriv('aes-256-gcm', key, data.subarray(0,12));
  aes.setAAD(Buffer.from(file));
  aes.setAuthTag(data.subarray(12,28));
  return JSON.parse(Buffer.concat([aes.update(data.subarray(28)), aes.final()]).toString());
}
function save(file, key, value) {
  const iv = randomBytes(12);
  const aes = createCipheriv('aes-256-gcm', key, iv);
  aes.setAAD(Buffer.from(file));
  const data = Buffer.concat([aes.update(JSON.stringify(value)), aes.final()]);
  const bytes = Buffer.concat([iv, aes.getAuthTag(), data]);
  const tmp = file + '.' + randomBytes(16).toString('hex');
  requireProof(bytes.length <= 524288 && exclusive(tmp, bytes));
  try { renameSync(tmp, file); }
  catch (e) { unlinkSync(tmp); throw e; }
}

function privateDir({ root, state }) {
  requireProof(realpathSync(root) === root && realpathSync(state) === state && root !== state &&
    !state.startsWith(root + sep) && !root.startsWith(state + sep));
  const s = lstatSync(state);
  requireProof(s.isDirectory() && owned(s, 0o700));
}

// Claim separately from the notification lock. A racing duplicate must not
// execute the producer even while the session is changing hands.
export function claimInvocation(binding, nonce) {
  privateDir(binding);
  return exclusive(join(binding.state, digest(['invocation', nonce]) + '.used'));
}

// Never hold a lock across a native call or reclaim it based on elapsed time.
export function session(binding, recipient, fn, boundary = false) {
  privateDir(binding);
  requireProof(/^[0-9a-f]{64}$/.test(recipient));
  const { state } = binding;
  const file = join(state, recipient + '.sealed');
  const lock = file + '.lock', missed = file + '.missed';
  if (!exclusive(lock)) {
    if (boundary) exclusive(missed);
    throw Error('busy edit handoff');
  }
  try {
    const key = sealKey(state);
    const current = decode(file, key);
    const mark = (domain, id) => exclusive(join(state, digest([domain, id]) + '.used'));
    const interrupted = lstatSync(missed, { throwIfNoEntry: false });
    if (interrupted) {
      requireProof(boundary && interrupted.isFile() && owned(interrupted, 0o600) && interrupted.nlink === 1);
      if (current) mark('spent', current.turn);
      unlinkSync(missed);
    }
    return fn(interrupted ? null : current, next => save(file, key, next), mark);
  } finally { unlinkSync(lock); }
}
