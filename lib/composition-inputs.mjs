// ADR-040: evidence for synchronous, source-bound qualification. This scope
// observes the existing readers; it never supplies cached data to a validator.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import childProcess from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';
import { protectedSourceProbe } from './protected-source-maintenance.mjs';

const sha = value => createHash('sha256').update(value).digest('hex');
const json = value => JSON.stringify(value, (_, v) => typeof v === 'bigint' ? String(v) : v);
const ordinary = ['existsSync', 'statSync', 'lstatSync', 'readdirSync', 'readlinkSync'];
const allowed = new Set([...ordinary, 'readFileSync', 'realpathSync']);
const statFields = new Set(['dev', 'ino', 'mode', 'nlink', 'uid', 'gid', 'rdev', 'size', 'blksize', 'blocks',
  'atimeMs', 'mtimeMs', 'ctimeMs', 'birthtimeMs', 'atimeNs', 'mtimeNs', 'ctimeNs', 'birthtimeNs',
  'atime', 'mtime', 'ctime', 'birthtime']);
const statMethods = new Set(['isFile', 'isDirectory', 'isSymbolicLink', 'isBlockDevice', 'isCharacterDevice', 'isFIFO', 'isSocket']);
const isStat = op => op === 'statSync' || op === 'lstatSync';
const scalar = value => value instanceof Date ? value.getTime() : typeof value === 'bigint' ? String(value) : value;
const projection = f => isStat(f.op) && f.result?.value ? {
  fields: Object.keys(f.result.value.fields || {}), methods: Object.keys(f.result.value.methods || {}),
} : null;
function validFact(f) {
  if (!f || !allowed.has(f.op) || typeof f.path !== 'string' || !path.isAbsolute(f.path)
    || f.path.includes('\0') || !f.options || Array.isArray(f.options)
    || ![Object.prototype, null].includes(Object.getPrototypeOf(f.options))) return false;
  const keys = f.op === 'readFileSync' ? ['encoding', 'flag']
    : ['statSync', 'lstatSync'].includes(f.op) ? ['bigint', 'throwIfNoEntry']
    : f.op === 'readdirSync' ? ['encoding', 'withFileTypes', 'recursive']
    : ['readlinkSync', 'realpathSync'].includes(f.op) ? ['encoding'] : [];
  const shape = projection(f);
  if (shape && (!shape.fields.every(k => statFields.has(k)) || !shape.methods.every(k => statMethods.has(k)))) return false;
  return Object.entries(f.options).every(([k, v]) => keys.includes(k)
    && (k === 'encoding' ? v === null || typeof v === 'string' && (v === 'buffer' || Buffer.isEncoding(v))
      : k === 'flag' ? ['r', 'rs', 'sr', 0].includes(v) : typeof v === 'boolean'));
}
const identity = s => ['dev', 'ino', 'mode', 'nlink', 'uid', 'gid', 'size', 'mtimeNs', 'ctimeNs']
  .map(k => String(s[k])).join(':');
const statResult = (s, shape) => s === undefined ? null : {
  fields: Object.fromEntries((shape?.fields || []).map(k => [k, scalar(s[k])])),
  methods: Object.fromEntries((shape?.methods || []).map(k => [k, s[k]()])),
};
const nameOf = value => path.resolve(value instanceof URL ? fileURLToPath(value) : value);
const optionsOf = value => typeof value === 'string' ? { encoding: value } : value || {};
const kind = d => d.isFile() ? 'file' : d.isDirectory() ? 'directory' : d.isSymbolicLink() ? 'link' : 'other';
const resultOf = (op, result, shape) => {
  if (isStat(op)) return statResult(result, shape);
  if (op === 'readdirSync') return result.map(d => typeof d === 'string' ? d
    : Buffer.isBuffer(d) ? { bytes: d.toString('hex') } : { name: d.name, kind: kind(d) });
  return Buffer.isBuffer(result) ? { bytes: result.toString('hex') } : result;
};
let recording = false;
let probeDepth = 0;
let invalidate = () => {};
let recordEnvironment = () => {};
// A policy refusal is not an ordinary reusable source verdict. Keep the native
// per-unit limitation so a later permitted invocation requalifies only that unit.
export const refuseSourceReuse = reason => invalidate(reason);
const environmentKeys = new Set(['PATH', 'RUFLO_BIN']);
export const environmentIdentity = name => {
  if (!environmentKeys.has(name)) throw Error('Unsupported source selector');
  const value = process.env[name];
  return sha(json([value ?? null, value === undefined ? null : name === 'PATH'
    ? value.split(path.delimiter).map(part => path.resolve(part)) : path.resolve(value)]));
};
export const validEnvironment = value => value && !Array.isArray(value)
  && [Object.prototype, null].includes(Object.getPrototypeOf(value))
  && Object.entries(value).every(([name, identity]) => environmentKeys.has(name)
    && typeof identity === 'string' && /^[a-f0-9]{64}$/.test(identity));
