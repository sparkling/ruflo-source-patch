// Brain #563: native hook data/JSON boundaries only; no client or lifecycle runner.
import path from 'node:path';

export function isAntigravityEvent(event) {
  return Boolean(event && typeof event === 'object' && !Array.isArray(event)
    && typeof event.conversationId === 'string' && event.conversationId.trim()
    && (typeof event.cwd === 'string' || Array.isArray(event.workspacePaths)
      || typeof event.artifactDirectoryPath === 'string'));
}

export function normalizeAntigravityEvent(event) {
  const out = { ...event, host: 'antigravity', session_id: event.conversationId };
  if (typeof event.hookEventName === 'string') out.hook_event_name = event.hookEventName;
  if (typeof event.lastUserInput === 'string') out.prompt = event.lastUserInput;
  // transcriptPath is retained raw. Its native format is not a Claude transcript.
  // Stop idle/error/continuation fields are retained without inventing a completed turn.
  const call = event.toolCall;
  if (call && typeof call === 'object' && !Array.isArray(call)) {
    const names = { run_command: 'Bash', view_file: 'Read', write_to_file: 'Write', write_file: 'Write',
      replace_file_content: 'Edit', multi_replace_file_content: 'MultiEdit' };
    if (typeof call.name === 'string') {
      out.tool_name = Object.prototype.hasOwnProperty.call(names, call.name) ? names[call.name] : call.name;
      if (out.tool_name !== call.name) out.host_tool_name = call.name;
    }
    if (typeof call.id === 'string') out.tool_use_id = call.id;
    if (call.args && typeof call.args === 'object' && !Array.isArray(call.args)) {
      const args = call.args;
      out.tool_input = { ...args };
      const set = (key, value) => { if (typeof value === 'string') out.tool_input[key] = value; };
      if (call.name === 'run_command') set('command', args.CommandLine);
      if (call.name === 'view_file') set('file_path', args.AbsolutePath);
      if (['write_to_file', 'replace_file_content', 'multi_replace_file_content'].includes(call.name))
        set('file_path', args.TargetFile);
      if (call.name === 'write_to_file') set('content', args.CodeContent);
      if (call.name === 'write_file') { set('file_path', args.Path); set('content', args.Content); }
      if (call.name === 'replace_file_content') {
        set('old_string', args.TargetContent); set('new_string', args.ReplacementContent);
      }
    }
    if (typeof event.error === 'string' && event.error.trim())
      out.tool_response = { ...(out.tool_response && typeof out.tool_response === 'object' ? out.tool_response : {}),
        error: event.error, is_error: true, isError: true };
  }
  // No result body or success/exit-code receipt is synthesized from an empty error.
  return out;
}

