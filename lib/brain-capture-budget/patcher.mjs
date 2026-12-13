// Brain #513: use the native override inside the existing 9s capture launcher.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { HOME_BASE } from '../cwd/paths.mjs';
import { existingPathRelative } from '../path-containment.mjs';
import { reverseSource as beforeLogger } from '../hook-failure-log/patcher.mjs';
import { reverseSource as beforeInputRepair } from '../brain-codex-input/patcher.mjs';
import { discover as discoverBrain, isCodexBootHook } from '../brain-managed-memory-boundary/discovery.mjs';
import { reverseSource as beforeTimeoutProfile, discover as timeoutFiles } from '../brain-hook-timeouts/patcher.mjs';
export const NAME = 'brain-capture-budget';
export const PATCH_MARKER = '/* ruflo-source-patch brain#513 */';
const FROM = 'env:process.env,timeout:Number(process.argv[1])';
const TO = `env:{...process.env,RUVNET_CODEX_HOOK_TIMEOUT_MS:process.env.RUVNET_CODEX_HOOK_TIMEOUT_MS??'8500'},${PATCH_MARKER}timeout:Number(process.argv[1])`;
const LEGACY_TO = TO.replace("process.env.RUVNET_CODEX_HOOK_TIMEOUT_MS??", '');
const sha = source => createHash('sha256').update(source).digest('hex');
// Released 5.5.6 (5323670b); the manifest is identical to the retained 5.4.1 fixture.
// Whole-source pins include explicit overrides, the stable-wrapper route and SessionEnd.
const MANIFEST_SHA = '54f6a1686a28b844fbd050210652af1cfde6d597d9766d946a3019dbde3f48f3';
const WRAPPER_SHA = '7b3434dce3e44477cad53cfd81612053cd9dbc3ea2f45baa44bccf898797895a';
// Existing 4.7.28 fixture, also the exact HZ stable wrapper under its #525 repair.
// Its default is still 4000ms, so it requires the existing explicit override.
const LEGACY_WRAPPER_SHA = 'd3c650ec9f211629d8a8aadb4d4dd0016d9e3ee0cc7a989c86f5629fefef664d';
export const nativeManifestSatisfied = source => !hasPatch(source)
  && sha(beforeLogger(source)) === MANIFEST_SHA;
