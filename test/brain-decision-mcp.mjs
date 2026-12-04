#!/usr/bin/env node
// Inert candidate qualification. No installed hooks, MCP clients or stores run.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import os from 'node:os';
import { createDecisionMcpEvidence } from '../lib/brain-decision-mcp/evidence.mjs';
import { patchSource } from '../lib/brain-decision-mcp/patcher.mjs';
import { checkDecisionTranscript } from './brain-decision-mcp-transcript-cases.mjs';

const fixture = JSON.parse(fs.readFileSync(new URL('./fixtures/brain-decision-mcp/native-5.5.2.json', import.meta.url), 'utf8'));
const declarations = fixture.sections.decisionSchema.replaceAll('export ', '').replace('const SCRIPT = fileURLToPath(import.meta.url);', '');
const native = new Function('path', 'os', 'crypto', 'redactText', 'maskExcludedPaths', `${declarations}
  return { DECISION_SCHEMA, SUPERSESSION_SCHEMA, CONSULT_MAX_AGE_MS, validateDecisionRecord,
    buildDecisionRecord, decisionKey, tombstoneKey, supersededKeys, tombstonedKeys };`)(
  path, os, crypto, text => text.replaceAll('SECRET', '[REDACTED]'), text => text.replaceAll('/excluded', '[EXCLUDED]'));
const api = createDecisionMcpEvidence(native);
const now = Date.parse('2026-11-30T20:00:00.000Z');
const ctx = { projectRoot: '/project', storePath: '/project/.swarm/memory.db', namespace: 'project',
  sessionId: 'session-1', projectIdentity: 'git-project', host: 'claude', now, exclusions: [] };
const clone = value => structuredClone(value);
const baseArgs = { dbPath: ctx.storePath, nativeResult: true };
let sequence;
function pair(records, operation, input, result, overrides = {}) {
  const id = `call-${++sequence}`, at = new Date(now - 10000 + records.length).toISOString();
  const common = { sessionId: ctx.sessionId, cwd: ctx.projectRoot, timestamp: at };
  records.push({ ...common, type: 'assistant', message: { content: [{ type: 'tool_use', id,
    name: `mcp__ruflo__${operation}`, input }] }, ...overrides });
  records.push({ ...common, type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: id,
    content: [{ type: 'text', text: JSON.stringify(result) }] }] }, ...overrides });
  return records.length - 2;
}
function identity(records) { pair(records, 'memory_owner_identity', {}, { protocol: 1, cwd: ctx.projectRoot, pin: null }); }
function listed(records, namespace, keys, options = {}) {
  pair(records, 'memory_list', { ...baseArgs, namespace, limit: 50, offset: 0, ...options },
    { success: true, entries: keys.map(key => ({ key, namespace })), total: keys.length });
}
function retrieved(records, namespace, key, content) {
  return pair(records, 'memory_retrieve', { ...baseArgs, namespace, key },
    { success: true, found: true, entry: { key, namespace, content } });
}
function consultation({ keys = ['decision-alpha'], pages = false } = {}) {
  sequence = 0; const records = [];
  identity(records);
  if (pages) {
    pair(records, 'memory_list', { ...baseArgs, namespace: 'project', limit: 1, offset: 0 },
      { success: true, entries: [{ key: keys[0], namespace: 'project' }], total: keys.length });
    pair(records, 'memory_list', { ...baseArgs, namespace: 'project', limit: 1, offset: 1 },
      { success: true, entries: keys.slice(1).map(key => ({ key, namespace: 'project' })), total: keys.length });
  } else listed(records, 'project', keys);
  listed(records, 'default', []); listed(records, 'lessons', []); listed(records, 'continuity-events', []);
  pair(records, 'memory_search', { ...baseArgs, namespace: 'project', query: 'architecture decision', limit: 12 },
    { success: true, results: [] });
  for (const key of keys) retrieved(records, 'project', key, `architecture ${key}`);
  return records;
}
const namespaces = ['project', 'default', 'lessons', 'continuity-events'];
let records = consultation();
let provider = api.recallProvider(records, ctx);
assert.deepEqual((await provider.enumerateKeys({ storePath: ctx.storePath, namespaces })).value.project, ['decision-alpha']);
let candidate = { storePath: ctx.storePath, namespace: 'project', key: 'decision-alpha' };
assert.equal((await provider.readExact({ candidates: [candidate] })).get(candidate).value, 'architecture decision-alpha');
provider = api.recallProvider(consultation({ keys: ['decision-a', 'decision-b'], pages: true }), ctx);
assert.deepEqual((await provider.enumerateKeys({ storePath: ctx.storePath, namespaces })).value.project, ['decision-a', 'decision-b']);

