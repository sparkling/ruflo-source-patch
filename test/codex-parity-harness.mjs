// Structure-neutral checks for the focused Codex/Ruflo harness.

import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { discoverProjectSurface, parseEvents, consumerAccepted } from '../scripts/codex-parity-check.mjs';

const scratchBase = process.platform === 'darwin'
  ? path.join(os.homedir(), 'Library', 'Caches', 'project-scratch')
  : path.join(os.homedir(), '.cache', 'project-scratch');
fs.mkdirSync(scratchBase, { recursive: true, mode: 0o700 });
const root = fs.mkdtempSync(path.join(scratchBase, 'codex-parity-harness-'));

try {
  fs.mkdirSync(path.join(root, '.codex'), { recursive: true });
  fs.mkdirSync(path.join(root, '.claude-flow'), { recursive: true });
  fs.writeFileSync(path.join(root, '.codex', 'config.toml'), '# project config\n');
  fs.writeFileSync(path.join(root, '.codex', 'hooks.json'), '{"hooks":{"SessionStart":[]}}\n');
  const codexHome = path.join(root, 'codex-home');
  fs.mkdirSync(codexHome, { recursive: true });
  fs.writeFileSync(path.join(codexHome, 'config.toml'),
    '[plugins."ruflo-core@ruflo"]\nenabled = true\n[plugins."ruvnet-brain@ruvnet-brain"]\nenabled = true\n');
  fs.writeFileSync(path.join(codexHome, 'hooks.json'),
    '{"hooks":{"SessionStart":[],"PostToolUse":[]}}\n');

  const surface = discoverProjectSurface(root, { codexHome });
  assert.deepEqual(surface.projectSurfaces.sort(), ['.claude-flow', '.codex/config.toml', '.codex/hooks.json']);
  assert.deepEqual(surface.globalSurfaces.sort(), ['config.toml', 'hooks.json']);
  assert.deepEqual(surface.rufloPlugins, ['ruflo-core@ruflo', 'ruvnet-brain@ruvnet-brain']);
  assert.deepEqual(surface.codexHookEvents, ['PostToolUse', 'SessionStart']);
  assert.equal(surface.gitRoot, null);

  const bareRoot = path.join(root, 'bare-project');
  fs.mkdirSync(bareRoot);
  const bareSurface = discoverProjectSurface(bareRoot, { codexHome });
  assert.deepEqual(bareSurface.projectSurfaces, []);
  assert.equal(bareSurface.gitRoot, null);

  const events = parseEvents('{"type":"thread.started"}\nnot-json\n{"type":"turn.started"}\n{"type":"turn.completed"}\n');
  assert.equal(events.length, 3);
  assert.equal(consumerAccepted(events, 0), true);
  assert.equal(consumerAccepted(events, 1), false);
  assert.equal(consumerAccepted(parseEvents(
    '{"type":"thread.started"}\n{"type":"item.completed","item":{"type":"error","severity":"warning","message":"advisory"}}\n'
      + '{"type":"turn.started"}\n{"type":"turn.completed"}\n',
  ), 0), true);
  assert.equal(consumerAccepted(parseEvents(
    '{"type":"thread.started"}\n{"type":"turn.started"}\n'
      + '{"type":"item.completed","item":{"type":"mcp_tool_call","status":"failed","error":{"message":"refused"}}}\n'
      + '{"type":"turn.completed"}\n',
  ), 0), false);
  console.log('  ✓ structure-neutral discovery and consumer acceptance');
} finally {
  fs.rmSync(root, { recursive: true, force: true });
}
