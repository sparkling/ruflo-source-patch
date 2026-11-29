// google-gemini/gemini-cli#30517: headless feedback must retain the error message.
import fs from 'node:fs';
import { withdrawDescriptor } from '../ruflo-memory-entries-only/transform.mjs';
import path from 'node:path';
import { GLOBAL_ROOTS } from '../cwd/paths.mjs';
export const NAME = 'gemini-mcp-diagnostics';
export const MARKER = 'ruflo-source-patch (google-gemini/gemini-cli#30517)';
export const START = `  emitDiagnostic(severity, message, error40, serverName) {
    if (severity === "error" || severity === "warning") {`;
export const HEADLESS = `  emitDiagnostic(severity, message, error40, serverName) {
    // ${MARKER}: headless output renders message, not the attached Error.
    const headless = !this.cliConfig.isInteractive();
    if (headless) {
      message = sanitizeErrorMessage(message);
      const detail = error40 == null ? "" : sanitizeErrorMessage(getErrorMessage(error40));
      if (detail && !message.includes(detail)) message += ": " + detail;
    }
    if (severity === "error" || severity === "warning") {`;
export const VERBOSE = `    const previousStatus = this.shownDiagnostics.get(diagnosticKey);
    if (this.userInteractedWithMcp) {`;
export const VISIBLE = VERBOSE.replace('this.userInteractedWithMcp)', 'headless || this.userInteractedWithMcp)');
const count = (source, text) => source.split(text).length - 1;
export const hasPatch = source => source.includes(MARKER);
export const historicalIsPatched = source => count(source, HEADLESS) === 1 && count(source, VISIBLE) === 1
  && !source.includes(START) && !source.includes(VERBOSE);
export function historicalPatchSource(source) {
  if (historicalIsPatched(source)) return { next: source, applied: [], missing: [] };
  if (hasPatch(source) || count(source, 'var McpClientManager = class {') !== 1
    || count(source, START) !== 1 || count(source, VERBOSE) !== 1
    || count(source, 'function sanitizeErrorMessage(message) {') !== 1
    || count(source, 'function getErrorMessage(error40) {') !== 1)
    return { next: source, applied: [], missing: ['reviewed native MCP diagnostic boundaries and sanitizers'] };
  return { next: source.replace(START, HEADLESS).replace(VERBOSE, VISIBLE), applied: [NAME], missing: [] };
}
export const reverse = source => source.replace(HEADLESS, START).replace(VISIBLE, VERBOSE);
export function discover() {
  const files = new Set();
  for (const root of GLOBAL_ROOTS) {
    const pkg = path.join(root, '@google/gemini-cli');
    try {
      if (JSON.parse(fs.readFileSync(path.join(pkg, 'package.json'), 'utf8')).name !== '@google/gemini-cli') continue;
      const bundle = fs.realpathSync(path.join(pkg, 'bundle'));
      for (const name of fs.readdirSync(bundle)) {
        if (!/^chunk-[A-Z0-9]+\.js$/.test(name)) continue;
        const file = path.join(bundle, name), stat = fs.lstatSync(file);
        if (stat.isFile() && !stat.isSymbolicLink()
          && fs.readFileSync(file, 'utf8').includes('var McpClientManager = class {')) files.add(file);
      }
    } catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
  return [...files];
}
// Owner withdrawal: keep the exact historical transform only for provenance and removal.
// A new install must preserve native client behavior, never reintroduce this overlay.
export const isPatched = source => !hasPatch(source) && historicalPatchSource(source).missing.length === 0;
export const patchSource = source => descriptor.patchSource(source);
export const descriptor = { ...withdrawDescriptor({ name: NAME, atomic: true, missingIsIncomplete: true,
  discover, patchSource: historicalPatchSource, hasPatch, isPatched: historicalIsPatched, reverse }, isPatched),
  restorationOnly: true };
