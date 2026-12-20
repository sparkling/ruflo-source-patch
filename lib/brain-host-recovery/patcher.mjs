// Brain #391: project live host proof in doctor; attribute failure to its cause.
// #610 protects automatic npm updates before the older installer can run.
import fs from 'node:fs';
import { updateMarker, automaticSource, automaticPatched, patchAutomatic, reverseAutomatic, verifyAutomatic } from './automatic-update.mjs';
import { patchHostOnly, hostOnlyPatched, restoreHostOnly } from './host-only.mjs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { rspProveFreshCodexHost, LEGACY_SCOPE_GUARD, rspNativeCodexBinary } from './runtime.mjs';
import { discover as discoverConsole } from '../brain-console-lifecycle/discovery.mjs';
import { discover as discoverBrain } from '../brain-managed-memory-boundary/discovery.mjs';
import { reviewedBoundary } from '../brain-native/reviewed-source.mjs';
export const NAME = 'brain-host-recovery';
export const PATCH_MARKER = 'ruflo-source-patch (stuinfla/ruvnet-brain#391)';
const marker = `// ${PATCH_MARKER}: read-only recovery evidence.\n`;
export const INSTALLER_EDITS = [
  ['export function classifyHostConvergence(receipt, expectedVersion = PACKAGE_VERSION) {',
    marker + rspProveFreshCodexHost.toString() + '\n\nexport function classifyHostConvergence(receipt, expectedVersion = PACKAGE_VERSION) {'],
  ['      hostConvergence = classifyHostConvergence(recorded);',
    '      hostConvergence = (await rspProveFreshCodexHost(recorded)) || classifyHostConvergence(recorded);'],
  ['  const checks = [',
    "  const checks = [\n    ...(hostConvergence.state === 'fresh-host-ready' ? [check('host-open-sessions', 'Open sessions', true,\n      hostConvergence.notice, 'Reopen an older window if its boot declarations are stale', { advisory: true })] : []),"],
];
export const SCHEDULER_EDITS = [
  ["  const failing = [...receipt.phases].reverse().find((entry) => entry?.status !== 'PASS') || receipt.phases[receipt.phases.length - 1];",
    '  ' + marker + "  const failing = receipt.phases.find((entry) => entry?.required !== false && entry?.status === 'FAIL')\n"
      + "    || receipt.phases.find((entry) => entry?.status === 'FAIL')\n"
      + "    || [...receipt.phases].reverse().find((entry) => entry?.status !== 'PASS') || receipt.phases[receipt.phases.length - 1];"],
  ["failing.evidence?.updateResult?.reason ?? failing.evidence?.reason ?? ''",
    "failing.evidence?.updateResult?.reason ?? failing.evidence?.error ?? failing.evidence?.reason ?? ''"],
];

const nativeBinaryOriginal = "function nativeBinary(binary, env) {\n  const names = path.isAbsolute(binary) ? [binary] : String(env.PATH || '').split(path.delimiter).map((dir) => path.join(dir, binary));\n  for (const name of names) {\n    try {\n      const real = fs.realpathSync(name); const stat = fs.statSync(real);\n      if (!stat.isFile() || stat.size > 256 * 1024 * 1024) continue;\n      fs.accessSync(real, fs.constants.X_OK);\n      const bytes = fs.readFileSync(real); const magic = bytes.subarray(0, 4).toString('hex');\n      if (!['cffaedfe', 'feedfacf', 'cefaedfe', 'feedface', 'cafebabe', 'bebafeca', '7f454c46'].includes(magic) && bytes.subarray(0, 2).toString() !== 'MZ') continue;\n      return { path: real, sha256: sha256(bytes) };\n    } catch { /* try the next executable */ }\n  }\n  throw new Error('Actual native Codex binary is unavailable');\n}";
const nativeBinaryReplacement = '// '+PATCH_MARKER+': bounded native executable hashing.\n'
  + rspNativeCodexBinary.toString().replace('rspNativeCodexBinary', 'nativeBinary');
const binaryBaseEdits = [[nativeBinaryOriginal, nativeBinaryReplacement],
  ['identity = nativeBinary(binary, env);', 'identity = nativeBinary(binary, env, remaining);'],
  ['nativeBinary(identity.path, env).sha256', 'nativeBinary(identity.path, env, remaining).sha256']];
