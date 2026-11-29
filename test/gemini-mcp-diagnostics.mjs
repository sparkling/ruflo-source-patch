import assert from 'node:assert/strict';
import { START, VERBOSE, historicalPatchSource as patchSource, reverse } from '../lib/gemini-mcp-diagnostics/patcher.mjs';
// Native manager control flow; no process, provider or managed store is started.
const source = `var McpClientManager = class {
${START}
      if (serverName) this.lastErrors.set(serverName, message);
    }
    const diagnosticKey = \`\${severity}:\${message}\`;
${VERBOSE}
      if (previousStatus === "verbose") return;
      this.shownDiagnostics.set(diagnosticKey, "verbose");
      coreEvents.emitFeedback(severity, message, error40);
      return;
    }
    if (previousStatus) return;
    this.shownDiagnostics.set(diagnosticKey, "silent");
    debugLogger.log(message, error40);
    if ((severity === "error" || severity === "warning") && !this.hintShown) {
      this.hintShown = true;
      coreEvents.emitFeedback("info", "MCP issues detected. Run /mcp list for status.");
    }
  }
};
function sanitizeErrorMessage(message) { return sanitize(message); }
function getErrorMessage(error40) { return error40.message ?? String(error40); }
`;
function manager(body, interactive = false) {
  const events = [], sanitized = [];
  const instance = new Function('coreEvents', 'debugLogger', 'sanitize', body + '; return new McpClientManager();')(
    { emitFeedback: (...args) => events.push(args) }, { log() {} }, text => {
      sanitized.push(text); return text.replaceAll('synthetic-private-token', '[REDACTED]');
    });
  Object.assign(instance, { cliConfig: { isInteractive: () => interactive },
    shownDiagnostics: new Map(), lastErrors: new Map(), userInteractedWithMcp: false, hintShown: false });
  return { instance, events, sanitized };
}
const error = new Error('Transport closed: synthetic-private-token');
const broken = manager(source);
broken.instance.emitDiagnostic('error', 'MCP ERROR (fixture)', error, 'fixture');
assert.match(broken.events[0][1], /Run \/mcp list/);
assert.ok(!broken.events[0][1].includes('Transport closed'));
const fixed = patchSource(source);
assert.deepEqual(fixed.missing, []);
assert.equal(reverse(fixed.next), source);
assert.equal(patchSource(fixed.next).next, fixed.next);
assert.ok(patchSource(source + START).missing.length);
assert.ok(patchSource(source.replace('function sanitizeErrorMessage', 'function changedSanitizer')).missing.length);
const { instance, events, sanitized } = manager(fixed.next);
instance.emitDiagnostic('error', 'MCP ERROR (fixture)', error, 'fixture');
assert.deepEqual(events[0], ['error', 'MCP ERROR (fixture): Transport closed: [REDACTED]', error]);
assert.equal(instance.lastErrors.get('fixture'), events[0][1]);
assert.deepEqual(sanitized, ['MCP ERROR (fixture)', error.message]);
instance.emitDiagnostic('error', 'MCP ERROR (fixture)', error, 'fixture');
assert.equal(events.length, 1, 'identical diagnostics remain deduplicated');
instance.emitDiagnostic('error', 'MCP ERROR (fixture)', new Error('Different failure'), 'fixture');
assert.equal(events.length, 2, 'distinct underlying errors remain visible');
instance.emitDiagnostic('warning', 'Already complete', new Error('Already complete'), 'fixture');
assert.equal(events.at(-1)[1], 'Already complete');
instance.emitDiagnostic('info', 'Connection ready', undefined, 'fixture');
assert.equal(events.at(-1)[1], 'Connection ready');
const interactive = manager(fixed.next, true);
interactive.instance.emitDiagnostic('error', 'MCP ERROR (fixture)', error, 'fixture');
assert.match(interactive.events[0][1], /Run \/mcp list/);
assert.deepEqual(interactive.sanitized, [], 'interactive behavior remains native');
interactive.instance.userInteractedWithMcp = true;
interactive.instance.emitDiagnostic('error', 'MCP ERROR (fixture)', error, 'fixture');
assert.deepEqual(interactive.events[1], ['error', 'MCP ERROR (fixture)', error]);
console.log('gemini-mcp-diagnostics: headless details, sanitizer delegation, deduplication and interactive compatibility passed');
