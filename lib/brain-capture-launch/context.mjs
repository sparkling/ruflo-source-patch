// Carry the native event project through the existing observation admission/child.
export const CONTEXT_MARKER = 'ruflo-source-patch (stuinfla/ruvnet-brain#600 capture-event-cwd)';
export const CONTEXT_EDITS = [
  ['capture-event-context',
    "    const context = learningContext({ env });\n    if (!context.enabled || !input || typeof input !== 'object') return false;",
    `    // ${CONTEXT_MARKER}: explicit overrides retain native precedence.
    const eventCwd = typeof input?.cwd === 'string' && path.isAbsolute(input.cwd) ? input.cwd : undefined;
    const cwd = env.RUVNET_BRAIN_PROJECT_DIR ?? eventCwd ?? process.cwd();
    const context = learningContext({ env, cwd });
    if (!context.enabled || !input || typeof input !== 'object') return false;`],
  ['capture-admission-context', '        const current = learningContext();',
    '        const current = learningContext({ env, cwd });'],
  ['capture-child-context', "return detachLearning('--observe', { env: { ...env, RUFLO_BIN: binary },",
    "return detachLearning('--observe', { env: { ...env, RUFLO_BIN: binary }, cwd: context.projectDir,"],
  // Keep the native cwd expression intact for the existing Stop/distill owner.
  ['capture-child-cwd', "detached: true, stdio: 'ignore', windowsHide: true,",
    `detached: true,
      ...(mode === '--observe' && typeof arguments[1]?.cwd === 'string' && path.isAbsolute(arguments[1].cwd) ? { cwd: arguments[1].cwd } : {}),
      stdio: 'ignore', windowsHide: true,`],
];
const count = (source, text) => source.split(text).length - 1;
const legacyEdits = CONTEXT_EDITS.map(([id, from, to], index) => index ? [id, from, to]
  : [id, from.replace('learningContext({ env })', 'learningContext()'),
    to.replace('explicit overrides retain native precedence.', 'explicit overrides retain native precedence (legacy context).')]);
// With native #600 keep the non-blank override test and child cwd intact.
// Only the downstream admission wait introduces a new consent check.
const eventContext = `    const eventCwd = typeof input?.cwd === 'string' && path.isAbsolute(input.cwd) ? input.cwd : undefined;
    const cwd = (typeof env.RUVNET_BRAIN_PROJECT_DIR === 'string' && env.RUVNET_BRAIN_PROJECT_DIR.trim())
      ? env.RUVNET_BRAIN_PROJECT_DIR
      : (eventCwd || process.cwd());
    const context = learningContext({ env, cwd });`;
const nativeEdits = [['native-context',eventContext,`    // ${CONTEXT_MARKER}: native event and child cwd.
${eventContext}`],CONTEXT_EDITS[1]];
const editsFor = source => source.includes('    let childCwd = process.cwd();') ? nativeEdits
  : source.includes(legacyEdits[0][1]) || source.includes(legacyEdits[0][2]) ? legacyEdits : CONTEXT_EDITS;
export const hasContext = source => source.includes(CONTEXT_MARKER)
  || CONTEXT_EDITS.slice(1).some(([, , to]) => source.includes(to));
export const contextValid = source => count(source, CONTEXT_MARKER) === 1
  && editsFor(source).every(([, , to]) => count(source, to) === 1);
export const undoContext = source => contextValid(source)
  ? editsFor(source).reduceRight((text, [, from, to]) => text.replace(to, () => from), source) : source;
export function addContext(source) {
  if (contextValid(source)) return source;
  const edits = editsFor(source);
  if (hasContext(source) || !edits.every(([, from]) => count(source, from) === 1)) return null;
  return edits.reduce((text, [, from, to]) => text.replace(from, () => to), source);
}
// A sibling proof may inspect the predecessor only after an exact owned replay.
export function beforeContext(source) {
  if (!hasContext(source)) return source;
  const original = undoContext(source);
  return original !== source && addContext(original) === source ? original : null;
}
