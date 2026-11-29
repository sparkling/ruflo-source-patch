// Verbatim native function excerpts from stuinfla/ruvnet-brain 5.5.0
// commit b0dc9497c75df8c4d0a869fad6a222dbd1e7b9e4; dependencies in this fixture are inert.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
const PLUGIN_ROOT = process.env.FIXTURE_PLUGIN_ROOT;
const BRAIN_HOME = process.env.FIXTURE_BRAIN_HOME;
const hookId = process.argv[2];
const entry = { file: 'body.mjs', interpreter: 'node', mode: hookId === 'decision-gate' ? 'blocking' : 'advisory',
  ...(hookId !== 'session-start' ? { stdinBytes: 1048576 } : {}) };
const QUIET_SPEECH_CHANNELS = null, BRAIN_OFF = false, WATCHDOG_MARGIN_MS = 1500;
const circuitModulePromise = Promise.resolve(null);
const registeredTimeoutMs = () => Number(process.env.FIXTURE_TIMEOUT_MS) || Infinity;
const sessionStartDeadlineAt = () => Date.now() + Number(process.env.FIXTURE_DEADLINE_MS || 10000);
const advisoryBudgetFor = () => 10000;
const recordContextBudget = () => {};
const readPluginVersion = () => '5.5.0';
const parseHookPayloadMeta = buf => { try { return JSON.parse(String(buf)); } catch { return {}; } };
const resolveCodeRoot = () => ({ root: process.env.FIXTURE_ACTIVE_ROOT, version: '5.5.0' });
const warnOnce = (_key, text) => process.stderr.write(text);
const recordFailure = row => fs.appendFileSync(process.env.FIXTURE_FAILURE_LOG, JSON.stringify(row) + '\n');

let hookInput = null;
function readHookInput(limit) {
  return new Promise((resolve) => {
    const chunks = [];
    let bytes = 0;
    let settled = false;
    let idle;
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(idle);
      process.stdin.pause();
      resolve(Buffer.concat(chunks));
    };
    const armIdle = () => {
      clearTimeout(idle);
      // Claude closes stdin immediately. The short idle boundary exists for malformed hosts and
      // selfcheck's intentionally-held pipe, so neither can freeze this already-running shim.
      idle = setTimeout(finish, 100);
      idle.unref?.();
    };
    process.stdin.on('data', (chunk) => {
      if (bytes < limit) {
        const kept = chunk.subarray(0, limit - bytes);
        chunks.push(kept);
        bytes += kept.length;
      }
      armIdle();
    });
    process.stdin.once('end', finish);
    process.stdin.once('error', finish);
    armIdle();
    process.stdin.resume();
  });
}


