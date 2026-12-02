// Persist qualifications, not authority to write. Callers keep their complete
// desired selection and use changed units only to scope the existing owners.
import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { captureInputs, inputObservation, validEnvironment, environmentIdentity } from './composition-inputs.mjs';

const schema = 4;
const maxFacts = 50000;
const maxBytes = 32 * 1024 * 1024;
const json = value => JSON.stringify(value);
const sha = value => createHash('sha256').update(value).digest('hex');
const own = s => s.isFile() && s.nlink === 1 && s.uid === process.getuid?.();
const contents = proof => ({ units: proof.units, facts: proof.facts || [], selection: proof.selection || null,
  ...(proof.prior && { prior: proof.prior }),
  ...(proof.contexts && { contexts: proof.contexts }),
  ...(proof.pending && { pending: proof.pending }) });
function encoded(proof, body = json(contents(proof))) {
  return { hash: sha(body), text: `{"schema":${json(proof.schema)},${body.slice(1, -1)},"sha256":${json(proof.sha256)}}\n` };
}
function withinCapacity(proof, encoding = encoded(proof)) {
  const { text } = encoding, bytes = Buffer.byteLength(text);
  if (proof.facts.length > maxFacts || bytes > maxBytes) throw Object.assign(
    Error(`Health proof capacity exceeded: ${proof.facts.length}/${maxFacts} facts, ${bytes}/${maxBytes} bytes; complete contexts cannot be admitted`),
    { code: 'RSP_HEALTH_CAPACITY', facts: proof.facts.length, bytes });
  return text;
}
function seal(proof) {
  const body = json(contents(proof));
  proof.sha256 = sha(body);
  withinCapacity(proof, encoded(proof, body));
  return proof;
}
const inputsOf = (proof, unit) => unit.inputs.map(input => typeof input === 'number' ? proof.facts?.[input] : input);
const unitMap = value => value && !Array.isArray(value)
  && [Object.prototype, null].includes(Object.getPrototypeOf(value));
function validProof(proof, encoding) {
  try {
    const validUnits = units => unitMap(units) && Object.values(units).every(unit => unit && /^[a-f0-9]{64}$/.test(unit.identity)
      && validEnvironment(unit.environment)
      && typeof unit.reusable === 'boolean' && Array.isArray(unit.limitations)
      && unit.limitations.every(item => typeof item === 'string') && Array.isArray(unit.inputs)
      && unit.inputs.every(id => Number.isInteger(id) && id >= 0 && id < proof.facts.length)
      && (copyVerdict(unit.value), true));
    const validSparse = sparse => unitMap(sparse)
      && Object.keys(sparse).every(key => ['units', 'removed'].includes(key))
      && validUnits(sparse.units) && Array.isArray(sparse.removed)
      && new Set(sparse.removed).size === sparse.removed.length
      && sparse.removed.every(key => typeof key === 'string' && Object.hasOwn(proof.units, key)
        && !Object.hasOwn(sparse.units, key));
    return [3, schema].includes(proof?.schema)
      && Array.isArray(proof.facts) && proof.facts.length <= maxFacts
      && (!proof.pending || ['files', 'owners', 'errors', 'maintenance'].every(key => Array.isArray(proof.pending[key])
        && proof.pending[key].every(value => typeof value === 'string')))
      && proof.sha256 === (encoding ||= encoded(proof)).hash
      && validUnits(proof.units)
      && contextOf(proof.units)
      && (proof.schema === 3
        ? !proof.contexts && (!proof.prior || !proof.pending && validSparse(proof.prior)
          && contextOf(restoreView(proof, proof.prior)))
        : !proof.prior && (!proof.contexts || !proof.pending && unitMap(proof.contexts)
          && Object.entries(proof.contexts).every(([key, view]) => /^[a-f0-9]{64}$/.test(key)
            && validSparse(view) && key !== contextKey(proof.units)
            && key === contextKey(restoreView(proof, view)))))
      && Boolean(withinCapacity(proof, encoding));
  } catch { return false; }
}
const restoreView = (proof, sparse) => Object.assign(Object.create(null),
  Object.fromEntries(Object.entries(proof.units).filter(([key]) => !sparse.removed.includes(key))), sparse.units);
