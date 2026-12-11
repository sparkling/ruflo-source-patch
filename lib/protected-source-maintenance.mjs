// Invocation-scoped source maintenance. Native selection, qualification, writers
// and proof publication remain the owners; this layer only confines effects.
import fs from 'node:fs';
import promises from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import child from 'node:child_process';
import net from 'node:net';
import tls from 'node:tls';
import dgram from 'node:dgram';
import http from 'node:http';
import https from 'node:https';
import workers from 'node:worker_threads';
import { createHash } from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { syncBuiltinESMExports } from 'node:module';

const native = Object.fromEntries(Object.keys(fs).filter(k => typeof fs[k] === 'function').map(k => [k, fs[k]]));
const self = fileURLToPath(import.meta.url), executable = process.execPath, json = JSON.stringify;
const sha = value => createHash('sha256').update(value).digest('hex');
const absolute = value => path.resolve(value instanceof URL ? fileURLToPath(value) : Buffer.isBuffer(value) ? value.toString() : value);
const under = (file, root) => file === root || file.startsWith(root + path.sep);
const identity = s => [String(s.dev), String(s.ino), Number(s.mode), Number(s.nlink), Number(s.uid), Number(s.gid), s.size, s.mtimeMs, s.ctimeMs];
const exactIdentity = s => ['dev', 'ino', 'mode', 'nlink', 'uid', 'gid', 'size', 'mtimeNs', 'ctimeNs'].map(k => String(s[k]));
const directoryIdentity = s => [String(s.dev), String(s.ino), Number(s.mode), Number(s.uid), Number(s.gid)];
const sensitive = file => /(?:^|\/)(?:1password(?:\.app)?|\.op|\.ssh|\.aws|\.gnupg|keychains)(?:\/|$)|\/\.config\/op(?:\/|$)|(?:^|\/)(?:\.?credentials(?:\.[^/]*)?|\.env(?:\.[^/]*)?|token_cache\.json|auth\.json)$/i.test(file);
// RVF is a managed binary store (Brain grounding receipt 8e3755f3fa14),
// never a source input. Disposable fixtures are a separately owned namespace.
const store = file => file.split(path.sep).some((part, index, parts) => {
  if (!/\.(?:db|sqlite(?:3)?|rvf)(?:$|[-.])/.test(part)) return false;
  // npm's hidden package staging directory is not an RVF payload. The exact
  // directory type and physical path are checked; child artifacts still refuse.
  if (/^\.rvf-node-[\w-]+$/.test(part) && parts[index - 1] === '@ruvector' && parts[index - 2] === 'node_modules') {
    try { if (native.lstatSync(parts.slice(0, index + 1).join(path.sep)).isDirectory()) return false; } catch {}
  }
  return true;
});
const vendor = file => /\/node_modules\/(?:@google\/(?:gemini-cli|gemini-cli-core)|@anthropic-ai\/claude-code|@openai\/codex)(?:\/|$)|\/(?:Antigravity|Claude|Codex|Gemini)(?:\.app)(?:\/|$)/i.test(file);
let active;

function nativeBytes(file, held, digest = false) {
  const fd = held ?? native.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
  try {
    const before = native.fstatSync(fd, { bigint: true }), chunks = [], hash = digest && createHash('sha256'), block = Buffer.alloc(64 * 1024);
    if (!before.isFile() || before.size > BigInt(Number.MAX_SAFE_INTEGER)) refused(file, 'unbounded or non-file source');
    const size = Number(before.size); let offset = 0;
    while (offset < size) {
      const n = native.readSync(fd, block, 0, Math.min(block.length, size - offset), offset);
      if (!n) refused(file, 'short source read');
      if (hash) hash.update(block.subarray(0, n)); else chunks.push(Buffer.from(block.subarray(0, n)));
      offset += n;
    }
    const after = native.fstatSync(fd, { bigint: true }), current = native.lstatSync(file, { bigint: true });
    if (json(exactIdentity(before)) !== json(exactIdentity(current)) || json(exactIdentity(before)) !== json(exactIdentity(after)))
      refused(file, 'source changed during binding');
    return hash ? hash.digest('hex') : Buffer.concat(chunks);
  } finally { if (held === undefined) native.closeSync(fd); }
}

