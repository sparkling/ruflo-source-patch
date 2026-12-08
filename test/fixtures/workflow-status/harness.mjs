import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { setup } from '../mcp-notifications/setup.mjs';

const read = relative => fs.readFileSync(new URL(relative, import.meta.url), 'utf8');
export const fixture = JSON.parse(read('./native.json'));
export const toolSource = fixture.sources['dist/src/mcp-tools/workflow-tools.js'];
export const commandSource = fixture.sources['dist/src/commands/workflow.js'];
export function between(source, begin, end) {
  const start = source.indexOf(begin), stop = source.indexOf(end, start + begin.length);
  if (start < 0 || stop < start || source.indexOf(begin, start + begin.length) >= 0)
    throw Error('ambiguous native fixture boundary');
  return source.slice(start, stop);
}
export const definition = source => between(source, "    {\n        name: 'workflow_status',",
  "    {\n        name: 'workflow_list',").trim().replace(/,$/, '');
export function handler(source, load, validate) {
  // Only this native read handler is evaluated. Dependencies are explicit inert
  // seams; neither the native workflow store nor an executor is imported.
  return Function('loadWorkflowStore', 'validateIdentifier', `return (${definition(source)});`)(load, validate).handler;
}
export function command(source, callMCPTool, output) {
  const status = between(source, 'const statusCommand = {', '// Stop subcommand');
  const helpers = between(source, 'function toolError(result) {', 'function getTemplateStages(template) {');
  return Function('callMCPTool', 'output', 'MCPClientError', `${status}\n${helpers}\nreturn statusCommand.action;`)
    (callMCPTool, output, class MCPClientError extends Error {});
}
// Exercise the existing owner response decoder without creating a client,
// resolving an owner, touching configuration, opening a store or using HTTP.
const ownerSource = read('../../../lib/ruflo-memory-owner/runtime.mjs');
export const decode = Function(between(ownerSource, '  const decode = (response, canonical = false) => {',
  '  async function identity() {') + '\nreturn decode;')();
export const hasToolError = Function(fixture.hasToolError + '\nreturn hasToolError;')();
export const envelope = result => ({ content: [{ type: 'text', text: JSON.stringify(result) }], isError: hasToolError(result) });
export const record = {
  workflowId: 'workflow-fixture', name: 'Historical fixture', description: 'Exact retained failure',
  status: 'failed', currentStep: 0, variables: { nested: { preserved: true } },
  createdAt: '2026-12-07T15:00:00Z', startedAt: '2026-12-07T17:00:00Z', completedAt: '2026-12-07T17:00:01Z',
  steps: [{ stepId: 'step-1', name: 'Execute', type: 'task', status: 'failed',
    startedAt: '2026-12-07T17:00:00Z', completedAt: '2026-12-07T17:00:01Z' }],
  error: 'Historical execution failure: no configured provider',
};
export const validate = value => value === 'invalid/'
  ? { valid: false, error: 'fixture native validator refusal' } : { valid: true };

export function wireSetup(root, source, managerVersion = '3.80.12', policy = 'disabled') {
  setup(root, {
    'bin/cli.js': read('../mcp-notifications/cli.js'),
    'bin/mcp-server.js': read('../mcp-notifications/server.js'),
    'dist/src/mcp-protocol.js': read('../mcp-subscriptions/native-3.80.12.js'),
  });
  fs.writeFileSync(path.join(root, 'dist/src/mcp-client.js'), `
const record = ${JSON.stringify(record)};
let readFailure = false;
const loadWorkflowStore = () => {
  if (readFailure) throw Error('fixture store read refused');
  return { workflows: { 'workflow-fixture': record } };
};
const validateIdentifier = ${validate.toString()};
const tool = ${definition(source)};
export const listMCPTools = () => [tool];
export const hasTool = name => name === 'workflow_status';
export const callMCPTool = (name, input) => {
  if (name !== 'workflow_status') throw Error('fixture dispatch refused');
  readFailure = input.workflowId === 'read-failure';
  return tool.handler(input);
};
export const rspMemoryOwner = { projectInventoryTools: x => x, close: async () => {} };
`);
  fs.writeFileSync(path.join(root, 'dist/src/mcp-tools/policy-enforcer.js'), `
export const isPolicyEnforcementEnabled = () => false;
export const loadMcpPolicy = () => { throw Error('fixture policy must remain inert'); };
export const evaluateToolCall = () => { throw Error('fixture policy must remain inert'); };
`);
  fs.writeFileSync(path.join(root, 'dist/src/mcp-server.js'), `
${fixture.hasToolError}
const trackRequest = () => {};
const isPolicyEnforcementEnabled = () => ${policy !== 'disabled'};
const loadMcpPolicy = () => ({});
const evaluateToolCall = () => ({ allowed: ${policy !== 'deny'}, reason: 'fixture policy refusal' });
const scanToolOutput = async () => (${policy === 'reject' ? "{ action: 'reject', highest: 'fixture' }" : 'null'});
const filterAdvertisedMcpTools = tools => tools;
import { protocolPreflight, finalizeResponse, resourceNotFoundCode, sortToolsDeterministically, traceContextFields } from './mcp-protocol.js';
const MCP_STDIO_CAPABILITIES = { tools: { listChanged: true }, resources: {} };
export class NativeManager {
${fixture.managerMethods[managerVersion]}
}
`);
}
export async function manager(root) {
  const { NativeManager } = await import(pathToFileURL(path.join(root, 'dist/src/mcp-server.js')));
  const instance = new NativeManager(); instance.options = {};
  return message => instance.handleMCPMessage(message, 'inert-workflow-status');
}
export async function wire(root, entry, messages) {
  const child = spawn(process.execPath, [path.join(root, entry), ...(entry.endsWith('cli.js') ? ['mcp', 'start'] : [])],
    { cwd: root, stdio: ['pipe', 'pipe', 'pipe'] });
  return await new Promise((resolve, reject) => {
    let text = '', stderr = '';
    const timer = setTimeout(() => { child.kill(); reject(Error('inert stdio barrier timeout: ' + stderr)); }, 5000);
    child.stderr.on('data', data => { stderr += data; });
    child.on('error', error => { clearTimeout(timer); reject(error); });
    child.stdout.on('data', data => {
      text += data;
      if (text.split('\n').some(line => { try { return JSON.parse(line).id === 'barrier'; } catch { return false; } })) child.stdin.end();
    });
    child.on('close', code => {
      clearTimeout(timer);
      if (code !== 0) reject(Error('inert stdio exit ' + code + ': ' + stderr));
      else resolve(text.trim().split('\n').filter(Boolean).map(line => JSON.parse(line)));
    });
    child.stdin.write(messages.map(message => JSON.stringify(message)).join('\n') + '\n');
  });
}