function contextOf(units) {
  const context = Object.create(null);
  for (const unit of Object.values(units)) for (const [name, value] of Object.entries(unit.environment)) {
    if (Object.hasOwn(context, name) && context[name] !== value) throw Error('Incoherent health context');
    context[name] = value;
  }
  return Object.fromEntries(Object.entries(context).sort(([a], [b]) => a.localeCompare(b)));
}
const contextKey = units => sha(json(contextOf(units)));
const alternateViews = proof => proof.prior ? [restoreView(proof, proof.prior)]
  : Object.values(proof.contexts || {}).map(view => restoreView(proof, view));
function selectedUnits(proof, selection) {
  if (proof.pending || json(proof.selection) !== json(selection)) return proof.units;
  const current = new Map();
  const matches = units => Object.entries(contextOf(units)).every(([name, expected]) => {
    if (!current.has(name)) current.set(name, environmentIdentity(name));
    return current.get(name) === expected;
  });
  return matches(proof.units) ? proof.units : alternateViews(proof).find(matches) || proof.units;
}
export const healthContextUnits = (proof, selection) => validProof(proof) ? selectedUnits(proof, selection) : null;
const expand = (proof, units) => Object.fromEntries(Object.entries(units).map(([key, unit]) =>
  [key, { ...unit, value: copyVerdict(unit.value), environment: { ...unit.environment }, inputs: inputsOf(proof, unit) }]));
// Retain complete admitted contexts in one proof, using sparse overrides and
// one fact table. Replacing a context prunes its superseded, unreferenced facts.
function compact(units, previous = []) {
  const facts = [], identifiers = new Map();
  const intern = source => Object.fromEntries(Object.entries(source).map(([key, unit]) => [key, { ...unit,
    inputs: unit.inputs.map(fact => {
      const key = json(fact);
      if (!identifiers.has(key)) { identifiers.set(key, facts.length); facts.push(fact); }
      return identifiers.get(key);
    }) }]));
  const current = intern(units), contexts = Object.create(null);
  for (const view of previous) {
    const old = intern(view);
    contexts[contextKey(view)] = {
      units: Object.fromEntries(Object.entries(old).filter(([key, unit]) => json(unit) !== json(current[key]))),
      removed: Object.keys(current).filter(key => !Object.hasOwn(old, key)),
    };
  }
  return { units: current, facts, ...(Object.keys(contexts).length && { contexts }) };
}
function copyVerdict(value, seen = new Set()) {
  if (value === null || typeof value === 'string' || typeof value === 'boolean'
    || typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value !== 'object' || seen.has(value)
    || !Array.isArray(value) && ![Object.prototype, null].includes(Object.getPrototypeOf(value)))
    throw Error('Health unit did not return a JSON verdict');
  seen.add(value);
  const out = Array.isArray(value) ? value.map(v => copyVerdict(v, seen))
    : Object.fromEntries(Object.entries(value).map(([k, v]) => [k, copyVerdict(v, seen)]));
  seen.delete(value); return out;
}

export function readHealthProof(file) {
  try {
    const before = fs.lstatSync(file);
    if (!own(before) || (before.mode & 0o077) || before.size > maxBytes) return null;
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    const after = fs.lstatSync(file);
    if (before.ino !== after.ino || before.ctimeMs !== after.ctimeMs
      || !validProof(parsed)) return null;
    return parsed;
  } catch { return null; }
}

/** `code` is the actual owner's implementation/dependency input list. A shared
 * engine belongs in every dependent unit; an independent target does not. */
