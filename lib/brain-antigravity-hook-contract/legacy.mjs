// Exact released 4.46.212 edit bytes, retained only for inverse/restoration during upgrade.
// No legacy runtime is executed or installed by this module.
export const LEGACY_SPECS = [
  {
    "relative": "scripts/hook-input.mjs",
    "edits": [
      [
        "antigravity-parser",
        "export function isGrokEvent(ev) {",
        "// ruflo-source-patch (stuinfla/ruvnet-brain#563): native Antigravity fields, without invented lifecycle events.\nfunction isAntigravityEvent(event) {\n  return Boolean(event && typeof event === 'object' && !Array.isArray(event)\n    && typeof event.conversationId === 'string' && event.conversationId.trim()\n    && (typeof event.cwd === 'string' || Array.isArray(event.workspacePaths)\n      || typeof event.artifactDirectoryPath === 'string'));\n}\n\nfunction normalizeAntigravityEvent(event) {\n  const out = { ...event, host: 'antigravity', session_id: event.conversationId };\n  if (typeof event.hookEventName === 'string') out.hook_event_name = event.hookEventName;\n  if (typeof event.lastUserInput === 'string') out.prompt = event.lastUserInput;\n  // transcriptPath is retained raw. Its native format is not a Claude transcript.\n  // Stop idle/error/continuation fields are retained without inventing a completed turn.\n  const call = event.toolCall;\n  if (call && typeof call === 'object' && !Array.isArray(call)) {\n    const names = { run_command: 'Bash', view_file: 'Read', write_to_file: 'Write',\n      replace_file_content: 'Edit', multi_replace_file_content: 'MultiEdit' };\n    if (typeof call.name === 'string') {\n      out.tool_name = Object.prototype.hasOwnProperty.call(names, call.name) ? names[call.name] : call.name;\n      if (out.tool_name !== call.name) out.host_tool_name = call.name;\n    }\n    if (typeof call.id === 'string') out.tool_use_id = call.id;\n    if (call.args && typeof call.args === 'object' && !Array.isArray(call.args)) {\n      const args = call.args;\n      out.tool_input = { ...args };\n      const set = (key, value) => { if (typeof value === 'string') out.tool_input[key] = value; };\n      if (call.name === 'run_command') set('command', args.CommandLine);\n      if (call.name === 'view_file') set('file_path', args.AbsolutePath);\n      if (['write_to_file', 'replace_file_content', 'multi_replace_file_content'].includes(call.name))\n        set('file_path', args.TargetFile);\n      if (call.name === 'write_to_file') set('content', args.CodeContent);\n      if (call.name === 'replace_file_content') {\n        set('old_string', args.TargetContent); set('new_string', args.ReplacementContent);\n      }\n    }\n    if (typeof event.error === 'string' && event.error.trim())\n      out.tool_response = { ...(out.tool_response && typeof out.tool_response === 'object' ? out.tool_response : {}),\n        error: event.error, is_error: true, isError: true };\n  }\n  // No result body or success/exit-code receipt is synthesized from an empty error.\n  return out;\n}\n\nexport function isGrokEvent(ev) {\n  if (isAntigravityEvent(ev)) return false;"
      ],
      [
        "antigravity-normalization",
        "  if (!isGrokEvent(ev)) return ev;",
        "  if (isAntigravityEvent(ev)) return normalizeAntigravityEvent(ev);\n  if (!isGrokEvent(ev)) return ev;"
      ],
      [
        "antigravity-text",
        "  const ev = (() => { try { const j = JSON.parse(raw); return j && typeof j === 'object' ? j : null; } catch { return null; } })();",
        "  const ev = (() => { try { const j = JSON.parse(raw); return j && typeof j === 'object' ? j : null; } catch { return null; } })();\n  if (isAntigravityEvent(ev)) return JSON.stringify(normalizeAntigravityEvent(ev));"
      ]
    ]
  },
  {
    "relative": "scripts/hook-shim.mjs",
    "edits": [
      [
        "antigravity-missing-body",
        "  if (!fs.existsSync(file)) return 0; // nothing to run — never invent a failure",
        "  if (!fs.existsSync(file)) {\n    if (antigravityContext) {\n      recordFailure({ error: 'missing-antigravity-hook-body' });\n      process.stderr.write('[hook-shim] Qualified Antigravity hook body is missing\\n');\n      return 1;\n    }\n    return 0;\n  }"
      ],
      [
        "antigravity-shim-boundary",
        "let hookInput = null;",
        "// ruflo-source-patch (stuinfla/ruvnet-brain#563): qualify only documented startup and write-gate boundaries.\nfunction antigravityHookContext(raw, hookId, args) {\n  const input = JSON.parse(String(raw || ''));\n  if (!input || typeof input !== 'object' || Array.isArray(input)\n    || typeof input.conversationId !== 'string' || !input.conversationId.trim())\n    throw new Error('Antigravity hook has no native conversation identity');\n  const event = hookId === 'session-start' && args.length === 1 && args[0] === 'SessionStart' ? 'SessionStart'\n    : hookId === 'decision-gate' && args.length === 2 && args[0] === 'write' && args[1] === 'PreToolUse' ? 'PreToolUse' : null;\n  if (!event || (input.hookEventName !== undefined && input.hookEventName !== event)\n    || (input.hook_event_name !== undefined && input.hook_event_name !== event))\n    throw new Error('Unqualified Antigravity hook body/event pair');\n  if (event === 'PreToolUse'\n    && !['write_to_file', 'replace_file_content', 'multi_replace_file_content'].includes(input.toolCall?.name))\n    throw new Error('Unqualified Antigravity write-gate tool');\n  if (typeof input.cwd !== 'string' || !path.isAbsolute(input.cwd) || input.cwd.includes('\\0'))\n    throw new Error('Antigravity hook has no absolute agent cwd');\n  return { event, cwd: input.cwd };\n}\n\nfunction antigravityHookOutput(result, hookId) {\n  if (result.error || result.signal || (result.status !== 0 && result.status !== 2))\n    return { stdout: result.stdout, code: result.status ?? 1 };\n  const text = String(result.stdout || '');\n  let value;\n  try { value = JSON.parse(text); } catch { /* the existing startup body emits context text */ }\n  const context = typeof value?.hookSpecificOutput?.additionalContext === 'string'\n    ? value.hookSpecificOutput.additionalContext : text;\n  let output;\n  if (hookId === 'session-start' && result.status === 0)\n    output = context ? { injectSteps: [{ systemMessage: { systemMessage: context } }] } : {};\n  else if (hookId === 'decision-gate') {\n    const reason = result.status === 2 ? String(result.stderr || '').trim() || 'RuvNet Brain refused this write.' : context;\n    output = { decision: result.status === 2 ? 'deny' : 'allow', ...(reason ? { reason } : {}) };\n  } else return { stdout: result.stdout, code: result.status };\n  return { stdout: Buffer.from(JSON.stringify(output) + '\\n'), code: 0 };\n}\n\nlet antigravityContext = null;\nlet hookInput = null;"
      ],
      [
        "antigravity-dispatch",
        "function dispatchHook() {",
        "function dispatchHook() {\n  if (process.env.RUVNET_HOOK_HOST === 'antigravity') {\n    try {\n      antigravityContext = antigravityHookContext(hookInput, hookId, process.argv.slice(3));\n      if (!fs.statSync(antigravityContext.cwd).isDirectory()) throw new Error('Agent cwd is not a directory');\n    } catch (error) {\n      recordFailure({ error: 'antigravity-hook-contract', detail: error.message });\n      process.stderr.write('[hook-shim] Antigravity hook contract unqualified: ' + error.message + '\\n');\n      return 1;\n    }\n  }"
      ],
      [
        "antigravity-input",
        "if (entry.stdinBytes) {\n  readHookInput(entry.stdinBytes)",
        "if (entry.stdinBytes || process.env.RUVNET_HOOK_HOST === 'antigravity') {\n  readHookInput(entry.stdinBytes || 65536)"
      ],
      [
        "antigravity-project",
        "    RUVNET_NODE_BIN: process.execPath,",
        "    RUVNET_NODE_BIN: process.execPath,\n    ...(antigravityContext ? { CLAUDE_PROJECT_DIR: antigravityContext.cwd } : {}),"
      ],
      [
        "antigravity-gate-stderr",
        "? { stdio: ['pipe', 'pipe', 'inherit'], input: hookInput }",
        "? { stdio: ['pipe', 'pipe', antigravityContext ? 'pipe' : 'inherit'], input: hookInput }"
      ],
      [
        "antigravity-body-cwd",
        "{ ...io, env, maxBuffer: 16 * 1024 * 1024,",
        "{ ...io, env, ...(antigravityContext ? { cwd: antigravityContext.cwd } : {}), maxBuffer: 16 * 1024 * 1024,"
      ],
      [
        "antigravity-json-output",
        "  const timedOut = r.error?.code === 'ETIMEDOUT' || (r.signal === 'SIGKILL' && Number.isFinite(limit));",
        "  const timedOut = r.error?.code === 'ETIMEDOUT' || (r.signal === 'SIGKILL' && Number.isFinite(limit));\n  let antigravityExit;\n  if (antigravityContext) {\n    if (r.stderr?.length) fs.writeSync(2, r.stderr);\n    const output = antigravityHookOutput(r, hookId);\n    r.stdout = output.stdout;\n    antigravityExit = output.code;\n  }"
      ],
      [
        "antigravity-no-false-timeout",
        "    return 0; // nothing partial reaches the host; a killed body never refuses",
        "    return antigravityContext ? 1 : 0; // no partial output or invented guard decision"
      ],
      [
        "antigravity-no-false-spawn",
        "    return entry.mode === 'blocking' ? 1 : 0;",
        "    return antigravityContext ? 1 : entry.mode === 'blocking' ? 1 : 0;"
      ],
      [
        "antigravity-no-false-deadline",
        "      process.stderr.write(`[RuvNet Brain — PROJECT CONTINUITY UNKNOWN] ${error.message}; restoration was not attempted.\\n`);\n      return 0;",
        "      process.stderr.write(`[RuvNet Brain — PROJECT CONTINUITY UNKNOWN] ${error.message}; restoration was not attempted.\\n`);\n      return antigravityContext ? 1 : 0;"
      ],
      [
        "antigravity-native-decision",
        "  return entry.mode === 'blocking' ? (r.status ?? 0) : 0;",
        "  return antigravityContext ? antigravityExit : entry.mode === 'blocking' ? (r.status ?? 0) : 0;"
      ]
    ]
  }
];

