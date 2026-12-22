const postEditCommand = {
    name: 'post-edit',
    description: 'Record editing outcome for learning',
    options: [
        {
            name: 'file',
            short: 'f',
            description: 'File path that was edited',
            type: 'string',
            required: false
        },
        {
            name: 'success',
            short: 's',
            description: 'Whether the edit was successful',
            type: 'boolean',
            required: false
        },
        {
            name: 'outcome',
            short: 'o',
            description: 'Outcome description',
            type: 'string'
        },
        {
            name: 'metrics',
            short: 'm',
            description: 'Performance metrics (e.g., "time:500ms,quality:0.95")',
            type: 'string'
        }
    ],
    examples: [
        { command: 'claude-flow hooks post-edit -f src/utils.ts --success true', description: 'Record successful edit' },
        { command: 'claude-flow hooks post-edit -f src/api.ts --success false -o "Type error"', description: 'Record failed edit' }
    ],
    action: async (ctx) => {
        // Default file to 'unknown' for backward compatibility (env var may be empty)
        const filePath = ctx.flags.file || ctx.args[0] || 'unknown';
        // Default success to true for backward compatibility (PostToolUse = success, PostToolUseFailure = failure)
        const success = ctx.flags.success !== undefined ? ctx.flags.success : true;
        output.printInfo(`Recording outcome for: ${output.highlight(filePath)}`);
        try {
            // Parse metrics if provided
            const metrics = {};
            if (ctx.flags.metrics) {
                const metricsStr = ctx.flags.metrics;
                metricsStr.split(',').forEach(pair => {
                    const [key, value] = pair.split(':');
                    if (key && value) {
                        metrics[key.trim()] = parseFloat(value);
                    }
                });
            }
            // Call MCP tool for post-edit hook
            const result = await callMCPTool('hooks_post-edit', {
                filePath,
                success,
                outcome: ctx.flags.outcome,
                metrics,
                timestamp: Date.now(),
            });
            // #2352: the MCP handler returns `{success: false, error: "..."}` on
            // validation failure (e.g. unsupported path shape) without throwing.
            // Surface that explicitly instead of always printing the success line —
            // Windows users were seeing `[OK]` while nothing reached the learning
            // pipeline because absolute paths were rejected upstream.
            const mcpFailed = result && result.success === false;
            const mcpError = result?.error;
            if (ctx.flags.format === 'json') {
                output.printJson(result);
                return { success: !mcpFailed, exitCode: mcpFailed ? 1 : 0, data: result };
            }
            if (mcpFailed) {
                output.printError(`Post-edit hook failed: ${mcpError || 'unknown error'}`);
                return { success: false, exitCode: 1 };
            }
            output.writeln();
            output.printSuccess(`Outcome recorded for ${filePath}`);
            if (result.learningUpdates) {
                output.writeln();
                output.writeln(output.bold('Learning Updates'));
                output.printTable({
                    columns: [
                        { key: 'metric', header: 'Metric', width: 25 },
                        { key: 'value', header: 'Value', width: 15, align: 'right' }
                    ],
                    data: [
                        { metric: 'Patterns Updated', value: result.learningUpdates.patternsUpdated },
                        { metric: 'Confidence Adjusted', value: result.learningUpdates.confidenceAdjusted },
                        { metric: 'New Patterns', value: result.learningUpdates.newPatterns }
                    ]
                });
            }
            return { success: true, data: result };
        }
        catch (error) {
            if (error instanceof MCPClientError) {
                output.printError(`Post-edit hook failed: ${error.message}`);
            }
            else {
                output.printError(`Unexpected error: ${String(error)}`);
            }
            return { success: false, exitCode: 1 };
        }
    }
};
