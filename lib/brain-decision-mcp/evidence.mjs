// A source-only candidate: consume native tool evidence, never call a memory driver.
// The Brain's existing curated recall and decision validation remain the owners.
export function createDecisionMcpEvidence(native) {
  const plain = value => value !== null && typeof value === 'object' && !Array.isArray(value);
  const fail = reason => { throw new Error(`Decision MCP evidence unavailable: ${reason}`); };
  const prefixes = ['mcp__ruflo__', 'mcp__plugin_ruflo-core_ruflo__'];
  const operations = ['memory_owner_identity', 'memory_list', 'memory_search', 'memory_retrieve', 'memory_store'];
  const tool = name => {
    const prefix = prefixes.find(value => typeof name === 'string' && name.startsWith(value));
    const operation = prefix && name.slice(prefix.length);
    return operations.includes(operation) ? { prefix, operation } : null;
  };
  const failed = value => !plain(value) || value.isError === true
    || (value.isError !== undefined && typeof value.isError !== 'boolean') || value.success === false
    || (Object.hasOwn(value, 'error') && value.error !== null && value.error !== undefined && value.error !== '');
  function body(value, depth = 0) {
    if (depth > 6) return fail('result envelope');
    if (typeof value === 'string') {
      try { return body(JSON.parse(value), depth + 1); } catch { return fail('non-JSON result'); }
    }
    if (Array.isArray(value)) {
      if (value.length !== 1 || value[0]?.type !== 'text' || typeof value[0].text !== 'string') return fail('result blocks');
      return body(value[0].text, depth + 1);
    }
    if (failed(value)) return fail('failed result');
    if (Object.hasOwn(value, 'structuredContent')) {
      const structured = body(value.structuredContent, depth + 1);
      if (value.content !== undefined && JSON.stringify(body(value.content, depth + 1)) !== JSON.stringify(structured))
        return fail('conflicting result representations');
      return structured;
    }
    if (Array.isArray(value.content)) return body(value.content, depth + 1);
    return value;
  }
  function context(ctx) {
    if (!plain(ctx) || typeof ctx.projectRoot !== 'string' || !ctx.projectRoot.startsWith('/')
        || typeof ctx.storePath !== 'string' || !ctx.storePath.startsWith('/')
        || typeof ctx.sessionId !== 'string' || !ctx.sessionId || !Number.isFinite(ctx.now)) fail('context');
    return ctx;
  }
  function recordTime(record, ctx, fresh) {
    const at = Date.parse(record?.timestamp);
    if (record?.sessionId !== ctx.sessionId || record?.cwd !== ctx.projectRoot || record?.isSidechain
        || !Number.isFinite(at) || at > ctx.now || fresh && ctx.now - at > native.CONSULT_MAX_AGE_MS) fail('session, cwd or freshness');
    return at;
  }
  /** Correlate genuine assistant requests with later native tool-result records. */
  function calls(records, ctx, { latestIdentity = true, fresh = true } = {}) {
    context(ctx);
    if (!Array.isArray(records)) return fail('records');
    const allUses = new Set(), allResults = new Set();
    for (const record of records) {
      if (record?.isSidechain || !Array.isArray(record?.message?.content)) continue;
      for (const block of record.message.content) {
        if (record.type === 'assistant' && block?.type === 'tool_use' && tool(block.name)) {
          if (typeof block.id !== 'string' || !block.id || allUses.has(block.id)) fail('ambiguous request');
          allUses.add(block.id);
        }
        if (record.type === 'user' && block?.type === 'tool_result' && allUses.has(block.tool_use_id)) {
          if (allResults.has(block.tool_use_id)) fail('ambiguous completion');
          allResults.add(block.tool_use_id);
        }
      }
    }
    if ([...allUses].some(id => !allResults.has(id))) fail('pending memory call');
    // A fresh native identity read starts a new consultation. Earlier stale or
    // terminal failed operations remain history; pending calls never disappear.
    const isIdentity = record => record?.type === 'assistant' && !record.isSidechain
      && Array.isArray(record.message?.content) && record.message.content.some(block => block?.type === 'tool_use'
        && tool(block.name)?.operation === 'memory_owner_identity');
    const start = latestIdentity ? records.findLastIndex(isIdentity) : records.findIndex(isIdentity);
    if (start < 0) return fail('missing owner identity');
    const requests = new Map(), completed = new Map();
    records.forEach((record, recordIndex) => {
      if (recordIndex < start) return;
      const content = record?.message?.content;
      if (!Array.isArray(content) || record?.isSidechain) return;
      for (const block of content) {
        const selected = record.type === 'assistant' && block?.type === 'tool_use' && tool(block.name);
        if (selected) {
          if (typeof block.id !== 'string' || !block.id || requests.has(block.id) || !plain(block.input)) fail('ambiguous request');
          requests.set(block.id, { ...selected, id: block.id, input: block.input, requestIndex: recordIndex,
            requestedAt: recordTime(record, ctx, fresh) });
        }
        if (record.type !== 'user' || block?.type !== 'tool_result' || !requests.has(block.tool_use_id)) continue;
        const request = requests.get(block.tool_use_id);
        if (completed.has(request.id) || recordIndex <= request.requestIndex || block.is_error === true
            || (block.is_error !== undefined && typeof block.is_error !== 'boolean') || record.toolUseResult?.interrupted === true) fail('failed or ambiguous completion');
        const at = recordTime(record, ctx, fresh);
        if (at < request.requestedAt) fail('completion order');
        completed.set(request.id, { ...request, result: body(block.content), resultIndex: recordIndex, at });
      }
    });
    if ([...requests.keys()].some(id => !completed.has(id))) fail('pending memory call');
    return [...completed.values()].sort((a, b) => a.resultIndex - b.resultIndex);
  }
  function owned(completed, ctx) {
    const identities = completed.filter(call => call.operation === 'memory_owner_identity');
    if (!identities.length || identities.some(identity => identity.result.protocol !== 1 || identity.result.cwd !== ctx.projectRoot
        || (identity.result.pin !== null && identity.result.pin !== ctx.storePath)
        || Object.keys(identity.input).length)) fail('canonical owner identity');
    const result = completed.filter(call => call.operation !== 'memory_owner_identity');
    for (const call of result) {
      if (!identities.findLast(identity => identity.prefix === call.prefix && identity.resultIndex < call.requestIndex))
        fail('operation before completed owner identity');
      const input = call.input;
      if (input.nativeResult !== true || input.dbPath !== ctx.storePath || input.scope !== undefined
          || input.agentId !== undefined || call.result.success !== true) fail('canonical operation');
    }
    return result;
  }
  function exact(call, namespace, key) {
    const result = call?.result;
    return call?.operation === 'memory_retrieve' && call.input.namespace === namespace && call.input.key === key
      && result?.found === true && result.entry?.key === key && result.entry?.namespace === namespace
      && typeof result.entry.content === 'string' ? result.entry.content : null;
  }
  function latestRead(completed, namespace, key, { after = -1, before = Infinity } = {}) {
    return completed.findLast(call => call.operation === 'memory_retrieve' && call.input.namespace === namespace
      && call.input.key === key && call.requestIndex > after && call.resultIndex < before);
  }
  /** Supply ONLY retained MCP results to the unchanged native curated algorithm. */
  function recallProvider(records, ctx) {
    const completed = owned(calls(records, ctx), ctx);
    let selectionFinished = -1;
    const selected = completed.filter(call => call.operation === 'memory_search');
    const topic = selected.findLast(call => call.input.namespace === ctx.namespace)?.input.query;
    if (typeof topic !== 'string' || !topic.trim()) fail('explicit consultation topic');
    const requireInput = (input, keys) => {
      if (Object.keys(input).some(key => !keys.includes(key))) fail('filtered or unsupported read');
    };
    const enumerateKeys = async ({ storePath, namespaces }) => {
      if (storePath !== ctx.storePath) fail('enumeration owner');
      const value = {};
      for (const namespace of namespaces) {
        const pages = completed.filter(call => call.operation === 'memory_list' && call.input.namespace === namespace);
        if (!pages.length) fail('missing namespace enumeration');
        const keys = new Set(); let offset = 0, total;
        for (const call of pages) {
          const { input, result } = call;
          requireInput(input, ['namespace', 'limit', 'offset', 'dbPath', 'nativeResult', 'includeContent', 'includeEmbedding']);
          if (!Number.isSafeInteger(input.limit) || input.limit < 1 || (input.offset ?? 0) !== offset
              || !Number.isSafeInteger(result.total) || result.total < 0 || !Array.isArray(result.entries)
              || result.entries.length > input.limit || (total !== undefined && total !== result.total)) fail('incomplete enumeration');
          total = result.total;
          for (const entry of result.entries) {
            if (!plain(entry) || entry.namespace !== namespace || typeof entry.key !== 'string' || !entry.key || keys.has(entry.key)) fail('ambiguous enumeration');
            keys.add(entry.key);
          }
          offset += result.entries.length;
          selectionFinished = Math.max(selectionFinished, call.resultIndex);
          if (offset > total || (!result.entries.length && offset !== total)) fail('incomplete enumeration');
        }
        if (offset !== total) fail('incomplete enumeration');
        value[namespace] = [...keys];
      }
      return { ok: true, value };
    };
    const search = async ({ store, args }) => {
      const namespace = args[args.indexOf('-n') + 1], query = args[args.indexOf('-q') + 1];
      if (store.path !== ctx.storePath) fail('search owner');
      const call = selected.findLast(row => row.input.namespace === namespace && row.input.query === query && row.input.limit === 12);
      if (!call) fail('missing native ranked search');
      requireInput(call.input, ['namespace', 'query', 'limit', 'dbPath', 'nativeResult']);
      if (!Array.isArray(call.result.results) || call.result.results.length > 12
          || call.result.results.some(row => !plain(row) || row.namespace !== namespace || typeof row.key !== 'string'
            || !row.key || !Number.isFinite(row.score) || typeof row.content !== 'string')) fail('ranked result');
      selectionFinished = Math.max(selectionFinished, call.resultIndex);
      return { state: 'ok', rows: call.result.results.map(row => ({ ...row, preview: row.content })) };
    };
    const readExact = async ({ candidates }) => {
      const values = new Map();
      for (const candidate of candidates) {
        if (candidate.storePath !== ctx.storePath) fail('exact read owner');
        const call = latestRead(completed, candidate.namespace, candidate.key, { after: selectionFinished });
        if (exact(call, candidate.namespace, candidate.key) === null) fail('missing exact curated read');
        requireInput(call.input, ['namespace', 'key', 'dbPath', 'nativeResult']);
        values.set(candidate, { state: 'ok', value: call.result.entry.content });
      }
      return values;
    };
    return { topic, enumerateKeys, search, readExact };
  }
  function storedValue(value) {
    if (typeof value === 'string') return value;
    if (!plain(value) || ![Object.prototype, null].includes(Object.getPrototypeOf(value))
        || typeof value.toJSON === 'function') return null;
    try {
      // Native memory_store serializes object requests before storing their bytes.
      return JSON.stringify(value, (_key, item) => {
        if (!['object', 'string', 'number', 'boolean'].includes(typeof item)
            || typeof item === 'number' && !Number.isFinite(item)) throw Error('non-JSON value');
        return item;
      });
    } catch { return null; }
  }
  function matchingValue(completed, store, value, { before, after = store.resultIndex } = {}) {
    const call = latestRead(completed, store.input.namespace, store.input.key, { before, after });
    return exact(call, store.input.namespace, store.input.key) === value;
  }
  function immutableStore(call, ctx, value) {
    const input = call?.input;
    return call?.operation === 'memory_store' && input.namespace === ctx.namespace && typeof value === 'string'
      && input.upsert === false && input.requireNative === true && input.appendOnly === true
      && input.provenance_type === 'agent_output' && input.ttl === undefined && input.scope === undefined;
  }
  /** A confirmed store alone is insufficient: require exact native bytes read afterward. */
  function recorded(records, ctx, { after, adrPaths, createdAfter }) {
    context(ctx);
    if (!Array.isArray(adrPaths) || !adrPaths.length) return false;
    const boundaries = new Map(adrPaths.map(file => [file, createdAfter?.[file] ?? after]));
    if ([...boundaries.values()].some(index => !Number.isSafeInteger(index) || index < 0)) return false;
    const completed = owned(calls(records, ctx, { latestIdentity: false, fresh: false }), ctx);
    const covered = new Set();
    for (const store of completed) {
      const value = storedValue(store.input.value);
      if ([...boundaries.values()].every(index => store.requestIndex <= index)
          || !immutableStore(store, ctx, value) || !matchingValue(completed, store, value)) continue;
      let record;
      try { record = JSON.parse(value); } catch { continue; }
      if (native.validateDecisionRecord(record).length || record.project !== ctx.projectRoot
          || record.projectIdentity !== ctx.projectIdentity || record.session !== ctx.sessionId || record.host !== ctx.host) continue;
      const at = Date.parse(record.at);
      if (!Number.isFinite(at) || at > store.requestedAt || store.requestedAt - at > native.CONSULT_MAX_AGE_MS
          || store.input.key !== native.decisionKey(record.what, at)) continue;
      const built = native.buildDecisionRecord(record, { projectRoot: ctx.projectRoot, projectIdentity: ctx.projectIdentity,
        host: ctx.host, session: ctx.sessionId, now: at, exclusions: ctx.exclusions || [] });
      if (built.errors.length || built.value !== value
          || !record.evidence.some(entry => entry.kind === 'adr' && adrPaths.includes(entry.ref))) continue;
      let supersessionComplete = true;
      for (const oldKey of record.supersedes) {
        const prior = latestRead(completed, ctx.namespace, oldKey, { before: store.requestIndex });
        let old;
        try { old = JSON.parse(exact(prior, ctx.namespace, oldKey) || 'null'); } catch { old = null; }
        if (!old || old.schema !== native.DECISION_SCHEMA || old.project !== ctx.projectRoot) { supersessionComplete = false; break; }
        const tombstone = latestRead(completed, ctx.namespace, native.tombstoneKey(oldKey), { after: store.resultIndex });
        let marker;
        try { marker = JSON.parse(exact(tombstone, ctx.namespace, native.tombstoneKey(oldKey)) || 'null'); } catch { marker = null; }
        // Native storeDecision also accepts an existing same-project tombstone
        // from an earlier superseder. Its exact native read is already authority.
        if (!marker || marker.schema !== native.SUPERSESSION_SCHEMA || marker.project !== ctx.projectRoot
            || marker.superseded !== oldKey) { supersessionComplete = false; break; }
      }
      if (supersessionComplete) for (const entry of record.evidence)
        if (entry.kind === 'adr' && boundaries.has(entry.ref) && store.requestIndex > boundaries.get(entry.ref)) covered.add(entry.ref);
    }
    return adrPaths.every(file => covered.has(file));
  }
  return { calls, recallProvider, recorded };
}