// Exact released .215 identity function; provenance/restoration only.
export const LEGACY_TRANSCRIPT_IDENTITY = "function antigravityTranscriptIdentity(payload, home) {\n  const id = payload?.conversationId;\n  if (typeof id !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id))\n    throw Error('Antigravity transcript conversation identity is invalid');\n  // Only the retained native CLI default layout is qualified. Custom app-data roots\n  // require separate native evidence; caller paths cannot select another transcript.\n  const artifact = antigravityPath.join(antigravityFs.realpathSync(home), '.gemini', 'antigravity-cli', 'brain', id);\n  const file = antigravityPath.join(artifact, '.system_generated', 'logs', 'transcript.jsonl');\n  if (payload.artifactDirectoryPath !== artifact || payload.transcriptPath !== file)\n    throw Error('Antigravity transcript path does not belong to this conversation');\n  const directory = antigravityFs.lstatSync(artifact), stat = antigravityFs.lstatSync(file);\n  if (!directory.isDirectory() || directory.isSymbolicLink() || !stat.isFile() || stat.isSymbolicLink()\n    || antigravityFs.realpathSync(artifact) !== artifact || antigravityFs.realpathSync(file) !== file\n    || (typeof process.getuid === 'function' && (stat.uid !== process.getuid() || directory.uid !== process.getuid())))\n    throw Error('Antigravity transcript filesystem ownership is unqualified');\n  return { file, artifact, directory: [directory.dev, directory.ino, directory.uid],\n    fileIdentity: [stat.dev, stat.ino, stat.uid, stat.size, stat.mtimeMs, stat.ctimeMs] };\n}";

