// Brain-owned, read-only preparation. Returned requests are proposals, never receipts.
export const PLAN_TOOL = {
  name: 'decision_record_plan',
  description: 'Prepare a native decision record and explicit Ruflo MCP requests for this server project. '
    + 'Does not read or write memory, execute requests, grant approval, or prove consultation/recording. '
    + 'Use the actual Claude session ID; the native hook independently verifies completed MCP evidence.',
  inputSchema: { type: 'object', additionalProperties: false, required: ['what', 'sessionId'], properties: {
    what: { type: 'string' }, why: { type: 'string' }, shape: { type: 'string' },
    status: { type: 'string', enum: ['ratified', 'detected-unconfirmed'] },
    sessionId: { type: 'string', minLength: 1, maxLength: 128 },
    evidence: { type: 'array', maxItems: 8, items: { type: 'object', additionalProperties: false,
      required: ['kind', 'ref'], properties: { kind: { type: 'string', enum: ['path', 'commit', 'receipt', 'adr', 'url'] }, ref: { type: 'string' } } } },
    supersedes: { type: 'array', maxItems: 8, items: { type: 'string' } },
  } },
  annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
};

export function createDecisionRecordPlan(native) {
  return function planDecisionRecord(input, { env = process.env, cwd = process.cwd(), now = Date.now() } = {}) {
    const refused = reason => ({ ok: false, authority: false, executed: false, receipt: false, reason });
    try {
      const keys = ['what', 'why', 'shape', 'status', 'sessionId', 'evidence', 'supersedes'];
      if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).some(key => !keys.includes(key))
          || typeof input.sessionId !== 'string' || !input.sessionId || input.sessionId.length > 128
          || ['what', 'why', 'shape', 'status'].some(key => input[key] !== undefined && typeof input[key] !== 'string')
          || input.evidence !== undefined && (!Array.isArray(input.evidence) || input.evidence.length > 8 || input.evidence.some(row => !row || typeof row !== 'object'
            || Array.isArray(row) || Object.keys(row).some(key => !['kind', 'ref'].includes(key))
            || typeof row.kind !== 'string' || typeof row.ref !== 'string'))
          || input.supersedes !== undefined && (!Array.isArray(input.supersedes) || input.supersedes.length > 8 || input.supersedes.some(key => typeof key !== 'string')))
        return refused('Invalid decision planning arguments; project, store, identity, host and time are native-owned');
      const target = native.resolveTurnDb({ projectDir: cwd, brainHome: native.brainHomeOf(env), gitTimeoutMs: 1000 });
      if (target.skipped) return refused('Native project privacy/adoption policy refused planning');
      const resolution = native.resolveProjectStore({ projectDir: cwd, gitTimeoutMs: 1000 });
      if (!target.projectRoot || target.projectRoot !== resolution.projectRoot || target.db !== resolution.canonicalAgentDbPath
          || !native.isRegularStore(target.db)) return refused('Canonical project owner unavailable');
      const built = native.buildDecisionRecord(input, { projectRoot: target.projectRoot, projectIdentity: resolution.projectIdentity.id,
        host: 'claude', session: input.sessionId, now, exclusions: target.contentPathExcludes || [] });
      if (built.errors.length) return refused('Invalid native decision: ' + built.errors.join('; '));
      const scope = { namespace: native.basename(target.projectRoot), dbPath: target.db, nativeResult: true };
      const read = key => ({ tool: 'memory_retrieve', arguments: { ...scope, key } });
      const store = (key, value) => ({ tool: 'memory_store', arguments: { ...scope, key, value,
        upsert: false, requireNative: true, appendOnly: true, provenance_type: 'agent_output' } });
      return { ok: true, authority: false, executed: false, receipt: false, projectRoot: target.projectRoot,
        projectIdentity: resolution.projectIdentity.id, sessionId: input.sessionId,
        owner: { tool: 'memory_owner_identity', arguments: {} },
        inspectSuperseded: built.record.supersedes.map(read), inspectExisting: read(built.key),
        store: store(built.key, built.value), verify: read(built.key),
        supersession: built.record.supersedes.map(key => ({ inspectExisting: read(native.tombstoneKey(key)),
          store: store(native.tombstoneKey(key), JSON.stringify({ schema: native.SUPERSESSION_SCHEMA, schemaVersion: 1,
            project: target.projectRoot, superseded: key, by: built.key, at: built.record.at })), verify: read(native.tombstoneKey(key)) })),
        instructions: 'Proposed arguments only. Verify the native owner, prior superseded records and absence/conflict before any store. '
          + 'Do not replay an uncertain store or replace an existing value. Verify exact complete content afterward. '
          + 'An existing same-project tombstone may already retire its old key. The hook verifies native operation success and exact evidence; this plan proves neither.',
      };
    } catch { return refused('Native decision planning unavailable'); }
  };
}
