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
      const name = names[call.name] || call.name;
      out.push(message('assistant', [{ type: 'tool_use', id: call.id, name, input: call.args || {} }]));
      if (!['success', 'error', 'cancelled'].includes(call.status)) continue;
      const parts = Array.isArray(call.result) ? call.result : [];
      const result = parts.map(p => p.functionResponse?.response).filter(Boolean);
      const failed = call.status !== 'success' || result.some(v => v.error || v.isError === true);
      out.push(message('user', [{ type: 'tool_result', tool_use_id: call.id,
        status: call.status === 'success' ? 'completed' : call.status, is_error: failed,
        content: result.map(v => stringify(v.output ?? v)).join('\n') }]));
    }
  }
  return out;
}