// Exact released .216 parser/shim functions; provenance/restoration only.
export const LEGACY_216_NORMALIZE = "function normalizeAntigravityEvent(event) {\n  const out = { ...event, host: 'antigravity', session_id: event.conversationId };\n  if (typeof event.hookEventName === 'string') out.hook_event_name = event.hookEventName;\n  if (typeof event.lastUserInput === 'string') out.prompt = event.lastUserInput;\n  // transcriptPath is retained raw. Its native format is not a Claude transcript.\n  // Stop idle/error/continuation fields are retained without inventing a completed turn.\n  const call = event.toolCall;\n  if (call && typeof call === 'object' && !Array.isArray(call)) {\n    const names = { run_command: 'Bash', view_file: 'Read', write_to_file: 'Write',\n      replace_file_content: 'Edit', multi_replace_file_content: 'MultiEdit' };\n    if (typeof call.name === 'string') {\n      out.tool_name = Object.prototype.hasOwnProperty.call(names, call.name) ? names[call.name] : call.name;\n      if (out.tool_name !== call.name) out.host_tool_name = call.name;\n    }\n    if (typeof call.id === 'string') out.tool_use_id = call.id;\n    if (call.args && typeof call.args === 'object' && !Array.isArray(call.args)) {\n      const args = call.args;\n      out.tool_input = { ...args };\n      const set = (key, value) => { if (typeof value === 'string') out.tool_input[key] = value; };\n      if (call.name === 'run_command') set('command', args.CommandLine);\n      if (call.name === 'view_file') set('file_path', args.AbsolutePath);\n      if (['write_to_file', 'replace_file_content', 'multi_replace_file_content'].includes(call.name))\n        set('file_path', args.TargetFile);\n      if (call.name === 'write_to_file') set('content', args.CodeContent);\n      if (call.name === 'replace_file_content') {\n        set('old_string', args.TargetContent); set('new_string', args.ReplacementContent);\n      }\n    }\n    if (typeof event.error === 'string' && event.error.trim())\n      out.tool_response = { ...(out.tool_response && typeof out.tool_response === 'object' ? out.tool_response : {}),\n        error: event.error, is_error: true, isError: true };\n  }\n  // No result body or success/exit-code receipt is synthesized from an empty error.\n  return out;\n}";
export const LEGACY_216_CONTEXT = "function antigravityHookContext(raw, hookId, args) {\n  const input = JSON.parse(String(raw || ''));\n  if (!input || typeof input !== 'object' || Array.isArray(input)\n    || typeof input.conversationId !== 'string' || !input.conversationId.trim())\n    throw new Error('Antigravity hook has no native conversation identity');\n  const event = hookId === 'session-start' && args.length === 1 && args[0] === 'SessionStart' ? 'SessionStart'\n    : hookId === 'decision-gate' && args.length === 2 && args[0] === 'write' && args[1] === 'PreToolUse' ? 'PreToolUse'\n      : hookId === 'session-snapshot' && args.length === 1 && ['Stop', 'PostToolUse'].includes(args[0]) ? args[0] : null;\n  if (!event || (input.hookEventName !== undefined && input.hookEventName !== event)\n    || (input.hook_event_name !== undefined && input.hook_event_name !== event))\n    throw new Error('Unqualified Antigravity hook body/event pair');\n  if (event === 'PreToolUse'\n    && !['write_to_file', 'replace_file_content', 'multi_replace_file_content'].includes(input.toolCall?.name))\n    throw new Error('Unqualified Antigravity write-gate tool');\n  if (typeof input.cwd !== 'string' || !path.isAbsolute(input.cwd) || input.cwd.includes('\\0'))\n    throw new Error('Antigravity hook has no absolute agent cwd');\n  if (hookId === 'session-snapshot') {\n    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(input.conversationId))\n      throw new Error('Antigravity lifecycle conversation identity is invalid');\n    if (event === 'Stop') return { event, cwd: input.cwd,\n      // AGY 1.5.19: continuationActive records earlier continuation in this user turn.\n      // It neither prevents a final idle Stop nor grants permission for another loop.\n      eligible: input.fullyIdle === true && input.terminationReason === 'NO_TOOL_CALL'\n        && (input.error === undefined || input.error === '')\n        && Number.isSafeInteger(input.executionNum) && input.executionNum >= 0 };\n    const call = input.toolCall;\n    if (!Number.isSafeInteger(input.stepIdx) || input.stepIdx < 0 || !call\n      || !['run_command', 'write_to_file', 'replace_file_content', 'multi_replace_file_content'].includes(call.name)\n      || !call.args || typeof call.args !== 'object' || Array.isArray(call.args)\n      || typeof (call.name === 'run_command' ? call.args.CommandLine : call.args.TargetFile) !== 'string')\n      throw new Error('Antigravity observation tool/step contract is invalid');\n    return { event, cwd: input.cwd, eligible: input.error === undefined || input.error === '' };\n  }\n  return { event, cwd: input.cwd };\n}";

