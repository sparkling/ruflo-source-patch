// Candidate only. Call at the validated Ruflo Core effect, the existing single
// post-edit invocation and the next UserPromptSubmit. No discovery or registration.
import { randomBytes } from 'node:crypto';
import { claimInvocation, digest, requireProof, session, sha } from './private.mjs';
import { localName, project, snapshot } from './snapshot.mjs';

const id = v => typeof v === 'string' && /^[\w.:-]{1,256}$/.test(v);
const hex = v => typeof v === 'string' && /^[0-9a-f]{64}$/.test(v);
const clean = o => o && typeof o === 'object' && !Array.isArray(o) &&
  !['error', 'persistWarning', 'refused', 'rejected', 'cancelled', 'interrupted', 'signal', 'aborted', 'isError', 'is_error']
    .some(k => k in o);
function audience({ root }, event) {
  requireProof(clean(event) && id(event.session_id) && id(event.turn_id) &&
    (event.agent_id === undefined || id(event.agent_id)) &&
    !['sessionId','turnId','agentId','toolUseId'].some(k => k in event));
  return digest([root, event.session_id, event.agent_id ?? null]);
}
const turn = (recipient, event) => digest([recipient, event.turn_id]);
function sameOwner({ root }, value) {
  return clean(value) && value.protocol === 1 && value.cwd === root && value.pin === null;
}
function current(binding, item, items) {
  try {
    if (item.operation === 'move' && item.outcome === 'succeeded') {
      const source = localName(binding.root, item.from);
      const added = items.slice(items.indexOf(item) + 1).find(x =>
        x.outcome === 'succeeded' && localName(binding.root, x.filePath) === source &&
        (x.operation === 'add' || (x.operation === 'update' && hex(x.creation))));
      // Recheck both live targets. Only a later add or an update descended
      // from a recorded add can explain the return of the source path.
      if (added) return added.effect === snapshot(binding, added) &&
        item.effect === snapshot(binding, { operation: 'add', outcome: 'succeeded', filePath: item.filePath });
    }
    return item.effect === snapshot(binding, item);
  } catch { return false; }
}

// Only the trusted Core branch which already validated the native command and
// completion summary calls this function. Do not parse or save patch text here.
export function beginEdit(binding, event, { operation, outcome, filePath, from } = {}, batchSize = 1) {
  try {
    const recipient = audience(binding, event);
    requireProof(event.cwd === binding.root && event.tool_name === 'apply_patch' &&
      event.tool_target_is_remote === false && id(event.tool_use_id));
    const accepted = (event.hook_event_name === 'PostToolUse' && outcome === 'succeeded' &&
      (event.success === undefined || event.success === true) && (event.exit_code ?? 0) === 0 &&
      (event.exitCode ?? 0) === 0 && (event.status === undefined || event.status === 'ok' || event.status === 0)) ||
      (event.hook_event_name === 'PostToolUseFailure' && outcome === 'failed' &&
        (event.success === undefined || event.success === false) && (event.status === undefined || event.status === 'failed'));
    const revision = project(binding);
    const item = { operation, outcome, filePath, from, edit: digest([recipient, event.tool_use_id]) };
    return session(binding, recipient, (s, save, mark) => {
      requireProof(s && s.turn === turn(recipient, event) && s.revision === revision);
      let target;
      try { target = localName(binding.root, filePath); }
      catch {
        s.incomplete = true;
        if (s.check) s.check = { stale: true };
        save(s);
        return null;
      }
      // Claim the tool ID across batches and turns, before issuing any
      // per-path tickets. Only the same unfinished batch can use more slots.
      requireProof(Number.isInteger(batchSize) && batchSize >= 1 && batchSize <= 32);
      const signature = digest([batchSize, event.tool_input?.command]);
      if (s.batch?.edit !== item.edit) {
        if (!mark('tool', item.edit)) return null;
        if (s.batch && s.batch.remaining !== 0) s.incomplete = true;
        s.batch = { edit: item.edit, signature, remaining: batchSize };
      }
      if (s.batch.signature !== signature || s.batch.remaining <= 0) return null;
      const slot = target.toLowerCase();
      const action = digest([recipient, event.tool_use_id, slot]);
      if (!mark('event', action)) return null;
      s.batch.remaining--;
      // Any later admitted operation invalidates the entire frozen check, even at the same HEAD.
      if (s.check) s.check = { stale: true };
      if (accepted) try { item.effect = snapshot(binding, item); } catch { /* stale or unsafe file */ }
      // Only a verified move proves the old path is absent. Its snapshot
      // covers both paths, so retire the source before detached calls settle.
      const moved = item.effect && operation === 'move' && outcome === 'succeeded'
        ? localName(binding.root, from) : null;
      s.items = s.items.filter(old => {
        const name = localName(binding.root, old.filePath);
        // Preserve the exact creation receipt across successive updates.
        // Earlier file versions never become live check targets again.
        if (operation === 'update' && outcome === 'succeeded' && old.outcome === 'succeeded' && name === target) {
          if (old.operation === 'add' && old.ref)
            item.creation = digest([old.action, old.effect, old.ref.id, old.ref.contentSha256]);
          else if (old.operation === 'update' && hex(old.creation)) item.creation = old.creation;
        }
        return name.toLowerCase() !== slot && name !== moved;
      });
      if (!item.effect || s.items.length >= 32) { s.incomplete = true; save(s); return null; }
      const nonce = randomBytes(32).toString('hex');
      s.items.push({ ...item, action, nonce });
      save(s);
      return recipient + '.' + nonce;
    }, true);
  } catch { return null; }
}

