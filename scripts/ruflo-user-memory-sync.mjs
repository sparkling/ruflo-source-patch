#!/usr/bin/env node

import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const DEFAULT_CONFIG = path.join(ROOT, 'config', 'ruflo-user-memory-sync.v1.json');
const DEFAULT_OWNER_CONFIG = path.join(os.homedir(), '.config', 'ruflo', 'memory-owners.json');
const PROVENANCE = new Set(['user_claim', 'agent_output', 'system_observation', 'tool_result', 'unknown']);
const DEFAULT_MIN_REQUEST_INTERVAL_MS = 550;
const clientRequestState = new WeakMap();

const fail = message => { throw new Error(message); };
const expandHome = value => value?.startsWith('~/') ? path.join(os.homedir(), value.slice(2)) : value;
const sha256 = value => crypto.createHash('sha256').update(value).digest('hex');
const json = value => JSON.stringify(value);
const encodeJson = value => Buffer.from(json(value), 'utf8').toString('base64url');
const decodeJson = value => JSON.parse(Buffer.from(value, 'base64url').toString('utf8'));

async function exists(file) {
  try { await fs.access(file); return true; } catch { return false; }
}

async function readJson(file) {
  return JSON.parse(await fs.readFile(expandHome(file), 'utf8'));
}

async function resolveSdk() {
  try {
    return {
      Client: (await import('@modelcontextprotocol/sdk/client/index.js')).Client,
      StreamableHTTPClientTransport: (await import('@modelcontextprotocol/sdk/client/streamableHttp.js')).StreamableHTTPClientTransport,
    };
  } catch {}
  const home = os.homedir();
  const roots = [
    path.join(home, '.npm-global', 'lib', 'node_modules', '@claude-flow', 'cli', 'node_modules', '@modelcontextprotocol', 'sdk'),
    path.join('/usr/lib/RuFlo/runtime/ruflo/node_modules/@modelcontextprotocol/sdk'),
  ];
  for (const root of roots) {
    const index = path.join(root, 'dist', 'esm', 'client', 'index.js');
    const streamable = path.join(root, 'dist', 'esm', 'client', 'streamableHttp.js');
    if (await exists(index) && await exists(streamable)) {
      return {
        Client: (await import(pathToFileURL(index).href)).Client,
        StreamableHTTPClientTransport: (await import(pathToFileURL(streamable).href)).StreamableHTTPClientTransport,
      };
    }
  }
  fail('The native MCP SDK is unavailable on this host');
}

async function ownerFromConfig(configFile, ownerId, dbPath) {
  const file = expandHome(configFile || DEFAULT_OWNER_CONFIG);
  const cfg = await readJson(file);
  const owner = cfg?.owners?.[ownerId];
  if (!owner) fail(`Configured memory owner not found: ${ownerId}`);
  if (!/^https?:\/\/127\.0\.0\.1:\d+\/mcp$/.test(owner.url)) fail('Memory owner is not a literal loopback MCP endpoint');
  if (dbPath && path.resolve(dbPath) !== path.resolve(owner.pin || dbPath)) fail('Requested database path does not match the configured owner pin');
  const tokenFile = expandHome(owner.tokenFile);
  const tokenStat = await fs.stat(tokenFile);
  if ((tokenStat.mode & 0o077) !== 0) fail('Memory owner token file is not private');
  const token = (await fs.readFile(tokenFile, 'utf8')).trim();
  if (!token) fail('Memory owner token file is empty');
  return { ...owner, token };
}

async function connectOwner(args) {
  const owner = await ownerFromConfig(args.ownerConfig, args.ownerId, args.dbPath);
  const { Client, StreamableHTTPClientTransport } = await resolveSdk();
  const client = new Client({ name: 'ruflo-user-memory-sync', version: '1.0.0' }, { capabilities: {} });
  const transport = new StreamableHTTPClientTransport(new URL(owner.url), {
    requestInit: { headers: { Authorization: `Bearer ${owner.token}` } },
  });
  await client.connect(transport);
  return client;
}

