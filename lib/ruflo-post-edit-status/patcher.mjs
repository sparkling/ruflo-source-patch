// Ruflo #5470. Keep the edit outcome separate from the CLI recorder's status.
import { createHash } from 'node:crypto';
import { discover as discoverCli } from '../cwd/package-discovery.mjs';

export const NAME = 'ruflo-post-edit-status';
const marker = 'ruflo-source-patch (#5470)';
const digest = '1579859890e001333704ceba708ea5762a20f01dd0d748436bc3fc9349366058';
const start = 'const postEditCommand = {';
const end = '\n};\n';
const original = `            const mcpFailed = result && result.success === false;
            const mcpError = result?.error;
            if (ctx.flags.format === 'json') {
                output.printJson(result);`;
const replacement = `            // ${marker} — success describes the edit. A bridge write has a separate receipt.
            const feedback = result?.feedback;
            const recorded = result?.recorded === true && !('error' in result)
                && result.filePath === filePath && typeof success === 'boolean' && result.success === success
                && feedback?.recorded === true && feedback.stored === true
                && Number.isSafeInteger(feedback.updates) && feedback.updates > 0
                && typeof feedback.controller === 'string' && feedback.controller.split('+').pop() === 'bridge-store';
            const mcpFailed = !recorded;
            const mcpError = result?.error || 'Edit feedback recording unconfirmed';
            if (ctx.flags.format === 'json') {
                output.printJson(mcpFailed ? { ...result, error: mcpError } : result);`;

const once = (source, token) => source.split(token).length === 2;
function qualified(source) {
  if (!once(source, start)) return false;
  const at = source.indexOf(start), last = source.indexOf(end, at);
  return last > at && createHash('sha256').update(source.slice(at, last + end.length)).digest('hex') === digest;
}
export const hasPatch = source => source.includes(marker);
export const isPatched = source => once(source, marker) && once(source, replacement)
  && qualified(source.replace(replacement, original));
export function patchSource(source) {
  const keep = missing => ({ next: source, applied: [], missing });
  if (isPatched(source)) return keep([]);
  if (hasPatch(source) || !qualified(source)) return keep([NAME]);
  const at = source.indexOf(start);
  const next = source.slice(0, at) + source.slice(at).replace(original, replacement);
  return isPatched(next) ? { next, applied: [NAME], missing: [] } : keep([NAME]);
}
export const reverse = source => isPatched(source) ? source.replace(replacement, original) : source;
export const discover = () => discoverCli(['@claude-flow', 'cli', 'dist', 'src', 'commands', 'hooks.js']);
export const descriptor = { name: NAME, missingIsIncomplete: true, discover, patchSource, reverse, hasPatch, isPatched };
