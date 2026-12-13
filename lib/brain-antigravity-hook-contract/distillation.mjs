// Brain #563: retain native learning ownership; only carry the actual Stop/cwd.
const event = "mode === '--distill' ? 'SessionEnd' : 'PostToolUse'";
const parent = "mode === '--distill' && arguments[1]?.event === 'Stop' ? 'Stop' : " + event;
const child = "mode === '--distill' && process.argv[3] === 'Stop' ? 'Stop' : " + event;
const parentBoundaries = [
  `    event: ${event}, error,`,
  `    event: ${event},\n    error: String(err?.message`,
  `      event: ${event},\n      error: (started`,
];
const childBoundaries = [
  `    event: ${event},\n    error: String(error?.message`,
  `event: ${event}, error: String(error?.message`,
];
export const LEARNING_SPECS = ['process.cwd()', 'childCwd'].flatMap(cwd =>
  parentBoundaries.flatMap((boundary, index) => childBoundaries.map((childBoundary, childIndex) => ({
  relative: 'scripts/learn-capture.mjs', edits: [
    ['antigravity-learning-marker', 'export function detachLearning(mode, {',
      '// ruflo-source-patch (stuinfla/ruvnet-brain#563): actual native Stop dispatch; no new learner.\nexport function detachLearning(mode, {'],
    ['antigravity-learning-parent-' + index, boundary, boundary.replace(event, parent)],
    ['antigravity-learning-child-' + childIndex, childBoundary, childBoundary.replace(event, child)],
    ['antigravity-learning-argument', '[fileURLToPath(import.meta.url), mode]',
      "[fileURLToPath(import.meta.url), mode, ...(mode === '--distill' && arguments[1]?.event === 'Stop' ? ['Stop'] : [])]"],
    ['antigravity-learning-cwd', 'cwd: ' + cwd,
      "cwd: mode === '--distill' && arguments[1]?.event === 'Stop' ? arguments[1].cwd : " + cwd],
  ],
}))));