function decode(result) {
  if (result?.isError) {
    const message = result.content?.filter(row => row.type === 'text').map(row => row.text).join('\n') || 'native MCP operation failed';
    fail(message);
  }
  if (result?.structuredContent) return result.structuredContent;
  const text = result?.content?.find(row => row.type === 'text')?.text;
  if (!text) fail('Native MCP operation returned no structured result');
  return JSON.parse(text);
}

export async function call(client, name, arguments_) {
  const configuredInterval = Number(process.env.RUFLO_USER_MEMORY_SYNC_MIN_REQUEST_INTERVAL_MS);
  const intervalMs = Number.isSafeInteger(configuredInterval) && configuredInterval >= 1
    ? configuredInterval : DEFAULT_MIN_REQUEST_INTERVAL_MS;
  const state = clientRequestState.get(client) || { nextAt: 0, intervalMs };
  const waitMs = Math.max(0, state.nextAt - Date.now());
  if (waitMs > 0) await new Promise(resolve => setTimeout(resolve, waitMs));
  state.nextAt = Date.now() + state.intervalMs;
  clientRequestState.set(client, state);
  return decode(await client.callTool({ name, arguments: arguments_ }, undefined, { timeout: 180000 }));
}

async function listEntries(client, namespace, includeExpired = false) {
  const entries = [];
  let offset = 0;
  for (;;) {
    const result = await call(client, 'memory_list', {
      namespace,
      limit: 500,
      offset,
      includeContent: true,
      includeExpired,
      nativeResult: true,
    });
    if (result.success !== true || !Array.isArray(result.entries)) fail(`Invalid memory_list result for ${namespace}`);
    for (const entry of result.entries) {
      if (typeof entry.key !== 'string' || entry.namespace !== namespace || typeof entry.content !== 'string')
        fail(`memory_list returned an incomplete entry in ${namespace}`);
      entries.push(entry);
    }
    const total = Number.isSafeInteger(result.total) ? result.total : entries.length;
    if (result.entries.length === 0 || entries.length >= total) break;
    offset += result.entries.length;
  }
  return entries;
}

function eligible(entry, selection) {
  const tags = new Set(Array.isArray(entry.tags) ? entry.tags : []);
  if (!selection.anyTags.some(tag => tags.has(tag))) return false;
  if (selection.denyTags.some(tag => tags.has(tag))) return false;
  if (new RegExp(selection.denyKeyPattern, 'i').test(entry.key)) return false;
  return true;
}

function selectEntries(entries, selection) {
  const selected = entries.filter(entry => eligible(entry, selection));
  return {
    selected,
    excluded: entries.length - selected.length,
  };
}

function wireEntry(entry, sourceHost) {
  return {
    key: entry.key,
    value: entry.content,
    tags: Array.isArray(entry.tags) ? entry.tags : [],
    provenanceType: PROVENANCE.has(entry.provenanceType) ? entry.provenanceType : 'unknown',
    source: {
      host: sourceHost,
      namespace: entry.namespace,
      id: entry.id || null,
      updatedAt: entry.updatedAt || null,
      contentSha256: sha256(entry.content),
    },
  };
}

function sourcePayload(sourceHost, namespace, entries, excluded = 0) {
  return {
    schema: 'ruflo-user-memory-sync/v1',
    sourceHost,
    sourceNamespace: namespace,
    selected: entries.length,
    excluded,
    entries: entries.map(entry => wireEntry(entry, sourceHost)),
  };
}