function recordDenial(file, operation, write = false, diagnostic) {
  const message = `protected maintenance refused ${operation}: ${file}${diagnostic ? `; ${json(diagnostic)}` : ''}`;
  const entry = { file: String(file), operation, write, unit: active?.unit || null, message,
    ...(diagnostic ? { native: diagnostic } : {}) };
  active?.denials.push(entry);
  if (active?.child) native.writeSync(3, json(entry) + '\n');
  return message;
}
function refused(file, operation, write = false, diagnostic) {
  throw Object.assign(Error(recordDenial(file, operation, write, diagnostic)), { code: 'RSP_PROTECTED_MAINTENANCE' });
}
function nativeDenial(result, helper) {
  // Read only the native error's bounded property trailer, never its stack,
  // source excerpt or arbitrary stderr. Unknown formatting stays unknown.
  const fields = String(result.stderr || '').slice(-8192).match(/\n  code: 'ERR_ACCESS_DENIED',\r?\n  permission: '([A-Za-z]{0,48})',\r?\n  resource: (['"])([^\r\n]{0,2048})\2\r?\n}/);
  const error = result.error?.code === 'ERR_ACCESS_DENIED' ? result.error : null;
  const safe = value => typeof value !== 'string' ? null : sensitive(value) ? '[protected input]'
    : value.replace(/[\x00-\x1f\x7f-\x9f]/g, '?').slice(0, 512);
  const permission = error?.permission ?? fields?.[1];
  return { code: 'ERR_ACCESS_DENIED', operation: typeof permission === 'string' && /^[A-Za-z]{0,48}$/.test(permission) ? permission : null,
    resource: safe(error?.resource ?? fields?.[3]), helper };
}
function resolved(file) {
  file = absolute(file);
  const suffix = []; let current = file;
  while (true) {
    try { return path.join(native.realpathSync(current), ...suffix.reverse()); }
    catch (error) {
      if (!['ENOENT', 'ENOTDIR'].includes(error.code)) throw error;
      if (path.dirname(current) === current) throw error;
      suffix.push(path.basename(current)); current = path.dirname(current);
    }
  }
}
function fixture(file) { return Boolean(active?.fixtures.some(root => under(file, root))); }
function readable(file) {
  const logical = absolute(file);
  if (sensitive(logical) || !fixture(logical) && store(logical)) refused(logical, 'managed or credential input');
  const physical = resolved(logical);
  if (sensitive(physical) || !fixture(physical) && store(physical)) refused(logical, 'protected physical input');
  return physical;
}
function vendorSource(file) {
  if (vendor(file)) return true;
  // A renamed package or path alias must not escape the client boundary.
  for (let dir = path.dirname(file); path.dirname(dir) !== dir; dir = path.dirname(dir)) {
    const manifest = path.join(dir, 'package.json');
    try {
      const physical = readable(manifest), stat = native.lstatSync(physical);
      if (!stat.isFile() || stat.nlink !== 1 || stat.size > 1024 * 1024) continue;
      const name = JSON.parse(nativeBytes(physical).toString()).name;
      if (['@google/gemini-cli', '@google/gemini-cli-core', '@anthropic-ai/claude-code', '@openai/codex'].includes(name)) return true;
    } catch (error) { if (error.code === 'RSP_PROTECTED_MAINTENANCE') throw error; }
  }
  return false;
}
function stamp(file, { content = true, linked = false } = {}) {
  const physical = readable(file), parents = [];
  for (let dir = path.dirname(physical); ; dir = path.dirname(dir)) {
    let stat;
    try { stat = native.lstatSync(dir); } catch (error) { if (error.code !== 'ENOENT') throw error; }
    if (stat && (!stat.isDirectory() || stat.isSymbolicLink())) refused(dir, 'unproved parent');
    parents.push(stat ? [dir, ...directoryIdentity(stat)] : [dir, null]);
    if (path.dirname(dir) === dir) break;
  }
  let stat;
  try { stat = native.lstatSync(physical); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  if (stat && (!stat.isFile() || !linked && stat.nlink !== 1)) refused(file, 'not a regular single-link source');
  let digest = null;
  if (stat && content) {
    const fd = native.openSync(physical, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
    try {
      if (json(identity(native.fstatSync(fd))) !== json(identity(stat))) refused(file, 'source changed before read');
      digest = nativeBytes(physical, fd, true);
      const after = native.fstatSync(fd);
      if (after.size !== stat.size || after.mtimeMs !== stat.mtimeMs || after.ctimeMs !== stat.ctimeMs
        || json(identity(native.lstatSync(physical))) !== json(identity(stat))) refused(file, 'source changed during read');
    } finally { native.closeSync(fd); }
  }
  return { path: absolute(file), physical, parents, identity: stat ? identity(stat) : null, sha256: digest };
}
/** A disk binding is not a live-loader/writer custody grant. The caller owns that decision. */
export function captureSourceWrite(file) {
  const physical = readable(file);
  if (vendor(absolute(file)) || vendorSource(physical)) refused(file, 'vendor source grant', true);
  return stamp(file);
}
function unchanged(grant) {
  const peer = active?.links.get(grant.physical);
  if (peer) {
    const a = native.lstatSync(grant.physical), b = native.lstatSync(peer);
    if (!a.isFile() || !b.isFile() || a.dev !== b.dev || a.ino !== b.ino || a.nlink !== 2 || b.nlink !== 2)
      refused(grant.path, 'unproved publication alias', true);
  }
  if (json(stamp(grant.path, { linked: Boolean(peer) })) !== json(grant)) refused(grant.path, 'source grant changed', true);
}
function control(file) {
  if (!active.control || path.dirname(file) !== active.control) return false;
  return /^(?:state\.json(?:\.lock|\.mutation\.lock(?:\.recovery)?)?(?:\.candidate-\d+-[\w-]+)?|source-health\.json(?:\.\d+\.[\w-]+\.tmp)?|\.state\.json\.rsp-tmp-\d+-[\w-]+)$/.test(path.basename(file));
}
function destination(file, operation = 'write') {
  const logical = absolute(file); let physical;
  try { physical = readable(logical); }
  catch (error) { if (error.code === 'RSP_PROTECTED_MAINTENANCE' && active?.denials.length) active.denials.at(-1).write = true; throw error; }
  if (vendor(logical) || vendorSource(physical)) refused(logical, 'vendor ' + operation, true);
  if (fixture(physical)) return physical;
  if (control(physical)) {
    if (json(directoryIdentity(native.statSync(active.control))) !== json(active.controlIdentity)) refused(file, 'control root changed', true);
    return physical;
  }
  const grant = active.grants.get(logical) || [...active.grants.values()].find(g => g.physical === physical);
  if (grant) { unchanged(grant); return physical; }
  const owner = [...active.grants.values()].find(g => path.dirname(g.physical) === path.dirname(physical)
    && (physical.startsWith(path.join(path.dirname(g.physical), `.${path.basename(g.physical)}.rsp-tmp-${process.pid}`))
      || new RegExp(`^${g.physical.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\.[\\w-]+\\.tmp$`).test(physical)));
  if (owner) {
    unchanged(owner);
    if (native.existsSync(physical) && !active.temporary.has(physical)) refused(file, 'foreign staging file', true);
    active.temporary.set(physical, owner.path); return physical;
  }
  refused(logical, operation, true);
}
export function assertSourceMutations(files) { if (active) for (const file of files) destination(file, 'required source effect'); }
export function protectedMaintenanceActive() { return Boolean(active); }
export function maintenanceDenials() { return active ? [...active.denials] : []; }
export function protectedQualification(unit, operation) {
  if (!active) return operation();
  const previous = active.unit, start = active.denials.length; active.unit = unit;
  try {
    const value = operation();
    if (active.denials.length > start) throw Object.assign(Error(active.denials.slice(start).map(d => d.message).join('; ')), { code: 'RSP_PROTECTED_MAINTENANCE' });
    return value;
  } finally { active.unit = previous; }
}
export function protectedSourceProbe(files, operation) {
  if (!active) return operation();
  const selected = typeof files === 'function' ? files() : files;
  const prior = active.probe; active.probe = [...new Set(selected.map(readable))];
  try { return operation(selected); } finally { active.probe = prior; }
}
function installGuards(context) {
  const restores = [], descriptors = new Map();
  const replace = (object, key, value) => {
    if (typeof object[key] !== 'function') return;
    const old = object[key]; object[key] = value; restores.push(() => { object[key] = old; });
  };
  const deny = (operation, write = false) => (...args) => refused(typeof args[0] === 'string' ? args[0] : '(unqualified)', operation, write);
  const refresh = files => {
    for (const grant of context.grants.values()) if (files.includes(grant.physical)) Object.assign(grant, stamp(grant.path, { linked: true }));
  };
  const interpreterCurrent = (fd, owned, content = false) => {
    const bound = owned.interpreter?.binding;
    if (bound && (json(exactIdentity(native.fstatSync(fd, { bigint: true }))) !== json(owned.interpreter.exact)
      || json(identity(native.fstatSync(fd))) !== json(bound.identity)
      || json(stamp(bound.path, { content: false, linked: true })) !== json({ ...bound, sha256: null })
      || content && nativeBytes(owned.file, fd, true) !== bound.sha256)) refused(owned.file, 'interpreter input changed');
  };
  const bindInterpreter = () => {
    const exact = exactIdentity(native.statSync(executable, { bigint: true }));
    const binding = stamp(executable, { linked: true });
    if (json(exactIdentity(native.statSync(executable, { bigint: true }))) !== json(exact)) refused(executable, 'interpreter changed during binding');
    return { binding, exact };
  };
  const checkedFd = (fd, write = false) => {
    if (write && (fd === 1 || fd === 2)) return null;
    const owned = descriptors.get(fd);
    if (!owned || write && !owned.write) refused(`fd:${fd}`, 'unowned descriptor', write);
    const actual = native.fstatSync(fd);
    if (String(actual.dev) !== owned.dev || String(actual.ino) !== owned.ino) refused(owned.file, 'descriptor replaced', write);
    if (write && (!actual.isFile() || actual.nlink !== 1)) refused(owned.file, 'unsafe writable descriptor', true);
    const physical = readable(owned.file);
    const linked = native.statSync(physical);
    if (String(linked.dev) !== owned.dev || String(linked.ino) !== owned.ino) refused(owned.file, 'descriptor path replaced', write);
    interpreterCurrent(fd, owned);
    if (write) destination(owned.file);
    return owned;
  };
  replace(fs, 'openSync', (file, flags, mode) => {
    const write = typeof flags === 'string' ? /[wa+]/.test(flags) : Boolean(flags & (fs.constants.O_WRONLY | fs.constants.O_RDWR | fs.constants.O_CREAT | fs.constants.O_TRUNC | fs.constants.O_APPEND));
    const physical = write ? destination(file) : readable(file);
    let numberFlags = flags;
    if (typeof flags === 'string') {
      const c = fs.constants;
      numberFlags = { r: c.O_RDONLY, 'r+': c.O_RDWR, w: c.O_WRONLY | c.O_CREAT | c.O_TRUNC,
        wx: c.O_WRONLY | c.O_CREAT | c.O_TRUNC | c.O_EXCL, a: c.O_WRONLY | c.O_CREAT | c.O_APPEND,
        ax: c.O_WRONLY | c.O_CREAT | c.O_APPEND | c.O_EXCL }[flags];
    }
    if (numberFlags === undefined) refused(file, 'unsupported open flags', write);
    // Only the exact current Node source gets this read-only binding. Its full
    // identity/digest is retained for the invocation, including native nlink.
    const interpreter = !write && physical === readable(executable) && (context.interpreter || context.probe?.includes(physical))
      ? context.interpreter ||= bindInterpreter() : null;
    // Existing source/control files are published by their native atomic writer.
    // Never open an existing inode with truncation (or for later direct writes)
    // before validation. Exclusive creation also defeats a last-moment alias.
    if (write && !fixture(physical)) {
      if (!(numberFlags & fs.constants.O_EXCL) && native.existsSync(physical)) refused(file, 'direct existing writer requires native atomic publication', true);
      numberFlags |= fs.constants.O_CREAT | fs.constants.O_EXCL;
    }
    let existing;
    if (write && fixture(physical)) {
      try { existing = native.lstatSync(physical); } catch (error) { if (error.code !== 'ENOENT') throw error; }
      if (existing && (!existing.isFile() || existing.nlink !== 1)) refused(file, 'unsafe fixture writer', true);
      if (!existing) numberFlags |= fs.constants.O_EXCL;
    }
    const truncate = write && Boolean(numberFlags & fs.constants.O_TRUNC);
    numberFlags &= ~fs.constants.O_TRUNC;
    const parent = path.dirname(physical), beforeParent = directoryIdentity(native.statSync(parent));
    const fd = native.openSync(physical, numberFlags | fs.constants.O_NOFOLLOW, mode);
    const s = native.fstatSync(fd);
    if (json(directoryIdentity(native.statSync(parent))) !== json(beforeParent)
      || resolved(parent) !== parent) { native.closeSync(fd); refused(file, 'parent changed at open', write); }
    if (!s.isFile() && !(s.isDirectory() && !write) || s.isFile() && s.nlink !== 1 && !control(physical) && !interpreter
      || existing && json(identity(existing)) !== json(identity(s))) { native.closeSync(fd); refused(file, 'unsafe descriptor', write); }
    const owned = { file: physical, dev: String(s.dev), ino: String(s.ino), write, interpreter };
    try {
      interpreterCurrent(fd, owned, true);
      if (write && json(identity(native.lstatSync(physical))) !== json(identity(s))) refused(file, 'writer path changed', true);
      if (truncate) native.ftruncateSync(fd, 0);
    } catch (error) { native.closeSync(fd); throw error; }
    descriptors.set(fd, owned); if (write) refresh([physical]);
    return fd;
  });
  replace(fs, 'closeSync', fd => {
    try { const owned = descriptors.get(fd); if (owned?.interpreter) interpreterCurrent(fd, owned, true); }
    finally { native.closeSync(fd); descriptors.delete(fd); }
  });
  for (const name of ['readSync', 'readvSync', 'writeSync', 'writevSync', 'fchmodSync', 'ftruncateSync', 'futimesSync', 'fsyncSync', 'fdatasyncSync']) {
    replace(fs, name, (fd, ...args) => {
      const write = !name.startsWith('read') && !['fsyncSync', 'fdatasyncSync'].includes(name);
      const owned = checkedFd(fd, write), value = native[name](fd, ...args);
      if (!write && owned) checkedFd(fd);
      if (write && owned) refresh([owned.file]); return value;
    });
  }
  replace(fs, 'readFileSync', (file, options) => {
    if (typeof file === 'number') { checkedFd(file); const result = native.readFileSync(file, options); checkedFd(file); return result; }
    const fd = fs.openSync(file, 'r');
    try { const before = native.fstatSync(fd); const value = native.readFileSync(fd, options); checkedFd(fd);
      const after = native.fstatSync(fd);
      if (before.size !== after.size || before.mtimeMs !== after.mtimeMs || before.ctimeMs !== after.ctimeMs) refused(file, 'input changed during read');
      return value;
    } finally { fs.closeSync(fd); }
  });
  replace(fs, 'writeFileSync', (file, data, options) => {
    if (typeof file === 'number') { const owned = checkedFd(file, true); const value = native.writeFileSync(file, data, options); if (owned) refresh([owned.file]); return value; }
    const fd = fs.openSync(file, options?.flag || 'w', options?.mode);
    try { return fs.writeFileSync(fd, data, options); } finally { fs.closeSync(fd); }
  });
  const fixtureEntry = (file, operation) => {
    const physical = destination(file, operation), entry = path.join(resolved(path.dirname(absolute(file))), path.basename(absolute(file)));
    if (!fixture(physical)) return physical;
    if (!context.fixtures.some(root => under(entry, root) && under(physical, root))) refused(file, 'external fixture entry', true);
    return entry;
  };
  replace(fs, 'appendFileSync', (file, data, options) => {
    const physical = typeof file === 'number' ? checkedFd(file, true)?.file : readable(file);
    if (!physical || !fixture(physical)) refused(file, 'append outside owned fixture', true);
    const opts = typeof options === 'string' ? { encoding: options } : options || {};
    const fd = typeof file === 'number' ? file : fs.openSync(file, opts.flag || 'a', opts.mode);
    try { return native.appendFileSync(fd, data, options); } finally { if (fd !== file) fs.closeSync(fd); }
  });
  replace(fs, 'symlinkSync', (target, file, type) => {
    const entry = path.join(resolved(path.dirname(absolute(file))), path.basename(absolute(file)));
    destination(entry, 'fixture alias');
    const physical = readable(path.resolve(path.dirname(entry), target));
    if (!context.fixtures.some(root => under(entry, root) && under(physical, root))) refused(file, 'alias outside owned fixture', true);
    const parent = path.dirname(entry), before = directoryIdentity(native.statSync(parent));
    let result;
    try { result = native.symlinkSync(target, entry, type); }
    catch (error) {
      if (error.code === 'ERR_ACCESS_DENIED') recordDenial(file, `native fixture alias permission: ${error.message}`, true);
      throw error;
    }
    if (resolved(entry) !== physical || json(directoryIdentity(native.statSync(parent))) !== json(before))
      refused(file, 'fixture alias changed; created effect requires reconciliation', true);
    return result;
  });
  for (const name of ['chmodSync', 'truncateSync', 'utimesSync', 'unlinkSync', 'rmSync', 'rmdirSync']) replace(fs, name, (file, ...args) => {
    const physical = ['unlinkSync', 'rmSync', 'rmdirSync'].includes(name) ? fixtureEntry(file, name) : destination(file, name);
    if (args[0]?.recursive && !fixture(physical)) refused(file, 'recursive source removal', true);
    const linked = context.links.get(physical); if (linked) destination(linked, name);
    const value = native[name](physical, ...args);
    if (linked) { context.links.delete(physical); context.links.delete(linked); }
    refresh([physical, linked]); context.temporary.delete(physical); return value;
  });
  for (const name of ['renameSync', 'linkSync']) replace(fs, name, (from, to) => {
    const source = fixtureEntry(from, name), dest = fixtureEntry(to, name);
    const value = native[name](source, dest);
    if (name === 'linkSync') { context.links.set(source, dest); context.links.set(dest, source); }
    refresh([source, dest]); return value;
  });
  replace(fs, 'copyFileSync', (from, to, flags) => {
    const data = fs.readFileSync(from); destination(to, 'copy');
    return fs.writeFileSync(to, data, { flag: flags & fs.constants.COPYFILE_EXCL ? 'wx' : 'w' });
  });
  replace(fs, 'mkdirSync', (file, options) => {
    const physical = readable(file);
    // Native writers always request their parent with recursive:true. An exact
    // existing directory is a no-op; do not require authority to recreate it.
    if (options?.recursive && native.existsSync(physical) && native.statSync(physical).isDirectory()) return undefined;
    if (fixture(physical)) return native.mkdirSync(physical, options);
    const grants = [...context.grants.values()].filter(grant => grant.parents.some(([dir, id]) => dir === physical && id === null));
    if (!grants.length) refused(file, 'unqualified source directory creation', true);
    for (const grant of grants) unchanged(grant);
    const result = native.mkdirSync(physical, options);
    for (const grant of context.grants.values()) if (under(grant.physical, physical)) Object.assign(grant, stamp(grant.path));
    return result;
  });
  replace(fs, 'mkdtempSync', (prefix, options) => {
    const physical = resolved(prefix), parent = path.dirname(physical), temp = native.realpathSync(os.tmpdir());
    if (!context.probe || !under(physical, temp)) refused(prefix, 'unqualified fixture creation', true);
    const before = directoryIdentity(native.statSync(parent));
    const root = native.mkdtempSync(physical, options), actual = native.realpathSync(root);
    if (actual !== root || !under(actual, temp) || json(directoryIdentity(native.statSync(parent))) !== json(before))
      refused(prefix, 'fixture parent changed; created effect requires reconciliation', true);
    context.fixtures.push(actual); return root;
  });
  for (const name of ['cpSync', 'chownSync', 'lchownSync', 'lchmodSync', 'lutimesSync']) replace(fs, name, deny(name, true));
  for (const name of ['existsSync', 'statSync', 'lstatSync', 'readdirSync', 'readlinkSync', 'realpathSync']) {
    const wrapped = (file, ...args) => { readable(file); return native[name](file, ...args); };
    if (name === 'realpathSync') wrapped.native = (file, ...args) => { readable(file); return native.realpathSync.native(file, ...args); };
    replace(fs, name, wrapped);
  }
  for (const name of Object.keys(promises)) replace(promises, name, deny(`async fs.${name}`, true));
  for (const name of Object.keys(fs)) if (!name.endsWith('Sync') && !['existsSync'].includes(name)
    && /^(?:open|read|write|append|copy|cp$|rm$|unlink|rename|link|symlink|chmod|chown|mkdir|mkdtemp|truncate|create.*Stream)/.test(name)) replace(fs, name, deny(`async fs.${name}`, true));
  for (const object of [net, tls, dgram, http, https]) for (const name of ['connect', 'createConnection', 'createServer', 'createSocket', 'request', 'get']) replace(object, name, deny('network'));
  replace(globalThis, 'fetch', deny('network fetch'));
  for (const name of ['spawn', 'exec', 'execSync', 'execFile', 'execFileSync', 'fork']) replace(child, name, deny(`child.${name}`));
  const spawn = child.spawnSync;
  replace(child, 'spawnSync', (executable, argv = [], options = {}) => {
    if (context.child || !context.probe || readable(executable) !== readable(process.execPath)
      || options.shell || !Array.isArray(argv) || argv.some(a => /^--(?:allow|require|import|inspect|experimental|no-permission)/.test(a))) refused(executable, 'unqualified native helper');
    const env = options.env || process.env;
    const hasOptions = Object.hasOwn(env, 'NODE_OPTIONS');
    if (env.NODE_PATH || hasOptions && env.NODE_OPTIONS !== context.nodeOptions) refused(executable, 'unqualified helper environment');
    for (const preload of context.preloads) unchanged(preload);
    const read = [...new Set([self, ...context.probe, ...context.fixtures, ...context.preloads.map(p => p.physical)])];
    const configuration = Buffer.from(json({ fixtures: context.fixtures, read })).toString('base64url');
    const preload = `${pathToFileURL(self).href}?protectedFixture=${configuration}`;
    // Native helpers may supply a minimal environment. Preserve the explicitly
    // bound policy preloads as argv in that case; never discard or replace one.
    const imports = hasOptions ? [] : context.preloads.flatMap(p => ['--import', p.physical]);
    const args = ['--permission', ...read.map(p => `--allow-fs-read=${p}`), ...context.fixtures.map(p => `--allow-fs-write=${p}`), ...imports, '--import', preload, ...argv];
    context.interpreter ||= bindInterpreter();
    if (json(exactIdentity(native.lstatSync(process.execPath, { bigint: true }))) !== json(context.interpreter.exact))
      refused(executable, 'native helper interpreter changed');
    const helper = { nodeSha256: context.interpreter.binding.sha256, argvSha256: sha(json(argv)) };
    const result = spawn(process.execPath, args, { ...options, stdio: ['pipe', 'pipe', 'pipe', 'pipe'] });
    const notices = String(result.output?.[3] || '').trim();
    if (notices) for (const line of notices.split('\n')) {
      let notice; try { notice = JSON.parse(line); } catch { refused(executable, 'invalid helper refusal receipt'); }
      context.denials.push({ ...notice, unit: context.unit, message: `helper ${notice.message}` });
    }
    const denied = result.error?.code === 'ERR_ACCESS_DENIED' || /ERR_ACCESS_DENIED/.test(String(result.stderr));
    if (notices || denied) refused(executable, 'native helper denied effect', false, denied ? nativeDenial(result, helper) : undefined);
    return result;
  });
  const kill = process.kill;
  replace(process, 'kill', (pid, signal) => signal === 0 ? kill(pid, signal) : refused(`pid:${pid}`, 'process control'));
  replace(process, 'dlopen', deny('native addon'));
  replace(workers, 'Worker', function () { refused('Worker', 'unqualified worker'); });
  syncBuiltinESMExports();
  return () => { for (const restore of restores.reverse()) restore(); syncBuiltinESMExports(); };
}
/** Called only by explicit normal incremental maintenance; no persistent override. */
export function withProtectedMaintenance(policy, controlRoot, operation) {
  if (active || !policy || !Array.isArray(policy.writableSources) || typeof operation !== 'function') throw Error('Invalid protected maintenance invocation');
  const controlPath = readable(controlRoot), controlStat = native.statSync(controlPath);
  if (!controlStat.isDirectory()) throw Error('Protected maintenance needs the existing native control directory');
  const grants = new Map();
  for (const item of policy.writableSources) {
    if (!item || typeof item.path !== 'string' || grants.has(item.path)) throw Error('Invalid source custody binding');
    if (vendorSource(readable(item.path))) refused(item.path, 'vendor source grant', true);
    unchanged(item); grants.set(item.path, structuredClone(item));
  }
  const preloads = (policy.nodePreloads || []).map(item => { unchanged(item); return item; });
  const nodeOptions = process.env.NODE_OPTIONS || '';
  if (nodeOptions.trim() !== preloads.map(item => `--import=${item.physical}`).join(' '))
    throw Error('Protected maintenance requires exactly bound native Node preloads');
  const context = { control: controlPath, controlIdentity: directoryIdentity(controlStat), grants,
    fixtures: [], temporary: new Map(), links: new Map(), denials: [], probe: null, unit: null, preloads, nodeOptions };
  active = context; const restore = installGuards(context);
  try { const result = operation(); if (result?.then) throw Error('Protected maintenance must be synchronous'); return result; }
  finally { restore(); active = undefined; }
}

// Native permissions confine every child to exact source reads and owned fixture
// writes. This preload also records caught refusals on a separate native pipe.
const configuration = new URL(import.meta.url).searchParams.get('protectedFixture');
if (configuration) {
  const data = JSON.parse(Buffer.from(configuration, 'base64url').toString());
  if (!process.permission || !Array.isArray(data.fixtures) || !Array.isArray(data.read)) throw Error('Unconfined source fixture');
  active = { child: true, fixtures: data.fixtures, grants: new Map(), temporary: new Map(), links: new Map(), denials: [], probe: null, unit: null };
  installGuards(active);
}
