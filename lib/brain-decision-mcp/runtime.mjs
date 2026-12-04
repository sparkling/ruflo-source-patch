import { createDecisionMcpEvidence } from './evidence.mjs';
import { createDecisionRecordPlan } from './plan.mjs';

// A complete consultation snapshot, without changing native turn-capture tails.
// Parse every record; retain tool records unchanged for the existing evidence guards.
export function createDecisionMcpTranscriptReader({ fs, path, now = Date.now }) {
  return (transcriptPath, deadline) => {
    const fail = reason => { throw new Error(`Decision MCP transcript unavailable: ${reason}`); };
    const checkTime = () => {
      if (!Number.isFinite(deadline) || now() >= deadline) fail('deadline');
    };
    const keys = ['dev', 'ino', 'uid', 'mode', 'size', 'mtimeNs', 'ctimeNs'];
    const same = (left, right) => keys.every(key => left[key] === right[key]);
    checkTime();
    if (typeof transcriptPath !== 'string' || !path.isAbsolute(transcriptPath) || !/\.jsonl$/i.test(transcriptPath)
        || fs.realpathSync(transcriptPath) !== transcriptPath) fail('path');
    const before = fs.lstatSync(transcriptPath, { bigint: true });
    if (!before.isFile() || before.isSymbolicLink() || (typeof process.getuid === 'function'
        && before.uid !== BigInt(process.getuid()))) fail('owner');
    const size = Number(before.size);
    if (!Number.isSafeInteger(size) || size < 0) fail('size');
    checkTime();
    const handle = fs.openSync(transcriptPath, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
    const records = [];
    try {
      if (!same(before, fs.fstatSync(handle, { bigint: true }))) fail('opened identity');
      const chunk = Buffer.alloc(64 * 1024), decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
      let offset = 0, fragments = [], retained = 0;
      const emit = () => {
        checkTime();
        let line, record;
        try { line = decoder.decode(Buffer.concat(fragments, retained)); }
        catch { fail('UTF-8'); }
        fragments = []; retained = 0;
        if (line.trim()) {
          try { record = JSON.parse(line); } catch { fail('JSON'); }
          // calls() only consumes these blocks. Do not filter by owner/session,
          // identity age or success: those checks and pending history must survive.
          if (Array.isArray(record?.message?.content) && record.message.content.some(block =>
            block?.type === 'tool_use' || block?.type === 'tool_result')) records.push(record);
        }
        checkTime();
      };
      while (offset < size) {
        checkTime();
        const wanted = Math.min(chunk.length, size - offset);
        const count = fs.readSync(handle, chunk, 0, wanted, offset);
        if (!Number.isSafeInteger(count) || count <= 0 || count > wanted) fail('incomplete read');
        offset += count;
        let start = 0, end;
        while ((end = chunk.indexOf(10, start)) !== -1 && end < count) {
          fragments.push(Buffer.from(chunk.subarray(start, end))); retained += end - start;
          emit(); start = end + 1;
        }
        if (start < count) { fragments.push(Buffer.from(chunk.subarray(start, count))); retained += count - start; }
      }
      if (retained) emit(); // A complete final JSON record need not have a trailing LF.
      checkTime();
      if (!same(before, fs.fstatSync(handle, { bigint: true }))
          || fs.realpathSync(transcriptPath) !== transcriptPath
          || !same(before, fs.lstatSync(transcriptPath, { bigint: true }))) fail('changed snapshot');
    } finally { fs.closeSync(handle); }
    checkTime();
    return records;
  };
}

// Serialized into decision-record.mjs, where every referenced owner is native.
// No network client, CLI process, receipt writer or database reader is added.
export const runtimeSource = `${createDecisionMcpEvidence.toString()}
const decisionMcpEvidence = createDecisionMcpEvidence({ DECISION_SCHEMA, SUPERSESSION_SCHEMA,
  CONSULT_MAX_AGE_MS, validateDecisionRecord, buildDecisionRecord, decisionKey, tombstoneKey });
${createDecisionRecordPlan.toString()}
export const planDecisionRecord = createDecisionRecordPlan({ resolveTurnDb, resolveProjectStore, brainHomeOf,
  buildDecisionRecord, tombstoneKey, SUPERSESSION_SCHEMA, basename: path.basename,
  isRegularStore: file => fs.statSync(file).isFile() });

${createDecisionMcpTranscriptReader.toString()}
const readDecisionMcpConsultation = createDecisionMcpTranscriptReader({ fs, path });

function decisionMcpTranscript(transcriptPath) {
  if (typeof transcriptPath !== 'string' || !path.isAbsolute(transcriptPath) || !/\\.jsonl$/i.test(transcriptPath)
      || fs.realpathSync(transcriptPath) !== transcriptPath) throw new Error('Unqualified decision MCP transcript');
  const before = fs.lstatSync(transcriptPath, { bigint: true });
  if (!before.isFile() || before.isSymbolicLink() || (typeof process.getuid === 'function'
      && before.uid !== BigInt(process.getuid()))) throw new Error('Unowned decision MCP transcript');
  const lines = readSettledTranscript(transcriptPath, { maxMs: 0 });
  const after = fs.lstatSync(transcriptPath, { bigint: true });
  if (['dev', 'ino', 'size', 'mtimeNs', 'ctimeNs'].some(key => before[key] !== after[key]))
    throw new Error('Decision MCP transcript changed while reading');
  // The native tail reader already discards its partial first record. Every
  // retained nonempty line must parse: an incomplete last or malformed interior
  // record may contain a failed/pending operation and must not disappear.
  const records = [];
  for (const line of lines) if (line.trim()) records.push(JSON.parse(line));
  return { records, lines };
}

export async function decisionMcpConsult(payload, { resolution, env, now }) {
  try {
    const deadline = Number(env.RUVNET_DECISION_DEADLINE);
    if (!Number.isFinite(deadline) || deadline <= Date.now()) return null;
    const context = { projectRoot: resolution.projectRoot, storePath: resolution.canonicalAgentDbPath,
      namespace: path.basename(resolution.projectRoot), sessionId: payload.session_id, now };
    const records = readDecisionMcpConsultation(payload.transcript_path, deadline);
    const provider = decisionMcpEvidence.recallProvider(records, context);
    const { recall } = await import('./agentdb-recall.mjs');
    const result = await recall({ prompt: provider.topic, projectDir: resolution.projectRoot, env,
      consequential: true, absoluteDeadline: deadline,
      binding: { projectRoot: context.projectRoot, storePath: context.storePath, sessionId: context.sessionId },
      mcpEvidence: { ...context, ...provider } });
    if (Date.now() >= deadline || !/^ok-/.test(result?.outcome || '') || result.receipt?.authority !== false) return null;
    return { kind: 'decision-consult', projectRoot: resolution.projectRoot, at: new Date(now).toISOString(),
      outcome: result.outcome, source: 'native-mcp-transcript', categories: result.receipt.categories,
      records: result.receipt.records };
  } catch { return null; } // Unproved evidence never creates a consultation receipt.
}

function decisionMcpRecorded({ transcriptPath, cwd, sessionId, env, created }) {
  try {
    const privacy = resolveTurnDb({ projectDir: cwd, brainHome: brainHomeOf(env), gitTimeoutMs: 500 });
    if (privacy.skipped || !privacy.projectRoot || !privacy.db || typeof sessionId !== 'string' || !sessionId) return false;
    const resolution = resolveProjectStore({ projectDir: cwd, gitTimeoutMs: 500 });
    if (privacy.projectRoot !== resolution.projectRoot || privacy.db !== resolution.canonicalAgentDbPath) return false;
    const { lines } = decisionMcpTranscript(transcriptPath);
    const turn = currentTurnRecords(lines);
    if (!turn.boundaryFound) return false;
    const ids = new Map(), createdAfter = Object.create(null);
    turn.recs.forEach((record, index) => {
      const content = record?.message?.content;
      if (!Array.isArray(content)) return;
      for (const item of content) {
        if (record.type === 'assistant' && item?.type === 'tool_use' && item.name === 'Write'
            && created.includes(item.input?.file_path)) ids.set(item.id, item.input.file_path);
        if (record.type === 'user' && item?.type === 'tool_result' && ids.has(item.tool_use_id)
            && item.is_error !== true && record.toolUseResult?.type === 'create') createdAfter[ids.get(item.tool_use_id)] = index;
      }
    });
    return decisionMcpEvidence.recorded(turn.recs, { projectRoot: resolution.projectRoot,
      projectIdentity: resolution.projectIdentity.id, storePath: privacy.db, namespace: path.basename(privacy.projectRoot),
      sessionId, host: 'claude', exclusions: privacy.contentPathExcludes || [], now: Date.now() },
    { createdAfter, adrPaths: created });
  } catch { return false; } // Missing/failed proof keeps the existing recording debt.
}
`;

export const recallEvidenceBranch = `    // Brain decision MCP evidence: reuse this planner, without starting a reader/CLI.
    if (mcpEvidence !== undefined) {
      if (consequential !== true || mcpEvidence?.projectRoot !== root || mcpEvidence?.storePath !== stores[0]?.path
          || mcpEvidence?.sessionId !== binding.sessionId
          || ['enumerateKeys', 'search', 'readExact'].some(key => typeof mcpEvidence[key] !== 'function'))
        return { ...empty, outcome: 'unavailable', reason: 'unqualified decision MCP evidence' };
      return await consequentialRecall({ prompt, root, store: stores[0], env, deadline, binding, signal, exclusions,
        enumerateKeys: mcpEvidence.enumerateKeys, search: mcpEvidence.search, readExact: mcpEvidence.readExact,
        searchQuery: mcpEvidence.topic });
    }
`;
