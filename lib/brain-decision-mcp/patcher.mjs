// Brain #569: native MCP evidence satisfies the existing ADR decision policies.
// Registered source candidate; installation and native qualification remain separate.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { runtimeSource, recallEvidenceBranch } from './runtime.mjs';
import { PLAN_TOOL } from './plan.mjs';
import { discover as discoverBrain } from '../brain-managed-memory-boundary/discovery.mjs';
import { publisherPreflight, publisherApplicability } from '../brain-managed-memory-boundary/publishers.mjs';
import { existingPathRelative } from '../path-containment.mjs';
import { contribute, isKnownComposition } from '../composition-proof.mjs';
import * as memoryBoundary from '../brain-managed-memory-boundary/transforms.mjs';
import * as scratch from '../brain-scratch-preservation/patcher.mjs';
import * as recallOwner from '../brain-recall-owner-reuse/patcher.mjs';
import * as recallWithdrawal from '../brain-recall-runtime/patcher.mjs';
import * as timeouts from '../brain-hook-timeouts/patcher.mjs';
import * as completion from '../brain-codex-completion/patcher.mjs';
import * as gemini from '../brain-gemini-transcript/patcher.mjs';

export const NAME = 'brain-decision-mcp';
export const PATCH_MARKER = 'ruflo-source-patch (stuinfla/ruvnet-brain#569)';
const count = (source, text) => source.split(text).length - 1;
const sha = text => createHash('sha256').update(text).digest('hex');
const section = (source, from, to) => {
  const start = source.indexOf(from), end = source.indexOf(to, start);
  return start < 0 || end < start ? '' : source.slice(start, end);
};
const consultAnchor = 'export const consultFile = (projectRoot, brainHome) =>';
const gateMain = `if (isMain()) {
  let verdict = { code: ALLOW };
  try {
    const raw = fs.readFileSync(0, 'utf8');
    verdict = evaluate(JSON.parse(raw || '{}'));
  } catch { verdict = { code: ALLOW }; }
  if (verdict.stdout) process.stdout.write(verdict.stdout);
  if (verdict.stderr) process.stderr.write(\`\${verdict.stderr}\\n\`);
  process.exit(verdict.code);
}`;
const generationFactory = `export function createManagedCliDispatcher({ fallbackRoot = LOCAL_ROOT,
  importModule = (url) => import(url) } = {}) {`;
