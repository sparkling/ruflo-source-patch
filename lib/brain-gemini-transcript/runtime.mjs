import path from 'node:path';
// Gemini displays plain hook stdout; model context needs its documented envelope.
export function geminiContextOutput(raw, hookId) {
  const event = { 'session-start': 'SessionStart', 'ground-ruvnet': 'BeforeAgent',
    'unprompted-speech': 'BeforeAgent', 'capacity-aware-parallel-work': 'BeforeAgent' }[hookId];
  if (!event || !raw?.length) return raw;
  const text = Buffer.isBuffer(raw) ? raw.toString('utf8') : String(raw);
  let value;
  try { value = JSON.parse(text); } catch {
    return Buffer.from(JSON.stringify({ hookSpecificOutput: { hookEventName: event, additionalContext: text } }) + '\n');
  }
  if (typeof value?.hookSpecificOutput?.additionalContext !== 'string') return raw;
  return Buffer.from(JSON.stringify({ ...value,
    hookSpecificOutput: { ...value.hookSpecificOutput, hookEventName: event } }) + '\n');
}

// Installed into Brain's existing host-input parser; no separate runtime dispatcher.
export function isGeminiEvent(event, env = process.env) {
  if (!event || typeof event !== 'object' || Array.isArray(event)) return false;
  return ['BeforeAgent', 'BeforeTool', 'AfterTool', 'AfterAgent', 'PreCompress'].includes(event.hook_event_name)
    || env.RUVNET_HOOK_HOST === 'gemini';
}

export function normalizeGeminiEvent(event) {
  const events = { BeforeAgent: 'UserPromptSubmit', BeforeTool: 'PreToolUse',
    AfterTool: 'PostToolUse', AfterAgent: 'Stop', PreCompress: 'PreCompact' };
  const tools = { run_shell_command: 'Bash', write_file: 'Write', replace: 'Edit',
    read_file: 'Read', read_many_files: 'Read', glob: 'Glob', grep_search: 'Grep',
    web_fetch: 'WebFetch', google_web_search: 'WebSearch' };
  const out = { ...event, host: 'gemini', hook_event_name: events[event.hook_event_name] || event.hook_event_name };
  if (typeof event.prompt_response === 'string') out.last_assistant_message = event.prompt_response;
  if (event.hook_event_name === 'PreCompress') out.trigger = event.trigger || 'auto';
  if (typeof event.tool_name === 'string') {
    out.tool_name = tools[event.tool_name] || event.tool_name;
    const context = event.mcp_context;
    if (typeof context?.server_name === 'string' && context.server_name
      && typeof context.tool_name === 'string' && context.tool_name)
      out.tool_name = `mcp__${context.server_name}__${context.tool_name}`;
    if (out.tool_name !== event.tool_name) out.host_tool_name = event.tool_name;
  }
  const file = event.tool_input?.file_path ?? event.tool_input?.path;
  if (['Write', 'Edit'].includes(out.tool_name) && typeof file === 'string'
    && typeof event.cwd === 'string' && path.isAbsolute(event.cwd))
    out.tool_input = { ...event.tool_input, file_path: path.resolve(event.cwd, file) };
  const response = event.tool_response;
  if (response && typeof response === 'object' && !Array.isArray(response)) {
    const body = response.llmContent;
    const exit = event.tool_name === 'run_shell_command' && typeof response.returnDisplay === 'string'
      ? /^Command exited with code: (-?\d+)$/.exec(response.returnDisplay) : null;
    const content = typeof body === 'string' ? [{ type: 'text', text: body.replace(/^<untrusted_context>\n([\s\S]*)\n<\/untrusted_context>$/, '$1') }]
      : Array.isArray(body) ? body.filter(p => typeof p?.text === 'string').map(p => ({ type: 'text', text: p.text })) : null;
    out.tool_response = { ...response,
      ...(content ? { content, stdout: content.map(p => p.text).join('\n') } : {}),
      ...(exit ? { exit_code: Number(exit[1]) } : {}),
      ...(response.error ? { isError: true, is_error: true } : {}) };
  }
  return out;
}