function runHook(file, activeVersion = '', circuitCtx = null) {
  if (!fs.existsSync(file)) return 0; // nothing to run — never invent a failure
  try { if (QUIET_SPEECH_CHANNELS && !fs.readFileSync(file, 'utf8').includes('RUVNET_UNPROMPTED_CHANNELS')) return 0; } catch { return 0; } // quiet + a <=4.7.20 spine body that ignores the narrowing (it would speak advocacy) → the old whole-hook quiet exit
  let cmd;
  if (entry.interpreter === 'node') {
    cmd = process.execPath;
  } else {
    cmd = resolveBash();
    // No bash on this machine (issue #38, typically win32 without Git for Windows): skip the hook
    // rather than spawnSync ENOENT on every tool call. Both blocking and advisory modes return 0 —
    // an unsupported platform must not degrade the session.
    if (!cmd) return skipNoBash(BRAIN_HOME);
  }
  // Forward any argv AFTER the hook id to the hook body. Every current hooks.json line calls
  // `hook-shim.mjs <id>` with no trailing args, so slice(3) is empty and their behavior is unchanged.
  // The unprompted-speech chokepoint uses this to receive the CC event name:
  // `hook-shim.mjs unprompted-speech UserPromptSubmit` → `unprompted-runtime.mjs UserPromptSubmit`.
  const extraArgs = process.argv.slice(3);
  // Forward the ONE resolved OFF snapshot to a 'partial' body (ADR-054 §4). The native SessionStart
  // core also reads the sentinel because the POSIX compatibility launcher and bare installs invoke
  // it outside this shim. Passing the snapshot means the two readings cannot disagree within one
  // invocation if the user flips the switch while the hook is mid-run.
  const env = {
    ...process.env,
    // The node running THIS shim, for bash bodies that need node (grounding-stamp.sh's verdict) on a
    // machine where `node` is not on the PATH the host hands its hooks. Additive: older bodies ignore it.
    RUVNET_NODE_BIN: process.execPath,
    ...(['unprompted-speech', 'ground-ruvnet', 'decision-gate'].includes(hookId) ? { RUVNET_HOOK_CONTEXT_BUDGET: '1' } : {}),
    ...(QUIET_SPEECH_CHANNELS ? { RUVNET_UNPROMPTED_CHANNELS: QUIET_SPEECH_CHANNELS } : {}),
    ...(activeVersion ? { RUVNET_BRAIN_ACTIVE_VERSION: activeVersion } : {}),
    ...(BRAIN_OFF && entry.offBehavior === 'partial' ? { RUVNET_BRAIN_OFF: '1' } : {}),
  };
  const io = hookInput !== null
    ? { stdio: ['pipe', 'pipe', 'inherit'], input: hookInput }
    : { stdio: ['inherit', 'pipe', 'inherit'] };
  const registered = registeredTimeoutMs(extraArgs);
  const watchdog = Number.isFinite(registered) ? Math.max(500, registered - WATCHDOG_MARGIN_MS) : undefined;
  let sessionTimeout;
  if (hookId === 'session-start') {
    try {
      // The restore plans inside the watchdog, so it finishes cleanly instead of being killed mid-write.
      if (watchdog) env.RUVNET_SESSION_START_DEADLINE_AT = String(Math.min(Number(env.RUVNET_SESSION_START_DEADLINE_AT) || Infinity, Date.now() + watchdog));
      const deadlineAt = sessionStartDeadlineAt({ host: env.RUVNET_HOOK_HOST || 'claude', env,
        startedAt: performance.timeOrigin, pluginRoot: path.resolve(path.dirname(file), '..') });
      env.RUVNET_SESSION_START_DEADLINE_AT = String(deadlineAt);
      sessionTimeout = Math.floor(deadlineAt - Date.now());
      if (sessionTimeout < 1) throw new Error('SessionStart deadline exhausted before restore');
    } catch (error) {
      process.stderr.write(`[RuvNet Brain — PROJECT CONTINUITY UNKNOWN] ${error.message}; restoration was not attempted.\n`);
      return 0;
    }
  }
  if (advisoryBudgetFor(hookId, extraArgs[0] || '') === null) recordContextBudget({ handler: hookId, event: extraArgs[0] || hookId, scope: 'unknown-unframed-context-unchanged' }, env);
  const limit = Math.min(sessionTimeout || Infinity, watchdog || Infinity);
  const r = spawnSync(cmd, [file, ...extraArgs], { ...io, env, maxBuffer: 16 * 1024 * 1024,
    ...(Number.isFinite(limit) ? { timeout: limit, killSignal: 'SIGKILL' } : {}) });
  const timedOut = r.error?.code === 'ETIMEDOUT' || (r.signal === 'SIGKILL' && Number.isFinite(limit));
  if (timedOut) {
    recordFailure({ event: extraArgs[0] || '', error: 'timed-out-internally', limitMs: limit, signal: r.signal || null });
    circuitCtx?.circuit.recordHookStrike({ ...circuitCtx, timedOut: true, signal: r.signal || 'SIGKILL', error: 'timed-out-internally' });
    return 0; // nothing partial reaches the host; a killed body never refuses
  }
  if (r.stdout?.length) {
    // Synchronous, because process.exit() follows and an async pipe write could be cut off.
    for (let off = 0, spins = 0; off < r.stdout.length && spins < 2000;) {
      try { off += fs.writeSync(1, r.stdout, off); } catch (e) { if (e.code !== 'EAGAIN') break; spins += 1; Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5); }
    }
  }
  if (r.error) {
    recordFailure({ event: extraArgs[0] || '', error: String(r.error.code || r.error.message).slice(0, 120), signal: r.signal || null });
    circuitCtx?.circuit.recordHookStrike({ ...circuitCtx, error: r.error.code || r.error.message, signal: r.signal || null, status: r.status ?? null });
    process.stderr.write(`[hook-shim] ${entry.file}: ${r.error.message}\n`);
    return entry.mode === 'blocking' ? 1 : 0;
  }
  if (r.signal || (entry.mode !== 'blocking' && r.status !== 0)) {
    recordFailure({ event: extraArgs[0] || '', status: r.status, signal: r.signal || null });
  }
  if (r.signal || (r.status !== 0 && r.status !== 2)) {
    circuitCtx?.circuit.recordHookStrike({ ...circuitCtx, status: r.status ?? null, signal: r.signal || null });
  } else {
    circuitCtx?.circuit.recordHookSuccess(circuitCtx);
  }
  // Blocking hooks: the exit code IS the contract — ground-before-write, design-wall, protect-state,
  // and hijack-ruvnet at an opted-in managedMemoryBoundary (ADR-063). Advisory hooks: always 0.
  //
  // This comment used to cite "route-dispatch's exit-2 wall" as the example. That was FALSE and had
  // to go (issue #84): route-dispatch is `mode: 'advisory'` in the table above, and it is advisory
  // for a measured reason — Claude Code registers PreToolUse:Agent/Task hooks asynchronously and
  // consumes the result ~140ms AFTER tool_dispatch_end, so an exit-2 there arrives after the
  // subagent has already run. A comment naming an advisory hook as the canonical wall is exactly the
  // kind of internal contradiction that later gets read as a capability we ship. We do not.
  return entry.mode === 'blocking' ? (r.status ?? 0) : 0;
}

