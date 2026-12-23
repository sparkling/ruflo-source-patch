'use strict';
// sparkling/ruflo-source-patch#5: diagnostics only; never consume stdin or change outcomes.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const cp = require('node:child_process');
const { syncBuiltinESMExports } = require('node:module');
const hash = value => crypto.createHash('sha256').update(value).digest('hex');
const safeCode = value => typeof value === 'string' && /^[A-Z][A-Z0-9_]{0,79}$/.test(value) ? value : null;
const home = process.env.RUFLO_SOURCE_PATCH_HOME || os.userInfo().homedir;
const root = path.join(home, '.ruflo-source-patch', 'hook-failures');
const id = `${Date.now()}-${process.pid}-${crypto.randomBytes(8).toString('hex')}`;
let fd = null, file, failed = false, stderrBytes = 0;
const stderrHash = crypto.createHash('sha256');
const diagnostics = new Set();
let restoreObserved = false, restoreOperationObserved = false;
const startedAt = Date.now();
// Brain #525: retain the actual native grounding handoffs, not another stdin reader.
// Recognize the fixed native trampoline and owned stage paths, not arbitrary
// children. This is observation, not authentication of a client's dispatch history.
const groundingTrampoline = 'e87fb00f5b3794cdcf02aae6a8c5ced3f9fea38a73d41c2fad03ea77e1494826';
const observationRoot = path.join(root, 'grounding-observations');
const INPUT_LIMIT = 1024 * 1024;
let groundingStage = null, brainRoot = null, groundingCalls = 0, groundingReadiness = null;
function nativeGroundingMember(file) {
  if (typeof file !== 'string' || !path.isAbsolute(file) || !brainRoot) return null;
  const stat = fs.lstatSync(file);
  if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1
      || (process.getuid && stat.uid !== process.getuid())) return null;
  const real = fs.realpathSync(file);
  if (real === path.join(brainRoot, 'codex-hook.mjs')) return 'wrapper';
  const relative = path.relative(brainRoot, real).split(path.sep).join('/');
  const match = /^versions\/\d+\.\d+\.\d+(?:[-+][\w.-]+)?\/scripts\/(codex-hook-adapter\.mjs|hook-shim\.mjs|grounding-stamp\.sh)$/.exec(relative);
  return match ? { 'codex-hook-adapter.mjs': 'adapter', 'hook-shim.mjs': 'shim', 'grounding-stamp.sh': 'body' }[match[1]] : null;
}
try {
  if (process.argv[2] === 'grounding-stamp') {
    const codex = process.env.CODEX_HOME || path.join(os.homedir(), '.codex');
    brainRoot = fs.realpathSync(process.env.RUVNET_BRAIN_HOME || path.join(path.dirname(codex), '.cache/ruvnet-brain'));
    const index = process.execArgv.indexOf('-e');
    if (index >= 0 && hash(process.execArgv[index + 1] || '') === groundingTrampoline
        && /^\d{1,6}$/.test(process.argv[1])) groundingStage = 'trampoline';
    else if (index < 0) groundingStage = nativeGroundingMember(process.argv[1]);
    if (groundingStage === 'body') groundingStage = null;
  }
} catch { /* Unknown ownership disables observation, never the native hook. */ }
function valueDigest(value) {
  if (value === undefined) return { type: 'missing' };
  if (Buffer.isBuffer(value)) return { type: 'buffer', bytes: value.length, sha256: hash(value) };
  const type = value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value;
  const encoded = typeof value === 'string' ? value : JSON.stringify(value);
  if (typeof encoded !== 'string') return { type: 'unsupported' };
  const bytes = Buffer.byteLength(encoded);
  return { type, bytes, sha256: hash(encoded) };
}
function groundingInput(options) {
  const descriptor = options && Object.getOwnPropertyDescriptor(options, 'input');
  if (!descriptor) return { mode: 'inherited-or-absent', materialized: false };
  if (!Object.hasOwn(descriptor, 'value')) return { mode: 'accessor-unobserved', materialized: false };
  const value = descriptor.value;
  if (!Buffer.isBuffer(value) && typeof value !== 'string') return { mode: 'unsupported', materialized: false };
  const bytes = Buffer.byteLength(value), row = { mode: 'materialized', materialized: true, bytes, sha256: hash(value) };
  if (bytes > INPUT_LIMIT) return { ...row, parse: 'oversized' };
  let input;
  try { input = JSON.parse(value.toString('utf8')); } catch { return { ...row, parse: bytes ? 'malformed' : 'empty' }; }
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { ...row, parse: 'non-object' };
  return { ...row, parse: 'object', event: input.hook_event_name === 'PostToolUse' ? 'PostToolUse' : null,
    eventValue: valueDigest(input.hook_event_name),
    tool: typeof input.tool_name === 'string' && /^(?:mcp__[a-z0-9_-]{1,80}__)?search_ruvnet$/.test(input.tool_name) ? 'search_ruvnet' : null,
    toolValue: valueDigest(input.tool_name), session: valueDigest(input.session_id), cwd: valueDigest(input.cwd),
    turn: valueDigest(input.turn_id), toolUseId: valueDigest(input.tool_use_id), callId: valueDigest(input.call_id),
    query: valueDigest(input.tool_input?.query), response: valueDigest(input.tool_response) };
}
function observeGroundingCall(name, args) {
  if (name !== 'spawnSync' || !groundingStage || groundingCalls >= 4 || fd === null) return null;
  const [executable, argv, options] = args;
  if (!Array.isArray(argv) || argv.length < 1 || argv.length > 4) return null;
  const values = Array.from({ length: argv.length }, (_, i) => Object.getOwnPropertyDescriptor(argv, String(i))?.value);
  if (!values.every(value => typeof value === 'string')) return null;
  const expected = { trampoline: 'wrapper', wrapper: 'adapter', adapter: 'shim', shim: 'body' }[groundingStage];
  const node = executable === process.execPath;
  if (expected !== 'body' && (!node || values[1] !== 'grounding-stamp')) return null;
  if (expected === 'body' && (path.basename(String(executable)) !== 'bash' || path.basename(values[0]) !== 'grounding-stamp.sh')) return null;
  let accepted = false;
  try { accepted = nativeGroundingMember(values[0]) === expected;
    if (accepted && ['adapter', 'shim'].includes(groundingStage)) accepted = path.dirname(fs.realpathSync(values[0])) === path.dirname(fs.realpathSync(process.argv[1]));
  } catch { /* Retain refusal metadata; execute the original native call unchanged. */ }
  const stdio = options && Object.getOwnPropertyDescriptor(options, 'stdio')?.value;
  const inherited = index => stdio === 'inherit' || (Array.isArray(stdio)
    && Object.getOwnPropertyDescriptor(stdio, String(index))?.value === 'inherit');
  const token = { id: ++groundingCalls, childStage: expected, startedAt: Date.now(),
    stdoutInherited: inherited(1), stderrInherited: inherited(2) };
  append({ phase: 'grounding-dispatch-start', operationId: token.id, stage: groundingStage,
    childStage: expected, childPathSha256: hash(values[0]), propagation: !accepted ? 'refused' : node ? 'preload' : 'not-node',
    input: groundingInput(options) });
  // Never modify the caller's argument array or environment. No preload is added
  // to foreign paths, shell bodies, unrelated hooks or deeper arbitrary children.
  token.args = accepted && node ? [executable, ['--require', __filename, ...values], ...args.slice(2)] : args;
  return token;
}
function finishGroundingCall(token, result, threw = false) {
  if (!token) return;
  const stream = (value, inherited) => value == null ? { captured: false, mode: inherited ? 'inherit' : 'unavailable' }
    : { captured: true, ...valueDigest(value) };
  append({ phase: 'grounding-dispatch-end', operationId: token.id, stage: groundingStage,
    childStage: token.childStage, elapsedMs: Date.now() - token.startedAt,
    pid: Number.isSafeInteger(result?.pid) ? result.pid : null,
    status: Number.isSafeInteger(result?.status) ? result.status : null,
    signal: safeCode(result?.signal), errorCode: safeCode(threw ? result?.code : result?.error?.code), threw,
    stdout: stream(result?.stdout, token.stdoutInherited), stderr: stream(result?.stderr, token.stderrInherited) });
}
const hookNames = new Set(['session-start', 'session-end', 'session-snapshot', 'continuation-gate',
  'grounding-turn-gate', 'grounding-turn-mark', 'grounding-stamp', 'decision-gate', 'protect-state',
  'ground-before-write', 'unprompted-speech', 'ground-ruvnet', 'capacity-aware-parallel-work',
  'modify-bash', 'modify-file', 'post-command', 'post-edit', 'precompact-manual', 'precompact-auto',
  'learn-flush', 'Stop', 'SessionEnd', 'SessionStart', 'PreToolUse', 'PostToolUse', 'UserPromptSubmit',
  'SubagentStop', 'PreCompact', 'PostToolUseFailure']);
