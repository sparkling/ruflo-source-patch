import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { startHttp, RESOURCE, VERSIONS } from '../scripts/mcp2-test-server/server.mjs';

const modules = new URL('../scripts/mcp2-test-server/node_modules/', import.meta.url);
const { Client, StreamableHTTPClientTransport, InMemoryTransport } = await import(new URL('@modelcontextprotocol/client/dist/index.mjs', modules));
const { StdioClientTransport } = await import(new URL('@modelcontextprotocol/client/dist/stdio.mjs', modules));
const { SkillsClient, SkillVerificationError } = await import(new URL('@modelcontextprotocol/client/dist/ext/skills/index.mjs', modules));
const { Server } = await import(new URL('@modelcontextprotocol/server/dist/index.mjs', modules));
const { bindTaskReceiver } = await import(new URL('@modelcontextprotocol/ext-tasks/dist/receiver/index.js', modules));
const { CreateTaskResultV1Schema, GetTaskResultV1Schema, TaskResultV1Schema, CancelTaskResultV1Schema } = await import(new URL('@modelcontextprotocol/ext-tasks/dist/core/v1/index.js', modules));
const entry = fileURLToPath(new URL('../scripts/mcp2-test-server/server.mjs', import.meta.url));
const results = [];
const options = modern => ({
  supportedProtocolVersions: VERSIONS,
  versionNegotiation: { mode: modern ? { pin: '2026-07-28' } : 'legacy' },
  capabilities: { elicitation: { form: {} } },
});
async function exercise(client, label) {
  assert.equal((await client.listTools()).tools.length, 2);
  assert.equal((await client.callTool({ name: 'fixture_echo', arguments: { text: label } })).content[0].text, `lab:${label}`);
  assert.equal((await client.readResource({ uri: RESOURCE })).contents[0].text, 'lab:synthetic-resource');
  assert.equal((await client.getPrompt({ name: 'fixture_prompt' })).messages.length, 1);
  const skills = new SkillsClient(client);
  assert.equal(skills.supported, true);
  const listing = await skills.list();
  assert.equal(listing.skills.length, 1);
  const skill = (await skills.get(listing.skills[0].uri)).skill;
  assert.equal((await skills.read(skill)).verified, true);
  assert.equal(skills.directoryRead, true);
  // This one-file skill declares no directory resource; do not invent one from its URI.
  await assert.rejects(() => skills.readDirectory(new URL('.', listing.skills[0].uri).href));
  await assert.rejects(() => client.readResource({ uri: 'skill://mcp2-lab/lab-proof/%2e%2e/%2e%2e/package.json' }));
  const forged = structuredClone(skill);
  // The SDK, not a fixture verifier, must refuse a forged manifest digest.
  const raw = JSON.stringify(forged);
  const digest = raw.match(/[a-f0-9]{64}/)?.[0];
  assert(digest, 'native manifest carries a SHA256 digest');
  const bad = JSON.parse(raw.replace(digest, '0'.repeat(64)));
  await assert.rejects(() => skills.read(bad), error => error instanceof SkillVerificationError);
  client.setRequestHandler('elicitation/create', () => ({ action: 'accept', content: { confirm: true } }));
  const elicitation = await client.callTool({ name: 'fixture_confirm', arguments: {} });
  if (label === 'http-2025-11-25') {
    assert.equal(elicitation.isError, true);
    assert.match(elicitation.content[0].text, /per-request legacy serving cannot receive/);
  } else assert.equal(elicitation.content[0].text, 'lab:confirmed');
  assert.equal((await client.callTool({ name: 'fixture_echo', arguments: { text: 7 } })).isError, true);
  await assert.rejects(() => client.readResource({ uri: 'fixture://lab/not-found' }));
  assert.equal(client.getServerCapabilities().extensions?.['io.modelcontextprotocol/tasks'], undefined);
  results.push({ check: label, tools: true, resource: true, prompt: true, skillsIntegrity: true,
    elicitation: label === 'http-2025-11-25' ? 'refused by native stateless legacy guard' : true, tasksAdvertised: false });
}