const planDispatch = `      if (decisionPlanning) {
        if (toolName !== 'decision_record_plan' || typeof handler.planDecisionRecord !== 'function')
          throw new Error('native decision planner unavailable');
        const current = () => selectGeneration(env, fallbackRoot, handlerRelative).binding === selected.binding;
        if (!current()) throw new Error('decision generation changed during import');
        const result = await handler.planDecisionRecord(args, { env });
        if (!current()) throw new Error('decision generation changed during planning');
        return { content: [{ type: 'text', text: JSON.stringify(result) }], isError: result?.ok !== true };
      }
`;
const factories = `// ${PATCH_MARKER}: both dispatchers retain the same native identity, pin and lease owner.
export function createManagedCliDispatcher(options = {}) {
  return createGenerationDispatcher(options);
}
export function createDecisionPlanDispatcher(options = {}) {
  return createGenerationDispatcher(options, true);
}
export const dispatchDecisionPlan = createDecisionPlanDispatcher();
export const dispatchManagedCli = createManagedCliDispatcher();`;
export const SPECS = [
  { relative: 'mcp/server.mjs', identify: 'const FALLBACK_TOOLS =',
    qualified: source => ['f14af3d473a559be1963bc9c8d115cd9ad0dd33ac2a57bfb872cd2b99c526129',
      '3d1bbe7e39d29d0bdc2ac44449b7b514fb822fe604b1a7af639496524968129c',
      'e4a824d91670df4d17870cf6f25742dc06c145934ace72c9805291ee6510377a',
      '25e73e9849a9021d00b4f60e4503b84d518b13966d2fa3867082c092f104b157'].includes(sha(source)),
    edits: [
      ['native-plan-owner-import', "import { dispatchManagedCli } from './managed-cli-generation.mjs';",
        "import { dispatchManagedCli } from './managed-cli-generation.mjs';\nimport * as decisionGeneration from './managed-cli-generation.mjs';"],
      ['read-only-plan-schema', 'const FALLBACK_TOOLS = [SEARCH_TOOL, MANAGED_MEMORY_DIAGNOSTIC_TOOL, ...MANAGED_CLI_TOOLS];',
        `// ${PATCH_MARKER}: preparation only; no memory/CLI/network operation.\nconst DECISION_RECORD_PLAN_TOOL = ${JSON.stringify(PLAN_TOOL)};\nconst decisionPlanningAvailable = typeof decisionGeneration.dispatchDecisionPlan === 'function';\nconst FALLBACK_TOOLS = [SEARCH_TOOL, MANAGED_MEMORY_DIAGNOSTIC_TOOL, ...MANAGED_CLI_TOOLS, ...(decisionPlanningAvailable ? [DECISION_RECORD_PLAN_TOOL] : [])];`],
      ['read-only-plan-dispatch', "      if (params?.name === 'ruvnet_cli_help' || params?.name === 'ruvnet_cli_run'",
        `      if (params?.name === DECISION_RECORD_PLAN_TOOL.name) {
        if (!decisionPlanningAvailable)
          return clientErr(id, -32601, 'Decision planner unavailable in this native MCP shell; complete the qualified companion installation.');
        return clientOk(id, await decisionGeneration.dispatchDecisionPlan(params.name, params.arguments || {}));
      }
      if (params?.name === 'ruvnet_cli_help' || params?.name === 'ruvnet_cli_run'`],
    ] },
  { relative: 'mcp/managed-cli-generation.mjs', identify: 'export function managedGenerationIdentity',
    qualified: source => sha(source) === '77eb59981c32cb8557a10700111b80eff41cb29ed4fea9b2d82315c8628e437f',
    edits: [
      ['native-plan-member', "export function managedGenerationIdentity(root, { version, generation = 'source' } = {}) {",
        `// ${PATCH_MARKER}: fixed native members only; tool arguments never choose a module.
export function managedGenerationIdentity(root, { version, generation = 'source', handlerRelative = 'mcp/managed-cli-interface.mjs' } = {}) {
  if (!['mcp/managed-cli-interface.mjs', 'scripts/decision-record.mjs'].includes(handlerRelative))
    throw new Error('unqualified managed generation member');`],
      ['selected-member-path', "const handlerPath = path.join(root, 'mcp', 'managed-cli-interface.mjs');",
        'const handlerPath = path.join(root, handlerRelative);'],
      ['selected-member-option', 'function selectGeneration(env, fallbackRoot) {',
        'function selectGeneration(env, fallbackRoot, handlerRelative) {'],
      ['fallback-member-identity', '...managedGenerationIdentity(fallbackRoot), brainHome, leased: false',
        '...managedGenerationIdentity(fallbackRoot, { handlerRelative }), brainHome, leased: false'],
      ['active-member-identity', '...managedGenerationIdentity(root, active), brainHome, leased: true',
        '...managedGenerationIdentity(root, { ...active, handlerRelative }), brainHome, leased: true'],
      ['shared-native-owner', generationFactory,
        `function createGenerationDispatcher({ fallbackRoot = LOCAL_ROOT,
  importModule = (url) => import(url) } = {}, decisionPlanning = false) {`],
      ['fixed-dispatch-member', '      const selected = selectGeneration(env, fallbackRoot);',
        `      const handlerRelative = decisionPlanning ? 'scripts/decision-record.mjs' : 'mcp/managed-cli-interface.mjs';
      const selected = selectGeneration(env, fallbackRoot, handlerRelative);`],
      ['native-plan-call', "      if (typeof handler.callManagedCli !== 'function') throw new Error('managed generation handler unavailable');",
        planDispatch + "      if (typeof handler.callManagedCli !== 'function') throw new Error('managed generation handler unavailable');"],
      ['separate-dispatch-exports', 'export const dispatchManagedCli = createManagedCliDispatcher();', factories],
    ] },
  { relative: 'scripts/decision-record.mjs', identify: 'export const DECISION_SCHEMA',
    qualified: source => sha(section(source, 'export const DECISION_SCHEMA', 'function runRuflo(')) === 'ec9ea1bfd66feaf1d9db240059f65885d61a5c1649a0718d026ac5f45bdc74cc',
    edits: [
      ['native-mcp-evidence', consultAnchor, `// ${PATCH_MARKER}: paired native results, no memory transport.\n${runtimeSource}\n${consultAnchor}`],
      ['record-session', 'export function decisionRecordDebt({ transcriptPath, cwd, read = readSettledTranscript, env = process.env }) {',
        'export function decisionRecordDebt({ transcriptPath, cwd, sessionId, read = readSettledTranscript, env = process.env }) {'],
      ['verified-record', '  return { created: audit.created, command:',
        `  // ${PATCH_MARKER}: preserve native CLI proof; recognize verified MCP proof too.\n  if (decisionMcpRecorded({ transcriptPath, cwd, sessionId, env, created: audit.created })) return null;\n  return { created: audit.created, command:`],
      ['mcp-record-instructions', 'command: `node ${JSON.stringify(SCRIPT)} --record',
        'command: `Use Brain decision_record_plan with this native session ID, execute only the proposed authorized Ruflo MCP operations, and verify exact complete content. Authorized CLI alternative: node ${JSON.stringify(SCRIPT)} --record'],
    ] },
  { relative: 'scripts/decision-recall-gate.mjs', identify: 'export function adrDecisionIn',
    qualified: source => sha(source) === '3160119099a3e299d59eed1c05a55a1707bcbc0cb0c5cbed33f03c4b4bd0209d',
    edits: [
      ['mcp-consult-import', 'import { isAdrPath, freshConsultReceipt, brainHomeOf }',
        `// ${PATCH_MARKER}: native MCP evidence is inspected by the decision owner.\nimport { isAdrPath, freshConsultReceipt, brainHomeOf, decisionMcpConsult }`],
      ['async-evidence', 'export function evaluate(payload,', 'export async function evaluate(payload,'],
      ['verified-consult', '  const receipt = freshConsultReceipt({ projectRoot: resolution.projectRoot, brainHome, now });',
        '  const receipt = freshConsultReceipt({ projectRoot: resolution.projectRoot, brainHome, now })\n    || await decisionMcpConsult(payload, { resolution, env, now });'],
      ['mcp-instructions', "    'Consult first (exact curated records, then ranked, one deadline; failure is reported, never empty):',",
        `    'Structured MCP path: fresh canonical memory_owner_identity; complete unfiltered native memory_list inventories; topic memory_search and exact curated memory_retrieve results. After the ADR, Brain decision_record_plan prepares the native project/schema/identity arguments without executing memory operations; native immutable memory_store plus exact memory_retrieve must verify the value.',\n    'A successful generic search, caller-authored receipt, incomplete inventory, failed call or different store does not count.',\n    'Existing CLI path (only where memory CLI access is authorized):',\n    'Consult first (exact curated records, then ranked, one deadline; failure is reported, never empty):',`],
      ['await-cli-verdict', gateMain, `if (isMain()) {
  void (async () => {
    let verdict = { code: ALLOW };
    try {
      const raw = fs.readFileSync(0, 'utf8');
      verdict = await evaluate(JSON.parse(raw || '{}'));
    } catch { verdict = { code: ALLOW }; }
    if (verdict.stdout) process.stdout.write(verdict.stdout);
    if (verdict.stderr) process.stderr.write(\`\${verdict.stderr}\\n\`);
    process.exit(verdict.code);
  })();
}`],
    ] },
  { relative: 'scripts/agentdb-recall.mjs', identify: 'export const CONSEQUENTIAL_BLOCK_MAX_BYTES',
    qualified: source => sha(section(source, 'async function consequentialRecall(', '/**\n * Quiet by default')) === '6169726fdf908e3aba5b2e7017ec6382e8d061470316f6c5bb9072a2008a7c0b',
    edits: [
      ['native-provider-seam', 'rankedSearch = true, session }) {', 'rankedSearch = true, session, search = searchOnce, readExact = exactReads, searchQuery = recallQuery(prompt) }) {'],
      ['executed-mcp-query', "'-q', recallQuery(prompt), '-n', namespace", "'-q', searchQuery, '-n', namespace"],
      ['retained-ranking', '...await searchOnce({ ruflo: bin, store, deadline: searchDeadline, env, scratch, signal, args:',
        '...await search({ ruflo: bin, store, deadline: searchDeadline, env, scratch, signal, args:'],
      ['retained-exact-read', 'const exactResults = await exactReads({ candidates, bin, deadline, env, scratch, signal, session });',
        'const exactResults = await readExact({ candidates, bin, deadline, env, scratch, signal, session });'],
      ['evidence-option', 'consequential = false, enumerateKeys = enumerateCanonicalKeys, diagnosticSessionId } = {}) {',
        'consequential = false, enumerateKeys = enumerateCanonicalKeys, diagnosticSessionId, mcpEvidence } = {}) {'],
      ['no-second-driver', '    const bin = ruflo === undefined ? resolveRuflo({ env }) : ruflo;',
        `    // ${PATCH_MARKER}: provider data is native paired MCP evidence.\n${recallEvidenceBranch}    const bin = ruflo === undefined ? resolveRuflo({ env }) : ruflo;`],
    ] },
  { relative: 'scripts/continuation-gate.mjs', identify: "import { decisionRecordDebt } from './decision-record.mjs';",
    qualified: source => count(source, 'const debt = decisionRecordDebt({ transcriptPath: hookInput.transcript_path, cwd: hookInput.cwd });') === 1,
    edits: [
      ['native-stop-session', '    const debt = decisionRecordDebt({ transcriptPath: hookInput.transcript_path, cwd: hookInput.cwd });',
        `    // ${PATCH_MARKER}: the actual native session binds MCP record evidence.\n    const debt = decisionRecordDebt({ transcriptPath: hookInput.transcript_path, cwd: hookInput.cwd, sessionId: hookInput.session_id });`],
    ] },
];
// 5.5.7 adds permissive public transcript summaries. Keep that public API,
// but policy debt/recall must still use the exact native-owner evidence below.
const recordSpec = SPECS.find(spec => spec.relative === 'scripts/decision-record.mjs');
const recallSpec = SPECS.find(spec => spec.relative === 'scripts/decision-recall-gate.mjs');
const recordSchemaQualified = recordSpec.qualified;
const modernRecord = { ...recordSpec,
  qualified: source => recordSchemaQualified(source)
    && sha(section(source, 'const MCP_CONSULT_TOOL', '// ── CLI')) === '46b58dc32a46ffcbeb8d2e09c454e9d6142d6e07e4f00bb4891630c5e8cf8900',
  edits: [...recordSpec.edits,
    ['native-audit-option', 'export function auditDecisionTurn(records) {',
      'export function auditDecisionTurn(records, { allowUnboundMcp = true } = {}) {'],
    ['native-audit-store', '      if (MCP_STORE_TOOL.test(toolName)) {',
      '      if (allowUnboundMcp && MCP_STORE_TOOL.test(toolName)) {'],
    ['native-audit-read', '      } else if (MCP_RETRIEVE_TOOL.test(toolName)) {',
      '      } else if (allowUnboundMcp && MCP_RETRIEVE_TOOL.test(toolName)) {'],
    ['policy-exact-evidence', 'audit = auditDecisionTurn(currentTurnRecords(read(transcriptPath, { maxMs: 0 })).recs);',
      'audit = auditDecisionTurn(currentTurnRecords(read(transcriptPath, { maxMs: 0 })).recs, { allowUnboundMcp: false });'],
  ] };
