// Extracted from installed @claude-flow/cli 3.71.0 agentdb-tools.js.
// Full source SHA-256: 95fbc9cb40a25cbe7e405fb012cc6e820b40e3e57dc415138887bec5a704e6b2
const MAX_STRING_LENGTH = 100_000; // 100KB max for any string input
const MAX_BATCH_SIZE = 500; // Max entries per batch operation
const MAX_TOP_K = 100; // Max results per query
function validateString(value, name, maxLen = MAX_STRING_LENGTH) {
    if (typeof value !== 'string' || value.length === 0)
        return null;
    if (value.length > maxLen)
        return null;
    return value;
}
function validatePositiveInt(value, defaultVal, max) {
    if (typeof value !== 'number' || !Number.isFinite(value))
        return defaultVal;
    const n = Math.floor(value);
    return n > 0 ? Math.min(n, max) : defaultVal;
}
function validateScore(value, defaultVal) {
    if (typeof value !== 'number' || !Number.isFinite(value))
        return defaultVal;
    return Math.max(0, Math.min(1, value));
}
/**
 * Validate an optional ISO-8601 timestamp param (temporal validity fields).
 * Returns { value } when absent or valid, { error } when present but unparseable.
 */
function validateIsoTimestamp(value, name) {
    if (value === undefined || value === null)
        return {};
    if (typeof value !== 'string' || value.length === 0 || value.length > 64) {
        return { error: `${name} must be a non-empty ISO-8601 timestamp string (max 64 chars)` };
    }
    if (Number.isNaN(Date.parse(value))) {
        return { error: `${name} is not a parseable ISO-8601 timestamp: ${value.substring(0, 64)}` };
    }
    return { value };
}
function sanitizeError(error) {
    if (error instanceof Error) {
        // Strip filesystem paths from error messages
        return error.message.replace(/\/[^\s:]+\//g, '<path>/').substring(0, 500);
    }
    return 'Internal error';
}
// Lazy-cached bridge module
export const agentdbPatternSearch = {
    name: 'agentdb_pattern-search',
    description: 'Search patterns via ReasoningBank controller with BM25+semantic hybrid Use when generic memory_* tools are wrong because you need AgentDB-specific controllers (HNSW vector search, hierarchical tiers, causal-graph links, pattern store/recall, RaBitQ quantization). For simple key-value persistence, memory_store/memory_retrieve are simpler. For unrelated file work, native Read/Write are fine.',
    inputSchema: {
        type: 'object',
        properties: {
            query: { type: 'string', description: 'Search query' },
            topK: { type: 'number', description: 'Number of results (default: 5)' },
            minConfidence: { type: 'number', description: 'Minimum score threshold (0-1)' },
        },
        required: ['query'],
    },
    handler: async (params) => {
        try {
            const vQuery = validateText(params.query, 'query', 10_000);
            if (!vQuery.valid)
                return { results: [], error: vQuery.error };
            const query = validateString(params.query, 'query', 10_000);
            if (!query)
                return { results: [], error: 'query is required (non-empty string, max 10KB)' };
            const topK = validatePositiveInt(params.topK, 5, MAX_TOP_K);
            const minConfidence = validateScore(params.minConfidence, 0.3);
            const bridge = await getBridge();
            const result = await bridge.bridgeSearchPatterns({ query, topK, minConfidence });
            if (result && Array.isArray(result.results) && result.results.length > 0) {
                // #3288: `controller: 'reasoningBank'` is the only label meaning the
                // healthy path ran and actually found results. Any other label
                // (`bridge-fallback` today; more may be added later) is a degraded
                // response even though it has results — flag it here, since this
                // early return bypasses the tier1/tier2 fallback block below
                // entirely (and its degraded:true) whenever there ARE results.
                if (result.controller === 'reasoningBank')
                    return result;
                return {
                    ...result,
                    degraded: true,
                    reason: `reasoningBank-unavailable:${result.controller}`,
                    note: `ReasoningBank controller unavailable (controller=${result.controller}); results returned via the fallback path. Run \`agentdb_health\` to inspect controller registration.`,
                };
            }
            // #1889 — symmetric fallback. pattern-store writes to the `pattern`
            // namespace via memory_store when ReasoningBank is unavailable; the
            // search path used to return an empty list with `controller: 'unavailable'`
            // even though the user's pattern was sitting in that namespace. We now
            // tier the fallback so freshly-written entries are findable before HNSW
            // catches up:
            //   1. Try semantic search via searchEntries (HNSW-backed)
            //   2. If that returns 0, list the namespace and substring-match the query
            //      against each entry's pattern text. Deterministic; survives
            //      embedding-index latency and threshold tuning.
            try {
                const { searchEntries, listEntries, getEntry } = await import('../memory/memory-initializer.js');
                const parseEntry = (e) => {
                    const raw = typeof e.content === 'string' ? e.content : e.value;
                    if (typeof raw !== 'string')
                        return null;
                    try {
                        const parsed = JSON.parse(raw);
                        const confidence = typeof parsed.confidence === 'number' ? parsed.confidence : 0.8;
                        if (confidence < minConfidence)
                            return null;
                        return {
                            patternId: e.key ?? e.id,
                            pattern: parsed.pattern,
                            type: parsed.type ?? 'general',
                            confidence,
                            score: typeof e.score === 'number' ? e.score : undefined,
                        };
                    }
                    catch {
                        return null;
                    }
                };
                // Tier 1 — semantic
                let results = [];
                let tier = 'semantic';
                // #3325: a thrown error and a genuine zero-match were indistinguishable
                // — `catch {}` discarded the former, `semantic?.results ?? []` treated
                // `{success: false, error}` (which searchEntries returns WITHOUT
                // throwing) as the latter. Capture whichever fires so a caller that
                // lands on tier=substring can tell why, instead of source-reading.
                let semanticError;
                try {
                    const semantic = await searchEntries({ query, namespace: 'pattern', limit: topK });
                    if (semantic && semantic.success === false) {
                        semanticError = semantic.error ?? 'searchEntries returned success:false';
                    }
                    results = (semantic?.results ?? [])
                        .map(parseEntry)
                        .filter((r) => r !== null);
                }
                catch (err) {
                    semanticError = sanitizeError(err);
                }
                // Tier 2 — substring scan (catches just-written entries before HNSW indexes them).
                // #2226: listEntries returns metadata only (no content/value — see open #2014),
                // so parseEntry would always null out here. Fetch each entry's content by key via
                // getEntry (which DOES return content) before parsing/matching. This is the path
                // that actually runs when the ReasoningBank controller is unavailable (the common
                // real-world state), so a stored pattern is now findable by search.
                if (results.length === 0) {
                    tier = 'substring';
                    const all = await listEntries({ namespace: 'pattern', limit: 200 });
                    const qLower = query.toLowerCase();
                    const matched = [];
                    for (const e of (all?.entries ?? [])) {
                        const meta = e;
                        let entry = meta;
                        // If the listing lacks content, hydrate it from the keyed store.
                        if (typeof meta.content !== 'string' && typeof meta.value !== 'string') {
                            const key = typeof meta.key === 'string' ? meta.key : (typeof meta.id === 'string' ? meta.id : null);
                            if (!key)
                                continue;
                            const got = await getEntry({ key, namespace: 'pattern' });
                            if (!got?.found || !got.entry)
                                continue;
                            entry = got.entry;
                        }
                        const parsed = parseEntry(entry);
                        if (!parsed)
                            continue;
                        const text = typeof parsed.pattern === 'string' ? parsed.pattern.toLowerCase() : '';
                        if (text.includes(qLower))
                            matched.push(parsed);
                        if (matched.length >= topK)
                            break;
                    }
                    results = matched;
                }
                // #1889 — controller label must match pattern-store's so the smoke
                // round-trip sees both ends agree. The store reports
                // `memory-store-fallback`; we use the same name + a `tier` field
                // to expose which sub-strategy fired.
                // #3288: degraded:true is the structural signal a caller can check
                // without already knowing to distrust an apparently-successful
                // response — matches agentbbs-tools.ts's degradedResult() convention.
                return {
                    results,
                    degraded: true,
                    reason: result ? `reasoningBank-empty:${result.controller ?? 'unknown'}` : 'reasoningBank-unavailable:registry-null',
                    controller: 'memory-store-fallback',
                    tier,
                    // #3325: when tier=substring because tier 1 hit a real error (thrown,
                    // or {success:false, error}) rather than a genuine zero-match,
                    // surface why — otherwise a hard failure and an honest "not found"
                    // are indistinguishable from the response alone.
                    ...(tier === 'substring' && semanticError ? { semanticError } : {}),
                    note: result
                        ? `ReasoningBank returned 0 results; tier=${tier} from pattern namespace.`
                        : `ReasoningBank controller unavailable; tier=${tier} from pattern namespace.`,
                };
            }
            catch (fallbackErr) {
                return { results: [], controller: 'unavailable', fallbackError: sanitizeError(fallbackErr) };
            }
        }
        catch (error) {
            return { results: [], error: sanitizeError(error) };
        }
    },
};