// The exact JSON produced by hooksPostEdit in the qualified 3.88.0 path.
// Derive it from the original invocation, never from arbitrary returned JSON.
function expected(item, ref) {
  requireProof(clean(ref) && ref.namespace === 'feedback' && typeof ref.key === 'string' &&
    typeof ref.id === 'string' && /^entry_[0-9]+_[0-9a-f]{16}$/.test(ref.id) && hex(ref.contentSha256));
  const prefix = 'feedback-edit-' + item.filePath + '-';
  requireProof(ref.key.startsWith(prefix) && /^\d{13}$/.test(ref.key.slice(prefix.length)));
  const success = item.outcome === 'succeeded';
  const bytes = JSON.stringify({ taskId: ref.key.slice('feedback-'.length), success, quality: success ? 0.85 : 0.3 });
  requireProof(sha(bytes) === ref.contentSha256);
  return bytes;
}

function reference(item, result) {
  const feedback = result?.feedback;
  requireProof(clean(result) && result.recorded === true && result.filePath === item.filePath &&
    result.success === (item.outcome === 'succeeded') && clean(feedback) && feedback.recorded === true &&
    feedback.stored === true && Number.isSafeInteger(feedback.updates) && feedback.updates > 0 &&
    ['bridge-store','intelligence+bridge-store'].includes(feedback.controller));
  const ref = feedback.reference;
  expected(item, ref);
  return { namespace: ref.namespace, key: ref.key, id: ref.id, contentSha256: ref.contentSha256 };
}

// Supply the very same bound callMCPTool used by postEditCommand. There is no
// API to publish a caller-selected result, join by time, inspect logs, or retry.
export async function recordEdit(binding, ticket, request, callMCPTool) {
  requireProof(typeof ticket === 'string' && /^[0-9a-f]{64}\.[0-9a-f]{64}$/.test(ticket));
  const [recipient, nonce] = ticket.split('.');
  if (!claimInvocation(binding, nonce)) throw Error('duplicate edit invocation');
  let item;
  try {
    item = session(binding, recipient, s => {
      const found = s?.items.find(x => x.nonce === nonce);
      requireProof(found && clean(request) && request.filePath === found.filePath &&
        request.success === (found.outcome === 'succeeded') &&
        Object.keys(request).every(k => ['filePath','success','metrics','outcome','timestamp'].includes(k)));
      return found;
    });
  } catch { /* A superseded child still owns its original call, never prompt credit. */ }
  const result = await callMCPTool('hooks_post-edit', request);
  if (!item) return result;
  try {
    const ref = reference(item, result);
    const owner = await callMCPTool('memory_owner_identity', {});
    requireProof(sameOwner(binding, owner));
    const revision = project(binding);
    session(binding, recipient, (s, save, mark) => {
      const found = s?.items.find(x => x.nonce === nonce);
      requireProof(found && found.action === item.action && found.effect === item.effect && s.revision === revision);
      requireProof(current(binding, found, s.items));
      requireProof(mark('entry', digest([binding.root, ref.id])));
      found.ref = ref;
      save(s);
    });
  } catch { /* Missing or late attribution. Preserve the original native response. */ }
  return result;
}