async function dispatchHook() {
  const circuit = await circuitModulePromise;
  const fallbackFile = path.join(PLUGIN_ROOT, 'scripts', entry.file);
  const spine = resolveCodeRoot();
  const effectiveVersion = spine?.version || process.env.RUVNET_BRAIN_ACTIVE_VERSION || readPluginVersion(spine?.root) || readPluginVersion(PLUGIN_ROOT) || 'unknown';
  const payloadMeta = parseHookPayloadMeta(hookInput);
  const circuitCtx = circuit ? {
    circuit,
    brainHome: BRAIN_HOME,
    host: process.env.RUVNET_HOOK_HOST || 'claude',
    hookId,
    mode: entry.mode,
    version: effectiveVersion,
    projectDir: payloadMeta.cwd || process.env.CLAUDE_PROJECT_DIR || process.cwd(),
    turnId: payloadMeta.turnId || '',
    invocationId: process.env.RUVNET_HOOK_INVOCATION_ID || crypto.randomUUID(),
  } : null;
  if (circuitCtx && process.env.RUVNET_HOOK_CIRCUIT_CHECKED !== '1') {
    try {
      const verdict = circuit.checkHookCircuit(circuitCtx);
      if (!verdict.allowed) return 0;
    } catch { /* circuit must never break the hook path */ }
  }
  if (spine) {
    // codeRoot IS a plugin-payload root (versions/<v>/ mirrors the plugin dir: scripts/, hooks/, mcp/).
    const spineFile = path.join(spine.root, 'scripts', entry.file);
    if (fs.existsSync(spineFile)) {
      return runHook(spineFile, spine.version, circuitCtx);
    }
    // Spine resolved but the body file is missing — fall back LOUDLY (finding 25), once per
    // generation. The key omits entry.file on purpose: one broken generation is ONE piece of news,
    // and keying per hook would put ~19 identical diagnoses of the same fault on the user's screen.
    warnOnce(`missing-body:${spine.source}`,
      `[hook-shim] spine (${spine.source}) missing ${entry.file} — falling back to frozen plugin\n`);
    return runHook(fallbackFile, '', circuitCtx);
  }
  // No spine at all. First-install is the normal quiet case; a previously-seeded-but-broken spine
  // still lands here — the seed marker distinguishes them so breakage is loud, first-run silent.
  if (fs.existsSync(path.join(BRAIN_HOME, '.spine-seeded'))) {
    warnOnce('no-spine',
      `[hook-shim] spine unreadable — running frozen plugin fallback (run: node scripts/update-apply.mjs --doctor)\n`);
  }
  return runHook(fallbackFile, '', circuitCtx);
}

if (entry.stdinBytes) {
  readHookInput(entry.stdinBytes).then(async (input) => {
    hookInput = input;
    // The body resolves canonical project memory before its quiet return. A cwd-only
    // preflight here would hide eligible memory in nested directories and worktrees.
    process.exit(await dispatchHook());
  }).catch(async () => {
    hookInput = Buffer.alloc(0);
    process.exit(await dispatchHook());
  });
} else {
  process.exit(await dispatchHook());
}