const mutationCases = [
  ['wrong owner', rows => { rows[1].message.content[0].content = JSON.stringify({ protocol: 1, cwd: '/other', pin: null }); }],
  ['wrong owner pin', rows => { rows[1].message.content[0].content = JSON.stringify({ protocol: 1, cwd: ctx.projectRoot, pin: '/other.db' }); }],
  ['wrong session', rows => { rows[2].sessionId = 'other'; }],
  ['wrong cwd', rows => { rows[2].cwd = '/other'; }],
  ['stale', rows => { rows[0].timestamp = new Date(now - native.CONSULT_MAX_AGE_MS - 1).toISOString(); }],
  ['future', rows => { rows[0].timestamp = new Date(now + 1).toISOString(); }],
  ['wrong store', rows => { rows[2].message.content[0].input.dbPath = '/other/memory.db'; }],
  ['implicit store', rows => { delete rows[2].message.content[0].input.dbPath; }],
  ['non-native result', rows => { delete rows[2].message.content[0].input.nativeResult; }],
  ['scope alias', rows => { rows[2].message.content[0].input.scope = 'user'; }],
  ['tool failure', rows => { rows[3].message.content[0].is_error = true; }],
  ['nested failure', rows => { rows[3].message.content[0].content = JSON.stringify({ isError: true }); }],
  ['transport success with native failure', rows => { rows[3].message.content[0].content = JSON.stringify({ isError: false,
    content: [{ type: 'text', text: JSON.stringify({ success: false, entries: [], total: 0, error: 'native refusal' }) }] }); }],
  ['nested native isError inside successful transport', rows => { rows[3].message.content[0].content = JSON.stringify({ isError: false,
    content: [{ type: 'text', text: JSON.stringify({ isError: true, error: 'native refusal' }) }] }); }],
  ['malformed nested error flag', rows => { rows[3].message.content[0].content = JSON.stringify({ isError: 'false' }); }],
  ['operation failure', rows => { rows[3].message.content[0].content = JSON.stringify({ success: false, entries: [], total: 0 }); }],
  ['interrupted', rows => { rows[3].toolUseResult = { interrupted: true }; }],
  ['pending', rows => { rows.pop(); }],
  ['duplicate completion', rows => { rows.splice(4, 0, clone(rows[3])); }],
  ['duplicate request', rows => { rows.splice(3, 0, clone(rows[2])); }],
  ['forged prose receipt', rows => { rows[3].message.content[0].content = 'Consulted successfully'; }],
  ['wrong role', rows => { rows[3].type = 'assistant'; }],
];
for (const [name, mutate] of mutationCases) {
  const rows = consultation(); mutate(rows);
  assert.throws(() => api.recallProvider(rows, ctx), /unavailable/, name);
}
for (const [name, modify] of [
  ['filtered inventory', rows => { rows[2].message.content[0].input.tags = ['decision']; }],
  ['missing page', rows => { const result = JSON.parse(rows[3].message.content[0].content[0].text); result.total++; rows[3].message.content[0].content = JSON.stringify(result); }],
  ['wrong namespace row', rows => { const result = JSON.parse(rows[3].message.content[0].content[0].text); result.entries[0].namespace = 'user-patterns'; rows[3].message.content[0].content = JSON.stringify(result); }],
]) {
  const rows = consultation(); modify(rows);
  await assert.rejects(api.recallProvider(rows, ctx).enumerateKeys({ storePath: ctx.storePath, namespaces }), /unavailable/, name);
}
provider = api.recallProvider(consultation(), ctx);
await provider.enumerateKeys({ storePath: ctx.storePath, namespaces });
await assert.rejects(provider.readExact({ candidates: [{ ...candidate, key: 'missing' }] }), /missing exact/);
assert.throws(() => api.recallProvider(consultation().slice(2), ctx), /owner/);
const refreshed = consultation(); refreshed[0].timestamp = '2020-01-01T00:00:00Z';
const fresh = consultation();
for (const row of fresh) for (const block of row.message.content) {
  if (block.id) block.id += '-fresh'; if (block.tool_use_id) block.tool_use_id += '-fresh';
}
refreshed.push(...fresh);
assert.equal(api.recallProvider(refreshed, ctx).topic, 'architecture decision', 'fresh identity supersedes stale history without reusing it');
const pendingBeforeFresh = consultation(); pendingBeforeFresh.pop(); pendingBeforeFresh.push(...fresh);
assert.throws(() => api.recallProvider(pendingBeforeFresh, ctx), /pending memory call/,
  'a new identity cannot erase an earlier unpaired memory request');