export function healthPass({ previous = null, selection = null, phase = 'qualification' } = {}) {
  if (!validProof(previous)) previous = null;
  const oldUnits = previous && selectedUnits(previous, selection);
  const observation = inputObservation(), units = Object.create(null), changed = new Set();
  let sealed = false;
  function qualify(key, { code = [], selection = null } = {}, operation) {
    if (sealed || typeof key !== 'string' || !key || typeof operation !== 'function') throw Error('Invalid health unit');
    const identity = sha(json({ code, selection })), old = oldUnits?.[key];
    if (old?.identity === identity && old.reusable === true
      && observation.matchesEnvironment(old.environment, key) && observation.matches(inputsOf(previous, old), key)) {
      units[key] = { ...old, value: copyVerdict(old.value), environment: { ...old.environment }, inputs: inputsOf(previous, old) };
      return { value: copyVerdict(old.value), changed: false, reusable: true };
    }
    changed.add(key);
    const captured = captureInputs(() => {
      for (const file of code) fs.readFileSync(file);
      return operation();
    });
    // Outcomes can be unqualified. Reusing the exact same refusal preserves its
    // diagnostic; it never converts it into a successful installed proof.
    const record = { identity, ...captured, value: copyVerdict(captured.value) };
    units[key] = record;
    return { value: copyVerdict(record.value), changed: true, reusable: record.reusable, limitations: [...record.limitations] };
  }
  function changedInput(message, observed) {
    const diagnostic = { phase, ...observed.mismatch };
    return Object.assign(Error(`${message}: ${json(diagnostic)}`), { code: 'RSP_HEALTH_INPUT_CHANGED', diagnostic });
  }
  function finish() {
    if (!observation.finish()) throw changedInput('Health inputs changed before observation completed', observation);
    // Fresh qualifications also require final exact equality, including inputs
    // read after an earlier unit was validated.
    const final = inputObservation();
    for (const key of changed) if (units[key].reusable
      && (!final.matchesEnvironment(units[key].environment, key) || !final.matches(units[key].inputs, key)))
      throw changedInput('Qualified input changed before proof publication', final);
    if (!final.finish()) throw changedInput('Qualified input changed before proof publication', final);
    sealed = true;
    const retained = new Map();
    if (previous && !previous.pending && json(previous.selection) === json(selection)) {
      const context = contextKey(units);
      for (const view of [previous.units, ...alternateViews(previous)]) {
        const key = contextKey(view);
        if (key !== context && !retained.has(key) && Object.values(view).every(unit => unit.reusable))
          retained.set(key, expand(previous, view));
      }
    }
    const packed = { ...compact(units, [...retained.values()]), selection };
    return seal({ schema, ...packed, changed: [...changed],
      reusable: Object.values(units).every(unit => unit.reusable), stats: observation.stats });
  }
  return { qualify, finish, changed };
}

// This path performs no discovery or qualification and never writes a proof.
export function inspectHealthProof(proof, selection) {
  if (!validProof(proof) || json(proof.selection) !== json(selection)) return { settled: false, changed: ['selection or invalid proof'] };
  const units = selectedUnits(proof, selection);
  const observed = inputObservation(), compared = new Map(), changed = proof.pending ? ['pending affected repair'] : [];
  try {
    for (const [key, unit] of Object.entries(units))
      if (!unit.reusable || !observed.matchesEnvironment(unit.environment) || !unit.inputs.every(id => {
        // Facts are already interned by the proof. Compare a shared fact once
        // while preserving its refusal for every owning unit in this pass.
        if (!compared.has(id)) compared.set(id, observed.matches([proof.facts[id]]));
        return compared.get(id);
      })) changed.push(key);
    if (!observed.finish()) changed.push('concurrent input replacement');
  } catch { changed.push('concurrent or invalid input'); }
  return { settled: changed.length === 0, changed, stats: observed.stats, units };
}

export function pendingHealthRepair(proof, pending, { minimal = false } = {}) {
  const next = { schema, ...(minimal ? { units: {}, facts: [] } : compact(expand(proof, proof.units))), selection: proof.selection,
    pending: copyVerdict(pending) };
  return seal(next);
}

