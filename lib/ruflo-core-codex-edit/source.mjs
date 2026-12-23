// Isolated candidate. This transform has no discovery, registration or install side effects.
import { createHash } from 'node:crypto';
export const NAME = 'ruflo-core-codex-edit';
export const MARKER = 'ruflo-source-patch (Codex direct edit receipt)';
const bases = new Set([
  '51c455697e699c30e5aa9af21965712ef673a4765188b2d2b69ca6deea23d347',
  '45eaf19d4c248fecd4b8901e6b4ecc31f05b6c12a1b8a53343757fa56f7796a6',
]);
const sha = s => createHash('sha256').update(s).digest('hex');

// The released formatter rounds in f32, then displays the shortest decimal.
// Duration::MAX rounds to 2^64 as f32. Nine significant digits suffice for binary32.
function releasedWallTime(text) {
  const seconds = Math.fround(Number(text));
  if (seconds > 2 ** 64 || Math.fround(Math.round(Math.fround(seconds * 10)) / 10) !== seconds) return false;
  for (let digits = 1; digits <= 9; digits++) {
    const candidate = Number(seconds.toPrecision(digits));
    if (Math.fround(candidate) === seconds) return String(candidate) === text;
  }
  return false;
}

// Legacy callers need not use compact JSON. Check their original, already parsed wire
// object for repeated member names before trusting a last-wins path. Decode key escapes,
// skip string contents and keep the object scopes separate (including array elements).
function unambiguousPathEdit(event, raw) {
  if (!['PostToolUse', 'PostToolUseFailure'].includes(event.hook_event_name)
    || (event.tool_name !== undefined && typeof event.tool_name !== 'string')
    || /(?:^|__|[.:/])apply[_-]?patch$/i.test(event.tool_name)
    || Object.keys(event).some(k => /^(?:tool[_-]?(?:name|input|response)|hook[_-]?event[_-]?name)$/i.test(k)
      && !['tool_name', 'tool_input', 'tool_response', 'hook_event_name'].includes(k))
    || Object.keys(event.tool_input).some(k => k.toLowerCase() === 'command')) return false;
  // Compare only alternate spellings of the same identity in claimSideEffectEvent.
  // Tool, hook and session IDs have separate meanings and may all be different.
  const file = event.tool_input.file_path ?? event.tool_input.path;
  if (typeof file !== 'string' || !file.trim()) return false;
  if (Object.hasOwn(event.tool_input, 'file_path') && Object.hasOwn(event.tool_input, 'path')
    && event.tool_input.file_path !== event.tool_input.path) return false;
  const { tool_use_id, toolUseId, session_id, sessionId, hook_event_id } = event;
  if ([tool_use_id, toolUseId, session_id, sessionId, hook_event_id]
    .some(id => id !== undefined && (typeof id !== 'string' || !id.trim()))
    || (tool_use_id !== undefined && toolUseId !== undefined && tool_use_id !== toolUseId)
    || (session_id !== undefined && sessionId !== undefined && session_id !== sessionId)) return false;

  // The native failure branch already records false. Do not turn an uncertain
  // completion into either a success or a fabricated failure. Check only the
  // envelope and response, never the contents of the file or the edits.
  if (event.hook_event_name === 'PostToolUse') {
    const response = event.tool_response;
    if (response !== undefined && response !== 'Success. Updated files.'
      && (!response || typeof response !== 'object' || Array.isArray(response))) return false;
    for (const value of [event, response]) {
      if (!value) continue;
      if (value.error || value.signal || value.interrupted || value.is_error || value.isError
        || value.cancelled || value.refused || value.rejected
        || (value.success !== undefined && value.success !== true)
        || (value.status !== undefined && value.status !== 'ok' && value.status !== 0)
        || (value.exit_code !== undefined && value.exit_code !== 0)
        || (value.exitCode !== undefined && value.exitCode !== 0)) return false;
    }
  }

  const scopes = [];
  for (let i = 0; i < raw.length; i++) {
    if (raw[i] === '{') scopes.push(new Set());
    else if (raw[i] === '}') scopes.pop();
    else if (raw[i] === '"') {
      const start = i;
      while (++i < raw.length && raw[i] !== '"') if (raw[i] === '\\') i++;
      let j = i + 1;
      while (j < raw.length && /\s/.test(raw[j])) j++;
      if (raw[j] !== ':') continue;
      const keys = scopes.at(-1), key = JSON.parse(raw.slice(start, i + 1));
      if (!keys || keys.has(key)) return false;
      keys.add(key);
    }
  }
  return true;
}

