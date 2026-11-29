// ruflo#954: unhandled JSON-RPC notifications must not receive error responses.
import { discover as discoverCli } from '../cwd/package-discovery.mjs';

export const NAME = 'ruflo-mcp-notifications';
export const MARKER = 'ruflo-source-patch (ruflo#954)';
// The three native stdio dispatchers use these exact indentation variants.
export const edits = [6, 16].map(n => {
  const pad = ' '.repeat(n);
  // Compiled TypeScript uses four-space blocks; the bin entries use two.
  const step = n === 16 ? '    ' : '  ';
  const original = `${pad}default:\n${pad}${step}return {\n${pad}${step}${step}jsonrpc: '2.0',\n${pad}${step}${step}id: message.id,\n${pad}${step}${step}error: { code: -32601, message: \`Method not found: \${message.method}\` },\n${pad}${step}};`;
  const insert = `${pad}${step}// ${MARKER}: no id means no response; preserve falsy request ids.\n${pad}${step}if (message.id === undefined) return null;\n`;
  return { from: original, to: original.replace(`${pad}default:\n`, `${pad}default:\n${insert}`) };
});
const count = (source, text) => source.split(text).length - 1;
export const hasPatch = source => source.includes(MARKER);
export const isPatched = source => count(source, MARKER) === 1
  && edits.filter(e => count(source, e.to) === 1).length === 1
  && edits.every(e => !source.includes(e.from));
export function patchSource(source) {
  if (isPatched(source)) return { next: source, applied: [], missing: [] };
  const matches = edits.filter(e => count(source, e.from) === 1);
  if (hasPatch(source) || matches.length !== 1 || edits.some(e => count(source, e.from) > 1))
    return { next: source, applied: [], missing: ['native unhandled-method response'] };
  return { next: source.replace(matches[0].from, matches[0].to), applied: [NAME], missing: [] };
}
export const reverse = source => isPatched(source)
  ? edits.reduce((s, e) => s.replace(e.to, e.from), source) : source;
export const discover = () => [...new Set([
  ...discoverCli(['@claude-flow', 'cli', 'bin', 'cli.js']),
  ...discoverCli(['@claude-flow', 'cli', 'bin', 'mcp-server.js']),
  ...discoverCli(['@claude-flow', 'cli', 'dist', 'src', 'mcp-server.js']),
])];
// Unknown/native replacements require behavioral qualification before retirement.
export const descriptor = { name: NAME, atomic: true, missingIsIncomplete: true,
  discover, patchSource, hasPatch, isPatched, reverse };