function matches(entry, { key, namespace, id, contentSha256 }, bytes) {
  return clean(entry) && entry.namespace === namespace && entry.key === key &&
    entry.id === id && entry.content === bytes && sha(bytes) === contentSha256;
}

async function exactBytes(ref, bytes, callMCPTool, pages = new Map()) {
  const { namespace, key } = ref;
  const result = await callMCPTool('memory_retrieve', { namespace, key, nativeResult: true });
  requireProof(clean(result) && result.success === true);
  if (result.found !== true || !matches(result.entry, ref, bytes)) return false;
  if (result.cacheHit === false) return true;
  if (result.cacheHit !== true) return false;
  const read = await liveRow(ref, bytes, callMCPTool, pages);
  requireProof(read !== 'invalid-page');
  return read === 'matched';
}

async function liveRow(ref, bytes, callMCPTool, pages) {
  const { namespace, key, id } = ref;
  // Ruflo 3.88 warms the key on the first read. Its native content-inclusive
  // list reads live rows with full IDs. Share one bounded page only within
  // this verification, never across freeze, settlement or prompt delivery.
  if (!pages.has(namespace)) {
    const page = await callMCPTool('memory_list', {
      namespace, nativeResult: true, includeContent: true, limit: 32, offset: 0,
    });
    if (!(clean(page) && page.success === true && (!('cacheHit' in page) || page.cacheHit === false) &&
      Array.isArray(page.entries) && page.entries.length <= 32 && Number.isSafeInteger(page.total) &&
      page.total >= page.entries.length && page.entries.every(e => clean(e) && e.namespace === namespace))) {
      return 'invalid-page';
    }
    pages.set(namespace, page.entries);
  }
  const rows = pages.get(namespace).filter(e => e.key === key || e.id === id);
  if (!rows.length) return 'absent';
  if (rows.length !== 1) return 'ambiguous';
  return matches(rows[0], ref, bytes) ? 'matched' : 'mismatch';
}
function exact(item, callMCPTool, pages) {
  return exactBytes(item.ref, expected(item, item.ref), callMCPTool, pages);
}

function changes(s) {
  requireProof(!s.incomplete && s.batch?.remaining === 0 && s.items.length && s.items.every(x =>
    x.ref && x.outcome === 'succeeded' && hex(x.edit)));
  return digest(s.items.map(x => [x.edit, x.action, x.operation, x.from ?? null, x.filePath,
    x.effect, x.ref.namespace, x.ref.key, x.ref.id, x.ref.contentSha256, ...(x.creation ? [x.creation] : [])]));
}

function invocation(binding, spec) {
  requireProof(id(spec.checkId) && spec.cwd === binding.root && Array.isArray(spec.argv) &&
    spec.argv.length > 0 && spec.argv[0]?.startsWith('/') &&
    Array.from(spec.argv).every(arg => typeof arg === 'string' && !arg.includes('\0')));
  const recipient = audience(binding, spec);
  return { recipient, turn: turn(recipient, spec), check: sha(spec.checkId), argv: digest([spec.cwd, spec.argv]) };
}

function live(binding, s, pin) {
  return s?.turn === pin.turn && s.revision === pin.revision && project(binding) === pin.revision &&
    changes(s) === pin.effects && s.items.at(-1).edit === pin.edit && s.items.every(x => current(binding, x, s.items));
}