// Exact released .217 capture and snapshot edits; provenance/restoration only.
export const LEGACY_217_LIFECYCLE_SPECS = [
  {
    "relative": "scripts/turn-outcome-capture.mjs",
    "edits": [
      [
        "antigravity-reader-import",
        "import { nativeTurnLines } from './native-turn-transcript.mjs';",
        "// ruflo-source-patch (stuinfla/ruvnet-brain#563): use the existing bounded reader only after native consent.\nimport { antigravityTranscriptIdentity, verifyAntigravityTranscript } from './native-turn-transcript.mjs';\nimport { nativeTurnLines } from './native-turn-transcript.mjs';"
      ],
      [
        "antigravity-reader-descriptor",
        "function readTail(file, bytes = TRANSCRIPT_TAIL_BYTES) {\n  const handle = fs.openSync(file, 'r');",
        "function readTail(file, bytes = TRANSCRIPT_TAIL_BYTES, identity = null) {\n  const handle = fs.openSync(file, identity ? fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW : 'r');"
      ],
      [
        "antigravity-reader-before",
        "\n    const size = stat.size;",
        "\n    if (identity) verifyAntigravityTranscript(identity, stat);\n    const size = stat.size;"
      ],
      [
        "antigravity-reader-after",
        "\n    fs.readSync(handle, buf, 0, buf.length, offset);",
        "\n    const read = fs.readSync(handle, buf, 0, buf.length, offset);\n    if (identity) {\n      if (read !== buf.length) throw Error('Antigravity transcript read was incomplete');\n      verifyAntigravityTranscript(identity, fs.fstatSync(handle));\n    }"
      ],
      [
        "antigravity-settled-identity",
        "export function readSettledTranscript(file, { stableMs = 400, maxMs = 2000, sleep } = {}) {",
        "export function readSettledTranscript(file, { stableMs = 400, maxMs = 2000, sleep, identity = null } = {}) {"
      ],
      [
        "antigravity-settled-read",
        "  return readTail(file);",
        "  return readTail(file, TRANSCRIPT_TAIL_BYTES, identity);"
      ],
      [
        "antigravity-no-fallback",
        "    const message = typeof payload.last_assistant_message === 'string' ? payload.last_assistant_message.trim() : '';",
        "    const message = host !== 'antigravity' && typeof payload.last_assistant_message === 'string' ? payload.last_assistant_message.trim() : '';"
      ],
      [
        "antigravity-capture",
        "    if (typeof payload.transcript_path === 'string' && payload.transcript_path) {",
        "    if (host === 'antigravity') {\n      try {\n        const identity = antigravityTranscriptIdentity(payload, home);\n        turn = claudeTurn(nativeTurnLines(readTranscript(identity.file, { maxMs: 0, identity }), host), host);\n      } catch {\n        return { ...report, refused: true, skipped: loud('Antigravity transcript identity or closing outcome unqualified', db) };\n      }\n    }\n    if (host !== 'antigravity' && typeof payload.transcript_path === 'string' && payload.transcript_path) {"
      ]
    ]
  },
  {
    "relative": "scripts/session-snapshot-hook.mjs",
    "edits": [
      [
        "antigravity-lifecycle-import",
        "import { resolveTurnDb, captureTurnOutcome } from './turn-outcome-capture.mjs';",
        "import { resolveTurnDb, captureTurnOutcome } from './turn-outcome-capture.mjs';\n// ruflo-source-patch (stuinfla/ruvnet-brain#563): native Stop only; no synthetic SessionEnd or automatic distillation.\nimport { antigravityHookContext } from './hook-input.mjs';"
      ],
      [
        "antigravity-lifecycle-eligibility",
        "  const host = env.RUVNET_HOOK_HOST || 'claude';",
        "  const host = env.RUVNET_HOOK_HOST || 'claude';\n  if (host === 'antigravity') {\n    const native = antigravityHookContext(JSON.stringify(payload), 'session-snapshot', [event]);\n    if (!native.eligible) return { skipped: 'Antigravity event does not certify a completed operation' };\n  }"
      ],
      [
        "antigravity-stop-checkpoint",
        "  if (event === 'Stop') return { turn };",
        "  if (event === 'Stop') {\n    if (host !== 'antigravity' || turn.recorded !== true || turn.receipt?.verified !== true\n      || turn.pending || turn.alreadyRecorded === true) return { turn };\n    const brainHome = env.RUVNET_BRAIN_HOME || path.join(os.homedir(), '.cache', 'ruvnet-brain');\n    if (deadlineAt - Date.now() < CHECKPOINT_NEED_MS) {\n      recordHookFailure({ hook: 'checkpoint', event, error: 'Stop checkpoint not started: hook budget too small',\n        ...failureScope({ project: projectDir, session: payload.session_id }) }, { brainHome });\n      return { turn, checkpoint: { stored: false, skipped: 'hook budget too small; checkpoint not started' } };\n    }\n    return { turn, checkpoint: await checkpointNow({ projectDir, event, payload, env, deadlineAt, brainHome }) };\n  }"
      ],
      [
        "antigravity-visible-throw",
        "    process.stderr.write(`[session-snapshot] ${error?.message}\\n`);",
        "    if (process.env.RUVNET_HOOK_HOST === 'antigravity') process.exitCode = 1;\n    process.stderr.write(`[session-snapshot] ${error?.message}\\n`);"
      ],
      [
        "antigravity-visible-refusal",
        "    runLifecycleBoundary(event, payload).catch(",
        "    runLifecycleBoundary(event, payload).then(result => {\n      if (process.env.RUVNET_HOOK_HOST === 'antigravity' && result.turn?.refused) {\n        process.stderr.write('[session-snapshot] Antigravity transcript capture refused\\n');\n        process.exitCode = 1;\n      }\n    }).catch("
      ]
    ]
  }
];