async function storePayload(client, payload, targetNamespace) {
  const existing = new Map((await listEntries(client, targetNamespace, false)).map(entry => [entry.key, entry]));
  let stored = 0;
  let skipped = 0;
  for (const record of payload.entries) {
    const prior = existing.get(record.key);
    const same = prior && prior.content === record.value
      && JSON.stringify(prior.tags || []) === JSON.stringify(record.tags || [])
      && (prior.provenanceType || 'unknown') === record.provenanceType;
    if (same) { skipped += 1; continue; }
    await call(client, 'memory_store', {
      namespace: targetNamespace,
      key: record.key,
      value: record.value,
      tags: record.tags,
      provenance_type: record.provenanceType,
      metadata: {
        sync: {
          schema: 'ruflo-user-memory-sync/v1',
          sourceHost: record.source.host,
          sourceNamespace: record.source.namespace,
          sourceId: record.source.id,
          sourceUpdatedAt: record.source.updatedAt,
          contentSha256: record.source.contentSha256,
        },
      },
      upsert: true,
      nativeResult: true,
    });
    stored += 1;
  }
  const after = await listEntries(client, targetNamespace, false);
  const afterByKey = new Map(after.map(entry => [entry.key, entry]));
  for (const record of payload.entries) {
    const entry = afterByKey.get(record.key);
    if (!entry || entry.namespace !== targetNamespace || entry.content !== record.value) fail(`Exact list verification failed for ${targetNamespace}/${record.key}`);
    const retrieved = await call(client, 'memory_retrieve', { namespace: targetNamespace, key: record.key, nativeResult: true });
    if (retrieved.success !== true || retrieved.found !== true || retrieved.entry?.namespace !== targetNamespace
      || retrieved.entry?.key !== record.key || retrieved.entry?.content !== record.value)
      fail(`Exact retrieve verification failed for ${targetNamespace}/${record.key}`);
  }
  return { targetNamespace, selected: payload.entries.length, stored, skipped, finalCount: after.length };
}

function runProcess(command, args, input = null) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { stdio: ['pipe', 'pipe', 'pipe'] });
    let stdout = '', stderr = '';
    child.stdout.setEncoding('utf8'); child.stderr.setEncoding('utf8');
    child.stdout.on('data', chunk => { stdout += chunk; });
    child.stderr.on('data', chunk => { stderr += chunk; });
    child.on('error', reject);
    child.on('close', code => code === 0 ? resolve({ stdout, stderr }) : reject(new Error(`${command} exited ${code}: ${stderr || stdout}`)));
    if (input !== null) child.stdin.end(input); else child.stdin.end();
  });
}

function remoteScriptPath(replica, config) {
  return path.join(replica.remoteHome, config.transport.remoteScript);
}

async function installRemoteScript(replica, config) {
  const destination = remoteScriptPath(replica, config);
  const directory = path.dirname(destination);
  await runProcess('ssh', [replica.sshHost, 'mkdir', '-p', directory]);
  await runProcess('scp', [path.join(ROOT, 'scripts', 'ruflo-user-memory-sync.mjs'), `${replica.sshHost}:${destination}`]);
}

async function remoteExport(replica, config, sourceHost) {
  const script = remoteScriptPath(replica, config);
  const args = [replica.sshHost, 'node', script, '--mode', 'export', '--owner-config', path.join(replica.remoteHome, '.config/ruflo/memory-owners.json'), '--db-path', replica.dbPath, '--owner-id', config.ownerId, '--namespace', config.selection.sourceNamespace, '--source-host', sourceHost, '--selection-base64', encodeJson({ anyTags: config.selection.anyTags, denyTags: config.selection.denyTags, denyKeyPattern: config.selection.denyKeyPattern })];
  const result = await runProcess('ssh', args);
  return JSON.parse(result.stdout);
}

async function remoteImport(replica, config, payload, targetNamespace) {
  const script = remoteScriptPath(replica, config);
  const args = [replica.sshHost, 'node', script, '--mode', 'import', '--owner-config', path.join(replica.remoteHome, '.config/ruflo/memory-owners.json'), '--db-path', replica.dbPath, '--owner-id', config.ownerId, '--namespace', targetNamespace];
  const result = await runProcess('ssh', args, JSON.stringify(payload));
  return JSON.parse(result.stdout);
}

async function exportLocal(config, sourceHost) {
  const client = await connectOwner({ ownerConfig: config.ownerConfig, ownerId: config.ownerId, dbPath: config.canonical.dbPath });
  try {
    const entries = await listEntries(client, config.selection.sourceNamespace, config.selection.includeExpired);
    const selected = selectEntries(entries, config.selection);
    return sourcePayload(sourceHost, config.selection.sourceNamespace, selected.selected, selected.excluded);
  } finally { await client.close(); }
}

async function importLocal(config, payload, targetNamespace) {
  const client = await connectOwner({ ownerConfig: config.ownerConfig, ownerId: config.ownerId, dbPath: config.canonical.dbPath });
  try { return await storePayload(client, payload, targetNamespace); } finally { await client.close(); }
}