// Used inside Brain's existing dispatcher. The registration supplies the documented event
// when a host envelope omits hookEventName; an explicit conflicting event is refused.
export function antigravityHookContext(raw, hookId, args) {
  const input = JSON.parse(String(raw || ''));
  if (!input || typeof input !== 'object' || Array.isArray(input)
    || typeof input.conversationId !== 'string' || !input.conversationId.trim())
    throw new Error('Antigravity hook has no native conversation identity');
  const event = hookId === 'session-start' && args.length === 1 && args[0] === 'SessionStart' ? 'SessionStart'
    : hookId === 'decision-gate' && args.length === 2 && args[0] === 'write' && args[1] === 'PreToolUse' ? 'PreToolUse'
      : hookId === 'session-snapshot' && args.length === 1 && ['Stop', 'PostToolUse'].includes(args[0]) ? args[0] : null;
  if (!event || (input.hookEventName !== undefined && input.hookEventName !== event)
    || (input.hook_event_name !== undefined && input.hook_event_name !== event))
    throw new Error('Unqualified Antigravity hook body/event pair');
  if (event === 'PreToolUse'
    && !['write_to_file', 'write_file', 'replace_file_content', 'multi_replace_file_content'].includes(input.toolCall?.name))
    throw new Error('Unqualified Antigravity write-gate tool');
  if (['PreToolUse', 'PostToolUse'].includes(event) && input.toolCall?.name === 'write_file') {
    const write = input.toolCall.args;
    if (!write || typeof write !== 'object' || Array.isArray(write)
      || typeof write.Path !== 'string' || !path.isAbsolute(write.Path) || write.Path.includes('\0')
      || typeof write.Content !== 'string'
      || (Object.hasOwn(write, 'Overwrite') && typeof write.Overwrite !== 'boolean')
      || (Object.hasOwn(write, 'Append') && typeof write.Append !== 'boolean')
      || (typeof write.Overwrite !== 'boolean' && write.Append !== true)
      || (write.Overwrite === true && write.Append === true)
      || !Number.isSafeInteger(input.stepIdx) || input.stepIdx < 0)
      throw new Error('Antigravity write_file argument/step contract is invalid');
  }
  if (typeof input.cwd !== 'string' || !path.isAbsolute(input.cwd) || input.cwd.includes('\0'))
    throw new Error('Antigravity hook has no absolute agent cwd');
  if (hookId === 'session-snapshot') {
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(input.conversationId))
      throw new Error('Antigravity lifecycle conversation identity is invalid');
    if (event === 'Stop') return { event, cwd: input.cwd,
      // AGY 1.5.19: continuationActive records earlier continuation in this user turn.
      // It neither prevents a final idle Stop nor grants permission for another loop.
      eligible: input.fullyIdle === true && input.terminationReason === 'NO_TOOL_CALL'
        && (input.error === undefined || input.error === '')
        && Number.isSafeInteger(input.executionNum) && input.executionNum >= 0 };
    const call = input.toolCall;
    if (!Number.isSafeInteger(input.stepIdx) || input.stepIdx < 0 || !call
      || !['run_command', 'write_to_file', 'write_file', 'replace_file_content', 'multi_replace_file_content'].includes(call.name)
      || !call.args || typeof call.args !== 'object' || Array.isArray(call.args)
      || typeof (call.name === 'run_command' ? call.args.CommandLine : call.name === 'write_file' ? call.args.Path : call.args.TargetFile) !== 'string')
      throw new Error('Antigravity observation tool/step contract is invalid');
    return { event, cwd: input.cwd, eligible: input.error === undefined || input.error === '' };
  }
  return { event, cwd: input.cwd };
}

// Qualified bodies use native output contracts. Stop permission is not a persistence receipt;
// existing capture/checkpoint diagnostics and exact native readbacks remain authoritative.
// A gate refusal becomes a native JSON deny, never an approval override.
export function antigravityHookOutput(result, hookId, event) {
  if (hookId === 'session-snapshot') {
    if (result.error || result.signal || result.status !== 0) return { stdout: result.stdout, code: result.status || 1 };
    if (!['Stop', 'PostToolUse'].includes(event)) return { stdout: Buffer.alloc(0), code: 1 };
    return { stdout: Buffer.from(JSON.stringify(event === 'Stop' ? { decision: 'stop' } : {}) + '\n'), code: 0 };
  }
  if (result.error || result.signal || (result.status !== 0 && result.status !== 2))
    return { stdout: result.stdout, code: result.status ?? 1 };
  const text = String(result.stdout || '');
  let value;
  try { value = JSON.parse(text); } catch { /* the existing startup body emits context text */ }
  const context = typeof value?.hookSpecificOutput?.additionalContext === 'string'
    ? value.hookSpecificOutput.additionalContext : text;
  let output;
  if (hookId === 'session-start' && result.status === 0)
    output = context ? { injectSteps: [{ systemMessage: { systemMessage: context } }] } : {};
  else if (hookId === 'decision-gate') {
    const reason = result.status === 2 ? String(result.stderr || '').trim() || 'RuvNet Brain refused this write.' : context;
    output = { decision: result.status === 2 ? 'deny' : 'allow', ...(reason ? { reason } : {}) };
  } else return { stdout: result.stdout, code: result.status };
  return { stdout: Buffer.from(JSON.stringify(output) + '\n'), code: 0 };
}