// Inserted inside Ruflo's existing shim. This reads no target files. It only accepts
// the compact local command envelope and complete result from rust-v0.179.0.
function codexEditEffects(event, stdinData) {
  const keys = new Set(['session_id', 'turn_id', 'agent_id', 'agent_type', 'transcript_path',
    'cwd', 'hook_event_name', 'model', 'permission_mode', 'tool_name', 'tool_input',
    'tool_response', 'tool_use_id', 'tool_target_is_remote']);
  const id = s => typeof s === 'string' && /^[A-Za-z0-9_.:-]+$/.test(s);
  const input = event.tool_input, output = event.tool_response;
  if (event.tool_name !== 'apply_patch' || event.hook_event_name !== 'PostToolUse'
    || event.tool_target_is_remote !== false || event.cwd !== process.cwd()
    || (process.env.CLAUDE_PROJECT_DIR && process.env.CLAUDE_PROJECT_DIR !== event.cwd)
    || ![event.session_id, event.turn_id, event.tool_use_id].every(id)
    || typeof event.model !== 'string' || !event.model.trim()
    || !['default', 'bypassPermissions'].includes(event.permission_mode)
    || !(event.transcript_path === null || typeof event.transcript_path === 'string')
    || ['agent_id', 'agent_type'].some(k => k in event && typeof event[k] !== 'string')
    || !input || typeof input.command !== 'string' || Object.keys(input).length !== 1
    || typeof output !== 'string' || Object.keys(event).some(k => !keys.has(k))
    || Buffer.byteLength(stdinData) > 1024 * 1024 || stdinData.includes('\uFFFD')
    || JSON.stringify(event) !== stdinData) return [];

  // ToolEmitter::finish -> format_exec_output_for_model -> print_summary.
  const header = /^Exit code: 0\nWall time: ((?:0|[1-9]\d{0,19})(?:\.[1-9])?) seconds\nOutput:\nSuccess\. Updated the following files:\n/.exec(output);
  if (!header || !releasedWallTime(header[1]) || input.command.includes('\r') || input.command.includes('\0')) return [];
  const lines = input.command.split('\n');
  if (lines.at(-1) === '') lines.pop();
  if (lines[0] !== '*** Begin Patch' || lines.pop() !== '*** End Patch') return [];

  // Match native slot limits. Reject a guaranteed partial batch before starting it.
  const limit = Math.max(1, Math.min(32, Number.parseInt(envValue(process.env, 'RUFLO_HOOK_MAX_PARALLEL') || '4', 10) || 4));
  const seen = new Set(), groups = { A: [], M: [], D: [] };
  function reserve(file) {
    if (!file || file.length > 4096 || /[^a-zA-Z0-9_./ @+-]/.test(file)) return false;
    const relative = file.startsWith(event.cwd + '/') ? file.slice(event.cwd.length + 1) : file;
    if (relative.startsWith('-') || relative.split('/').some(s => !s || s === '.' || s === '..'
      || s !== s.trim() || s.endsWith('.') || s.length > 255)) return false;
    const key = relative.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }

  let i = 1, count = 0;
  while (i < lines.length) {
    const hunk = /^\*\*\* (Add|Delete|Update) File: (.+)$/.exec(lines[i++]);
    if (!hunk || !reserve(hunk[2]) || ++count > limit) return [];
    let file = hunk[2];
    if (hunk[1] === 'Add') {
      if (!lines[i]?.startsWith('+')) return [];
      while (lines[i]?.startsWith('+')) i++;
      groups.A.push(file);
    } else if (hunk[1] === 'Delete') {
      groups.D.push(file);
    } else {
      const move = '*** Move to: ';
      if (lines[i]?.startsWith(move)) {
        file = lines[i++].slice(move.length);
        if (!reserve(file)) return [];
      }
      let body = false, changed = false;
      while (i < lines.length) {
        const line = lines[i];
        if (line === '@@' || /^@@ .+/.test(line)) {
          if (!body && i > 0 && lines[i - 1].startsWith('@@')) return [];
          body = false;
        } else if (/^[ +\-]/.test(line)) {
          body = true;
          if (line[0] !== ' ') changed = true;
        } else break;
        i++;
      }
      if (!body || (!changed && file === hunk[2])) return [];
      if (lines[i] === '*** End of File') i++;
      groups.M.push(file);
    }
  }
  const files = [], summary = [];
  for (const letter of ['A', 'M', 'D']) {
    for (const file of groups[letter]) {
      files.push(file);
      summary.push(letter + ' ' + file + '\n');
    }
  }
  return count && output.slice(header[0].length) === summary.join('') ? files : [];
}