const binaryContentEdits = [
  ["import { codexHookIdentities, codexHookHash } from './codex-hook-trust.mjs';",
    "import { codexHookIdentities, codexHookHash } from './codex-hook-trust.mjs';\nimport * as nativeTrust from './codex-hook-trust.mjs';"],
  ['export function classifyFreshCodexDeclarations({ plugin, listed, target, expectedVersion, codexHome, cwd }) {',
    'export function classifyFreshCodexDeclarations({ plugin, listed, target, expectedVersion, codexHome, cwd, nativeVersion, contentHash }) {'],
  ['  const groups = listed?.data;', `  const contentTrust = typeof nativeTrust.codexUsesContentTrust === 'function'
    ? nativeTrust.codexUsesContentTrust(nativeVersion) : false;
  if (contentTrust === null) return failed('Native content-trust version is unproven');
  if (contentTrust) {
    try { if (!contentHash || nativeTrust.codexPluginContentHash(root) !== contentHash) return failed('Native plugin content changed during proof'); }
    catch { return failed('Native plugin content cannot be verified'); }
  }
  const groups = listed?.data;`],
  ["    if (!identities.has(row.key) || identities.get(row.key) !== row.currentHash || metadataHash !== row.currentHash) return failed('Brain hook metadata differs from released declarations');",
    `    const declaration = identities.get(row.key);
    const expectedHash = contentTrust ? declaration + '/' + contentHash : declaration;
    if (!identities.has(row.key) || metadataHash !== declaration || row.currentHash !== expectedHash) return failed('Brain hook metadata differs from released declarations');`],
  ['    const beforeSurface = readSurface(fs.realpathSync(managedRoot));',
    `    const beforeSurface = readSurface(fs.realpathSync(managedRoot));
    const beforeContentHash = nativeTrust.codexUsesContentTrust?.(nativeVersion) === true
      ? nativeTrust.codexPluginContentHash(managedRoot) : null;`],
  ['classifyFreshCodexDeclarations({ plugin: after, listed, target, expectedVersion, codexHome, cwd })',
    'classifyFreshCodexDeclarations({ plugin: after, listed, target, expectedVersion, codexHome, cwd, nativeVersion, contentHash: beforeContentHash })'],
];
const binaryEdits = [...binaryBaseEdits, ...binaryContentEdits];
const nativeBinarySource = source => source.includes('function nativeBinary(');
const restoreBinary = source => binaryEdits.reduceRight((body, [from, to]) => body.replace(to, from), source);
const binaryPristine = source => createHash('sha256').update(source).digest('hex') === '8beee7f2530b4b298b6a8a37b6634f26104b70f1d05c83190a813441c5ac9238';
const binaryPatched = source => binaryPristine(restoreBinary(source))
  && binaryEdits.every(([, to]) => source.split(to).length === 2);

const historicalInstallerEdits = INSTALLER_EDITS.map(([from, to]) => [from, to.replace(LEGACY_SCOPE_GUARD, '')]);
export const historicalPatchSource = source => ({ next: historicalInstallerEdits.reduce((body, [from, to]) => body.replace(from, to), source) });
const historicalPatched = source => hasPatch(source) && historicalInstallerEdits.every(([, to]) => count(source, to) === 1);
const bundles = [INSTALLER_EDITS, SCHEDULER_EDITS];
const count = (source, text) => source.split(text).length - 1;
export const hasPatch = source => source.includes(PATCH_MARKER) || source.includes(updateMarker);
export const nativeAttributionSatisfied = source => !hasPatch(source)
  && reviewedBoundary(source, 'export function describeFailedRefreshRun(', 'function sameExecutable(',
    'f50bb4c5170fbb34908f628eda5064177c02095de2823c16a60a73fe060709a7');
// Brain 4.7.22 adds path-specific, isolated shim/MCP probes. The whole new
// dependency closure is required below; declaration metadata alone still fails.
const nativeBootRecoverySatisfied = source =>
  count(source, "import { proveCodexBootSurface, parseChangedPaths } from '../scripts/codex-boot-surface-proof.mjs';") === 1
  && reviewedBoundary(source, 'export function reconcileFreshCodexDeclarations(', 'const HOST_LABELS',
    'fbcd429bc1d68a2f48430b968e25667db4800e7c81ff2ba4501b86c6f94befaf')
  && reviewedBoundary(source, '      hostConvergence = classifyHostConvergence(recorded);', '      if (hostConvergence.healthy)',
    '7e9b28265012421656d4be54f4c3a655affb212aabc562e8bcb13bdce8020038')
  && reviewedBoundary(source, 'export function codexAdministrativeProbeBinary(', 'function codexHooksList(',
    'c05e94f734ae3072c8d6c7a4572d2b1c9d4e8ca9c782f8690215975e7f08d747');
