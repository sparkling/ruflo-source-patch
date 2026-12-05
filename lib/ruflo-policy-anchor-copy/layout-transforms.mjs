// Pure four-member layout contribution. No patcher/registry import cycle.
import { createAnchorLayoutIO } from './layout-io.mjs';
import { createAnchorLayoutCodec } from './layout-codec.mjs';
import { createAnchorLayoutHistory } from './layout-history.mjs';
import { createAnchorMutableWrites, mutableWriterEdits } from './layout-mutable.mjs';
import { createAnchorLayoutProtocol } from './layout-protocol.mjs';
import { createAnchorLayoutOwner } from './layout-owner.mjs';
import { createAnchorLayoutPair } from './layout-pair.mjs';
import { createAnchorLayoutControl } from './layout-control.mjs';
import { createAnchorLayoutLifecycle } from './layout-lifecycle.mjs';
import { createAnchorLayoutContexts, rspStageLayoutAnchor, rspRefreshLayoutMirror } from './layout-context.mjs';
import { applyLayoutEdits, pinnedReaderEdits } from './layout-reader.mjs';

export const LAYOUT_MARKER = 'ruflo-source-patch (ruflo#4883 bounded-anchor-layout-v1)';
export const LAYOUT_CAPABILITY = 'rsp-authenticated-anchor-layout-v1';
const boundary = (name, body) => `// ${LAYOUT_MARKER}: ${name} begin\n${body}\n// ${LAYOUT_MARKER}: ${name} end`;
const readerHeader = boundary('reader', `${createAnchorLayoutContexts.toString()}
const rspLayoutContexts = createAnchorLayoutContexts(ATOMIC_JSON_WRITER);
export const rspOpenLayoutContext = rspLayoutContexts.open;
export const rspTakeLayoutEntry = rspLayoutContexts.take;`);
const ledgerHeader = boundary('ledger', `import { rspTakeLayoutEntry } from './policy-anchor-log.js';
export const rspLayoutValidEntry = validEntry;
export ${rspStageLayoutAnchor.toString()}
export ${rspRefreshLayoutMirror.toString()}`);
const runtimeHeader = boundary('runtime', `import * as rspLayoutFS from 'node:fs';
import * as rspLayoutPath from 'node:path';
import * as rspLayoutCrypto from 'node:crypto';
import { rspPinnedAnchorEntries, rspOpenLayoutContext } from './policy-anchor-log.js';
import { rspLayoutValidEntry, rspStageLayoutAnchor, rspRefreshLayoutMirror } from './policy-ledger-anchor.js';
${[createAnchorLayoutIO, createAnchorLayoutCodec, createAnchorLayoutHistory, createAnchorMutableWrites,
  createAnchorLayoutProtocol, createAnchorLayoutPair, createAnchorLayoutControl, createAnchorLayoutOwner,
  createAnchorLayoutLifecycle].map(fn => fn.toString()).join('\n')}
const rspLayoutCodec = createAnchorLayoutCodec(rspLayoutCrypto);
const rspLayoutControl = createAnchorLayoutControl(rspLayoutCodec);
let rspLayoutLifecycle;
const rspLayoutMutable = createAnchorMutableWrites(rspLayoutFS, rspLayoutPath, ATOMIC_JSON_WRITER);
const rspLayoutPair = createAnchorLayoutPair({ fs: rspLayoutFS, path: rspLayoutPath, crypto: rspLayoutCrypto,
    codec: rspLayoutCodec, createIO: createAnchorLayoutIO, mutable: rspLayoutMutable, paths, trustPaths,
    stateAuthentication, verifyStateAnchor, writeStateFiles: (...args) => writePolicyStateFiles(...args),
    writeAtomic: (...args) => writeJsonAtomic(...args) });
const rspLayoutOwner = createAnchorLayoutOwner({ fs: rspLayoutFS, path: rspLayoutPath, crypto: rspLayoutCrypto,
    codec: rspLayoutCodec, createIO: createAnchorLayoutIO, createHistory: createAnchorLayoutHistory,
    createProtocol: createAnchorLayoutProtocol, mutable: rspLayoutMutable, paths, trustPaths, policyTrustRoot,
    nativeEntries: rspPinnedAnchorEntries, validEntry: rspLayoutValidEntry, openContext: rspOpenLayoutContext,
    pairOwner: rspLayoutPair, control: rspLayoutControl,
    resumeReverse: (...args) => rspLayoutLifecycle.finishReverse(...args),
    writeAtomic: (...args) => writeJsonAtomic(...args),
    verifyLedger: state => AgenticPolicyEngine.fromState(state, {
        signingKey: process.env.CLAUDE_FLOW_POLICY_SIGNING_KEY, keyId: process.env.CLAUDE_FLOW_POLICY_KEY_ID }).verifyLedger(),
    assessAnchors, stageAnchor: rspStageLayoutAnchor, writeMirror: rspRefreshLayoutMirror });
rspLayoutLifecycle = createAnchorLayoutLifecycle({ fs: rspLayoutFS, path: rspLayoutPath, crypto: rspLayoutCrypto,
    codec: rspLayoutCodec, control: rspLayoutControl, createIO: createAnchorLayoutIO,
    createHistory: createAnchorLayoutHistory, pairOwner: rspLayoutPair, mutable: rspLayoutMutable,
    paths, policyTrustRoot, nativeEntries: rspPinnedAnchorEntries, validEntry: rspLayoutValidEntry,
    openContext: rspOpenLayoutContext, owner: rspLayoutOwner,
    verifyLedger: state => AgenticPolicyEngine.fromState(state, {
        signingKey: process.env.CLAUDE_FLOW_POLICY_SIGNING_KEY, keyId: process.env.CLAUDE_FLOW_POLICY_KEY_ID }).verifyLedger(),
    assessAnchors, writeAtomic: (...args) => writeJsonAtomic(...args), writeMirror: rspRefreshLayoutMirror,
    async fullAudit(root, state) {
        const io = createAnchorLayoutIO(rspLayoutFS, rspLayoutPath, rspLayoutCrypto, paths(root).dir);
        const held = io.open('receipts.ledger.jsonl', { optional: true });
        try {
            const snapshot = held && { fd: held.fd, size: Number(held.before.size) };
            const result = await verifyFullPolicyLedger(snapshot, state, {
                signingKey: process.env.CLAUDE_FLOW_POLICY_SIGNING_KEY, keyId: process.env.CLAUDE_FLOW_POLICY_KEY_ID });
            if (!result.valid) rspLayoutCodec.fail('full-receipt-audit:' + result.error);
            if (held) io.check(held);
        } finally { io.close(held); }
    } });
export async function rspPolicyAnchorLayout(root, action = 'status', adoption) {
    if (!['status', 'convert', 'reverse', 'confirmReversal'].includes(action)) rspLayoutCodec.fail('maintenance-action');
    const release = await acquireLock(paths(root).lock);
    try {
        if (action !== 'status') {
            if (typeof adoption?.verifyBefore !== 'function') rspLayoutCodec.fail('maintenance-expectation-required');
            adoption.verifyBefore(await rspLayoutLifecycle.status(root));
        }
        return await rspLayoutLifecycle[action](root, adoption);
    } finally { release(); }
}`);