function terminalState(binding, terminal, pin, bindingId) {
  // Narrow projection by the owning harness only. Never read the hook response,
  // parse output text, infer zero or accept a caller's pass/fail flag.
  requireProof(terminal?.bindingId === bindingId && Object.keys(terminal).every(k =>
    ['session_id','turn_id','agent_id','checkId','cwd','argv','bindingId','status','exitCode','signal'].includes(k)));
  // A process always reports a signal field, normally null. It is part of
  // the result, while the event identity must still reject signal fields.
  const { status, exitCode, signal, ...identity } = terminal;
  const observed = invocation(binding, identity);
  requireProof(Object.keys(observed).every(k => observed[k] === pin[k]));
  if (status === 'refused' && exitCode === null && signal === null) return 'refused';
  if (status !== 'exited' || signal !== null || !Number.isInteger(exitCode) || exitCode < 0 || exitCode > 255)
    return 'unknown';
  return exitCode === 0 ? 'pass' : 'fail';
}

const checkNamespace = 'edit-outcomes';
function checkBytes(pin, status, exitCode) {
  return JSON.stringify({ version: 1, ...pin, status, exitCode });
}

async function checkOutcome(binding, s, callMCPTool, proof) {
  const c = s.check;
  if (!c || c.stale) return c ? 'stale' : 'unknown';
  if (!live(binding, s, c.pin)) return 'stale';
  if (c.status === 'refused') return 'refused';
  if (!c.ref || !['pass', 'fail'].includes(c.status)) return 'unknown';
  const bytes = checkBytes(c.pin, c.status, c.exitCode);
  if (c.ref.namespace !== checkNamespace || c.ref.key !== 'check-' + digest(c.pin)) return 'unknown';
  // Settlement already proved the immutable append by exact key. At delivery
  // go straight to one uncached page. Never retry a refusal or use a sealed
  // status, a cached key or a later read as proof of the current row.
  try { proof.read = await liveRow(c.ref, bytes, callMCPTool, new Map()); }
  catch { proof.read = 'unavailable'; }
  return proof.read === 'matched' ? c.status : 'unknown';
}

// Opening the next turn spends the previous batch BEFORE any await, even on a
// miss or refusal. A late reply cannot attach to this turn or a subsequent one.
export async function nextPrompt(binding, event, callMCPTool) {
  try {
    requireProof(event?.hook_event_name === 'UserPromptSubmit' && typeof event.prompt === 'string');
    const recipient = audience(binding, event);
    const next = turn(recipient, event);
    let revision = null;
    if (event.cwd === binding.root) try { revision = project(binding); } catch { /* Still spend this turn. */ }
    const previous = session(binding, recipient, (s, save, mark) => {
      if (!mark('prompt', next)) return null;
      const fresh = s && mark('spent', s.turn);
      save({ turn: next, revision, items: [] });
      return fresh && revision && s.revision === revision ? s : null;
    }, true);
    const eligible = previous?.items.filter(item => item.ref && current(binding, item, previous.items));
    if (!eligible?.length || !sameOwner(binding, await callMCPTool('memory_owner_identity', {}))) return {};
    const verified = [], pages = new Map();
    for (const item of eligible) if (await exact(item, callMCPTool, pages)) verified.push(item);
    if (!verified.length) return {};
    const proof = { files: previous.items.length, verified: verified.length, read: 'skipped' };
    const outcome = verified.length === previous.items.length
      ? await checkOutcome(binding, previous, callMCPTool, proof) : 'unknown';
    if (project(binding) !== revision) return {};
    return session(binding, recipient, (s, save) => {
      requireProof(s?.turn === next && s.items.length === 0);
      const fresh = verified.filter(item => current(binding, item, verified));
      // Private diagnostic for this turn only. No content, identifiers or
      // exception text. Future decisions never consult this observation.
      if (previous.check) save({ ...s, lastOutcome: proof });
      const status = fresh.length === previous.items.length ? outcome : 'unknown';
      const result = status === 'stale' ? 'unknown. Earlier check stale' : status;
      const lines = fresh.map(item => {
        const source = digest([previous.turn, item.action, item.ref.id, item.effect]).slice(0,16);
        return 'Ruflo edit ' + source + ' ' + item.operation + ' ' + item.outcome + '. Check ' + result + '.';
      });
      return lines.length ? { hookSpecificOutput: {
        hookEventName: 'UserPromptSubmit', additionalContext: lines.join('\n'),
      } } : {};
    });
  } catch { return {}; }
}