// Exact .217 through .219 write-file context; provenance/restoration only.
export const LEGACY_219_CONTEXT = "function antigravityHookContext(raw, hookId, args) {\n  const input = JSON.parse(String(raw || ''));\n  if (!input || typeof input !== 'object' || Array.isArray(input)\n    || typeof input.conversationId !== 'string' || !input.conversationId.trim())\n    throw new Error('Antigravity hook has no native conversation identity');\n  const event = hookId === 'session-start' && args.length === 1 && args[0] === 'SessionStart' ? 'SessionStart'\n    : hookId === 'decision-gate' && args.length === 2 && args[0] === 'write' && args[1] === 'PreToolUse' ? 'PreToolUse'\n      : hookId === 'session-snapshot' && args.length === 1 && ['Stop', 'PostToolUse'].includes(args[0]) ? args[0] : null;\n  if (!event || (input.hookEventName !== undefined && input.hookEventName !== event)\n    || (input.hook_event_name !== undefined && input.hook_event_name !== event))\n    throw new Error('Unqualified Antigravity hook body/event pair');\n  if (event === 'PreToolUse'\n    && !['write_to_file', 'write_file', 'replace_file_content', 'multi_replace_file_content'].includes(input.toolCall?.name))\n    throw new Error('Unqualified Antigravity write-gate tool');\n  if (['PreToolUse', 'PostToolUse'].includes(event) && input.toolCall?.name === 'write_file') {\n    const write = input.toolCall.args;\n    if (!write || typeof write !== 'object' || Array.isArray(write)\n      || typeof write.Path !== 'string' || !path.isAbsolute(write.Path) || write.Path.includes('\\0')\n      || typeof write.Content !== 'string' || typeof write.Overwrite !== 'boolean'\n      || !Number.isSafeInteger(input.stepIdx) || input.stepIdx < 0)\n      throw new Error('Antigravity write_file argument/step contract is invalid');\n  }\n  if (typeof input.cwd !== 'string' || !path.isAbsolute(input.cwd) || input.cwd.includes('\\0'))\n    throw new Error('Antigravity hook has no absolute agent cwd');\n  if (hookId === 'session-snapshot') {\n    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(input.conversationId))\n      throw new Error('Antigravity lifecycle conversation identity is invalid');\n    if (event === 'Stop') return { event, cwd: input.cwd,\n      // AGY 1.5.19: continuationActive records earlier continuation in this user turn.\n      // It neither prevents a final idle Stop nor grants permission for another loop.\n      eligible: input.fullyIdle === true && input.terminationReason === 'NO_TOOL_CALL'\n        && (input.error === undefined || input.error === '')\n        && Number.isSafeInteger(input.executionNum) && input.executionNum >= 0 };\n    const call = input.toolCall;\n    if (!Number.isSafeInteger(input.stepIdx) || input.stepIdx < 0 || !call\n      || !['run_command', 'write_to_file', 'write_file', 'replace_file_content', 'multi_replace_file_content'].includes(call.name)\n      || !call.args || typeof call.args !== 'object' || Array.isArray(call.args)\n      || typeof (call.name === 'run_command' ? call.args.CommandLine : call.name === 'write_file' ? call.args.Path : call.args.TargetFile) !== 'string')\n      throw new Error('Antigravity observation tool/step contract is invalid');\n    return { event, cwd: input.cwd, eligible: input.error === undefined || input.error === '' };\n  }\n  return { event, cwd: input.cwd };\n}";