const unboundConsult = `  // Issue #569: an MCP-only memory workflow that already succeeded at structured MCP consultation
  // (\`memory_search\` / \`memory_retrieve\` / \`decision_consult\`) in this turn satisfies recall.
  if (hasStructuredMcpConsult({ transcriptPath: payload.transcript_path })) {
    return { code: ALLOW };
  }
`;
const modernRecall = { ...recallSpec, qualified: source => sha(source) === '50a13faa46b41cdd39ec217f1486782adfa2a51ff44bb32d6dd80fb3dc402233',
  edits: recallSpec.edits.map(edit => edit[0] !== 'mcp-consult-import' ? edit : [edit[0],
    'import { isAdrPath, freshConsultReceipt, brainHomeOf, hasStructuredMcpConsult }',
    `// ${PATCH_MARKER}: native MCP evidence is inspected by the decision owner.\nimport { isAdrPath, freshConsultReceipt, brainHomeOf, hasStructuredMcpConsult, decisionMcpConsult }`])
    .concat([['exact-consult-only', unboundConsult,
      '  // ' + PATCH_MARKER + ': generic MCP success is not a canonical consultation receipt.\n']]) };
const evidenceEdit = SPECS.find(spec => spec.relative === 'scripts/decision-record.mjs').edits[0];
// Exact released #569 server contribution. Unknown or partial edits do not gain
// authority from a marker; the complete predecessor and forward bytes must match.
const releasedServerEdits = [
  [SPECS[0].edits[0][1], "import { dispatchManagedCli } from './managed-cli-generation.mjs';\nimport { dispatchDecisionPlan } from './managed-cli-generation.mjs';"],
  [SPECS[0].edits[1][1], `// ${PATCH_MARKER}: preparation only; no memory/CLI/network operation.\nconst DECISION_RECORD_PLAN_TOOL = ${JSON.stringify(PLAN_TOOL)};\nconst FALLBACK_TOOLS = [SEARCH_TOOL, MANAGED_MEMORY_DIAGNOSTIC_TOOL, ...MANAGED_CLI_TOOLS, DECISION_RECORD_PLAN_TOOL];`],
  [SPECS[0].edits[2][1], `      if (params?.name === DECISION_RECORD_PLAN_TOOL.name)
        return clientOk(id, await dispatchDecisionPlan(params.name, params.arguments || {}));
      if (params?.name === 'ruvnet_cli_help' || params?.name === 'ruvnet_cli_run'`],
];
const releasedServerForward = source => releasedServerEdits.reduce((s, [from, to]) => s.replace(from, () => to), source);
function releasedServer(source) {
  if (releasedServerEdits.some(([, to]) => count(source, to) !== 1)) return null;
  const prior = releasedServerEdits.reduceRight((s, [from, to]) => s.replace(to, () => from), source);
  return SPECS[0].qualified(prior) && releasedServerForward(prior) === source ? prior : null;
}
function releasedEvidence(source) {
  const start = `// ${PATCH_MARKER}: paired native results, no memory transport.\n`;
  if (count(source, start) !== 1 || count(source, consultAnchor) !== 1) return null;
  const from = source.indexOf(start), to = source.indexOf(consultAnchor, from);
  if (to < from) return null;
  const contribution = source.slice(from, to + consultAnchor.length);
  // Exact released string-only and later object-value/tail-reader contributions.
  // Neither a marker nor an approximate legacy reader grants historical trust.
  return ['83b0eedd51d307e6668047a91b5c45b0843f5915079280cabc77819f84b549ea',
    'ba93f18efd2088260859afbc1a41b009ceb706ed98a0c0311e408a2bc51203a2'].includes(sha(contribution))
    ? contribution : null;
}
const currentContribution = source => {
  const released = releasedEvidence(source);
  if (released) return source.replace(released, () => evidenceEdit[2]);
  const server = releasedServer(source);
  return server === null ? source : SPECS[0].edits.reduce((s, [, from, to]) => s.replace(from, () => to), server);
};
const specFor = source => {
  const spec = SPECS.find(spec => source.includes(spec.identify));
  if (spec === recordSpec && source.includes('hasStructuredMcpConsult')) return modernRecord;
  if (spec === recallSpec && source.includes('hasStructuredMcpConsult')) return modernRecall;
  return spec;
};
export const hasPatch = source => source.includes(PATCH_MARKER);
export function reverseSource(source) {
  source = currentContribution(source);
  const spec = specFor(source);
  return spec ? spec.edits.reduceRight((text, [, from, to]) => text.replace(to, () => from), source) : source;
}
// Named siblings may inspect their predecessor only after this complete exact
// inverse/replay proof. This does not authenticate unrelated source changes;
// the composer still proves the whole file against its retained pristine.
export function exactDecisionPredecessor(source) {
  if (!hasPatch(source)) return source;
  const preceding = reverseSource(source);
  if (preceding === source || hasPatch(preceding)) return null;
  const replay = patchSource(preceding);
  return !replay.missing.length && replay.next === currentContribution(source) ? preceding : null;
}
export function patchSource(source) {
  const spec = specFor(source);
  const refused = reason => ({ next: source, applied: [], missing: [reason] });
  if (!spec) return refused('native-decision-member');
  if (hasPatch(source)) {
    const prior = reverseSource(source);
    if (prior === source || hasPatch(prior)) return refused('foreign-decision-contribution');
    const replay = patchSource(prior);
    return replay.missing.length || replay.next !== currentContribution(source) ? refused('unproved-decision-composition')
      : { next: replay.next, applied: replay.next === source ? [] : ['native-decision-integration-upgrade'], missing: [] };
  }
  if (!spec.qualified(source) || spec.edits.some(([, from, to]) => count(source, from) !== 1 || source.includes(to)))
    return refused('unqualified-native-decision-profile');
  return { next: spec.edits.reduce((text, [, from, to]) => text.replace(from, () => to), source),
    applied: spec.edits.map(([id]) => id), missing: [] };
}
export const isPatched = source => {
  const result = hasPatch(source) && patchSource(source);
  return !!result && !result.missing.length && result.next === source;
};
export function recover(source) {
  const server = releasedServer(source);
  if (server !== null) return { candidate: server, verify: releasedServerForward };
  const released = releasedEvidence(source);
  if (!released) return null;
  const candidate = exactDecisionPredecessor(source);
  if (candidate === null) return null;
  return { candidate, verify: prior => {
    const result = patchSource(prior);
    return result.missing.length || count(result.next, evidenceEdit[2]) !== 1 ? null
      : result.next.replace(evidenceEdit[2], () => released);
  } };
}
// Exact public 5.4.1/5.5.2 members and the retained native persistent MCP shell.
// This is a preflight projection, never a claim that pristine is already patched.
const NATIVE = {
  'mcp/server.mjs': ['36f4a76fc76d4c331bef088e98fad037f947190a7faca19dfde341fa0d17e337',
    '92a7141031334ae7b430b6c3c6a4ff506527369ed515c98bb4eee5b65356a7be',
    '75a0b926d71065f65ff59f809911f8491812119c78f58785680468387866f1ec',
    'db9db3ca6ee3ee7a715b6e03c287f506f01c790744c96278d3c8dde3809ef0e1'],
  'mcp/managed-cli-generation.mjs': ['77eb59981c32cb8557a10700111b80eff41cb29ed4fea9b2d82315c8628e437f'],
  'scripts/decision-record.mjs': ['e6c867eb71dd8f113a8e35ab44d3dcef6b2de11750d1d6d00b78a6d08d8c6021',
    '6c3865929dba34e87762989cfcad812cb8cb87387e26a0aad4c2866a80ecce13'],
  'scripts/decision-recall-gate.mjs': ['3160119099a3e299d59eed1c05a55a1707bcbc0cb0c5cbed33f03c4b4bd0209d',
    '50a13faa46b41cdd39ec217f1486782adfa2a51ff44bb32d6dd80fb3dc402233'],
  'scripts/agentdb-recall.mjs': ['e2932e480b637cb16a377903841fc2b5cfd00b452793edfc23d9366bd225d92e'],
  'scripts/continuation-gate.mjs': ['8af9710984324d4d0c3a459c63c6a3e516dd30ef327f3f10036d915810ed3cdd'],
};
function predecessors(relative) {
  const boundary = { name: 'brain-managed-memory-boundary', atomic: true,
    hasPatch: source => source.includes(memoryBoundary.PATCH_MARKER), reverse: memoryBoundary.reverseMcp,
    patchSource: source => memoryBoundary.isPatched('mcp', source)
      ? { next: source, applied: [], missing: [] } : memoryBoundary.patchMcp(source) };
  return ({
    'mcp/server.mjs': [boundary], 'mcp/managed-cli-generation.mjs': [],
    'scripts/decision-record.mjs': [scratch.descriptor], 'scripts/decision-recall-gate.mjs': [],
    'scripts/agentdb-recall.mjs': [recallWithdrawal.descriptor, scratch.descriptor, recallOwner.descriptor, timeouts.descriptor],
    'scripts/continuation-gate.mjs': [completion.descriptor, gemini.descriptor],
  })[relative] || [];
}
export function projectPreflight(source, { relative = specFor(source)?.relative, selected = [], includePristine = false } = {}) {
  const refuse = reason => ({ next: source, applied: [], missing: [reason] });
  if (typeof includePristine !== 'boolean' || !Array.isArray(selected) || !selected.every(name => typeof name === 'string') || !NATIVE[relative]
      || specFor(source)?.relative !== relative) return refuse('unqualified native decision member');
  const required = relative === 'mcp/server.mjs' ? 'brain-managed-memory-boundary'
    : relative === 'scripts/agentdb-recall.mjs' ? recallOwner.NAME : null;
  if (required && !selected.includes(required)) return refuse(`required selected predecessor: ${required}`);
  const before = exactDecisionPredecessor(source);
  if (before === null) return refuse('unproved decision MCP contribution');
  const owners = predecessors(relative);
  let pristine = before;
  for (const owner of [...owners].reverse()) if (owner.hasPatch?.(pristine)) pristine = owner.reverse(pristine);
  if (!NATIVE[relative].includes(sha(pristine))
      || before !== pristine && !isKnownComposition(pristine, before, owners))
    return refuse('unproved native decision predecessor composition');
  let projected = pristine;
  const plannedOwners = owners.filter(owner => selected.includes(owner.name));
  for (const owner of plannedOwners) {
    const result = contribute(owner, projected);
    if (result.missing.length) return refuse(`${owner.name}: ${result.missing.join(', ')}`);
    projected = result.out;
  }
  const result = patchSource(projected);
  return { ...result, pristineSha256: sha(pristine), predecessorSha256: sha(projected),
    ...(includePristine ? { pristine } : {}),
    owners: plannedOwners.map(owner => owner.name), currentIsPristine: source === pristine };
}
// The #102 transaction may add our contribution, never install a fragment of a
// selected sibling bundle. Those owners retain their existing admission checks.
export function installedPredecessorProof(files, { selected = [] } = {}) {
  const owners = new Map();
  for (const file of files) {
    const current = fs.readFileSync(file, 'utf8'), relative = specFor(current)?.relative;
    const proof = projectPreflight(current, { relative, selected });
    const preceding = exactDecisionPredecessor(current);
    if (proof.missing.length || preceding === null || sha(preceding) !== proof.predecessorSha256)
      throw Error(`${file}: complete the selected predecessor installation before decision publication`);
    for (const owner of predecessors(relative).filter(owner => selected.includes(owner.name))) owners.set(owner.name, owner);
  }
  for (const owner of owners.values()) {
    const proof = owner.preflight?.() || { ok: true };
    if (!proof.ok) throw Error(`${owner.name}: ${proof.errors.join('; ')}`);
    for (const file of owner.discover?.() || []) {
      const preceding = exactDecisionPredecessor(fs.readFileSync(file, 'utf8'));
      if (preceding === null || !owner.isPatched(preceding))
        throw Error(`${file}: selected ${owner.name} bundle is not fully installed`);
    }
  }
}
export function discover() {
  const surfaces = discoverBrain({ includeOwned: true, allowMissingActive: true,
  includeRegisteredMcp: true, includePublishers: true, qualifyPublishers: false,
  ownedMarkers: [PATCH_MARKER], ownedRelatives: SPECS.map(spec => spec.relative), requiredRelatives: [],
  });
  const active = surfaces.find(surface => surface.label.startsWith('native active generation '));
  const before = active && exactDecisionPredecessor(fs.readFileSync(path.join(active.root, 'mcp/server.mjs'), 'utf8'));
  // The exact legacy native shell lacks this integration. Preserve its existing
  // #102-only publisher scope, while keeping all original #569 members visible
  // to preflight as unsupported. Unknown/partial sources never take this path.
  const legacy = before !== null && before !== undefined
    && sha(memoryBoundary.reverseMcp(before)) === '8950bbdd4a58adff3cab7cab5d77bbaa79704a12fc1c054b1dfd71c8e9ba94a0';
  const ownedOrIncomplete = surface => ['mcp/server.mjs', 'mcp/managed-cli-generation.mjs'].some(relative => {
    try { return hasPatch(fs.readFileSync(path.join(surface.root, relative), 'utf8')); }
    catch { return true; } // Keep incomplete ownership visible to preflight.
  });
  const existingDecision = surfaces.some(surface => !surface.publisher && ownedOrIncomplete(surface));
  return surfaces.filter(surface => !surface.publisher || surface.kind === 'full' || !legacy || existingDecision
    || ownedOrIncomplete(surface))
    .flatMap(surface => SPECS.filter(spec => surface.kind === 'full' || spec.relative.startsWith('mcp/'))
      .map(spec => path.join(surface.root, spec.relative)));
}
// The composer supplies its actual selected names; importing state here would
// create a patcher -> registry -> composer initialization cycle.
export function preflight(files = discover(), { selected = [] } = {}) {
  const errors = publisherPreflight(files).errors;
  for (const file of files) try {
    const stat = fs.lstatSync(file);
    if (!stat.isFile() || stat.isSymbolicLink() || !stat.size
        || existingPathRelative(path.dirname(path.dirname(file)), file) === null) throw Error('unsafe native decision member');
    const result = projectPreflight(fs.readFileSync(file, 'utf8'), { selected,
      relative: path.relative(path.dirname(path.dirname(file)), file).split(path.sep).join('/') });
    if (result.missing.length) throw Error(result.missing.join(', '));
  } catch (error) { errors.push(`${file}: ${error.message}`); }
  return { ok: errors.length === 0, errors };
}
export const descriptor = { name: NAME, atomic: true, missingIsIncomplete: true,
  discover, preflight, patchSource, hasPatch, isPatched, reverse: reverseSource, recover,
  applicability: publisherApplicability };
