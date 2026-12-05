// Explicit operator maintenance. No install, monitor, updater or ordinary
// policy operation calls this module. Native data work stays in the qualified
// runtime under its existing policy lock, inside the framework mutation lock.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { acquirePatchMutationLock } from '../cwd/state.mjs';
import { discover, preflight, nativeAnchorSource, isPatched } from './patcher.mjs';
import { anchorPackageRoot, qualifyAnchorPackage, readAnchorSource } from './layout-profile.mjs';
import { createAnchorAdoption } from './layout-adoption.mjs';
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const loaded = new Map();
const refuse = reason => { throw Error('anchor-maintenance-' + reason); };
function directory(root) {
  if (typeof root !== 'string' || path.resolve(root) !== root || fs.realpathSync(root) !== root) refuse('canonical-directory');
  const s = fs.lstatSync(root, { bigint: true });
  if (!s.isDirectory() || s.isSymbolicLink() || s.uid !== BigInt(process.getuid()) || (s.mode & 0o022n)) refuse('directory-owner');
  return [s.dev, s.ino, s.mode, s.uid, s.gid].map(String).join(':');
}
function sources(packageRoot) {
  const members = discover(), roots = [...new Set(members.map(anchorPackageRoot))].sort();
  if (!roots.includes(packageRoot)) refuse('unselected-package');
  const proof = preflight(members); if (!proof.ok) refuse(proof.errors.join(';'));
  // Complete selected physical bundles and their actual resolved engine/reader
  // companions. This is not a statement about already loaded client bytes.
  return roots.map(root => ({ root, files: qualifyAnchorPackage(root, {
    nativeSource: nativeAnchorSource, installedSource: (_, source) => isPatched(source) }) }));
}
async function qualifiedRuntime(packageRoot, expectedSources) {
  if (!same(sources(packageRoot), expectedSources)) refuse('source-changed');
  const prior = loaded.get(packageRoot);
  if (prior && !same(prior, expectedSources)) refuse('loaded-source-changed');
  loaded.set(packageRoot, structuredClone(expectedSources));
  const runtime = await import(pathToFileURL(path.join(packageRoot, 'dist/src/services/policy-runtime.js')));
  const ledger = await import(pathToFileURL(path.join(packageRoot, 'dist/src/services/policy-ledger-anchor.js')));
  if (!same(sources(packageRoot), expectedSources) || typeof runtime.rspPolicyAnchorLayout !== 'function') refuse('import-source-changed');
  return { runtime, ledger };
}
function privateRecord(file) {
  const row = readAnchorSource(file), stat = fs.lstatSync(file);
  if (stat.uid !== process.getuid() || (stat.mode & 0o777) !== 0o600 || stat.size > 1024 * 1024) refuse('private-expectation');
  const value = JSON.parse(row.source); return { ...row, value };
}
function verifyRecord(record) {
  const now = privateRecord(record.path);
  if (now.identity !== record.identity || now.sha256 !== record.sha256) refuse('expectation-changed');
}
export async function inspectAnchorLayout(packageRoot, root) {
  const release = acquirePatchMutationLock();
  try {
    const rootIdentity = directory(root), source = sources(packageRoot);
    const { runtime, ledger } = await qualifiedRuntime(packageRoot, source);
    const trustRoot = ledger.policyTrustRoot(), trustIdentity = directory(trustRoot);
    const status = await runtime.rspPolicyAnchorLayout(root, 'status');
    if (directory(root) !== rootIdentity || directory(trustRoot) !== trustIdentity || !same(sources(packageRoot), source)) refuse('inspection-changed');
    return { schema: 'rsp-anchor-layout-inspection/v1', root, packageRoot, trustRoot, rootIdentity, trustIdentity, source, status,
      limits: 'Native locked format audit; no conversion, call-settlement, loaded-client or capacity guarantee.' };
  } finally { release(); }
}
export async function maintainAnchorLayout(action, expectationFile) {
  if (!['convert', 'reverse', 'confirm-reversal'].includes(action)) refuse('action');
  const expected = privateRecord(expectationFile), e = expected.value;
  if (e.schema !== 'rsp-anchor-layout-maintenance/v1' || e.action !== action || !Array.isArray(e.source)
      || !e.status || !e.custody || typeof e.custody.path !== 'string' || typeof e.custody.sha256 !== 'string') refuse('expectation-schema');
  const custody = privateRecord(e.custody.path), c = custody.value;
  if (custody.sha256 !== e.custody.sha256 || c.schema !== 'rsp-anchor-layout-custody/v1' || c.action !== action
      || c.root !== e.root || !same(c.packageRoots, e.source.map(row => row.root))
      || c.affectedCallsSettled !== true || c.unresolvedPolicyEffects !== false || c.maintenanceWindowHeld !== true)
    refuse('custody-receipt');
  // This binds the operator's reviewed custody receipt. It does not manufacture
  // a process census, interrupt clients, or claim their module graphs are fresh.
  const release = acquirePatchMutationLock();
  try {
    const verify = () => {
      verifyRecord(expected); verifyRecord(custody);
      if (directory(e.root) !== e.rootIdentity || directory(e.trustRoot) !== e.trustIdentity
          || !same(sources(e.packageRoot), e.source)) refuse('maintenance-input-changed');
    };
    verify(); const { runtime, ledger } = await qualifiedRuntime(e.packageRoot, e.source);
    if (ledger.policyTrustRoot() !== e.trustRoot) refuse('trust-route');
    const adoption = createAnchorAdoption({ root: e.root, trustRoot: e.trustRoot,
      source: e.source.flatMap(row => row.files), verifySources: verify, expectedStatus: e.status,
      beforePrepare(kind, inputs) {
        verify();
        const dir = path.join(e.root, '.claude-flow/policy'), stat = fs.statfsSync(dir, { bigint: true });
        const stateBytes = fs.lstatSync(path.join(dir, 'state.json'), { bigint: true }).size;
        const bytes = kind === 'convert' ? inputs.logBytes : inputs.targetBytes;
        // Same-device full base/reversal plus native state/HMAC and maximum
        // bounded tail temporaries. This is a capacity cut, not a reservation.
        const required = 2n * BigInt(bytes) + 2n * stateBytes + 64n * 1024n * 1024n;
        if (stat.bavail * stat.bsize < required) refuse('insufficient-capacity');
      } });
    const result = await runtime.rspPolicyAnchorLayout(e.root, action === 'confirm-reversal' ? 'confirmReversal' : action, adoption);
    verify();
    return { schema: 'rsp-anchor-layout-maintenance-result/v1', action, root: e.root,
      expectationSha256: expected.sha256, custodySha256: custody.sha256, result,
      limits: 'Explicit native format maintenance only; no policy request replay or automatic hook recovery claim.' };
  } finally { release(); }
}