// Exact released .220 context; provenance/restoration only.
export const LEGACY_220_CONTEXT = "function antigravityHookContext(raw, hookId, args) {\n  const input = JSON.parse(String(raw || ''));\n  if (!input || typeof input !== 'object' || Array.isArray(input)\n    || typeof input.conversationId !== 'string' || !input.conversationId.trim())\n    throw new Error('Antigravity hook has no native conversation identity');\n  const event = hookId === 'session-start' && args.length === 1 && args[0] === 'SessionStart' ? 'SessionStart'\n    : hookId === 'decision-gate' && args.length === 2 && args[0] === 'write' && args[1] === 'PreToolUse' ? 'PreToolUse'\n      : hookId === 'session-snapshot' && args.length === 1 && ['Stop', 'PostToolUse'].includes(args[0]) ? args[0] : null;\n  if (!event || (input.hookEventName !== undefined && input.hookEventName !== event)\n    || (input.hook_event_name !== undefined && input.hook_event_name !== event))\n    throw new Error('Unqualified Antigravity hook body/event pair');\n  if (event === 'PreToolUse'\n    && !['write_to_file', 'write_file', 'replace_file_content', 'multi_replace_file_content'].includes(input.toolCall?.name))\n    throw new Error('Unqualified Antigravity write-gate tool');\n  if (['PreToolUse', 'PostToolUse'].includes(event) && input.toolCall?.name === 'write_file') {\n    const write = input.toolCall.args;\n    if (!write || typeof write !== 'object' || Array.isArray(write)\n      || typeof write.Path !== 'string' || !path.isAbsolute(write.Path) || write.Path.includes('\\0')\n      || typeof write.Content !== 'string'\n      || (Object.hasOwn(write, 'Overwrite') && typeof write.Overwrite !== 'boolean')\n      || (Object.hasOwn(write, 'Append') && typeof write.Append !== 'boolean')\n      || (typeof write.Overwrite !== 'boolean' && write.Append !== true)\n      || (write.Overwrite === true && write.Append === true)\n      || !Number.isSafeInteger(input.stepIdx) || input.stepIdx < 0)\n      throw new Error('Antigravity write_file argument/step contract is invalid');\n  }\n  if (typeof input.cwd !== 'string' || !path.isAbsolute(input.cwd) || input.cwd.includes('\\0'))\n    throw new Error('Antigravity hook has no absolute agent cwd');\n  if (hookId === 'session-snapshot') {\n    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(input.conversationId))\n      throw new Error('Antigravity lifecycle conversation identity is invalid');\n    if (event === 'Stop') return { event, cwd: input.cwd,\n      // AGY 1.5.19: continuationActive records earlier continuation in this user turn.\n      // It neither prevents a final idle Stop nor grants permission for another loop.\n      eligible: input.fullyIdle === true && input.terminationReason === 'NO_TOOL_CALL'\n        && (input.error === undefined || input.error === '')\n        && Number.isSafeInteger(input.executionNum) && input.executionNum >= 0 };\n    const call = input.toolCall;\n    if (!Number.isSafeInteger(input.stepIdx) || input.stepIdx < 0 || !call\n      || !['run_command', 'write_to_file', 'write_file', 'replace_file_content', 'multi_replace_file_content'].includes(call.name)\n      || !call.args || typeof call.args !== 'object' || Array.isArray(call.args)\n      || typeof (call.name === 'run_command' ? call.args.CommandLine : call.name === 'write_file' ? call.args.Path : call.args.TargetFile) !== 'string')\n      throw new Error('Antigravity observation tool/step contract is invalid');\n    return { event, cwd: input.cwd, eligible: input.error === undefined || input.error === '' };\n  }\n  return { event, cwd: input.cwd };\n}";

// Exact reader emitted through .224, retained for owned inverse/replay only.
export const LEGACY_224_TURN_LINES = "function antigravityTurnLines(lines) {\n  let bytes = 0, lastStep = -1, boundary = -1, last = null;\n  for (const line of lines) {\n    if (!String(line).trim()) continue;\n    bytes += Buffer.byteLength(String(line));\n    if (bytes > 2 * 1024 * 1024) throw Error('Antigravity transcript exceeds bounded evidence');\n    let row;\n    try { row = JSON.parse(line); } catch { throw Error('Antigravity transcript has a malformed record'); }\n    if (!row || !Number.isSafeInteger(row.step_index) || row.step_index < 0 || row.step_index <= lastStep)\n      throw Error('Antigravity transcript step order is unqualified');\n    lastStep = row.step_index;\n    if (row.source === 'USER_EXPLICIT' && row.type === 'USER_INPUT' && row.status === 'DONE') boundary = lastStep;\n    last = row;\n  }\n  if (boundary < 0 || !last || last.step_index <= boundary || last.source !== 'MODEL'\n    || last.type !== 'PLANNER_RESPONSE' || last.status !== 'DONE' || typeof last.content !== 'string')\n    throw Error('Antigravity transcript has no qualified public closing response');\n  // No user/system text, thinking, tool results or inferred actions enter the projection.\n  return [JSON.stringify({ type: 'assistant', message: { role: 'assistant', content: last.content } })];\n}";