async function runSync(configFile) {
  const config = await readJson(configFile);
  if (config.version !== 1 || config.kind !== 'ruflo-user-memory-logical-sync') fail('Unsupported sync config');
  const interval = config.transport?.minRequestIntervalMs ?? DEFAULT_MIN_REQUEST_INTERVAL_MS;
  if (!Number.isSafeInteger(interval) || interval < 1 || interval > 60000) fail('Invalid native owner request interval');
  process.env.RUFLO_USER_MEMORY_SYNC_MIN_REQUEST_INTERVAL_MS = String(interval);
  const replicas = config.replicas;
  if (!Array.isArray(replicas) || replicas.length !== 2) fail('Expected exactly two configured replicas');
  for (const replica of replicas) await installRemoteScript(replica, config);
  const mac = await exportLocal(config, config.canonical.name);
  const remote = {};
  for (const replica of replicas) remote[replica.name] = await remoteExport(replica, config, replica.name);
  const localReceipts = {};
  for (const replica of replicas) {
    const target = config.transport.targetNamespaceTemplate.replace('{host}', replica.name);
    localReceipts[replica.name] = await importLocal(config, remote[replica.name], target);
  }
  const snapshots = [
    { payload: mac, target: config.transport.targetNamespaceTemplate.replace('{host}', config.canonical.name) },
    ...replicas.map(replica => ({ payload: remote[replica.name], target: config.transport.targetNamespaceTemplate.replace('{host}', replica.name) })),
  ];
  const remoteReceipts = {};
  for (const replica of replicas) {
    remoteReceipts[replica.name] = [];
    for (const snapshot of snapshots) remoteReceipts[replica.name].push(await remoteImport(replica, config, snapshot.payload, snapshot.target));
  }
  return {
    schema: 'ruflo-user-memory-sync/v1/receipt',
    completedAt: new Date().toISOString(),
    canonical: { host: config.canonical.name, sourceNamespace: config.selection.sourceNamespace, selected: mac.selected, excluded: mac.excluded },
    replicas: Object.fromEntries(replicas.map(replica => [replica.name, { selected: remote[replica.name].selected, excluded: remote[replica.name].excluded }])),
    localReceipts,
    remoteReceipts,
    policy: config.policy,
  };
}

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (!arg.startsWith('--')) continue;
    const key = arg.slice(2).replaceAll('-', '_');
    args[key] = argv[i + 1]?.startsWith('--') || argv[i + 1] === undefined ? true : argv[++i];
  }
  return args;
}

export async function main(argv = process.argv.slice(2)) {
  const args = parseArgs(argv);
  const mode = args.mode || 'run';
  const configFile = args.config || DEFAULT_CONFIG;
  if (mode === 'run') {
    const receipt = await runSync(configFile);
    process.stdout.write(`${json(receipt)}\n`);
  } else if (mode === 'export') {
    const client = await connectOwner({ ownerConfig: args.owner_config, ownerId: args.owner_id, dbPath: args.db_path });
    try {
      const entries = await listEntries(client, args.namespace, false);
      const selection = args.selection_base64
        ? decodeJson(args.selection_base64)
        : { anyTags: JSON.parse(args.tags_json || '[]'), denyTags: JSON.parse(args.deny_tags_json || '[]'), denyKeyPattern: args.deny_key_pattern || 'a^', includeExpired: false };
      const selected = selectEntries(entries, selection);
      process.stdout.write(`${json(sourcePayload(args.source_host, args.namespace, selected.selected, selected.excluded))}\n`);
    } finally { await client.close(); }
  } else if (mode === 'import') {
    const chunks = []; for await (const chunk of process.stdin) chunks.push(chunk);
    const payload = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    const receipt = await importLocal({ ownerConfig: args.owner_config, ownerId: args.owner_id, canonical: { dbPath: args.db_path } }, payload, args.namespace);
    process.stdout.write(`${json(receipt)}\n`);
  } else fail(`Unknown mode: ${mode}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { await main(); }
  catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  }
}