// #5473. Keep non-edit readers unchanged. Abort on malformed UTF-8 or a read
// failure, including an error after a syntactically complete JSON prefix.
const reader = [
  ['function readStdinRaw() {', 'function readStdinRaw(decoder) {'],
  ["        buf += chunk.slice(0, bytesRead).toString('utf8');\n      } catch {",
   "        buf += decoder ? decoder.decode(chunk.subarray(0, bytesRead), { stream: true })\n"
    + "          : chunk.slice(0, bytesRead).toString('utf8');\n      } catch {\n        if (decoder) return '';"],
  ['    return buf;', '    return decoder ? buf + decoder.decode() : buf;'],
  ['  let stdinData = readStdinRaw();',
   "  let stdinData = readStdinRaw(subcommand === 'post-edit'\n"
    + "    ? new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }) : undefined);\n"
    + "  const editWire = stdinData;"],
];

// #5469. Keep native ownership, deduplication, slot selection and CLI dispatch.
const main = 'function main() {';
const post = "  if (subcommand === 'post-edit') {\n";
const pathLine = '    const file = event?.tool_input?.file_path ?? event?.tool_input?.path;';
const helper = ['// ' + MARKER, releasedWallTime, unambiguousPathEdit, codexEditEffects, ''].join('\n\n');
const branch = [
  "    if (event?.tool_name === 'apply_patch' || Object.hasOwn(event?.tool_input || {}, 'command')) {",
  '      const effects = codexEditEffects(event, stdinData);',
  "      for (const target of effects) invokeCli('post-edit', ['-f', target, '-s', 'true'], '');",
  '      done();',
  '    }',
  pathLine,
  '    if (file && !unambiguousPathEdit(event, editWire)) done();',
].join('\n');
const edits = [...reader, [main, helper + main], [post + pathLine, post + branch]];
export const hasPatch = s => s.includes(MARKER);
const strip = s => edits.reduce((text, [before, after]) => text.replace(after, () => before), s);
export const isPatched = s => hasPatch(s) && edits.every(([, after]) => s.includes(after))
  && bases.has(sha(strip(s)));
export const reverse = s => isPatched(s) ? strip(s) : s;
export function patchSource(s) {
  if (isPatched(s)) return { next: s, applied: [], missing: [] };
  if (!bases.has(sha(s)) || hasPatch(s) || edits.some(([anchor]) => s.split(anchor).length !== 2))
    return { next: s, applied: [], missing: ['verified Core post-edit composition'] };
  const next = edits.reduce((text, [before, after]) => text.replace(before, () => after), s);
  return { next, applied: [NAME], missing: [] };
}
