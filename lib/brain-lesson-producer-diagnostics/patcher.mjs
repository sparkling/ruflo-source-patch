// Brain #573: retain the actual lesson producer result using the native failure writer.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { HOME_BASE } from '../cwd/paths.mjs';
import { discover as discoverBrain } from '../brain-managed-memory-boundary/discovery.mjs';
import { existingPathRelative } from '../path-containment.mjs';
export const NAME = 'brain-lesson-producer-diagnostics';
export const PATCH_MARKER = 'ruflo-source-patch (stuinfla/ruvnet-brain#573 lesson-producer-diagnostics)';
const parseAnchor = '// ── Parse candidates. Anything that is not a well-formed candidate object is dropped here, which is';
export const FLUSH = `// Flush only after every producer has received its original budget and input.
// Native retention is best effort and coalesces repeats; no payload or private stream text is stored.
if (lessonProducerFailures.length) {
  try {
    const logger = await import('./hook-failures.mjs');
    if (typeof logger.recordHookFailure === 'function') {
      const { createHash } = await import('node:crypto');
      const observe = value => {
        if (!Buffer.isBuffer(value) && typeof value !== 'string') return { bytes: null, sha256: null };
        const bytes = Buffer.isBuffer(value) ? value : Buffer.from(value);
        return { bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') };
      };
      const allowed = (value, choices) => value == null ? null : choices.includes(value) ? value : 'unknown';
      const eventName = ['UserPromptSubmit', 'SessionStart', 'PreToolUse-write', 'PreToolUse-bash', 'PreToolUse-push'].includes(EVENT) ? EVENT : 'unknown';
      for (const failure of lessonProducerFailures) {
        const result = failure.result, input = observe(failure.input);
        logger.recordHookFailure({ hook: 'lesson-producer', event: eventName,
          error: result.error ? 'lesson producer spawn error' : result.signal ? 'lesson producer signalled'
            : result.status !== 0 ? 'lesson producer nonzero status' : 'lesson producer stderr',
          key: input.sha256?.slice(0, 16), producer: 'lesson', errorPresent: Boolean(result.error),
          status: Number.isSafeInteger(result.status) ? result.status : null,
          signal: allowed(result.signal, ['SIGABRT', 'SIGALRM', 'SIGHUP', 'SIGINT', 'SIGKILL', 'SIGPIPE', 'SIGQUIT', 'SIGTERM', 'SIGSEGV', 'SIGBUS']),
          errorCode: allowed(result.error?.code, ['ETIMEDOUT', 'ENOBUFS', 'ENOENT', 'EACCES', 'EPERM', 'EAGAIN', 'ENOMEM', 'EPIPE', 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER']),
          childPid: Number.isSafeInteger(result.pid) && result.pid > 0 ? result.pid : null,
          elapsedMs: failure.elapsedMs, budgetMs: failure.budgetMs,
          stdin: input, stdout: observe(result.stdout), stderr: observe(result.stderr) });
      }
    }
  } catch { /* Missing, older or partially published diagnostics never alter the native advisory. */ }
}

`;
export const EDITS = [
  ["const rawLines = [];   // { s, channels }", `const rawLines = [];   // { s, channels }\n// ${PATCH_MARKER}: preserve native results; no new producer or store.\nconst lessonProducerFailures = [];`],
  ['    const r = spawnSync(p.argv[0], p.argv.slice(1), {', '    const producerStartedAt = Date.now();\n    const r = spawnSync(p.argv[0], p.argv.slice(1), {'],
  ["    if (p.channels.includes('lesson') && (r.error || r.signal || r.status !== 0 || r.stderr?.length)) {",
    "    if (p.channels.includes('lesson') && (r.error || r.signal || r.status !== 0 || r.stderr?.length)) {\n      lessonProducerFailures.push({ result: r, input: p.feedStdin ? payload : Buffer.alloc(0),\n        elapsedMs: Math.max(0, Date.now() - producerStartedAt), budgetMs: producerTimeout });"],
  [parseAnchor, FLUSH + parseAnchor],
];
const count = (source, text) => source.split(text).length - 1;
// Both native families keep their own timeout calculation and loop. Only record
// the expression that the exact original spawn passes as its timeout.
const profiles = ['producerTimeout', 'remaining'].map(budget => {
  const invocation = `    const r = spawnSync(p.argv[0], p.argv.slice(1), {
      input: p.feedStdin ? payload : Buffer.alloc(0),
      env: producerEnv,
      timeout: ${budget},
      maxBuffer: MAX_BUFFER,
    });`;
  return { invocation, edits: EDITS.map(([from, to], index) => index === 1
    ? [invocation, '    const producerStartedAt = Date.now();\n' + invocation]
    : [from, to.replace('budgetMs: producerTimeout', `budgetMs: ${budget}`)]) };
});
const profileOf = source => {
  const found = profiles.filter(({ invocation }) => count(source, invocation) === 1);
  return found.length === 1 ? found[0] : null;
};
export const hasPatch = source => source.includes(PATCH_MARKER);
export const isPatched = source => count(source, PATCH_MARKER) === 1
  && Boolean(profileOf(source)?.edits.every(([, to]) => count(source, to) === 1));
