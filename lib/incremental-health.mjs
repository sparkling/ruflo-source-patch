// Persist qualifications, not authority to write. Callers keep their complete
// desired selection and use changed units only to scope the existing owners.
import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { captureInputs, inputObservation, validEnvironment } from './composition-inputs.mjs';

const schema = 2;
const json = value => JSON.stringify(value);
const sha = value => createHash('sha256').update(value).digest('hex');
const own = s => s.isFile() && s.nlink === 1 && s.uid === process.getuid?.();
const contents = proof => ({ units: proof.units, facts: proof.facts || [], selection: proof.selection || null,
  ...(proof.pending && { pending: proof.pending }) });
const inputsOf = (proof, unit) => unit.inputs.map(input => typeof input === 'number' ? proof.facts?.[input] : input);
function validProof(proof) {
  try {
    return proof?.schema === schema && proof.units && !Array.isArray(proof.units)
      && Array.isArray(proof.facts) && proof.facts.length <= 50000
      && (!proof.pending || ['files', 'owners', 'errors', 'maintenance'].every(key => Array.isArray(proof.pending[key])
        && proof.pending[key].every(value => typeof value === 'string')))
      && proof.sha256 === sha(json(contents(proof)))
      && Object.values(proof.units).every(unit => unit && /^[a-f0-9]{64}$/.test(unit.identity)
        && validEnvironment(unit.environment)
        && typeof unit.reusable === 'boolean' && Array.isArray(unit.limitations)
        && unit.limitations.every(item => typeof item === 'string') && Array.isArray(unit.inputs)
        && unit.inputs.every(id => Number.isInteger(id) && id >= 0 && id < proof.facts.length)
        && (copyVerdict(unit.value), true));
  } catch { return false; }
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
    if (!own(before) || (before.mode & 0o077) || before.size > 32 * 1024 * 1024) return null;
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    const after = fs.lstatSync(file);
    if (before.ino !== after.ino || before.ctimeMs !== after.ctimeMs
      || !validProof(parsed)) return null;
    return parsed;
  } catch { return null; }
}

/** `code` is the actual owner's implementation/dependency input list. A shared
 * engine belongs in every dependent unit; an independent target does not. */
export function healthPass({ previous = null, selection = null } = {}) {
  if (!validProof(previous)) previous = null;
  const observation = inputObservation(), units = Object.create(null), changed = new Set();
  let sealed = false;
  function qualify(key, { code = [], selection = null } = {}, operation) {
    if (sealed || typeof key !== 'string' || !key || typeof operation !== 'function') throw Error('Invalid health unit');
    const identity = sha(json({ code, selection })), old = previous?.units?.[key];
    if (old?.identity === identity && old.reusable === true
      && observation.matchesEnvironment(old.environment) && observation.matches(inputsOf(previous, old))) {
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
  function finish() {
    if (!observation.finish()) throw Error('Health inputs changed before observation completed');
    // Fresh qualifications also require final exact equality, including inputs
    // read after an earlier unit was validated.
    const final = inputObservation();
    for (const key of changed) if (units[key].reusable
      && (!final.matchesEnvironment(units[key].environment) || !final.matches(units[key].inputs)))
      throw Error('Qualified input changed before proof publication');
    if (!final.finish()) throw Error('Qualified input changed before proof publication');
    sealed = true;
    const facts = [], identifiers = new Map();
    for (const unit of Object.values(units)) unit.inputs = unit.inputs.map(fact => {
      const key = json(fact);
      if (!identifiers.has(key)) { identifiers.set(key, facts.length); facts.push(fact); }
      return identifiers.get(key);
    });
    return { schema, units, facts, selection, sha256: sha(json({ units, facts, selection })), changed: [...changed],
      reusable: Object.values(units).every(unit => unit.reusable), stats: observation.stats };
  }
  return { qualify, finish, changed };
}

// This path performs no discovery or qualification and never writes a proof.
export function inspectHealthProof(proof, selection) {
  if (!validProof(proof) || json(proof.selection) !== json(selection)) return { settled: false, changed: ['selection or invalid proof'] };
  const observed = inputObservation(), compared = new Map(), changed = proof.pending ? ['pending affected repair'] : [];
  try {
    for (const [key, unit] of Object.entries(proof.units))
      if (!unit.reusable || !observed.matchesEnvironment(unit.environment) || !unit.inputs.every(id => {
        // Facts are already interned by the proof. Compare a shared fact once
        // while preserving its refusal for every owning unit in this pass.
        if (!compared.has(id)) compared.set(id, observed.matches([proof.facts[id]]));
        return compared.get(id);
      })) changed.push(key);
    if (!observed.finish()) changed.push('concurrent input replacement');
  } catch { changed.push('concurrent or invalid input'); }
  return { settled: changed.length === 0, changed, stats: observed.stats };
}

export function pendingHealthRepair(proof, pending) {
  const next = { ...proof, pending: copyVerdict(pending) };
  next.sha256 = sha(json(contents(next)));
  return next;
}

/** Only the existing mutation-lock owner may publish, after exact readback. */
export function writeHealthProof(file, proof) {
  if (!validProof(proof)) throw Error('Invalid health proof');
  const directory = path.dirname(file);
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
  const parent = fs.lstatSync(directory);
  if (!parent.isDirectory() || parent.isSymbolicLink() || parent.uid !== process.getuid?.()) throw Error('Foreign health proof directory');
  if (fs.existsSync(file) && !own(fs.lstatSync(file))) throw Error('Foreign health proof');
  const temporary = `${file}.${process.pid}.${randomUUID()}.tmp`;
  try {
    fs.writeFileSync(temporary, json({ schema, ...contents(proof), sha256: proof.sha256 }) + '\n', { flag: 'wx', mode: 0o600 });
    fs.renameSync(temporary, file);
  } finally { try { fs.unlinkSync(temporary); } catch (error) { if (error.code !== 'ENOENT') throw error; } }
}