function scoped(source, start, end, edits, inverse) {
  const from = source.indexOf(start), to = source.indexOf(end, from + start.length);
  if (from < 0 || to < 0 || source.indexOf(start, from + start.length) !== -1) throw Error('unproved-anchor-layout-function');
  try { return source.slice(0, from) + applyLayoutEdits(source.slice(from, to), edits, inverse) + source.slice(to); }
  catch { throw Error('unproved-anchor-layout-function-edits: ' + start); }
}
const leaseFinally = ['    finally {\n        release();', '    finally {\n        try { rspLayoutLease?.close(); } finally { release(); }'];
const transactionEdits = [
  ['export async function withPolicyTransaction(projectRoot, operation, options = {}) {',
    'export async function withPolicyTransaction(projectRoot, operation, options = {}) {\n    let rspLayoutLease;'],
  ['        const loaded = loadPolicyState(projectRoot);', '        const loaded = loadPolicyState(projectRoot);\n        rspLayoutLease = await rspLayoutOwner.enter(projectRoot, loaded);'],
  ['        const result = await operation(engine);', '        const result = await operation(engine);\n        rspLayoutLease?.check();'],
  leaseFinally,
];
const verifyEdits = [
  ['export async function verifyPolicyLedger(projectRoot = process.cwd(), options = {}) {',
    'export async function verifyPolicyLedger(projectRoot = process.cwd(), options = {}) {\n    let rspLayoutLease;'],
  ['        const engine = AgenticPolicyEngine.fromState(loadPolicyState(projectRoot), engineOptions);',
    `        const rspLoaded = loadPolicyState(projectRoot);
        rspLayoutLease = await rspLayoutOwner.enter(projectRoot, rspLoaded);
        const engine = AgenticPolicyEngine.fromState(rspLoaded, engineOptions);`],
  leaseFinally,
];
const loadEdits = [["    const parsed = JSON.parse(readFileSync(target.state, 'utf8'));", `    const parsed = JSON.parse(readFileSync(target.state, 'utf8'));
    if (parsed.version === rspLayoutCodec.STATE) return rspLayoutOwner.load(projectRoot, parsed);`]];