const directoryStamp = s => ['dev', 'ino', 'mode', 'uid', 'gid'].map(key => String(s[key]));
const fileStamp = s => [...directoryStamp(s), ...['nlink', 'size', 'mtimeNs', 'ctimeNs'].map(key => String(s[key]))];
function proofDirectory(directory, stableRoot, filename) {
  const parent = fs.lstatSync(directory, { bigint: true });
  // Only the existing publisher's configured stable root may be an alias.
  // Ownership is checked on both the link and its canonical directory; generic
  // proof paths gain no symlink exception. Native account-home aliases remain valid.
  // Approved stable storage may be group-managed (0775); proof files themselves
  // must remain private. World-writable directories are not admitted.
  const approvedAlias = parent.isSymbolicLink() && typeof stableRoot === 'string'
    && path.isAbsolute(stableRoot) && directory === path.resolve(stableRoot) && filename === 'source-health.json';
  const physical = fs.realpathSync(directory), target = fs.lstatSync(physical, { bigint: true });
  if ((!parent.isDirectory() && !approvedAlias) || Number(parent.uid) !== process.getuid?.()
    || !target.isDirectory() || target.isSymbolicLink() || Number(target.uid) !== process.getuid?.()
    || (Number(target.mode) & 0o002)) throw Error('Foreign health proof directory');
  return { physical, logical: parent.isSymbolicLink() ? fileStamp(parent) : directoryStamp(parent),
    target: directoryStamp(target), link: parent.isSymbolicLink() ? fs.readlinkSync(directory) : null };
}
function existingProof(file) {
  try {
    const stat = fs.lstatSync(file, { bigint: true });
    if (!stat.isFile() || stat.nlink !== 1n || Number(stat.uid) !== process.getuid?.()
      || (Number(stat.mode) & 0o077)) throw Error('Foreign health proof');
    return fileStamp(stat);
  } catch (error) { if (error.code === 'ENOENT') return null; throw error; }
}

/** Only the existing mutation-lock owner may publish, after exact readback. */
export function writeHealthProof(file, proof, { stableRoot = null } = {}) {
  if (!proof || !Array.isArray(proof.facts)) throw Error('Invalid health proof');
  let encoding;
  try { encoding = encoded(proof); } catch { throw Error('Invalid health proof'); }
  const text = withinCapacity(proof, encoding);
  if (!validProof(proof, encoding)) throw Error('Invalid health proof');
  const directory = path.resolve(path.dirname(file)), filename = path.basename(file);
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
  const parent = proofDirectory(directory, stableRoot, filename);
  const destination = path.join(parent.physical, filename), before = existingProof(destination);
  const unchangedDirectory = () => {
    let current;
    try { current = proofDirectory(directory, stableRoot, filename); } catch { /* fail with the changed-root boundary */ }
    if (json(current) !== json(parent)) throw Error('Health proof directory changed before publication');
  };
  const temporary = `${destination}.${process.pid}.${randomUUID()}.tmp`;
  let fd, created;
  try {
    unchangedDirectory();
    fd = fs.openSync(temporary, 'wx', 0o600);
    created = fs.fstatSync(fd, { bigint: true });
    fs.writeFileSync(fd, text);
    unchangedDirectory();
    if (json(existingProof(destination)) !== json(before)) throw Error('Health proof replaced before publication');
    const written = fs.lstatSync(temporary, { bigint: true });
    if (written.dev !== created.dev || written.ino !== created.ino || !existingProof(temporary))
      throw Error('Health proof temporary replaced before publication');
    fs.renameSync(temporary, destination);
    unchangedDirectory();
    const published = fs.lstatSync(destination, { bigint: true });
    if (published.dev !== created.dev || published.ino !== created.ino || !existingProof(destination))
      throw Error('Health proof replaced during publication');
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
    try {
      const remaining = fs.lstatSync(temporary, { bigint: true });
      if (created && remaining.dev === created.dev && remaining.ino === created.ino) fs.unlinkSync(temporary);
    } catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
}