const wrapped = consultation();
const nativeList = JSON.parse(wrapped[3].message.content[0].content[0].text);
wrapped[3].message.content[0].content = JSON.stringify({ isError: false, structuredContent: nativeList,
  content: [{ type: 'text', text: JSON.stringify(nativeList) }] });
assert.equal((await api.recallProvider(wrapped, ctx).enumerateKeys({ storePath: ctx.storePath, namespaces })).ok, true);
wrapped[3].message.content[0].content = JSON.stringify({ isError: false, structuredContent: nativeList,
  content: [{ type: 'text', text: JSON.stringify({ success: false, error: 'native failure' }) }] });
assert.throws(() => api.recallProvider(wrapped, ctx), /unavailable/);

// Execute the actual native curated function with retained-result callbacks.
// The only substituted dependencies here are inert rendering/privacy helpers;
// enumeration, selection, exact-read and supersession control flow is unchanged.
const transformedRecall = patchSource(fixture.files['agentdb-recall.mjs']).next;
const curatedText = transformedRecall.slice(transformedRecall.indexOf('async function consequentialRecall('),
  transformedRecall.indexOf('/**\n * Quiet by default'));
const nativeQuery = new Function('redactText', fixture.sections.nativeQuery.replaceAll('export ', '')
  + ';return {promptKeywords,recallQuery};')(value => value);
const deps = {
  path, crypto, searchDeadlineFor: (_started, deadline) => deadline,
  recallBinding: ({ projectRoot, storePath }) => ({ projectRoot, storePath }), checkpointNamespaces: () => ['project', 'default'],
  newestCheckpoint: () => null, ...nativeQuery, MIN_RELEVANCE: 0.45, MAX_EXACT_READS: 32,
  ...native, formatBlock: ({ status }) => status, maskExcludedPaths: value => value,
  applicableRecallLesson: () => null, redactText: value => value,
  clean: (value, length) => String(value).slice(0, length), evidenceExcerpt: value => value,
  CONSEQUENTIAL_BLOCK_MAX_BYTES: 1800,
  searchOnce: () => assert.fail('no CLI search'), exactReads: () => assert.fail('no native memory operation'),
};
const curated = new Function(...Object.keys(deps), `${curatedText}; return consequentialRecall;`)(...Object.values(deps));
async function runCurated(rows) {
  const p = api.recallProvider(rows, ctx);
  return curated({ prompt: p.topic, root: ctx.projectRoot, store: { path: ctx.storePath }, env: {},
    deadline: Date.now() + 1000, binding: {}, exclusions: [], searchQuery: p.topic, ...p });
}
let recall = await runCurated(consultation());
assert.equal(recall.outcome, 'ok-with-results');
assert.equal(recall.receipt.records[0].key, 'decision-alpha');
assert.equal(recall.receipt.authority, false);
recall = await runCurated(consultation({ keys: [] }));
assert.equal(recall.outcome, 'ok-empty', 'only complete native inventories establish empty history');
const tombstoned = consultation({ keys: ['decision-alpha', 'supersession-decision-alpha'] });
recall = await runCurated(tombstoned);
assert.equal(recall.withheld, 1);
assert.equal(recall.receipt.records.length, 0);
sequence = 100; const ranked = []; identity(ranked);
const rankedKeys = Array.from({ length: 9 }, (_, index) => `decision-ranked-${index}`);
listed(ranked, 'project', rankedKeys); listed(ranked, 'default', []);
listed(ranked, 'lessons', []); listed(ranked, 'continuity-events', []);
for (const namespace of ['project', 'default', 'continuity-events']) pair(ranked, 'memory_search',
  { ...baseArgs, namespace, query: 'architecture decision', limit: 12 }, { success: true,
    results: namespace === 'project' ? rankedKeys.map(key => ({ key, namespace, score: 0.9, content: `architecture ${key}` })) : [] });
