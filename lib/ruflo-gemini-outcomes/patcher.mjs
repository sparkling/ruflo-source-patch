// Ruflo #4127: Gemini AfterTool includes failed commands and edits too.
import fs from 'node:fs';
import path from 'node:path';
import { discover as hookManifests } from '../hook-failure-log/patcher.mjs';
export const NAME = 'ruflo-gemini-outcomes';
export const MARKER = 'ruflo-source-patch (ruvnet/ruflo#4127 Gemini)';
export const FROM = '    return trimmed ? JSON.parse(trimmed) : {};';
export const TO = `    // ${MARKER}: preserve native outcome semantics before existing CLI dispatch.
    const event = trimmed ? JSON.parse(trimmed) : {};
    if (event?.hook_event_name !== 'AfterTool') return event;
    const response = event.tool_response || {};
    const match = event.tool_name === 'run_shell_command' && typeof response.returnDisplay === 'string'
      ? /^Command exited with code: (-?\\d+)$/.exec(response.returnDisplay) : null;
    const exit = match ? Number(match[1]) : response.exit_code ?? response.exitCode;
    const failed = Boolean(event.error || response.error || response.isError || response.is_error
      || response.interrupted || response.signal || response.success === false
      || (Number.isInteger(exit) && exit !== 0));
    return { ...event, hook_event_name: failed ? 'PostToolUseFailure' : 'PostToolUse',
      tool_response: { ...response, ...(Number.isInteger(exit) ? { exit_code: exit } : {}) },
      ...(failed ? { error: Number.isInteger(exit) && exit > 0 ? 'Exit code ' + exit : 'Native Gemini tool failed' } : {}) };`;
const count = (s, value) => s.split(value).length - 1;
export const hasPatch = s => s.includes(MARKER);
export const isPatched = s => count(s, TO) === 1;
export function patchSource(s) {
  if (isPatched(s)) return { next: s, applied: [], missing: [] };
  if (hasPatch(s) || count(s, FROM) !== 1 || count(s, 'function parseEventJson(stdinData) {') !== 1)
    return { next: s, applied: [], missing: ['native Ruflo hook event parser'] };
  return { next: s.replace(FROM, () => TO), applied: [NAME], missing: [] };
}
export const reverse = s => s.replace(TO, () => FROM);
export function discover() {
  const files = new Set();
  for (const manifest of hookManifests()) {
    const root = path.dirname(path.dirname(manifest));
    try {
      if (JSON.parse(fs.readFileSync(path.join(root, '.claude-plugin/plugin.json'), 'utf8')).name !== 'ruflo-core') continue;
      const file = path.join(root, 'scripts/ruflo-hook.cjs');
      if (fs.lstatSync(file).isFile() && !fs.lstatSync(file).isSymbolicLink()) files.add(file);
    } catch { /* This is not an installed native Ruflo core command hook. */ }
  }
  return [...files];
}
export const descriptor = { name: NAME, atomic: true, missingIsIncomplete: true,
  discover, patchSource, hasPatch, isPatched, reverse };