// Gemini CLI 0.71.1 native append-only recording -> Brain's existing turn-reader ABI.
// Source: google-gemini/gemini-cli, chatRecordingService.ts. No memory/storage implementation.
export function geminiTurnLines(lines) {
  const messages = new Map();
  const stringify = value => typeof value === 'string' ? value : JSON.stringify(value ?? '');
  const text = value => typeof value === 'string' ? value : Array.isArray(value)
    ? value.filter(p => typeof p?.text === 'string').map(p => p.text).join('\n') : '';
  const message = (role, content) => JSON.stringify({ type: role, message: { role, content } });
  let bytes = 0;
  for (const line of lines) {
    bytes += Buffer.byteLength(String(line));
    if (bytes > 2 * 1024 * 1024) return []; // No partial transcript can certify complete evidence.
    let r;
    try { r = JSON.parse(line); } catch { if (String(line).trim()) return []; else continue; }
    if (typeof r.$rewindTo === 'string') {
      const ids = [...messages.keys()]; const index = ids.indexOf(r.$rewindTo);
      for (const id of index < 0 ? ids : ids.slice(index)) messages.delete(id);
    } else if (r.$patch) {
      const p = r.$patch;
      for (const update of [p, ...(p.updates || [])]) {
        const old = messages.get(update.id); if (!old) continue;
        if (update.content !== undefined) old.content = update.content;
        for (const change of update.toolCalls || []) {
          const call = old.toolCalls?.find(c => c.id === change.id);
          if (call && 'result' in change) call.result = change.result;
        }
      }
      for (const id of p.removeIds || []) messages.delete(id);
      if (p.orderIds) {
        const ordered = new Map();
        for (const id of p.orderIds) if (messages.has(id)) ordered.set(id, messages.get(id));
        for (const [id, value] of messages) if (!ordered.has(id)) ordered.set(id, value);
        messages.clear(); for (const [id, value] of ordered) messages.set(id, value);
      }
    } else if (typeof r.id === 'string' && ['user', 'gemini'].includes(r.type)) messages.set(r.id, r);
  }
  const out = [];
  const names = { run_shell_command: 'Bash', write_file: 'Write', replace: 'Edit', read_file: 'Read',
    read_many_files: 'Read', glob: 'Glob', grep_search: 'Grep', web_fetch: 'WebFetch', google_web_search: 'WebSearch' };
  for (const r of messages.values()) {
    // Native user functionResponse records repeat the tool's result; they are not new user turns.
    const content = text(r.content);
    if (content) out.push(message(r.type === 'gemini' ? 'assistant' : 'user', content));
    for (const call of r.toolCalls || []) {
      if (typeof call.id !== 'string' || typeof call.name !== 'string') continue;
      // Keep native MCP names intact: underscores do not unambiguously delimit server/tool IDs.
      const name = call.name === 'mcp_ruvnet-brain_search_ruvnet' ? 'mcp__ruvnet-brain__search_ruvnet' : names[call.name] || call.name;
      out.push(message('assistant', [{ type: 'tool_use', id: call.id, name, input: call.args || {} }]));
      if (!['success', 'error', 'cancelled'].includes(call.status)) continue;
      const parts = Array.isArray(call.result) ? call.result : [];
      const result = parts.map(p => p.functionResponse?.response).filter(Boolean);
      const exit = call.name === 'run_shell_command' && typeof call.resultDisplay === 'string'
        ? /^Command exited with code: (-?\d+)$/.exec(call.resultDisplay) : null;
      const failed = call.status !== 'success' || result.some(v => v.error || v.isError === true)
        || (exit !== null && Number(exit[1]) !== 0);
      out.push(message('user', [{ type: 'tool_result', tool_use_id: call.id,
        status: call.status === 'success' ? 'completed' : call.status, is_error: failed,
        ...(exit ? { exit_code: Number(exit[1]) } : {}),
        content: result.map(v => stringify(v.output ?? v).replace(/^<untrusted_context>\n([\s\S]*)\n<\/untrusted_context>$/, '$1')).join('\n') }]));
    }
  }
  return out;
}