// Actual resolver/probe execution declares its limited ambient inputs. Indirect
// callers inherit these facts; no target-name list grants a context exemption.
export function observeEnvironment(...names) {
  for (const name of names) {
    if (!environmentKeys.has(name)) throw Error('Unsupported source selector');
    recordEnvironment(name, environmentIdentity(name));
  }
}

// Only reviewed framework probes whose inputs are parent-read source strings
// and disposable fixtures use this seam. It does not bless arbitrary children.
export function sourceBoundProbe(files, operation, { environment = [] } = {}) {
  return protectedSourceProbe(files, selected => sourceBoundOperation(selected ?? files, operation, environment));
}
function sourceBoundOperation(files, operation, environment) {
  if (!recording) return operation();
  observeEnvironment(...environment);
  try {
    for (const file of typeof files === 'function' ? files() : files) {
      if (fs.statSync(file).ctimeMs >= Math.floor(performance.timeOrigin))
        invalidate('source proof implementation changed since process start');
      fs.readFileSync(file);
    }
  } catch { invalidate('source proof runtime inputs could not be qualified'); return operation(); }
  probeDepth++;
  try { return operation(); } finally { probeDepth--; }
}

/** Each invocation has a fresh physical read cache and final replacement check. */
export function inputObservation() {
  const files = new Map(), facts = new Map(), stamps = new Map();
  const environment = new Map(), owners = new Map(), environmentOwners = new Map();
  let mismatch = null;
  const stats = { files: 0, bytes: 0, facts: 0 };
  // Paths/selector names identify the input. Values, source bytes, directory
  // listings and child diagnostics never enter the failure message.
  function different(stage, operation, subject, expected, actual, unit = null) {
    mismatch ||= { stage, operation, ...(operation === 'environment' ? { selector: subject } : { path: subject }),
      unit, expectedSha256: sha(json(expected) ?? 'undefined'), actualSha256: sha(json(actual) ?? 'undefined') };
    return false;
  }
  function file(file, unit) {
    const real = fs.realpathSync.native(file), lexical = fs.lstatSync(file, { bigint: true });
    const before = fs.statSync(real, { bigint: true });
    if (!before.isFile()) throw Error('Source input is not a regular file');
    const stamp = identity(before);
    let read = files.get(real);
    if (!read) {
      const bytes = protectedSourceProbe([real], () => fs.readFileSync(real));
      if (identity(fs.statSync(real, { bigint: true })) !== stamp) throw Error('Source input changed while hashing');
      read = { sha256: sha(bytes), identity: stamp };
      files.set(real, read); stats.files++; stats.bytes += bytes.length;
    }
    if (read.identity !== stamp) throw Error('Source input changed within observation');
    stamps.set(file, { real, lexical: identity(lexical), identity: stamp, unit });
    return { real, lexical: identity(lexical), ...read };
  }
  function observe(fact, unit) {
    if (!validFact(fact)) throw Error('Invalid read-only source fact');
    const shape = projection(fact), key = json([fact.op, fact.path, fact.options, shape]);
    if (!owners.has(key)) owners.set(key, unit);
    if (facts.has(key)) return facts.get(key);
    let value;
    try {
      if (fact.op === 'readFileSync') value = file(fact.path, unit);
      else if (fact.op === 'realpathSync') value = fs.realpathSync.native(fact.path);
      else if (ordinary.includes(fact.op)) value = resultOf(fact.op,
        fs[fact.op](fact.path, fact.options), shape);
      else throw Error('Unknown source observation');
      value = { value };
    } catch (error) { value = { error: error.code || 'UNQUALIFIED' }; }
    facts.set(key, value); stats.facts++;
    return value;
  }
  function matches(inputs, unit = null) {
    mismatch = null;
    if (!Array.isArray(inputs) || inputs.length > 50000) return false;
    return inputs.every(f => {
      if (!validFact(f)) return different('compare', 'invalid', null, 'read-only fact', 'invalid fact', unit);
      const actual = observe(f, unit);
      return json(actual) === json(f.result) || different('compare', f.op, f.path, f.result, actual, unit);
    });
  }
  function finish() {
    mismatch = null;
    for (const [name, expected] of environment) {
      const actual = environmentIdentity(name);
      if (actual !== expected) return different('final', 'environment', name, expected, actual, environmentOwners.get(name));
    }
    for (const [file, s] of stamps) {
      let actual;
      try { actual = { real: fs.realpathSync.native(file), lexical: identity(fs.lstatSync(file, { bigint: true })),
        identity: identity(fs.statSync(s.real, { bigint: true })) }; }
      catch (error) { actual = { error: error.code || 'UNQUALIFIED' }; }
      const expected = { real: s.real, lexical: s.lexical, identity: s.identity };
      if (json(actual) !== json(expected)) return different('final', 'readFileSync', file, expected, actual, s.unit);
    }
    // Directory membership and absent paths can change without touching an
    // already-read source. Recheck those facts, never their contents twice.
    for (const [key, expected] of facts) {
      const [op, name, options, shape] = JSON.parse(key);
      if (!validFact({ op, path: name, options })) return false;
      if (op === 'readFileSync' && expected.value) continue;
      let actual;
      try {
        actual = { value: op === 'readFileSync' ? file(name, owners.get(key))
          : op === 'realpathSync' ? fs.realpathSync.native(name)
          : resultOf(op, fs[op](name, options), shape) };
      } catch (error) { actual = { error: error.code || 'UNQUALIFIED' }; }
      if (json(actual) !== json(expected)) return different('final', op, name, expected, actual, owners.get(key));
    }
    return true;
  }
  function matchesEnvironment(expected, unit = null) {
    mismatch = null;
    if (!validEnvironment(expected)) return false;
    return Object.entries(expected).every(([name, identity]) => {
      const current = environmentIdentity(name);
      if (environment.has(name) && environment.get(name) !== current)
        return different('compare', 'environment', name, environment.get(name), current, unit);
      environment.set(name, current);
      if (!environmentOwners.has(name)) environmentOwners.set(name, unit);
      return identity === current || different('compare', 'environment', name, identity, current, unit);
    });
  }
  return { matches, matchesEnvironment, finish, stats, get mismatch() { return mismatch && { ...mismatch }; } };
}