const statePairEdits = [
  ['async function writePolicyStateFiles(projectRoot, statePath, state) {', 'async function writePolicyStateFiles(projectRoot, statePath, state, rspWriter = writeJsonAtomic) {'],
  ['            await writeJsonAtomic(anchorPath, anchor);\n            await writeJsonAtomic(statePath, state);',
    '            await rspWriter(anchorPath, anchor);\n            await rspWriter(statePath, state);'],
  ['        await writeJsonAtomic(statePath, state);\n        await writeJsonAtomic(anchorPath, anchor);',
    '        await rspWriter(statePath, state);\n        await rspWriter(anchorPath, anchor);'],
  ['    }\n    await writeJsonAtomic(statePath, state);', '    }\n    await rspWriter(statePath, state);'],
];
const stateEdits = [
  ['    await writePolicyStateFiles(projectRoot, statePath, state);',
    '    if (!(await rspLayoutOwner.write(projectRoot, statePath, state, anchorEvent, by, assessedTip))) {\n    await writePolicyStateFiles(projectRoot, statePath, state);'],
  ['    await recordAnchor(projectRoot, state, writeJsonAtomic, anchorEvent, by, writeJsonAtomic, assessedTip);',
    '    await recordAnchor(projectRoot, state, writeJsonAtomic, anchorEvent, by, writeJsonAtomic, assessedTip);\n    }'],
];
const headerPair = ["const POLICY_DIR = join('.claude-flow', 'policy');", `${runtimeHeader}\nconst POLICY_DIR = join('.claude-flow', 'policy');`];
function runtime(source, inverse) {
  const scopes = [
    ['export async function writeJsonAtomic(', '// #3164: a writer killed', mutableWriterEdits],
    ['async function writePolicyState(', 'async function writePolicyStateFiles(', stateEdits],
    ['async function writePolicyStateFiles(', 'function detectLegacyCapabilities(', statePairEdits],
    ['export function loadPolicyState(', 'export async function autoMigratePolicyStateIfNeeded(', loadEdits],
    ['export async function withPolicyTransaction(', 'function verifyPolicyEvidence(', transactionEdits],
    ['export async function verifyPolicyLedger(', '/**\n * Resolve the caller identity', verifyEdits],
  ];
  let next = inverse ? source : applyLayoutEdits(source, [headerPair]);
  for (const [start, end, edits] of inverse ? [...scopes].reverse() : scopes) next = scoped(next, start, end, edits, inverse);
  return inverse ? applyLayoutEdits(next, [headerPair], true) : next;
}
function reader(source, inverse) {
  const append = source.includes('export function appendedAnchorLog(file, next, validate, rspProof) {')
    ? 'export function appendedAnchorLog(file, next, validate, rspProof) {' : 'export function appendedAnchorLog(file, next, validate) {';
  const edits = [...pinnedReaderEdits,
    ["export const ATOMIC_JSON_WRITER = Symbol('policy-atomic-json-writer');", `export const ATOMIC_JSON_WRITER = Symbol('policy-atomic-json-writer');\n${readerHeader}`],
    ['export function* anchorEntries(file) {', `export function* anchorEntries(file) {
    const rspLayout = rspLayoutContexts.get(file);
    if (rspLayout) { yield* rspLayout.entries(); return; }`],
    [append, `${append}
    const rspLayout = rspLayoutContexts.get(file);
    if (rspLayout) return rspLayout.stage(next, validate);`],
  ];
  return applyLayoutEdits(source, edits, inverse);
}
function ledger(source, inverse) {
  return applyLayoutEdits(source, [["export const ANCHOR_LOG_FILE = 'ledger-anchors.json';",
    `${ledgerHeader}\nexport const ANCHOR_LOG_FILE = 'ledger-anchors.json';`]], inverse);
}
function command(source, inverse) {
  return applyLayoutEdits(source, [
    ["import { anchorPosture } from '../services/policy-ledger-anchor.js';",
      `${boundary('command', "import { rspPolicyAnchorLayout } from '../services/policy-runtime.js';")}\nimport { anchorPosture } from '../services/policy-ledger-anchor.js';`],
    ["            if (operation === 'status') {", "            if (operation === 'anchor-format') return print(await rspPolicyAnchorLayout(root, 'status'));\n            if (operation === 'status') {"],
  ], inverse);
}
export function layoutKind(source) {
  return source.includes('export async function authorizeMcpTool(') ? 'runtime'
    : source.includes('export function* anchorEntries(file) {') ? 'reader'
      : source.includes('export async function recordAnchor(') ? 'ledger'
        : source.includes('export const policyCommand = {') ? 'command' : undefined;
}
export function transformLayout(source, inverse = false) {
  const kind = layoutKind(source);
  if (!kind) throw Error('unknown-anchor-layout-member');
  return ({ runtime, reader, ledger, command })[kind](source, inverse);
}
export function reverseLayout(source) {
  if (!source.includes(LAYOUT_MARKER)) return source;
  try {
    const clean = transformLayout(source, true);
    return !clean.includes(LAYOUT_MARKER) && transformLayout(clean) === source ? clean : source;
  } catch { return source; }
}
