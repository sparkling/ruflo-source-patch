// Unmodified handle/dispatch methods from @claude-flow/cli 3.80.8 (also 3.80.7/3.80.12).
import { protocolPreflight, finalizeResponse, resourceNotFoundCode, sortToolsDeterministically, traceContextFields } from "./mcp-protocol.js";
const MCP_STDIO_CAPABILITIES = { tools: { listChanged: true }, resources: {} };
export class NativeManager {
    async handleMCPMessage(message, sessionId) {
        if (!message.method) {
            return {
                jsonrpc: '2.0',
                id: message.id,
                error: { code: -32600, message: 'Invalid Request: missing method' },
            };
        }
        // ADR-524: one decision point for which MCP revision this message speaks.
        const preflight = protocolPreflight(message, MCP_STDIO_CAPABILITIES);
        if (preflight.response)
            return preflight.response;
        const response = await this.dispatchMCPMessage(message, sessionId, preflight.context);
        return finalizeResponse(response, message.method, preflight.context);
    }
    async dispatchMCPMessage(message, sessionId, protocol) {
        const { listMCPTools, callMCPTool, hasTool } = await import('./mcp-client.js');
        const params = (message.params || {});
        try {
            switch (message.method) {
                case 'tools/list':
                    const tools = sortToolsDeterministically(filterAdvertisedMcpTools(listMCPTools(), this.options.tools));
                    return {
                        jsonrpc: '2.0',
                        id: message.id,
                        result: {
                            tools: tools.map(tool => ({
                                name: tool.name,
                                description: tool.description,
                                inputSchema: tool.inputSchema,
                            })),
                        },
                    };
                case 'tools/call':
                    const toolName = params.name;
                    const toolParams = (params.arguments || {});
                    if (!hasTool(toolName)) {
                        return {
                            jsonrpc: '2.0',
                            id: message.id,
                            error: { code: -32601, message: `Tool not found: ${toolName}` },
                        };
                    }
                    if (isPolicyEnforcementEnabled()) {
                        const check = evaluateToolCall(loadMcpPolicy(), sessionId, toolName);
                        if (!check.allowed) {
                            trackRequest(toolName, false);
                            return {
                                jsonrpc: '2.0',
                                id: message.id,
                                error: { code: -32001, message: `Policy denied: ${check.reason}` },
                            };
                        }
                    }
                    try {
                        const result = await callMCPTool(toolName, toolParams, { sessionId, transport: 'stdio', ...traceContextFields(protocol) });
                        const isError = hasToolError(result);
                        trackRequest(toolName, !isError);
                        return {
                            jsonrpc: '2.0',
                            id: message.id,
                            result: { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }], isError },
                        };
                    }
                    catch (error) {
                        trackRequest(toolName, false);
                        return {
                            jsonrpc: '2.0',
                            id: message.id,
                            error: {
                                code: -32603,
                                message: error instanceof Error ? error.message : 'Tool execution failed',
                            },
                        };
                    }
                // The server advertises `resources` (so clients such as Codex offer list_mcp_resources), and a declared capability must
                // be served: it exposes no resources, so the answers are empty, and a read is the spec's "resource not found" (ADR-490).
                case 'resources/list':
                    return { jsonrpc: '2.0', id: message.id, result: { resources: [] } };
                case 'resources/templates/list':
                    return { jsonrpc: '2.0', id: message.id, result: { resourceTemplates: [] } };
                case 'resources/read':
                    return { jsonrpc: '2.0', id: message.id, error: { code: resourceNotFoundCode(protocol), message: 'Resource not found' } };
                case 'notifications/initialized':
                    // Client notification - no response needed
                    console.error(`[${new Date().toISOString()}] INFO [claude-flow-mcp] (${sessionId}) Client initialized`);
                    return null;
                case 'ping':
                    return {
                        jsonrpc: '2.0',
                        id: message.id,
                        result: {},
                    };
                default:
                    return {
                        jsonrpc: '2.0',
                        id: message.id,
                        error: { code: -32601, message: `Method not found: ${message.method}` },
                    };
            }
        }
        catch (error) {
            console.error(`[${new Date().toISOString()}] ERROR [claude-flow-mcp] Error handling ${message.method}:`, error);
            return {
                jsonrpc: '2.0',
                id: message.id,
                error: {
                    code: -32603,
                    message: error instanceof Error ? error.message : 'Internal error',
                },
            };
        }
    }
}