// Called only from the trusted harness via macEditProjection. Freeze AFTER
// all edit receipts and BEFORE its one approved check. This never runs a
// command or takes a verdict from tool text, an edit result or a prompt.
export async function freezeCheck(binding, approved, callMCPTool) {
  const scope = invocation(binding, approved);
  const { recipient } = scope;
  const get = fn => session(binding, recipient, fn);
  const start = get(s => s);
  requireProof(start && (!start.check || start.check.stale) && start.turn === scope.turn);
  const pin = Object.freeze({ ...scope, revision: start.revision,
    effects: changes(start), edit: start.items.at(-1).edit });
  requireProof(id(approved.editToolUseId) && pin.edit === digest([recipient, approved.editToolUseId]));
  const bindingId = digest(pin);
  const conditions = start.items.map(({ ref }) => ({
    key: ref.key, namespace: ref.namespace, sha256: ref.contentSha256,
  }));
  // Native immutable append accepts one to eight exact parent predicates.
  // Never truncate the file set to fit a predicate limit.
  requireProof(live(binding, start, pin) && conditions.length <= 8 && conditions.every(c => c.key.length <= 1024));
  async function parents() {
    requireProof(sameOwner(binding, await callMCPTool('memory_owner_identity', {})));
    const pages = new Map();
    for (const item of start.items) requireProof(await exact(item, callMCPTool, pages));
  }
  await parents();
  get((s, save, mark) => {
    requireProof(live(binding, s, pin) && (!s.check || s.check.stale));
    requireProof(mark('check', digest([recipient, pin.check])));
    s.check = { pin, status: 'unknown' };
    save(s);
  });
  const matches = s => s?.check?.pin && digest(s.check.pin) === bindingId && live(binding, s, pin);

  let consumed = false;
  async function settle(observation) {
    if (consumed) return { status: 'duplicate', write: 'none' };
    consumed = true;
    let write = 'none';
    try {
      const terminal = structuredClone(observation);
      const status = terminalState(binding, terminal, pin, bindingId);
      if (!get((s, save, mark) => {
        if (!matches(s) || !mark('terminal', bindingId)) return false;
        if (status === 'refused') { s.check.status = status; save(s); }
        return true;
      })) return { status: 'stale', write };
      // A refusal is an explicit non-run. It never becomes negative feedback.
      if (status !== 'pass' && status !== 'fail') return { status, write };
      await parents();
      if (!get(matches)) return { status: 'stale', write };

      const key = 'check-' + bindingId, namespace = checkNamespace;
      const value = checkBytes(pin, status, terminal.exitCode);
      write = 'uncertain';
      const result = await callMCPTool('memory_store', {
        namespace, key, value, nativeResult: true, requireNative: true, upsert: false,
        appendOnly: true, appendConditions: conditions, generateEmbeddingFlag: false,
        provenance_type: 'tool_result',
      });
      requireProof(clean(result) && result.success === true && typeof result.id === 'string'
        && /^entry_[0-9]+_[0-9a-f]{16}$/.test(result.id));
      write = 'acknowledged';
      const ref = { namespace, key, id: result.id, contentSha256: sha(value) };
      requireProof(await exactBytes(ref, value, callMCPTool));
      write = 'read-back';
      const current = get((s, save) => {
        if (!matches(s)) return false;
        s.check = { pin, status, exitCode: terminal.exitCode, ref };
        save(s);
        return true;
      });
      return { status: current ? status : 'stale', write, idSha256: sha(ref.id), contentSha256: ref.contentSha256 };
    } catch {
      // An ambiguous effect consumes the attempt. No retry or promotion.
      return { status: 'unknown', write };
    }
  }
  return Object.freeze({ pin, bindingId, settle });
}