for (const key of rankedKeys) retrieved(ranked, 'project', key, `architecture ${key}`);
assert.equal((await runCurated(ranked)).outcome, 'ok-with-results');
const missingRanking = clone(ranked);
missingRanking.splice(14, 2); // the continuity-events search pair, required by the native planner
await assert.rejects(runCurated(missingRanking), /missing native ranked search/);
for (const query of ['Choosing a graph store', 'release status']) {
  assert.notEqual(nativeQuery.recallQuery(query), query, 'actual native normalization is exercised');
  const exactExecutedQuery = clone(ranked);
  for (const row of exactExecutedQuery) for (const block of row.message.content) {
    if (block.type === 'tool_use' && block.name.endsWith('memory_search')) block.input.query = query;
    if (block.type === 'tool_result') {
      const body = JSON.parse(block.content[0].text);
      if (body.entry) { body.entry.content = `${query} architecture`; block.content[0].text = JSON.stringify(body); }
    }
  }
  assert.equal((await runCurated(exactExecutedQuery)).outcome, 'ok-with-results', 'rank against the actually executed MCP query, not a twice-normalized query');
}
const contradicted = consultation(); sequence = 200;
pair(contradicted, 'memory_retrieve', { ...baseArgs, namespace: 'project', key: 'decision-alpha' }, { success: true, found: false });
provider = api.recallProvider(contradicted, ctx); await provider.enumerateKeys({ storePath: ctx.storePath, namespaces });
await assert.rejects(provider.readExact({ candidates: [candidate] }), /missing exact curated read/);
const changedRead = consultation(); sequence = 300;
retrieved(changedRead, 'project', 'decision-alpha', 'new architecture value');
provider = api.recallProvider(changedRead, ctx); await provider.enumerateKeys({ storePath: ctx.storePath, namespaces });
assert.equal((await provider.readExact({ candidates: [candidate] })).get(candidate).value, 'new architecture value');

function recording(changes = {}) {
  sequence = 0; const rows = []; identity(rows);
  const at = now - 10000;
  const built = native.buildDecisionRecord({ what: 'Architecture', why: 'Reason', shape: 'Shape',
    evidence: [{ kind: 'adr', ref: 'docs/adr/ADR-1.md' }], ...changes }, { projectRoot: ctx.projectRoot,
    projectIdentity: ctx.projectIdentity, host: ctx.host, session: ctx.sessionId, now: at, exclusions: [] });
  const input = { ...baseArgs, namespace: ctx.namespace, key: built.key, value: built.value,
    upsert: false, requireNative: true, appendOnly: true, provenance_type: 'agent_output' };
  pair(rows, 'memory_store', input, { success: true, id: 'native-row' });
  retrieved(rows, ctx.namespace, input.key, input.value);
  return { rows, input, built };
}
const scope = { after: 1, adrPaths: ['docs/adr/ADR-1.md'] };
assert.equal(api.recorded(recording().rows, ctx, scope), true);
// Retained SC native shape: object-valued memory_store, success, then string
// entry.content exactly equal to the plan's JSON value. Identities/text are inert.
const objectRecord = recording();
objectRecord.input.value = JSON.parse(objectRecord.built.value);
for (const row of objectRecord.rows) for (const block of row.message.content)
  if (block.name) block.name = block.name.replace('mcp__ruflo__', 'mcp__plugin_ruflo-core_ruflo__');