// Source recognition is paired with preflight's actual wrapper dependencies.
export const nativeSatisfied = (source, file) => {
  try { return !hasPatch(source) && nativeManifestSatisfied(beforeTimeoutProfile(source))
    && (file === undefined || nativeDependencies(file)); }
  catch { return false; }
};
function commands(source) {
  source = beforeTimeoutProfile(source);
  const hooks = JSON.parse(source).hooks;
  return ['Stop', 'PreCompact'].map(event => {
    const rows = (hooks?.[event] || []).flatMap(group => group.hooks || [])
      .filter(row => row.type === 'command' && row.command?.endsWith(`9000 session-snapshot ${event}`));
    if (rows.length !== 1 || rows[0].timeout !== 10) throw Error(`unrecognised ${event} capture launcher`);
    return rows[0].command;
  });
}
export const hasPatch = source => source.includes(PATCH_MARKER);
export function isPatched(source, file) {
  const base = beforeTimeoutProfile(source);
  if (nativeManifestSatisfied(base)) {
    try {
      const native = file === undefined || nativeDependencies(file);
      // A verified timeout composition already supplies its own explicit 33000ms
      // override. Recomposition from pristine still selects the correct predecessor.
      return native || base !== source;
    } catch { return false; }
  }
  return legacyPatched(base);
}
function legacyPatched(source) {
  try { return commands(source).every(command => command.includes(TO) && !command.includes(FROM)); }
  catch { return false; }
}
export function patchSource(source, file) {
  try {
    if (nativeManifestSatisfied(beforeTimeoutProfile(source)) && file !== undefined) nativeDependencies(file);
    if (isPatched(source, file)) return { next: source, applied: [], missing: [] };
    return legacyPatch(source);
  } catch (error) { return { next: source, applied: [], missing: [error.message] }; }
}
function legacyPatch(source) {
  if (legacyPatched(source)) return { next: source, applied: [], missing: [] };
  try {
    const selected = commands(source);
    if (hasPatch(source) || selected.some(command => command.split(FROM).length !== 2)) throw Error('capture budget anchors drifted');
    let next = source;
    for (const command of selected) {
      if (next.split(JSON.stringify(command)).length !== 2) throw Error('capture command is not an exact owned predecessor');
      next = next.replace(JSON.stringify(command), JSON.stringify(command.replace(FROM, TO)));
    }
    return { next, applied: ['stop-precompact-native-budget'], missing: [] };
  } catch { return { next: source, applied: [], missing: ['native-capture-launcher-budget'] }; }
}
export function reverseSource(source) {
  try {
    for (const command of commands(source)) source = source.replace(JSON.stringify(command), JSON.stringify(command.replace(TO, FROM).replace(LEGACY_TO, FROM)));
  } catch { /* unrecognised bytes are never rewritten */ }
  return source;
}
export function discover() {
  const files = discoverBrain({ includeOwned: true, allowMissingActive: true,
    ownedMarkers: [PATCH_MARKER], ownedRelatives: ['hooks/codex-hooks.json'],
  }).filter(surface => surface.kind === 'full').map(surface => path.join(surface.root, 'hooks/codex-hooks.json'));
  // Timeout composition replaces our marker; retained bundle ownership still needs this prerequisite.
  files.push(...timeoutFiles().filter(file => file.endsWith(path.join('hooks', 'codex-hooks.json'))));
  return [...new Set(files)].filter(file => !isCodexBootHook(file) && fs.existsSync(file));
}
function regular(root, relative) {
  const file = path.join(root, relative), before = fs.lstatSync(file, { bigint: true });
  if (!before.isFile() || before.isSymbolicLink() || before.nlink !== 1n || !before.size
    || (process.getuid && before.uid !== BigInt(process.getuid()))
    || existingPathRelative(root, file) !== relative) throw Error('unsafe capture dependency: ' + file);
  const source = fs.readFileSync(file, 'utf8'), after = fs.lstatSync(file, { bigint: true });
  if (['dev', 'ino', 'mode', 'nlink', 'uid', 'size', 'mtimeNs', 'ctimeNs'].some(key => before[key] !== after[key]))
    throw Error('capture dependency changed while reading: ' + file);
  return source;
}
function nativeDependencies(file) {
  const root = path.dirname(path.dirname(file));
  if (path.resolve(file) !== path.join(root, 'hooks/codex-hooks.json')) throw Error('unqualified capture manifest path');
  const classify = source => {
    const digest = sha(beforeInputRepair(source));
    if (digest === WRAPPER_SHA) return true;
    if (digest === LEGACY_WRAPPER_SHA) return false;
    throw Error('unqualified native capture wrapper dependency');
  };
  const shipped = classify(regular(root, 'scripts/codex-hook-wrapper.mjs'));
  const home = path.resolve(process.env.RSP_RUVNET_BRAIN_HOME || path.join(HOME_BASE, '.cache/ruvnet-brain'));
  // Native installation owns this stable copy. Preserve an exactly known older
  // wrapper's explicit override until the native lifecycle replaces it.
  try { fs.lstatSync(path.join(home, 'codex-hook.mjs')); }
  catch (error) { if (error.code === 'ENOENT') return shipped; throw error; }
  return classify(regular(home, 'codex-hook.mjs')) && shipped;
}
export function preflight(files = discover()) {
  const errors = [];
  for (const file of files) try {
    const root = path.dirname(path.dirname(file));
    const source = regular(root, 'hooks/codex-hooks.json');
    if (path.resolve(file) !== path.join(root, 'hooks/codex-hooks.json') || patchSource(source, file).missing.length)
      throw Error('unqualified capture manifest: ' + file);
    if (!nativeManifestSatisfied(reverseSource(beforeTimeoutProfile(source)))) continue;
    nativeDependencies(file);
  } catch (error) { errors.push(error.message); }
  return { ok: errors.length === 0, errors };
}
export function historicalPatchSource(source, current) {
  const result = legacyPatch(source);
  // Old composed timeout output no longer contains this marker, but its exact
  // inverse still requires the explicit-override predecessor. Preserve both eras.
  return typeof current === 'string' && !current.includes(LEGACY_TO) ? result
    : { ...result, next: result.next.replaceAll(TO, LEGACY_TO) };
}
// Retire only with both the native source boundary and dependency preflight.
export const descriptor = { name: NAME, atomic: true, missingIsIncomplete: true,
  fileContext: true, discover, preflight, patchSource, hasPatch, isPatched, reverse: reverseSource, historicalPatchSource };