/** Capture only synchronous fs facts. No content, environment values or errors
 * are serialized. Unsupported I/O makes this result non-reusable. */
export function captureInputs(operation) {
  if (recording) throw Error('Nested source input recording is not supported');
  recording = true;
  const originals = {}, inputs = new Map(), limitations = new Set();
  const environment = Object.create(null);
  invalidate = reason => limitations.add(reason);
  recordEnvironment = (name, identity) => {
    if (Object.hasOwn(environment, name) && environment[name] !== identity)
      limitations.add('source selector changed during qualification');
    environment[name] = identity;
  };
  const promiseOriginals = {}, childOriginals = {};
  const temporary = [];
  const realpath = fs.realpathSync, nativeRealpath = fs.realpathSync.native;
  const read = fs.readFileSync, stat = fs.statSync, lstat = fs.lstatSync;
  const fstat = fs.fstatSync, readFd = fs.readSync, descriptors = new Map();
  let insideRead = 0;
  function descriptorCurrent(fd, bound) {
    const held = fstat(fd, { bigint: true });
    return held.isFile() && identity(held) === bound.identity && nativeRealpath(bound.name) === bound.real
      && identity(lstat(bound.name, { bigint: true })) === bound.lexical
      && identity(stat(bound.real, { bigint: true })) === bound.identity;
  }
  function descriptorEvidence(fd, bound, content = true) {
    if (!bound) { limitations.add('unobserved descriptor input'); return; }
    try {
      if (!descriptorCurrent(fd, bound)) throw Error('descriptor changed');
      if (content && !bound.evidence) {
        const digest = createHash('sha256'), block = Buffer.alloc(64 * 1024); let offset = 0;
        if (bound.size > BigInt(Number.MAX_SAFE_INTEGER)) throw Error('unbounded source size');
        const size = Number(bound.size);
        // Positional reads hash the held inode without changing the native cursor.
        insideRead++;
        try { while (offset < size) {
          const n = readFd(fd, block, 0, Math.min(block.length, size - offset), offset);
          if (!n) throw Error('short source read');
          digest.update(block.subarray(0, n)); offset += n;
        } }
        finally { insideRead--; }
        if (!descriptorCurrent(fd, bound)) throw Error('descriptor changed');
        bound.evidence = { real: bound.real, lexical: bound.lexical, sha256: digest.digest('hex'), identity: bound.identity };
        remember('readFileSync', bound.name, {}, { value: bound.evidence });
      }
    } catch { limitations.add('opened descriptor changed or could not be attributed'); }
  }
  function descriptorRead(fd, operation) {
    const bound = descriptors.get(fd);
    descriptorEvidence(fd, bound);
    insideRead++;
    try { return operation(); }
    catch (error) { limitations.add('descriptor read failed'); throw error; }
    finally { insideRead--; if (bound) descriptorEvidence(fd, bound); }
  }
  function remember(op, name, options, result, snapshot = null) {
    const owner = temporary.find(root => name === root || name.startsWith(root + path.sep));
    if (owner) {
      let current = name, resolved;
      while (current !== path.dirname(current)) {
        try { resolved = nativeRealpath(current); break; }
        catch (error) { if (error.code !== 'ENOENT' && error.code !== 'ENOTDIR') break; current = path.dirname(current); }
      }
      if (resolved && temporary.some(root => resolved === root || resolved.startsWith(root + path.sep))) return result.value;
      limitations.add('derived fixture references an external input');
    }
    const fact = { op, path: name, options, result }, key = json([op, name, options, snapshot]);
    // Equal returned stat snapshots can share their consumed-field projection.
    // Distinct snapshots remain distinct facts, so a later observation cannot
    // replace the metadata actually used by an earlier qualification.
    if (isStat(op) && inputs.has(key)) return inputs.get(key).result.value;
    if (inputs.has(key) && json(inputs.get(key).result) !== json(result)) limitations.add('input changed during qualification');
    inputs.set(key, fact);
    if (inputs.size > 50000) limitations.add('source observation exceeds its bounded input count');
    return result.value;
  }
  function wrap(op, fn) {
    return function(value, options) {
      if (op === 'readFileSync' && typeof value === 'number')
        return descriptorRead(value, () => fn.apply(this, arguments));
      if (typeof value !== 'string' && !(value instanceof URL)) {
        limitations.add('unobserved descriptor input'); return fn.apply(this, arguments);
      }
      const name = nameOf(value), normalized = optionsOf(options);
      try {
        let result, evidence;
        if (op === 'readFileSync') {
          const real = nativeRealpath(name), lexical = identity(lstat(name, { bigint: true }));
          const before = stat(real, { bigint: true });
          if (!before.isFile()) { limitations.add('nonregular source read'); return fn.apply(this, arguments); }
          let bytes;
          insideRead++;
          try { bytes = read(value, { ...normalized, encoding: null }); }
          finally { insideRead--; }
          const after = stat(real, { bigint: true });
          if (identity(before) !== identity(after)) limitations.add('input changed while reading');
          evidence = { real, lexical, sha256: sha(bytes), identity: identity(before) };
          result = normalized.encoding ? bytes.toString(normalized.encoding) : bytes;
        } else if (isStat(op)) {
          const snapshot = fn.apply(this, arguments);
          evidence = snapshot === undefined ? null : { fields: {}, methods: {} };
          const complete = snapshot === undefined ? null : statResult(snapshot,
            { fields: [...statFields], methods: [...statMethods] });
          evidence = remember(op, name, normalized, { value: evidence }, complete);
          result = snapshot === undefined ? undefined : new Proxy(snapshot, {
            get(target, key) {
              if (statMethods.has(key)) return () => {
                const value = target[key](); evidence.methods[key] = value; return value;
              };
              const value = Reflect.get(target, key);
              if (statFields.has(key)) evidence.fields[key] = scalar(value);
              else limitations.add('unobserved stat property');
              return value;
            },
            set(target, key, value) { limitations.add('qualification modified stat evidence'); return Reflect.set(target, key, value); },
          });
        } else {
          result = fn.apply(this, arguments);
          evidence = resultOf(op, result);
        }
        if (!isStat(op)) remember(op, name, normalized, { value: evidence });
        return result;
      } catch (error) {
        remember(op, name, normalized, { error: error.code || 'UNQUALIFIED' }); throw error;
      }
    };
  }
  let value;
  try {
    for (const op of [...ordinary, 'readFileSync']) {
      originals[op] = fs[op]; fs[op] = wrap(op, fs[op]);
    }
    fs.realpathSync = wrap('realpathSync', realpath);
    fs.realpathSync.native = wrap('realpathSync', nativeRealpath);
    originals.openSync = fs.openSync;
    fs.openSync = function(file, flags, ...args) {
      const fd = originals.openSync.call(this, file, flags, ...args);
      if (!insideRead && (typeof file === 'string' || file instanceof URL)
        && (['r', 'rs', 'sr'].includes(flags) || typeof flags === 'number'
          && !(flags & (fs.constants.O_WRONLY | fs.constants.O_RDWR | fs.constants.O_CREAT | fs.constants.O_TRUNC | fs.constants.O_APPEND)))) {
        try {
          const name = nameOf(file), real = nativeRealpath(name), held = fstat(fd, { bigint: true });
          const bound = { name, real, lexical: identity(lstat(name, { bigint: true })), identity: identity(held), size: held.size };
          if (!descriptorCurrent(fd, bound)) throw Error('descriptor changed at open');
          descriptors.set(fd, bound);
        } catch { limitations.add('opened descriptor could not be bound'); }
      }
      return fd;
    };
    originals.closeSync = fs.closeSync;
    fs.closeSync = function(fd) {
      const bound = descriptors.get(fd);
      if (bound?.evidence) descriptorEvidence(fd, bound);
      try { return originals.closeSync(fd); } finally { descriptors.delete(fd); }
    };
    originals.fstatSync = fs.fstatSync;
    fs.fstatSync = function(fd, options) {
      if (insideRead) return fstat(fd, options);
      const bound = descriptors.get(fd);
      if (!bound) { limitations.add('unobserved descriptor stat'); return fstat(fd, options); }
      const snapshot = fstat(fd, options);
      descriptorEvidence(fd, bound, false);
      // The returned projection is from this fd, never a replacement pathname.
      // The existing stat fact is reusable only while the opened identity holds.
      return wrap('statSync', () => snapshot)(bound.name, options);
    };
    for (const op of ['readSync', 'readvSync']) {
      originals[op] = fs[op]; fs[op] = function(fd, ...args) {
        return insideRead ? originals[op].call(this, fd, ...args)
          : descriptorRead(fd, () => originals[op].call(this, fd, ...args));
      };
    }
    originals.mkdtempSync = fs.mkdtempSync;
    fs.mkdtempSync = function(...args) {
      const directory = originals.mkdtempSync.apply(this, args);
      if (probeDepth) temporary.push(nameOf(directory), nativeRealpath(directory));
      return directory;
    };
    originals.copyFileSync = fs.copyFileSync;
    fs.copyFileSync = function(source, ...args) {
      let name;
      try { name = nativeRealpath(source); } catch { name = null; }
      if (!name || !temporary.some(root => name.startsWith(root + path.sep)))
        limitations.add('unobserved copy source requires an owner contract');
      return originals.copyFileSync.call(this, source, ...args);
    };
    // Qualifications using streams or asynchronous reads need an explicit
    // input contract; absence of those observations is never a health proof.
    for (const op of ['readFile', 'readdir', 'stat', 'lstat', 'readlink', 'realpath', 'open', 'read', 'createReadStream']) {
      originals[op] = fs[op]; fs[op] = function(...args) {
        if (!insideRead) limitations.add(`unobserved ${op} input`);
        return originals[op].apply(this, args);
      };
    }
    for (const op of ['readFile', 'readdir', 'stat', 'lstat', 'readlink', 'realpath', 'open']) {
      promiseOriginals[op] = fs.promises[op];
      fs.promises[op] = function(...args) {
        limitations.add(`unobserved promises.${op} input`); return promiseOriginals[op].apply(this, args);
      };
    }
    for (const op of ['spawn', 'spawnSync', 'exec', 'execSync', 'execFile', 'execFileSync', 'fork']) {
      childOriginals[op] = childProcess[op];
      childProcess[op] = function(...args) {
        if (!probeDepth || !['spawnSync', 'execFileSync', 'execSync'].includes(op))
          limitations.add('external process inputs require an owner contract');
        if (probeDepth) {
          const options = args.findLast(value => value && typeof value === 'object'
            && !Array.isArray(value) && !Buffer.isBuffer(value));
          const env = options?.env || process.env;
          for (const name of environmentKeys) if (env === process.env || Object.hasOwn(env, name)
            && (env[name] === process.env[name] || name === 'PATH'
              && (env[name] === (process.env.PATH || '') || process.env.PATH
                && String(env[name]).endsWith(path.delimiter + process.env.PATH)))) observeEnvironment(name);
        }
        try {
          const result = childOriginals[op].apply(this, args);
          if (probeDepth && op === 'spawnSync' && (result.error || result.signal || result.status === null))
            limitations.add('source proof process did not complete normally');
          return result;
        } catch (error) {
          if (probeDepth && (error.signal || !Number.isInteger(error.status) || typeof error.code === 'string'))
            limitations.add('source proof process did not complete normally');
          throw error;
        }
      };
    }
    syncBuiltinESMExports();
    value = operation();
    if (value?.then) throw Error('Source qualification must be synchronous');
    for (const [fd, bound] of descriptors) if (bound.evidence) descriptorEvidence(fd, bound);
  } finally {
    for (const [op, fn] of Object.entries(originals)) fs[op] = fn;
    for (const [op, fn] of Object.entries(promiseOriginals)) fs.promises[op] = fn;
    for (const [op, fn] of Object.entries(childOriginals)) childProcess[op] = fn;
    fs.realpathSync = realpath; fs.realpathSync.native = nativeRealpath; recording = false;
    invalidate = () => {}; recordEnvironment = () => {};
    syncBuiltinESMExports();
  }
  // Stat consumers can reach the same projection through different snapshots
  // (for example an unused atime changed). Count the completed distinct facts,
  // retaining every differing consumed value.
  const facts = [...new Map([...inputs.values()].map(fact => [json(fact), fact])).values()], final = inputObservation();
  if (!final.matchesEnvironment(environment) || !final.matches(facts) || !final.finish())
    limitations.add('source inputs changed before qualification completed');
  return { value, inputs: facts, environment, reusable: limitations.size === 0, limitations: [...limitations] };
}