const objectBefore = JSON.stringify(objectRecord.rows);
assert.equal(api.recorded(objectRecord.rows, ctx, scope), true, 'native object request and exact serialized readback qualify');
assert.equal(JSON.stringify(objectRecord.rows), objectBefore, 'evidence normalization never rewrites requests');
for (const value of [null, [], 12, true, undefined, 1n, () => {}, new Date(now), { self: null }]) {
  const sample = recording();
  if (value?.self === null) value.self = value;
  sample.input.value = value;
  assert.equal(api.recorded(sample.rows, ctx, scope), false, 'unsupported or cyclic value cannot establish a record');
}
for (const extra of [undefined, () => {}, Symbol('unsupported'), 1n, Infinity]) {
  const sample = recording(); sample.input.value = { ...JSON.parse(sample.input.value), extra };
  assert.equal(api.recorded(sample.rows, ctx, scope), false, 'non-JSON object members are not silently omitted or coerced');
}
const customSerialization = recording();
customSerialization.input.value = { toJSON: () => JSON.parse(customSerialization.built.value) };
assert.equal(api.recorded(customSerialization.rows, ctx, scope), false, 'custom serializers are not native JSON evidence');
for (const [name, change] of mutationCases) {
  if (name === 'stale') continue; // Completed recording does not expire at Stop.
  const rows = clone(objectRecord.rows); change(rows);
  assert.throws(() => api.recorded(rows, ctx, scope), /unavailable/, 'object request retains ' + name);
}
for (const content of ['different', objectRecord.built.value + '\n', objectRecord.input.value]) {
  const rows = clone(objectRecord.rows);
  rows[5].message.content[0].content = JSON.stringify({ success: true, found: true,
    entry: { key: objectRecord.input.key, namespace: ctx.namespace, content } });
  assert.equal(api.recorded(rows, ctx, scope), false, 'object input still needs exact string readback bytes');
}
assert.equal(api.recorded(recording().rows, { ...ctx, now: now + native.CONSULT_MAX_AGE_MS + 1 }, scope), true,
  'a completed current-turn record does not expire merely because Stop happens later');
for (const result of [{ success: true, found: false }, { success: true, found: true,
  entry: { key: recording().input.key, namespace: ctx.namespace, content: 'different' } }]) {
  const later = recording(); sequence = 200;
  pair(later.rows, 'memory_retrieve', { ...baseArgs, namespace: ctx.namespace, key: later.input.key }, result);
  assert.equal(api.recorded(later.rows, ctx, scope), false, 'newest absence/different readback must not be skipped');
}
assert.equal(api.recorded(recording().rows, ctx, { ...scope, adrPaths: [...scope.adrPaths, 'docs/adr/ADR-2.md'] }), false,
  'one verified record must not clear an uncovered ADR');
const multiple = recording();
const second = recording({ what: 'Second architecture', evidence: [{ kind: 'adr', ref: 'docs/adr/ADR-2.md' }] });
sequence = 100;
pair(multiple.rows, 'memory_store', second.input, { success: true, id: 'native-second' });
retrieved(multiple.rows, ctx.namespace, second.input.key, second.input.value);
assert.equal(api.recorded(multiple.rows, ctx, { ...scope, adrPaths: [...scope.adrPaths, 'docs/adr/ADR-2.md'] }), true,
  'separate complete verified records can cover all created ADRs');
assert.equal(api.recorded(multiple.rows, ctx, { adrPaths: [...scope.adrPaths, 'docs/adr/ADR-2.md'],
  createdAfter: { 'docs/adr/ADR-1.md': 1, 'docs/adr/ADR-2.md': 5 } }), true,
  'each record follows its own ADR creation, not necessarily the final ADR creation');
assert.equal(api.recorded(multiple.rows, ctx, { adrPaths: [...scope.adrPaths, 'docs/adr/ADR-2.md'],
  createdAfter: { 'docs/adr/ADR-1.md': 3, 'docs/adr/ADR-2.md': 5 } }), false,
  'a record before its own ADR creation does not count');
const conflict = recording();
conflict.rows[3].message.content[0].content = JSON.stringify({ isError: false,
  content: [{ type: 'text', text: JSON.stringify({ success: false, error: 'append-only key holds a different value' }) }] });
assert.throws(() => api.recorded(conflict.rows, ctx, scope), /unavailable/,
  'conflicting append-only store is not success even if a later response claims the requested value');