// Exact order-only candidate 5bb62654, retained for owned inverse/replay.
export const LEGACY_ORDERED_TURN_LINES = "function antigravityTurnLines(lines) {\n  let bytes = 0, lastStep = -1, maxStep = -1, boundary = -1, ordered = true, last = null;\n  for (const line of lines) {\n    if (!String(line).trim()) continue;\n    bytes += Buffer.byteLength(String(line));\n    if (bytes > 2 * 1024 * 1024) throw Error('Antigravity transcript exceeds bounded evidence');\n    let row;\n    try { row = JSON.parse(line); } catch { throw Error('Antigravity transcript has a malformed record'); }\n    if (!row || !Number.isSafeInteger(row.step_index) || row.step_index < 0)\n      throw Error('Antigravity transcript step order is unqualified');\n    if (row.source === 'USER_EXPLICIT' && row.type === 'USER_INPUT' && row.status === 'DONE') {\n      // The current turn starts at the latest explicit user boundary, which must\n      // be newer than all retained history. Earlier ordering is not this turn's outcome.\n      boundary = row.step_index;\n      ordered = boundary > maxStep;\n    } else if (boundary >= 0 && row.step_index <= lastStep) ordered = false;\n    maxStep = Math.max(maxStep, row.step_index);\n    lastStep = row.step_index;\n    last = row;\n  }\n  if (!ordered) throw Error('Antigravity transcript step order is unqualified');\n  if (boundary < 0 || !last || last.step_index <= boundary || last.source !== 'MODEL'\n    || last.type !== 'PLANNER_RESPONSE' || last.status !== 'DONE' || typeof last.content !== 'string')\n    throw Error('Antigravity transcript has no qualified public closing response');\n  // No user/system text, thinking, tool results or inferred actions enter the projection.\n  return [JSON.stringify({ type: 'assistant', message: { role: 'assistant', content: last.content } })];\n}";