const http = await startHttp();
try {
  for (const modern of [true, false]) {
    const client = new Client({ name: 'synthetic-http-client', version: '1' }, options(modern));
    try {
      await client.connect(new StreamableHTTPClientTransport(new URL(http.url)), { timeout: 5000 });
      await exercise(client, `http-${modern ? '2026-07-28' : '2025-11-25'}`);
      if (modern) {
        let notified = false;
        client.setNotificationHandler('notifications/tools/list_changed', () => { notified = true; });
        const subscription = await client.listen({ toolsListChanged: true }, { timeout: 2000 });
        http.handler.notify.toolsChanged();
        for (let i = 0; i < 20 && !notified; i++) await delay(10);
        assert(notified, 'native subscription delivers a notification');
        subscription.close();
        results.push({ check: 'modern-subscriptions', acknowledged: true, delivered: true, closed: true });
      }
    } finally { await client.close(); }
  }
  const meta = { 'io.modelcontextprotocol/protocolVersion': '2026-07-28', 'io.modelcontextprotocol/clientCapabilities': {} };
  let id = 100;
  const rpc = async (method, params = {}, headers = {}) => {
    const response = await fetch(http.url, { method: 'POST', headers: {
      'Content-Type': 'application/json', Accept: 'application/json, text/event-stream',
      'MCP-Protocol-Version': '2026-07-28', 'Mcp-Method': method, ...headers,
    }, body: JSON.stringify({ jsonrpc: '2.0', id: id++, method, params: { _meta: meta, ...params } }) });
    return { status: response.status, body: await response.json() };
  };
  assert.equal((await rpc('tools/list', {}, { 'Mcp-Method': 'prompts/list' })).body.error.code, -32020);
  assert.equal((await rpc('tools/list', { _meta: { ...meta, 'io.modelcontextprotocol/protocolVersion': '2099-01-01' } }, { 'MCP-Protocol-Version': '2099-01-01' })).body.error.code, -32022);
  assert.equal((await rpc('lab/absent')).body.error.code, -32601);
  assert.equal((await rpc('tasks/get', { taskId: 'not-created' }, { 'Mcp-Name': 'not-created' })).body.error.code, -32601);
  assert.equal((await rpc('tools/list', {}, { Origin: 'https://untrusted.invalid' })).status, 403);
  const missing = await rpc('tools/list', { _meta: { 'io.modelcontextprotocol/protocolVersion': '2026-07-28' } });
  assert(missing.body.error, 'missing client capabilities are refused');
  results.push({ check: 'negative-http', mismatch: true, unsupportedVersion: true, unknownMethod: true, unadvertisedTasks: true, invalidOrigin: true, missingCapabilities: true });
} finally { await http.close(); }

for (const modern of [true, false]) {
  const client = new Client({ name: 'synthetic-stdio-client', version: '1' }, options(modern));
  const transport = new StdioClientTransport({ command: process.execPath, args: [entry], stderr: 'pipe' });
  try {
    await client.connect(transport, { timeout: 5000 });
    await exercise(client, `stdio-${modern ? '2026-07-28' : '2025-11-25'}`);
  } finally { await client.close(); }
  assert.equal(transport.pid, null, 'owned SDK stdio process settled');
}

// Official extension's bounded legacy receiver. This is not a modern tool-task server.
const client = new Client({ name: 'synthetic-task-receiver', version: '1' }, {
  supportedProtocolVersions: ['2025-11-25'], capabilities: { sampling: {} },
});
const receiver = bindTaskReceiver(client, {
  methods: { 'sampling/createMessage': true }, ttlMs: 1000, pollIntervalMs: 10, maxTasks: 4,
  sampling: async (_request, { signal }) => {
    await delay(40, undefined, { signal });
    return { role: 'assistant', model: 'synthetic-no-llm', content: { type: 'text', text: 'lab:task-complete' } };
  },
});
client.registerCapabilities({ tasks: receiver.capabilities });
const server = new Server({ name: 'synthetic-task-requester', version: '1' }, { supportedProtocolVersions: ['2025-11-25'] });
const [serverTransport, clientTransport] = InMemoryTransport.createLinkedPair();
try {
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  const create = () => server.request({ method: 'sampling/createMessage', params: {
    messages: [{ role: 'user', content: { type: 'text', text: 'synthetic' } }], maxTokens: 1, task: { ttl: 1000 },
  } }, CreateTaskResultV1Schema);
  const created = await create();
  const taskId = created.task.taskId;
  assert.equal(created.task.status, 'input_required', 'native receiver awaits its callback');
  let status;
  for (let i = 0; i < 25; i++) {
    status = (await server.request({ method: 'tasks/get', params: { taskId } }, GetTaskResultV1Schema)).status;
    if (status === 'completed') break;
    await delay(10);
  }
  assert.equal(status, 'completed');
  assert.equal((await server.request({ method: 'tasks/result', params: { taskId } }, TaskResultV1Schema)).content.text, 'lab:task-complete');
  const cancelId = (await create()).task.taskId;
  await server.request({ method: 'tasks/cancel', params: { taskId: cancelId } }, CancelTaskResultV1Schema);
  assert.equal((await server.request({ method: 'tasks/get', params: { taskId: cancelId } }, GetTaskResultV1Schema)).status, 'cancelled');
  await assert.rejects(() => server.request({ method: 'tasks/get', params: { taskId: 'never-created' } }, GetTaskResultV1Schema));
  await delay(1050);
  await assert.rejects(() => server.request({ method: 'tasks/get', params: { taskId } }, GetTaskResultV1Schema));
  results.push({ check: 'official-legacy-task-receiver', created: true, completed: true, resultRetrieved: true,
    cancelled: true, unknownTaskRejected: true, expired: true, persistent: false, llmCalls: 0 });
} finally { receiver.close(); await client.close(); await server.close(); }
console.log(JSON.stringify({ passed: true, sdk: '2.4.0', tasksExtension: '0.2.3', results }, null, 2));
