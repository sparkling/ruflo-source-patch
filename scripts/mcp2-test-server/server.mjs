import { createServer } from 'node:http';
import { appendFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { McpServer, acceptedContent, createMcpHandler, inputRequired } from '@modelcontextprotocol/server';
import { serveStdio, StdioServerTransport } from '@modelcontextprotocol/server/stdio';
import { loadSkills } from '@modelcontextprotocol/server/ext/skills/node';
import { localhostHostValidation, localhostOriginValidation, toNodeHandler } from '@modelcontextprotocol/node';
import { z } from 'zod';

export const VERSIONS = ['2026-07-28', '2025-11-25'];
export const IDENTITY = { name: 'mcp2-synthetic-lab', version: '0.1.0' };
export const RESOURCE = 'fixture://lab/greeting';
const confirmation = z.object({ confirm: z.boolean() });
const content = text => ({ content: [{ type: 'text', text }] });

export async function fixtureFactory({ trace = () => {} } = {}) {
  const skills = await loadSkills(fileURLToPath(new URL('./skills', import.meta.url)), {
    prefix: 'mcp2-lab', strict: true, cacheHint: { ttlMs: 0, cacheScope: 'private' },
  });
  return ({ era }) => {
    trace({ event: 'instance', era });
    const server = new McpServer(IDENTITY, {
      supportedProtocolVersions: VERSIONS,
      instructions: 'Synthetic local test fixture. Use fixture_echo only for supplied synthetic text. No production data, persistence, network actions or model calls.',
      capabilities: { tools: { listChanged: true }, resources: { listChanged: true }, prompts: { listChanged: true } },
    });
    server.registerTool('fixture_echo', {
      description: 'Echo a short synthetic string, prefixed by lab:. Read-only and deterministic.',
      inputSchema: z.object({ text: z.string().max(100) }).strict(),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    }, ({ text }, ctx) => {
      trace({ event: 'tool', name: 'fixture_echo', era, envelope: ctx.mcpReq.envelope });
      return content(`lab:${text}`);
    });
    server.registerTool('fixture_confirm', {
      description: 'Test native form elicitation for a harmless synthetic confirmation. Does not write data.',
      inputSchema: z.object({}).strict(),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    }, (_args, ctx) => {
      trace({ event: 'tool', name: 'fixture_confirm', era, envelope: ctx.mcpReq.envelope });
      const answer = acceptedContent(ctx.mcpReq.inputResponses, 'confirmation', confirmation);
      if (answer) return content(answer.confirm ? 'lab:confirmed' : 'lab:declined');
      return inputRequired({ inputRequests: { confirmation: inputRequired.elicit({
        message: 'Confirm the harmless synthetic fixture?', requestedSchema: confirmation,
      }) } });
    });
    server.registerResource('greeting', RESOURCE, { mimeType: 'text/plain' }, uri => ({
      contents: [{ uri: uri.href, mimeType: 'text/plain', text: 'lab:synthetic-resource' }],
    }));
    server.registerPrompt('fixture_prompt', { description: 'A synthetic prompt with no side effects.' }, () => ({
      messages: [{ role: 'user', content: { type: 'text', text: 'Return exactly lab:synthetic-prompt.' } }],
    }));
    skills.attach(server);
    return server;
  };
}

export async function startHttp({ port = 0, trace = () => {} } = {}) {
  const handler = createMcpHandler(await fixtureFactory({ trace }), {
    legacy: 'stateless', maxSubscriptions: 2, keepAliveMs: 0, maxRequestBodySize: 65536,
    onerror: error => trace({ event: 'sdk-error', message: error.message }),
  });
  const handle = toNodeHandler(handler, { maxRequestBodySize: 65536 });
  const hostAllowed = localhostHostValidation(), originAllowed = localhostOriginValidation();
  const server = createServer((req, res) => {
    if (!hostAllowed(req, res) || !originAllowed(req, res)) return;
    if (req.url !== '/mcp') { res.writeHead(404); res.end(); return; }
    trace({ event: 'http', method: req.method, protocol: req.headers['mcp-protocol-version'], rpcMethod: req.headers['mcp-method'] });
    void handle(req, res).catch(error => {
      trace({ event: 'http-error', message: error.message });
      if (!res.headersSent) res.writeHead(500);
      res.end();
    });
  });
  server.requestTimeout = 10000;
  server.headersTimeout = 5000;
  await new Promise(resolveListen => server.listen(port, '127.0.0.1', resolveListen));
  return {
    url: `http://127.0.0.1:${server.address().port}/mcp`, handler,
    async close() { await handler.close(); server.closeIdleConnections(); await new Promise(done => server.close(done)); },
  };
}

// Fixture-side wire observations only; the official SDK owns parsing and protocol lifecycle.
class RecordedStdio extends StdioServerTransport {
  constructor(trace) { super(undefined, undefined, { maxBufferSize: 65536 }); this.trace = trace; }
  async start() {
    const receive = this.onmessage;
    this.onmessage = (message, extra) => {
      this.trace({ event: 'opening', message });
      return receive?.(message, extra);
    };
    return super.start();
  }
  async send(message, options) { this.trace({ event: 'response', message }); return super.send(message, options); }
}

async function main() {
  const { values } = parseArgs({ options: {
    http: { type: 'boolean', default: false }, port: { type: 'string', default: '0' }, trace: { type: 'string' },
  } });
  const port = Number(values.port);
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw Error('Invalid local port');
  const tracePath = values.trace && resolve(values.trace);
  let tracedBytes = 0;
  const trace = entry => {
    if (!tracePath) return;
    const line = JSON.stringify({ at: new Date().toISOString(), ...entry }) + '\n';
    if (tracedBytes + Buffer.byteLength(line) > 2 * 1024 * 1024) return;
    appendFileSync(tracePath, line, { mode: 0o600 }); tracedBytes += Buffer.byteLength(line);
  };
  let handle;
  if (values.http) {
    handle = await startHttp({ port, trace });
    process.stderr.write(JSON.stringify({ ready: true, url: handle.url, synthetic: true }) + '\n');
  } else handle = serveStdio(await fixtureFactory({ trace }), { transport: new RecordedStdio(trace), maxSubscriptions: 2 });
  let closing = false;
  const close = async () => { if (closing) return; closing = true; await handle.close(); trace({ event: 'closed' }); };
  for (const signal of ['SIGTERM', 'SIGINT']) process.once(signal, () => { void close(); });
  if (!values.http) process.stdin.once('end', () => { void close(); });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}