// Reviewed public 4.5.8 doctor projection. Hook metadata must never establish MCP/body readiness.
export const nativeHostRecoverySatisfied = source => !hasPatch(source)
  && count(source, "import { probeFreshCodexDeclarations } from '../scripts/codex-fresh-host-proof.mjs';") === 1
  && reviewedBoundary(source, 'export function classifyHostConvergence(', '/** Activation and host readiness',
    '493a208bd179d735e20f8d72f90d380525549122e2ee29f07f483434d9498a48')
  && (nativeBootRecoverySatisfied(source) || (reviewedBoundary(source, 'export function reconcileFreshCodexDeclarations(', 'const HOST_LABELS',
    '654208a4bb48c687768bd53479d42cda60de6aceab36804759905922be287fc6')
  && reviewedBoundary(source, '      hostConvergence = classifyHostConvergence(recorded);', '      if (hostConvergence.healthy)',
    ['e5eafa4594737da07ccb77b19dd6d7f658471d0e00ee215b6f0b8cd453fb1c15',
      // Brain 4.5.16 moved the fresh-declaration reconciliation branch while
      // preserving the same reviewed host-convergence contract.
      '21ca06f6bee4f57b136d2142d4d766ffc49c1178198869ca9a4ddf4b8fde7c1f'])));
export const isPatched = source => automaticPatched(source) || hostOnlyPatched(source) || binaryPatched(source) || nativeAttributionSatisfied(source) || nativeHostRecoverySatisfied(source)
  || (hasPatch(source) && bundles.some(edits => edits.every(([, to]) => count(source, to) === 1)));
