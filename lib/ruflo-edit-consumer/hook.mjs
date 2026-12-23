#!/usr/bin/env node
// Trusted project UserPromptSubmit command. The host fixes all five arguments.
// No discovery, shell interpolation, client settings, prompt logs or second store.
import { lstatSync, readFileSync, realpathSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { nextPrompt } from './index.mjs';
import { requireProof, sha } from './private.mjs';

async function main() {
  const [root, state, git, client, expected, ...extra] = process.argv.slice(2);
  requireProof(!extra.length && expected);
  const chunks = [];
  let size = 0;
  for await (const part of process.stdin) {
    size += part.length;
    requireProof(size <= 1024 * 1024);
    chunks.push(part);
  }
  const wire = new TextDecoder('utf8', { fatal: true }).decode(Buffer.concat(chunks)).trim();
  const event = JSON.parse(wire);
  // The compact Codex envelope rules out ambiguous repeated identity fields.
  requireProof(JSON.stringify(event) === wire && typeof event.prompt === 'string');
  const { hook_event_name, session_id, turn_id, agent_id } = event;
  const cwd = event.cwd === process.cwd() ? event.cwd : null;
  requireProof(!['sessionId','turnId','agentId','cancelled','refused','error'].some(k => k in event));
  let native;
  const invoke = async (name, args) => {
    if (!native) {
      requireProof(client.endsWith('/dist/src/mcp-client.js') && realpathSync(client) === client &&
        !client.startsWith(root + '/') && lstatSync(client).isFile() && sha(readFileSync(client)) === expected);
      native = await import(pathToFileURL(client).href);
      requireProof(native.rspMemoryOwner?.configured() === true && typeof native.callMCPTool === 'function');
    }
    return native.callMCPTool(name, args);
  };
  return nextPrompt({ root, state, git }, { hook_event_name, cwd, session_id, turn_id, agent_id, prompt: '' }, invoke);
}

// No exception text, diagnostics, model instructions, permissions or raw input on stdout.
const output = await main().catch(() => ({}));
process.stdout.write(JSON.stringify(output) + '\n');