export function patchSource(source) {
  if (isPatched(source)) return { next: source, applied: [], missing: [] };
  const profile = profileOf(source);
  if (hasPatch(source) || !profile || profile.edits.some(([from]) => count(source, from) !== 1))
    return { next: source, applied: [], missing: ['native-lesson-producer-result'] };
  return { next: profile.edits.reduce((text, [from, to]) => text.replace(from, () => to), source),
    applied: ['native-lesson-producer-result'], missing: [] };
}
export const reverse = source => isPatched(source)
  ? profileOf(source).edits.reduceRight((text, [from, to]) => text.replace(to, () => from), source) : source;
export const RELATIVE = 'scripts/unprompted-runtime.mjs';
const LOGGER = 'scripts/hook-failures.mjs';
// Read-only dependencies qualified across the selected 4.7.14, 5.0.0 and
// 5.4.1/5.5.2 families. Never patch or substitute the native failure writer.
export const LOGGER_HASHES = [
  '3cb9eeaa661c378234445ef9ff32281b1722365bc4daede70e10efb458b33756',
  '03717b0038ab2446baca1eef9d10b78bc73a6035431e8d41e7aebbf69095cf6c',
  'f3bfb27042b93b879a92c5f96f0f1ee8386a82eb6047c4a10416a27e04cd55b8',
  'ca6bc66261c2608847e42c66a61d61a0ed89f38734dc7e01f3f0bc257182d29f',
];
const surfaces = () => discoverBrain({ includeOwned: true, allowMissingActive: true,
  ownedMarkers: [PATCH_MARKER], ownedRelatives: [RELATIVE], requiredRelatives: [],
}).filter(surface => surface.kind === 'full');
export const discover = () => surfaces().map(surface => path.join(surface.root, RELATIVE));
export function preflight() {
  const selected = surfaces(), errors = [];
  if (!selected.length) errors.push('No selected native lesson producer runtime');
  for (const surface of selected) {
    for (const relative of [RELATIVE, LOGGER]) {
      const file = path.join(surface.root, relative);
      try {
        const stat = fs.lstatSync(file);
        if (!stat.isFile() || stat.isSymbolicLink() || !stat.size || stat.nlink !== 1
          || stat.uid !== fs.statSync(HOME_BASE).uid || existingPathRelative(surface.root, file) !== relative)
          throw Error('absent, empty, foreign or indirect lesson diagnostic member');
        const source = fs.readFileSync(file, 'utf8');
        if (relative === RELATIVE ? patchSource(source).missing.length
          : !LOGGER_HASHES.includes(createHash('sha256').update(source).digest('hex')))
          throw Error('native lesson diagnostic source or writer is unqualified');
      } catch (error) { errors.push(`${file}: ${error.message}`); }
    }
  }
  return { ok: errors.length === 0, errors };
}
// Retire only on equivalent native private result diagnostics for every advisory
// failure predicate, preserving the producer invocation, budgets and warning.
export const descriptor = { name: NAME, atomic: true, missingIsIncomplete: true,
  discover, patchSource, hasPatch, isPatched, reverse, preflight };
