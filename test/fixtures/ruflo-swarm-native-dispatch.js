// Exact installed native registry/dispatch and classification excerpts. Tests inject inert owner/policy dependencies.
const TOOL_REGISTRY = new Map();
// Register all tools
function registerTools(tools) {
    tools.forEach(tool => {
        TOOL_REGISTRY.set(tool.name, tool);
    });
}

export async function callMCPTool(toolName, input = {}, context) {
    const rspTrace = typeof rspOperationDiagnostics === 'function' ? rspOperationDiagnostics(toolName, context) : () => {};
    // Look up tool in registry
    const tool = TOOL_REGISTRY.get(toolName);
    if (!tool) {
        rspTrace('error');
        throw new MCPClientError(`MCP tool not found: ${toolName}`, toolName);
    }
    try {
        context = rspMemoryOwner.policyContext(context);
        rspTrace('forward-start');
        const forwarded = await rspMemoryOwner.tryForward(toolName, input, context);
        rspTrace('forward-end');
        if (forwarded.forwarded) {
            const guarded = applyContentBoundaryGuardrail(toolName, forwarded.result);
            rspTrace('return'); return guarded;
        }
        // ADR-324: one policy chokepoint for every local CLI/MCP invocation.
        // Policy administration is not exempt: authorization calls the engine
        // directly, so there is no recursive MCP dispatch. In enforce mode an
        // administrator must explicitly allow policy.* actions or use the local
        // CLI bootstrap path.
        const rspEvaluate = rspMemoryOwner.policyEvaluator(context, toolName);
        const decision = await authorizeMcpTool(toolName, input, context, classifyMcpTool(toolName), rspTrace.wrap ? rspTrace.wrap(rspEvaluate) : rspEvaluate);
        rspTrace('authorized');
        if (decision.enforcedOutcome !== 'allowed') {
            throw new Error(`policy-${decision.enforcedOutcome}:${decision.reason}; receipt=${decision.receiptId}`);
        }
        rspTrace('handler-start');
        // Call the tool handler
        const result = rspMemoryOwner.configured()
            ? await rspMemoryOwner.call(toolName, input, context) : await tool.handler(input, context);
        rspTrace('handler-end');
        // ADR-146 P2: scan every tool result for indirect-injection before it
        // returns to the caller. The screen is opt-in via env (default off in
        // 3.10.34 — flip to default in v4) so existing pipelines keep their
        // exact behaviour while the call site is exercised by tests and
        // adopters. Telemetry from the screen lands in the shared
        // GuardrailEvent sink (P5).
        const guarded = applyContentBoundaryGuardrail(toolName, result);
        rspTrace('return'); return guarded;
    }
    catch (error) {
        rspTrace('error', error);
        // Wrap and re-throw with context
        throw new MCPClientError(`Failed to execute MCP tool '${toolName}': ${error instanceof Error ? error.message : String(error)}`, toolName, error instanceof Error ? error : undefined);
    }
}
export function classifyMcpTool(toolName) {
    const normalized = toolName.toLowerCase();
    const policyAdmin = normalized.startsWith('policy_')
        && !['policy_evaluate', 'policy_status'].includes(normalized);
    const memoryRead = /^(?:memory|agentdb)_(?:pattern-)?(?:search|query|get|retrieve|list|status|stats)/.test(normalized);
    const memoryWrite = /^(?:memory|agentdb)_(?:pattern-)?(?:store|insert|update|delete|clear|purge|init)/.test(normalized);
    const terminal = /^(?:terminal_execute|bash|shell|exec)/.test(normalized);
    const destructive = policyAdmin
        || terminal
        || /(delete|remove|clear|purge|revoke|promote|deploy|integrate|cleanup|terminate|stop)/.test(normalized);
    const network = terminal
        || /(github|browser|web_|http_|fetch|managed_agent|federation|ipfs|openrouter|provider)/.test(normalized);
    return {
        actionType: policyAdmin
            ? `policy.admin.${normalized.slice('policy_'.length)}`
            : memoryRead
                ? 'memory.read'
                : memoryWrite
                    ? 'memory.write'
                    : 'mcp.tool.call',
        network,
        destructive,
        namespaceAccess: memoryRead ? 'read' : memoryWrite ? 'write' : undefined,
    };
}