for (const [name, change] of [
  ['upsert', input => { input.upsert = true; }], ['not append-only', input => { input.appendOnly = false; }],
  ['not native', input => { input.requireNative = false; }], ['wrong provenance', input => { input.provenance_type = 'user_claim'; }],
  ['expiring record', input => { input.ttl = 1; }],
  ['different readback', (_input, rows) => { rows[5].message.content[0].content = JSON.stringify({ success: true, found: true,
    entry: { key: rows[4].message.content[0].input.key, namespace: ctx.namespace, content: 'different' } }); }],
  ['missing readback', (_input, rows) => { rows.splice(4); }],
]) for (const objectInput of [false, true]) {
  const { rows, input } = recording();
  if (objectInput) input.value = JSON.parse(input.value);
  change(input, rows);
  assert.equal(api.recorded(rows, ctx, scope), false, name + (objectInput ? ' object' : ' string'));
}
for (const [name, amend] of [
  ['foreign record', value => { value.project = '/foreign'; }],
  ['foreign identity', value => { value.projectIdentity = 'other'; }],
  ['foreign session', value => { value.session = 'other'; }],
  ['wrong host', value => { value.host = 'codex'; }],
  ['not privacy-normalized', value => { value.why = 'SECRET'; }],
  ['excluded path', value => { value.shape = '/excluded'; }],
  ['unrelated ADR', value => { value.evidence = [{ kind: 'adr', ref: 'docs/adr/OTHER.md' }]; }],
]) for (const objectInput of [false, true]) {
  const { rows, input } = recording(); const value = JSON.parse(input.value); amend(value);
  input.value = objectInput ? value : JSON.stringify(value);
  rows[5].message.content[0].content = JSON.stringify({ success: true, found: true,
    entry: { key: input.key, namespace: input.namespace, content: JSON.stringify(value) } });
  assert.equal(api.recorded(rows, ctx, scope), false, name + (objectInput ? ' object' : ' string'));
}
assert.equal(api.recorded(recording().rows, ctx, { ...scope, after: 5 }), false, 'a prior record does not settle a later ADR');
assert.equal(api.recorded(recording({ supersedes: ['decision-old-20261130T190000000Z'] }).rows, ctx, scope), false,
  'supersession requires prior exact read and exact verified tombstone');
const oldKey = 'decision-old-20261130T190000000Z';
const superseding = recording({ supersedes: [oldKey] });
const storedPairs = superseding.rows.splice(2); sequence = 100;
retrieved(superseding.rows, ctx.namespace, oldKey, JSON.stringify({ schema: native.DECISION_SCHEMA, project: ctx.projectRoot, what: 'Earlier architecture' }));
superseding.rows.push(...storedPairs);
retrieved(superseding.rows, ctx.namespace, native.tombstoneKey(oldKey), JSON.stringify({ schema: native.SUPERSESSION_SCHEMA,
  schemaVersion: 1, project: ctx.projectRoot, superseded: oldKey, by: superseding.input.key, at: JSON.parse(superseding.input.value).at }));
assert.equal(api.recorded(superseding.rows, ctx, scope), true, 'native exact supersession proof');
const previousTombstone = clone(superseding.rows);
const resultBlock = previousTombstone.at(-1).message.content[0];
const priorValue = JSON.parse(resultBlock.content[0].text); priorValue.entry.content = JSON.stringify({
  schema: native.SUPERSESSION_SCHEMA, project: ctx.projectRoot, superseded: oldKey, by: 'earlier-superseder' });
resultBlock.content = JSON.stringify(priorValue);
assert.equal(api.recorded(previousTombstone, ctx, scope), true, 'native existing same-project tombstone remains sufficient');
const vanishedTombstone = clone(superseding.rows); sequence = 400;
pair(vanishedTombstone, 'memory_retrieve', { ...baseArgs, namespace: ctx.namespace, key: native.tombstoneKey(oldKey) }, { success: true, found: false });
assert.equal(api.recorded(vanishedTombstone, ctx, scope), false);
const missingPrior = clone(superseding.rows); const priorMissingRows = []; sequence = 500;
pair(priorMissingRows, 'memory_retrieve', { ...baseArgs, namespace: ctx.namespace, key: oldKey }, { success: true, found: false });
missingPrior.splice(4, 0, ...priorMissingRows);
assert.equal(api.recorded(missingPrior, ctx, scope), false, 'newest prior read before store wins');
await checkDecisionTranscript(api, ctx, consultation);
console.log('PASS: decision MCP evidence, native curated planner and exact record negatives (inert candidate only)');