// Do not persist arbitrary stderr. Its digest/count plus allowlisted classifications retain
// diagnostic value without attempting to recognize every possible secret or user quotation.
function classify(value) {
  const text = String(value || '');
  const known = [
    ['module-not-found', /Cannot find (?:module|package)|MODULE_NOT_FOUND/],
    ['database-malformed', /database disk image is malformed/],
    ['database-locked', /database is locked|write lock unavailable/],
    ['timeout', /ETIMEDOUT|timed out|deadline exceeded/],
    ['permission-denied', /EACCES|EPERM|permission denied/i],
    ['syntax-error', /SyntaxError/],
  ];
  for (const [name, pattern] of known) if (pattern.test(text)) diagnostics.add(name);
}
function append(row) {
  if (fd === null) return;
  try { fs.writeSync(fd, JSON.stringify({ at: new Date().toISOString(),
    hook: process.argv.filter(arg => hookNames.has(arg)), ...row }) + '\n'); }
  catch { /* diagnostics cannot change the hook contract */ }
}
// Preserve contemporaneous, already-redacted policy timings when a restore fails.
// These are overlapping transactions, not an assertion that each caused the failure.
// Never inspect managed stores; the 128 native diagnostic slots otherwise rotate away.
function snapshotRestorePolicy(elapsedMs) {
  if (fd === null) return;
  const now = Date.now(), began = performance.now();
  const since = now - Math.min(60_000, Math.max(0, elapsedMs || 0) + 1000);
  const snapshot = { phase: 'restore-policy-window', since, until: now,
    scanned: 0, unavailable: 0, truncated: false, transactions: [] };
  const numeric = value => Number.isSafeInteger(value) && value >= 0 ? value : undefined;
  const hex = (value, length) => typeof value === 'string' && value.length === length
    && /^[a-f0-9]+$/.test(value) ? value : undefined;
  const phases = new Set(['waiting', 'acquired', 'state-loaded', 'anchors-verified',
    'operation-finished', 'publishing', 'committed', 'released', 'failed']);
  try {
    const dir = path.join(home, '.ruflo-source-patch', 'policy-diagnostics');
    const stat = fs.lstatSync(dir);
    if (!stat.isDirectory() || fs.realpathSync(dir) !== dir || (stat.mode & 0o077)
        || (process.getuid && stat.uid !== process.getuid())) return;
    for (let slot = 0; slot < 128; slot++) {
      if (performance.now() - began >= 50) { snapshot.truncated = true; break; }
      let input;
      try {
        const name = `transaction-${slot}.json`;
        input = fs.openSync(path.join(dir, name), fs.constants.O_RDONLY
          | (fs.constants.O_NOFOLLOW || 0) | (fs.constants.O_NONBLOCK || 0));
        const s = fs.fstatSync(input);
        if (!s.isFile() || s.nlink !== 1 || s.size > 16384 || (s.mode & 0o077)
            || (process.getuid && s.uid !== process.getuid())) { snapshot.unavailable++; continue; }
        // A single fixed-size read remains bounded if a concurrent writer changes size.
        const bytes = Buffer.alloc(16385), count = fs.readSync(input, bytes, 0, bytes.length, 0);
        snapshot.scanned++;
        if (count > 16384) { snapshot.unavailable++; continue; }
        const row = JSON.parse(bytes.subarray(0, count).toString('utf8'));
        const at = Date.parse(row.startedAt), events = Array.isArray(row.phases) ? row.phases : [];
        const last = events.at(-1), end = at + (numeric(last?.elapsedMs) || 0);
        if (!Number.isFinite(at) || at > now || at < now - 60_000
            || (end < since && ['released', 'failed'].includes(last?.phase))) continue;
        const transaction = { file: name, sourceSha256: hash(bytes.subarray(0, count)),
          pid: numeric(row.pid), project: hex(row.project, 16), startedAt: new Date(at).toISOString(),
          phases: events.slice(0, 16).filter(e => phases.has(e?.phase)).map(e => ({
            phase: e.phase, elapsedMs: numeric(e.elapsedMs), lockOwnerPid: numeric(e.lockOwnerPid),
            lockAgeMs: numeric(e.lockAgeMs),
            error: typeof e.error === 'string' && /^policy-[a-z-]{1,80}$/.test(e.error) ? e.error : undefined,
          })),
          operations: (Array.isArray(row.operations) ? row.operations : []).slice(0, 32).map(o => ({
            tool: typeof o?.tool === 'string' && /^[a-z0-9_-]{1,80}$/.test(o.tool) ? o.tool : undefined,
            inputDigest: typeof o?.inputDigest === 'string' && /^sha256:[a-f0-9]{64}$/.test(o.inputDigest) ? o.inputDigest : undefined,
            route: ['owner', 'owner-coalesced'].includes(o?.route) ? o.route : undefined,
            queueWaitMs: numeric(o?.queueWaitMs),
          })) };
        snapshot.transactions.push(transaction);
      } catch { snapshot.unavailable++; }
      finally { if (input !== undefined) try { fs.closeSync(input); } catch {} }
    }
    snapshot.transactions.sort((a, b) => b.startedAt.localeCompare(a.startedAt));
    if (snapshot.transactions.length > 32) { snapshot.transactions.length = 32; snapshot.truncated = true; }
    while (Buffer.byteLength(JSON.stringify(snapshot)) > 65536) {
      snapshot.transactions.pop(); snapshot.truncated = true;
    }
    snapshot.snapshotMs = Math.ceil(performance.now() - began);
    append(snapshot);
  } catch { /* Missing, unsafe or unavailable diagnostics cannot alter restoration. */ }
}
function sameMember(a, b) {
  return a.dev === b.dev && a.ino === b.ino;
}
const directories = new Map();
function checkDirectory(dir) {
  const stat = fs.lstatSync(dir);
  if (!stat.isDirectory() || fs.realpathSync(dir) !== dir || (stat.mode & 0o077)
      || (process.getuid && stat.uid !== process.getuid())
      || (directories.has(dir) && !sameMember(stat, directories.get(dir)))) throw Error('unsafe diagnostic directory');
  directories.set(dir, stat);
}
function prepareDirectory(dir) {
  // Recursive mkdir can traverse a linked parent before checking the leaf.
  if (!path.isAbsolute(home) || path.resolve(home) !== home) throw Error('invalid diagnostic home');
  let parent = dir;
  while (!fs.lstatSync(parent, { throwIfNoEntry: false })) parent = path.dirname(parent);
  if (fs.realpathSync(parent) !== parent) throw Error('linked diagnostic parent');
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  checkDirectory(dir);
}
function writerExited(name) {
  const pid = Number(name.split('-')[1]);
  if (!Number.isSafeInteger(pid) || pid < 1) return false;
  try { process.kill(pid, 0); return false; } catch (e) { return e.code === 'ESRCH'; }
}
function prune() {
  try {
    checkDirectory(root);
    const files = fs.readdirSync(root).filter(f => /^\d+-\d+-[a-f0-9]{16}\.jsonl$/.test(f)).sort();
    let excess = files.length - 256;
    for (const name of files) {
      if (excess <= 0) break;
      if (!writerExited(name)) continue;
      const candidate = path.join(root, name), stat = fs.lstatSync(candidate);
      if (!stat.isFile() || stat.nlink !== 1 || (process.getuid && stat.uid !== process.getuid())) continue;
      fs.unlinkSync(candidate);
      excess--;
    }
  } catch { /* best effort retention, no effect on execution */ }
}
function pruneGrounding() {
  checkDirectory(root);
  checkDirectory(observationRoot);
  const names = fs.readdirSync(observationRoot), success = [];
  let pending = 0;
  for (const name of names) {
    if (!/^\d+-\d+-[a-f0-9]{16}(?:\.success)?\.jsonl$/.test(name)) continue;
    const candidate = path.join(observationRoot, name), stat = fs.lstatSync(candidate);
    if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1
        || (process.getuid && stat.uid !== process.getuid())) continue;
    if (name.endsWith('.success.jsonl')) { success.push(name); continue; }
    pending++;
    if (writerExited(name) && Date.now() - stat.mtimeMs > 86400000) {
      // Incomplete observations are evidence, not success. Retain them under the
      // existing failure policy instead of making room by silently discarding them.
      if (fs.lstatSync(path.join(root, name), { throwIfNoEntry: false })) continue;
      fs.renameSync(candidate, path.join(root, name)); pending--; prune();
    }
  }
  for (const name of success.sort().slice(0, Math.max(0, success.length - 32))) fs.unlinkSync(path.join(observationRoot, name));
  return pending < 64;
}
try {
  prepareDirectory(root);
  const openReceipt = directory => {
    const target = path.join(directory, id + '.jsonl');
    fd = fs.openSync(target, fs.constants.O_CREAT | fs.constants.O_EXCL | fs.constants.O_WRONLY | fs.constants.O_APPEND | (fs.constants.O_NOFOLLOW || 0), 0o600);
    file = target;
  };
  if (groundingStage) {
    try {
      prepareDirectory(observationRoot);
      groundingReadiness = pruneGrounding() ? 'ready' : 'capacity';
      if (groundingReadiness === 'ready') openReceipt(observationRoot);
    } catch { groundingReadiness = 'unavailable'; }
    // Observation exhaustion must not suppress the existing failure ledger or
    // propagate a preload whose own successful trace cannot be retained.
    if (groundingReadiness !== 'ready') groundingStage = null;
  }
  if (fd === null) openReceipt(root);
  append({ phase: 'started', pid: process.pid, ppid: process.ppid, cwd: process.cwd(),
    executable: process.execPath, script: process.argv[1] || '[node-e]',
    pluginRoot: process.env.CLAUDE_PLUGIN_ROOT || null,
    commandSha256: hash(JSON.stringify([process.execArgv, process.argv])),
    ...(groundingReadiness ? { groundingObservation: groundingReadiness } : {}) });
  if (!groundingStage && !groundingReadiness) prune();
} catch { /* read-only or unavailable logging never prevents a hook */ }
const originalWrite = process.stderr.write;
process.stderr.write = function (chunk, ...args) {
  try {
    const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk));
    stderrBytes += bytes.length; stderrHash.update(bytes); classify(bytes.toString('utf8'));
  } catch { /* preserve the original write, including its own errors */ }
  return Reflect.apply(originalWrite, this, [chunk, ...args]);
};
for (const name of ['spawnSync', 'execFileSync', 'execSync']) {
  const original = cp[name];
  cp[name] = function (...args) {
    const before = Date.now();
    let observation;
    try { observation = observeGroundingCall(name, args); } catch { /* Native call remains authoritative. */ }
    try {
      const result = Reflect.apply(original, this, observation?.args || args);
      try { finishGroundingCall(observation, result); } catch { /* Preserve exact child result. */ }
      if (name === 'spawnSync' && (result.error || result.signal || result.status !== 0)) {
        failed = true;
        try {
          classify(result.stderr); classify(result.error?.message);
          append({ phase: 'child-failed', api: name, executable: path.basename(String(args[0])),
            argvSha256: hash(JSON.stringify(args.slice(0, 2))), status: result.status,
            signal: safeCode(result.signal), errorCode: safeCode(result.error?.code),
            elapsedMs: Date.now() - before, stderrBytes: Buffer.byteLength(result.stderr || ''),
            stderrSha256: hash(result.stderr || ''), diagnostics: [...diagnostics] });
        } catch { /* observation must not turn a returned child failure into a thrown one */ }
      }
      return result;
    } catch (error) {
      try { finishGroundingCall(observation, error, true); } catch { /* Preserve exact thrown error. */ }
      failed = true;
      try {
        classify(error.message); classify(error.stderr);
        append({ phase: 'child-threw', api: name, status: error.status ?? null,
          signal: safeCode(error.signal), errorCode: safeCode(error.code),
          elapsedMs: Date.now() - before, diagnostics: [...diagnostics] });
      } catch { /* preserve the exact original exception */ }
      throw error;
    }
  };
}
syncBuiltinESMExports();
// Brain #522: write starts immediately so a parent deadline retains in-flight reads.
// At most 32 starts and their single terminal rows per process, all metadata allowlisted.
const restoreOperations = new Map();
let restoreOperationCount = 0;
require('node:diagnostics_channel').channel('ruflo-source-patch.brain-restore-operation').subscribe(row => {
  try {
    const number = value => Number.isSafeInteger(value) && value >= 0 ? value : null;
    if (row?.event === 'start') {
      if (restoreOperationCount >= 32 || !row.token || typeof row.token !== 'object'
          || restoreOperations.has(row.token) || !['list', 'get'].includes(row.operation)) return;
      const id = ++restoreOperationCount;
      restoreOperations.set(row.token, id); restoreOperationObserved = true;
      append({ phase: 'restore-operation-start', operationId: id, operation: row.operation,
        namespaceHash: typeof row.namespaceHash === 'string' && /^[a-f0-9]{64}$/.test(row.namespaceHash) ? row.namespaceHash : null,
        limit: row.operation === 'list' ? number(row.limit) : null, deadlineAt: number(row.deadlineAt) });
    } else if (['end', 'error'].includes(row?.event) && restoreOperations.has(row.token)) {
      const id = restoreOperations.get(row.token); restoreOperations.delete(row.token);
      append({ phase: 'restore-operation-' + row.event, operationId: id, elapsedMs: number(row.elapsedMs),
        state: ['ok', 'unavailable', 'timed out', 'fallback'].includes(row.state) ? row.state : null,
        count: number(row.count), errorCode: safeCode(row.errorCode),
        errorName: ['Error', 'TypeError', 'RangeError', 'SyntaxError', 'AbortError'].includes(row.errorName) ? row.errorName : null });
    }
  } catch { /* Observation never alters a native read or its cancellation. */ }
});
// Brain #522: caught restore errors otherwise leave neither stderr nor a cause.
// Keep a success comparison too, using this logger's existing private retention.
require('node:diagnostics_channel').channel('ruflo-source-patch.brain-restore').subscribe(row => {
  try {
    if (restoreObserved) return;
    restoreObserved = true;
    const oneOf = (value, values) => values.includes(value) ? value : null;
    const number = value => Number.isSafeInteger(value) && value >= 0 ? value : null;
    classify(String(row.error?.message || '').slice(0, 4096));
    append({ phase: 'restore-result', failed: row.failed === true,
      status: oneOf(row.status, ['restored', 'empty', 'unavailable', 'unknown', 'partial', 'refused', 'failed', 'timed-out']),
      route: oneOf(row.route, ['fast', 'fallback', 'fast-unverified']),
      elapsedMs: number(row.ms), budgetMs: number(row.budgetMs),
      errorCode: safeCode(row.error?.code),
      errorName: oneOf(row.error?.name, ['Error', 'TypeError', 'RangeError', 'SyntaxError', 'AbortError']),
      errorFrames: String(row.error?.stack || '').slice(0, 8192).split('\n').slice(1, 7)
        .flatMap(line => /(?:\/|\\)([A-Za-z0-9_.-]{1,120}\.(?:mjs|cjs|js)):(\d{1,10}):(\d{1,10})\)?$/.exec(line)?.slice(1).join(':') || []),
      errorSha256: row.error ? hash(String(row.error.message || '').slice(0, 65536)) : null,
      diagnostics: [...diagnostics] });
    if (row.failed === true) snapshotRestorePolicy(number(row.ms));
  } catch { /* Never change native restoration or its advisory result. */ }
});
process.on('uncaughtExceptionMonitor', error => {
  failed = true; classify(error.message);
  append({ phase: 'uncaught', errorCode: safeCode(error.code), diagnostics: [...diagnostics] });
});
process.on('exit', status => {
  failed ||= status !== 0;
  append({ phase: 'exited', status, elapsedMs: Date.now() - startedAt,
    stderrBytes, stderrSha256: stderrHash.digest('hex'), diagnostics: [...diagnostics] });
  if (fd === null) return;
  try {
    checkDirectory(root);
    if (groundingStage) checkDirectory(observationRoot);
    const current = fs.lstatSync(file);
    if (!current.isFile() || current.nlink !== 1 || !sameMember(current, fs.fstatSync(fd))) return;
    if (groundingStage) {
      const target = path.join(failed ? root : observationRoot, id + (failed ? '' : '.success') + '.jsonl');
      if (fs.lstatSync(target, { throwIfNoEntry: false })) return;
      fs.renameSync(file, target);
      if (failed) prune(); else pruneGrounding();
    } else if (!failed && !restoreObserved && !restoreOperationObserved) fs.unlinkSync(file);
    else if (failed && groundingReadiness) prune();
  } catch { /* Retain uncertain evidence; never change the native exit. */ }
  finally { try { fs.closeSync(fd); } catch { /* no change to exit */ } }
});