export function patchSource(source) {
  if (automaticSource(source)) return patchAutomatic(source);
  const hostOnly = patchHostOnly(source);
  if (hostOnly) return hostOnly;
  if (nativeBinarySource(source)) {
    if (binaryPatched(source)) return { next: source, applied: [], missing: [] };
    const prior = binaryBaseEdits.reduceRight((body, [from, to]) => body.replace(to, from), source);
    if (binaryPristine(prior) && binaryBaseEdits.every(([, to]) => source.split(to).length === 2)) return patchSource(prior);
    if (!binaryPristine(source)) return { next: source, applied: [], missing: ['reviewed-native-binary-verifier'] };
    return { next: binaryEdits.reduce((body, [from, to]) => body.replace(from, () => to), source), applied: [NAME], missing: [] };
  }
  if (historicalPatched(source)) return patchSource(reverseSource(source));
  if (isPatched(source)) return { next: source, applied: [], missing: [] };
  // A changed native integration must not fall back to the older, broader proof.
  if (/reconcileFreshCodexDeclarations|probeFreshCodexDeclarations/.test(source))
    return { next: source, applied: [], missing: ['reviewed-native-host-recovery-boundaries'] };
  const edits = bundles.find(bundle => bundle.every(([from]) => count(source, from) === 1));
  if (hasPatch(source) || !edits) return { next: source, applied: [], missing: ['unique-native-host-recovery-anchors'] };
  return { next: edits.reduce((body, [from, to]) => body.replace(from, to), source), applied: [NAME], missing: [] };
}
export const reverseSource = source => automaticSource(source) ? reverseAutomatic(source) : [...bundles.flat(), ...historicalInstallerEdits].reduceRight((body, [from, to]) => body.replace(to, from), restoreBinary(restoreHostOnly(source)));
export function discover() {
  const installers = discoverConsole({ ownedMarker: PATCH_MARKER }).filter(file => file.endsWith('/bin/install.mjs'));
  const schedulers = installers.map(file => path.join(path.dirname(path.dirname(file)), 'plugin/scripts/nightly-scheduler.mjs'));
  for (const surface of discoverBrain({ includeOwned: true, allowMissingActive: true,
    ownedMarkers: [PATCH_MARKER, updateMarker], ownedRelatives: ['scripts/nightly-scheduler.mjs', 'scripts/automatic-update.mjs'] })) {
    if (surface.kind !== 'full') continue;
    schedulers.push(path.join(surface.root, 'scripts/nightly-scheduler.mjs'));
    if (surface.version === '5.5.10' && (surface.label === 'Claude marketplace plugin' ||
        surface.label === 'native active generation 5.5.10'))
      schedulers.push(path.join(surface.root, 'scripts/automatic-update.mjs'));
  }
  const binaries = installers.map(file => path.join(path.dirname(path.dirname(file)), 'scripts/codex-fresh-host-proof.mjs'));
  return [...new Set([...installers, ...schedulers, ...binaries])].filter(file => {
    try { const stat = fs.lstatSync(file); return stat.isFile() && !stat.isSymbolicLink(); } catch { return false; }
  });
}
export const NATIVE_HELPERS = {
  'codex-fresh-host-proof.mjs': '8beee7f2530b4b298b6a8a37b6634f26104b70f1d05c83190a813441c5ac9238',
  'codex-hook-trust.mjs': '1694b005cd5c118bb96d1cf12b78bbc3f7c276cd176598a75cef0ad6eff8bea2',
  'codex-hook-trust-reconcile.mjs': 'f2cfcdc3a0e8de9956ad4ac1ac55aca103e1ce8de2e6abfafe2212cace3b66d5',
};
const CONTENT_TRUST_HELPERS = {
  // Brain 4.7.21 reports unchanged declarations as modified after content changes
  // and refreshes the shared host through a no-edit, version-checked native RPC.
  ...NATIVE_HELPERS,
  'codex-hook-trust.mjs': 'de9c2cd26039ad8d0b49e6078fd2251d291a4f0ba34c8b88da991b4d7e45c29c',
  'codex-hook-trust-reconcile.mjs': '1fc72dbac009217eade9f677f9f4cf61cbea3208339862fa024869579ece0e29',
  '../plugin/scripts/entrypoint.mjs': '3c1ebd5ab8b071faaaf7f1528c57dc4f46a453f60c3c62a654f8079e50a6c330',
};
const NATIVE_BOOT_HELPERS = {
  'codex-boot-surface-proof.mjs': 'c5d96aeeb087c652ee403d6562c1a0fe387f6d6a0f904ed0d947f0850b0d840f',
  '../plugin/scripts/host-shell-boundary.mjs': '4eb7f2c4e512fd0036ab213bab361da9777695b2fcef27938f0d6df0fb22bb48',
};
// Brain 4.7.19 adds Codex 0.164 bundle fingerprints and verifies the complete
// published plugin before approving content. Accept only a reviewed helper set,
// never a mixture of the old declaration-only and new content-aware contracts.
export const NATIVE_HELPER_RENDITIONS = [NATIVE_HELPERS, {
  ...NATIVE_HELPERS,
  'codex-hook-trust.mjs': 'd57ac0d41a5cc8fa6be9b1dca951f06cc0cfe1fab98b5d46946bf33cc6d1e3ba',
  'codex-hook-trust-reconcile.mjs': '46b5dfe81d576532a02ca8ed99a6b4110d3c9adb7c68ac07ee1acaf97f52ba12',
}, CONTENT_TRUST_HELPERS, { ...CONTENT_TRUST_HELPERS, ...NATIVE_BOOT_HELPERS }, {
  ...CONTENT_TRUST_HELPERS, ...NATIVE_BOOT_HELPERS,
  // Brain 5.5.7 also freezes the native structured-response module at host boot.
  '../plugin/scripts/host-shell-boundary.mjs': '7f28472dcc705bdee1dbbcc0311121747639ab9ac7c5c820239fe470cb0533b6',
}];
export function preflight(files = discover()) {
  const errors = [];
  for (const file of files) try {
    const source = fs.readFileSync(file, 'utf8');
    if (file.endsWith('/scripts/automatic-update.mjs')) {
      verifyAutomatic(file, source);
      continue;
    }
    // A proven older overlay may be removed on this run; prove its native destination too.
    const candidate = hasPatch(source) ? reverseSource(source) : source;
    if (!nativeHostRecoverySatisfied(candidate)) continue;
    const installerStat = fs.lstatSync(file);
    if (!installerStat.isFile() || installerStat.isSymbolicLink()) throw new Error('unsafe native installer');
    const root = fs.realpathSync(path.dirname(path.dirname(file)));
    const observed = {};
    const reviewHelper = name => {
      const helper = path.join(root, 'scripts', name), stat = fs.lstatSync(helper);
      if (!stat.isFile() || stat.isSymbolicLink() || !fs.realpathSync(helper).startsWith(root + path.sep))
        throw new Error('unreviewed or unsafe native fresh-host dependency: ' + name);
      const body = fs.readFileSync(helper, 'utf8');
      return createHash('sha256').update(name === 'codex-fresh-host-proof.mjs' && binaryPatched(body) ? restoreBinary(body) : body).digest('hex');
    };
    const required = { ...NATIVE_HELPERS, ...(nativeBootRecoverySatisfied(candidate) ? NATIVE_BOOT_HELPERS : {}) };
    for (const name of Object.keys(required)) observed[name] = reviewHelper(name);
    const candidates = NATIVE_HELPER_RENDITIONS.filter(rendition => Object.keys(required)
      .every(name => observed[name] === rendition[name]));
    if (!candidates.some(rendition => Object.entries(rendition)
      .every(([name, hash]) => (observed[name] ??= reviewHelper(name)) === hash)))
      throw new Error('unreviewed native fresh-host dependency set');
  } catch (error) { errors.push(file + ': ' + error.message); }
  return { ok: errors.length === 0, errors };
}
export function applicability(files = discover()) {
  const proof = preflight(files);
  return proof.ok ? { state: 'applicable' } : { state: 'error', reason: proof.errors.join('; ') };
}
export const descriptor = { name: NAME, atomic: true, missingIsIncomplete: true,
  discover, patchSource, hasPatch, isPatched, reverse: reverseSource, historicalPatchSource, preflight, applicability };