// Exact pre-stream .224 capture/snapshot composition.
export const LEGACY_224_CAPTURE_SPECS = [
  {
    "relative": "scripts/turn-outcome-capture.mjs",
    "edits": [
      [
        "antigravity-reader-import",
        "import { nativeTurnLines } from './native-turn-transcript.mjs';",
        "// ruflo-source-patch (stuinfla/ruvnet-brain#563): use the existing bounded reader only after native consent.\nimport { antigravityHookContext } from './hook-input.mjs';\nimport { antigravityTranscriptIdentity, verifyAntigravityTranscript } from './native-turn-transcript.mjs';\nimport { nativeTurnLines } from './native-turn-transcript.mjs';"
      ],
      [
        "antigravity-distill-event",
        "export function launchDetached(steps, { receipts, brainHome, projectDir, env = process.env }) {",
        "export function launchDetached(steps, { receipts, brainHome, projectDir, env = process.env, event } = {}) {"
      ],
      [
        "antigravity-distill-job",
        "JSON.stringify({ steps, receipts })",
        "JSON.stringify({ steps, receipts, ...(event === 'Stop' ? { event } : {}) })"
      ],
      [
        "antigravity-distill-launch-error",
        "  child.unref();\n  return { launched: true, pid: child.pid };",
        "  if (event === 'Stop') child.on('error', error => recordHookFailure({ hook: 'turn-distill', event,\n    error: 'native distillation child error: ' + (error.code || 'spawn'),\n    ...failureScope({ project: projectDir }), ...validFailureScope(steps[0]?.failureScope) }, { brainHome }));\n  child.unref();\n  return { launched: true, pid: child.pid };"
      ],
      [
        "antigravity-distill-after-receipt",
        "    const detached = steps.filter((item) => item.kind !== 'store');",
        "    if (host === 'antigravity' && event === 'Stop' && report.recorded === true\n      && report.receipt?.verified === true && !report.pending && report.alreadyRecorded !== true\n      && antigravityHookContext(JSON.stringify(payload), 'session-snapshot', [event]).eligible) {\n      if (!fs.existsSync(db)) report.distill = { queued: false, skipped: 'no memory db to distill yet' };\n      else {\n        const step = { ...binding, kind: 'distill', ruflo, sessionHash,\n          args: ['memory', 'distill', 'run', '--db', db, '--namespace', TURN_NAMESPACE, '--max-entries', '500'] };\n        try {\n          report.launch = launch([step], { receipts, brainHome, projectDir: binding.projectDir, env, event });\n          report.distill = report.launch?.launched === true ? { queued: true, db }\n            : { queued: false, skipped: 'native distillation launch not confirmed' };\n        } catch (error) {\n          report.distill = { queued: false, skipped: 'native distillation launch failed; no retry' };\n          recordHookFailure({ hook: 'turn-distill', event, error: report.distill.skipped,\n            ...failureScope({ project: projectRoot, store: db, session: payload.session_id }) }, { brainHome });\n        }\n      }\n    }\n    const detached = steps.filter((item) => item.kind !== 'store');"
      ],
      [
        "antigravity-reader-descriptor",
        "function readTail(file, bytes = TRANSCRIPT_TAIL_BYTES) {\n  const handle = fs.openSync(file, 'r');",
        "function readTail(file, bytes = TRANSCRIPT_TAIL_BYTES, identity = null) {\n  const handle = fs.openSync(file, identity ? fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW : 'r');"
      ],
      [
        "antigravity-reader-before",
        "\n    const size = stat.size;",
        "\n    if (identity) verifyAntigravityTranscript(identity, stat);\n    const size = stat.size;"
      ],
      [
        "antigravity-reader-after",
        "\n    fs.readSync(handle, buf, 0, buf.length, offset);",
        "\n    const read = fs.readSync(handle, buf, 0, buf.length, offset);\n    if (identity) {\n      if (read !== buf.length) throw Error('Antigravity transcript read was incomplete');\n      verifyAntigravityTranscript(identity, fs.fstatSync(handle));\n    }"
      ],
      [
        "antigravity-settled-identity",
        "export function readSettledTranscript(file, { stableMs = 400, maxMs = 2000, sleep } = {}) {",
        "export function readSettledTranscript(file, { stableMs = 400, maxMs = 2000, sleep, identity = null } = {}) {"
      ],
      [
        "antigravity-settled-read",
        "  return readTail(file);",
        "  return readTail(file, TRANSCRIPT_TAIL_BYTES, identity);"
      ],
      [
        "antigravity-no-fallback",
        "    const message = typeof payload.last_assistant_message === 'string' ? payload.last_assistant_message.trim() : '';",
        "    const message = host !== 'antigravity' && typeof payload.last_assistant_message === 'string' ? payload.last_assistant_message.trim() : '';"
      ],
      [
        "antigravity-capture",
        "    if (typeof payload.transcript_path === 'string' && payload.transcript_path) {",
        "    if (host === 'antigravity') {\n      try {\n        const identity = antigravityTranscriptIdentity(payload, home);\n        turn = claudeTurn(nativeTurnLines(readTranscript(identity.file, { maxMs: 0, identity }), host), host);\n      } catch {\n        return { ...report, refused: true, skipped: loud('Antigravity transcript identity or closing outcome unqualified', db) };\n      }\n    }\n    if (host !== 'antigravity' && typeof payload.transcript_path === 'string' && payload.transcript_path) {"
      ]
    ],
    "requiresCurrent": true
  },
  {
    "relative": "scripts/session-snapshot-hook.mjs",
    "edits": [
      [
        "antigravity-lifecycle-import",
        "import { resolveTurnDb, captureTurnOutcome } from './turn-outcome-capture.mjs';",
        "import { resolveTurnDb, captureTurnOutcome } from './turn-outcome-capture.mjs';\n// ruflo-source-patch (stuinfla/ruvnet-brain#563): actual Stop reuses native capture, distillation and checkpoint owners.\nimport { antigravityHookContext } from './hook-input.mjs';"
      ],
      [
        "antigravity-lifecycle-eligibility",
        "  const host = env.RUVNET_HOOK_HOST || 'claude';",
        "  const host = env.RUVNET_HOOK_HOST || 'claude';\n  if (host === 'antigravity') {\n    const native = antigravityHookContext(JSON.stringify(payload), 'session-snapshot', [event]);\n    if (!native.eligible) return { skipped: 'Antigravity event does not certify a completed operation' };\n  }"
      ],
      [
        "antigravity-stop-checkpoint",
        "  if (event === 'Stop') return { turn };",
        "  if (event === 'Stop') {\n    if (host !== 'antigravity' || turn.recorded !== true || turn.receipt?.verified !== true\n      || turn.pending || turn.alreadyRecorded === true) return { turn };\n    const brainHome = env.RUVNET_BRAIN_HOME || path.join(os.homedir(), '.cache', 'ruvnet-brain');\n    let learningDistill = { queued: false };\n    try {\n      const { learningContext } = await import('./runtime-preferences.mjs');\n      const context = learningContext({ env, cwd: projectDir });\n      if (context.enabled) {\n        const { detachLearning } = await import('./learn-capture.mjs');\n        const queued = detachLearning('--distill', { env, brainHome, cwd: projectDir, event,\n          correlation: failureScope({ project: projectDir, session: payload.session_id }) }) === true;\n        learningDistill = { queued, scope: context.scope };\n      } else learningDistill.skipped = context.disabledReason;\n    } catch {\n      learningDistill.skipped = 'native observation distillation launch failed; no retry';\n      recordHookFailure({ hook: 'learn-distill', event, error: learningDistill.skipped,\n        ...failureScope({ project: projectDir, session: payload.session_id }) }, { brainHome });\n    }\n    if (deadlineAt - Date.now() < CHECKPOINT_NEED_MS) {\n      recordHookFailure({ hook: 'checkpoint', event, error: 'Stop checkpoint not started: hook budget too small',\n        ...failureScope({ project: projectDir, session: payload.session_id }) }, { brainHome });\n      return { turn, learningDistill, checkpoint: { stored: false, skipped: 'hook budget too small; checkpoint not started' } };\n    }\n    return { turn, learningDistill, checkpoint: await checkpointNow({ projectDir, event, payload, env, deadlineAt, brainHome }) };\n  }"
      ],
      [
        "antigravity-visible-throw",
        "    process.stderr.write(`[session-snapshot] ${error?.message}\\n`);",
        "    if (process.env.RUVNET_HOOK_HOST === 'antigravity') process.exitCode = 1;\n    process.stderr.write(`[session-snapshot] ${error?.message}\\n`);"
      ],
      [
        "antigravity-visible-refusal",
        "    runLifecycleBoundary(event, payload).catch(",
        "    runLifecycleBoundary(event, payload).then(result => {\n      if (process.env.RUVNET_HOOK_HOST === 'antigravity' && result.turn?.refused) {\n        process.stderr.write('[session-snapshot] Antigravity transcript capture refused\\n');\n        process.exitCode = 1;\n      }\n    }).catch("
      ]
    ],
    "requiresCurrent": true
  }
];
