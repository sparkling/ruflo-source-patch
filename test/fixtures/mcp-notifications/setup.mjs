import fs from 'node:fs';
import path from 'node:path';

// Exercise the real protocol/dispatch code without importing any managed store,
// policy configuration, provider or tool implementation. Stubs are explicit.
export function setup(root, sources) {
  const put = (name, text) => {
    const file = path.join(root, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
  };
  put('package.json', JSON.stringify({ name: '@claude-flow/cli', version: '3.80.8', type: 'module' }));
  for (const [name, text] of Object.entries(sources)) put(name, text);
  put('dist/src/mcp-client.js', `export const listMCPTools = () => [];
export const hasTool = () => false;
export const callMCPTool = () => { throw Error('fixture must not dispatch tools'); };
export const rspMemoryOwner = { projectInventoryTools: x => x, close: async () => {} };
`);
  put('dist/src/mcp-tools/policy-enforcer.js', `export const isPolicyEnforcementEnabled = () => { throw Error('fixture must not dispatch tools'); };
export const loadMcpPolicy = () => { throw Error('fixture must not load policy'); };
export const evaluateToolCall = () => { throw Error('fixture must not evaluate tools'); };
`);
  return root;
}
