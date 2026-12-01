// Brain #525: one consumer for native Codex hook stdin; no policy or updater changes.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { HOME_BASE } from '../cwd/paths.mjs';
import { discover as discoverBrain, fullSurface } from '../brain-managed-memory-boundary/discovery.mjs';
import { discover as discoverInstallers } from '../brain-console-lifecycle/discovery.mjs';
import { nativeOwnershipSatisfied } from '../brain-wrapper-ownership/native.mjs';
import { existingPathRelative } from '../path-containment.mjs';

export const NAME = 'brain-codex-input';
export const MARKER = 'ruflo-source-patch (stuinfla/ruvnet-brain#525)';
const relative = 'scripts/codex-hook-wrapper.mjs';
const anchor = "    process.stdin.on('data', onData);";
const replacement = `    // ${MARKER}: read() already emits data; consume each chunk only in onReadable.`;
const nativeReaderHash = '24e1535f32a74b3735e5bd0f1db95d7751aff3c6b497a68d5e30007ba0382431';
// Published 5.4.1 reader: split UTF-8, open-pipe and 1MiB-cap behavior qualified.
const fixedReaderHash = 'a51c421abf3e7e2a4d9ad36f16e7d1d5c395e204869e6d9f1e8f8a2e14587e1b';
// Exact installed 5.0.0 wireCodexHost: native ownership checks, shipped template,
// and atomic copy. The installer itself is never invoked or changed here.
const producerWiringHash = 'df2c6af1a107874c65aab31088f52d5a954314574941e06c7377d3ba3a9724ae';
// Public commit91db4ade / installed5.5.3 changes only the native host-presence
// predicate. Its ownership checks and template-copy statements are identical.
const currentWiringHash = 'ba09b4c3c3a7f16596858d4e1fc6511c0aa89fa5061d12863fb9bbf47a493490';
const nativeHostHash = '785d15a3b4240f3af174f2ddda511cdbfb95591324280135d96e9e2b80765f60';
const producerRelative = 'plugin/scripts/codex-hook-wrapper.mjs';
const sha = value => createHash('sha256').update(value).digest('hex');
export function readerSource(source) {
  const start = source.indexOf('function readHookInput(');
  const end = source.indexOf('\nconst input = await readHookInput();', start);
  if (start < 0 || end < 0 || source.indexOf('function readHookInput(', start + 1) >= 0)
    throw Error('ambiguous native stdin reader');
  return source.slice(start, end);
}
const knownReader = source => {
  try { return sha(readerSource(source)) === nativeReaderHash; } catch { return false; }
};
export const nativeSatisfied = source => {
  try { return !source.includes(MARKER) && sha(readerSource(source)) === fixedReaderHash; } catch { return false; }
};
export const hasPatch = source => source.includes(MARKER);
export const reverseSource = source => source.replace(replacement, anchor);
export const isPatched = source => nativeSatisfied(source) || source.split(replacement).length === 2
  && !source.includes(anchor) && knownReader(reverseSource(source));
export function patchSource(source) {
  if (isPatched(source)) return { next: source, applied: [], missing: [] };
  if (hasPatch(source) || source.split(anchor).length !== 2 || !knownReader(source))
    return { next: source, applied: [], missing: ['qualified native single-consumer stdin boundary'] };
  return { next: source.replace(anchor, replacement), applied: [NAME], missing: [] };
}

function regular(file, base) {
  const stat = fs.lstatSync(file);
  if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1
      || (process.getuid && stat.uid !== process.getuid())
      || existingPathRelative(base, file) === null) throw Error('unsafe wrapper source: ' + file);
  return fs.readFileSync(file, 'utf8');
}
function producers() {
  return [...new Set(discoverInstallers({ allInstallerVersions: true })
    .filter(file => file.endsWith('/bin/install.mjs'))
    .map(file => path.join(path.dirname(path.dirname(file)), producerRelative))
    .filter(file => { try { fs.lstatSync(file); return true; } catch (error) {
      if (error.code === 'ENOENT') return false; throw error;
    } }))];
}
function qualifyProducer(file) {
  const selectedRoot = path.resolve(file, '../../..');
  if (fs.lstatSync(selectedRoot).isSymbolicLink())
    throw Error('indirect native wrapper package: ' + selectedRoot);
  // Native account-home aliases are valid; a linked package or escaping member is not.
  const root = fs.realpathSync(selectedRoot);
  // A package name or matching reader alone is not native producer authority.
  const read = relative => {
    const member = path.join(root, relative);
    if (existingPathRelative(root, member) !== relative)
      throw Error('indirect native wrapper producer: ' + member);
    return regular(member, root);
  };
  const metadata = JSON.parse(read('package.json'));
  if (metadata.name !== 'ruvnet-brain' || typeof metadata.version !== 'string'
      || !/^\d+\.\d+\.\d+(?:-[\w.-]+)?$/.test(metadata.version))
    throw Error('unqualified native wrapper package: ' + root);
  const installer = read('bin/install.mjs');
  const start = installer.indexOf('export function wireCodexHost({');
  const end = installer.indexOf('\nconst CODEX_PLUGIN_ID =', start);
  const wiring = start < 0 || end < 0 ? '' : sha(installer.slice(start, end).trimEnd() + '\n');
  const hostStart = installer.indexOf('export function hasCodexHost(');
  const hostEnd = installer.indexOf('\n// The exact bytes we own.', hostStart);
  const currentHost = hostStart >= 0 && hostEnd > hostStart
    && installer.indexOf('export function hasCodexHost(', hostStart + 1) < 0
    && sha(installer.slice(hostStart, hostEnd).trimEnd() + '\n') === nativeHostHash;
  if (start < 0 || end < 0 || installer.indexOf('export function wireCodexHost({', start + 1) >= 0
      || !(wiring === producerWiringHash || wiring === currentWiringHash && currentHost)
      || !nativeOwnershipSatisfied(installer))
    throw Error('unqualified native wrapper producer wiring: ' + root);
  return reverseSource(read(producerRelative));
}
export function discover() {
  const home = path.resolve(process.env.RSP_RUVNET_BRAIN_HOME || path.join(HOME_BASE, '.cache/ruvnet-brain'));
  const surfaces = discoverBrain({ includeOwned: true, allowMissingActive: true,
    ownedMarkers: [MARKER], ownedRelatives: [relative], requiredRelatives: [] });
  if (!surfaces.length) return [];
  // The wrapper is optional on older/Claude-only surfaces. Its absence must not
  // prevent unrelated targets from discovering their own files in that generation.
  const files = surfaces.filter(s => s.kind === 'full').map(s => path.join(s.root, relative))
    .filter(file => fs.existsSync(file));
  files.push(...producers());
  const stable = path.join(home, 'codex-hook.mjs');
  if (!fs.existsSync(stable)) return files;
  const stableSource = reverseSource(regular(stable, home));
  // Native ownership recognizes an exact retained generation. Preserve the owner of the
  // running stable copy even when it still differs from the active generation's wrapper.
  const versions = path.join(fs.realpathSync(home), 'versions');
  for (const entry of fs.readdirSync(versions, { withFileTypes: true })) {
    if (!entry.isDirectory() || entry.isSymbolicLink()) continue;
    const root = path.join(versions, entry.name);
    const surface = fullSurface(root, null, 'live wrapper owner', [relative]);
    if (!surface) continue;
    const file = path.join(root, relative);
    if (reverseSource(regular(file, versions)) === stableSource) files.push(file);
  }
  return [...new Set([...files, stable])];
}
export function preflight(files = discover()) {
  const errors = [];
  try {
    const shipped = producers();
    const nativeOwners = new Map(shipped.map(file => [fs.realpathSync(file), qualifyProducer(file)]));
    const physicalFiles = new Set(files.map(file => fs.realpathSync(file)));
    for (const file of files) {
      const source = regular(file, path.dirname(file));
      if (patchSource(source).missing.length) throw Error('unqualified wrapper: ' + file);
    }
    const stable = files.find(file => path.basename(file) === 'codex-hook.mjs');
    if (stable) {
      if (shipped.some(file => !physicalFiles.has(fs.realpathSync(file))))
        throw Error('stable wrapper requires its native shipped producers in the same composition');
      const versions = path.join(fs.realpathSync(path.dirname(stable)), 'versions') + path.sep;
      const source = reverseSource(fs.readFileSync(stable, 'utf8'));
      if (!files.some(file => (fs.realpathSync(file).startsWith(versions)
          && reverseSource(fs.readFileSync(file, 'utf8')) === source)
          || nativeOwners.get(fs.realpathSync(file)) === source))
        throw Error('stable wrapper has no exact retained-generation or native shipped owner; native update ownership must be preserved');
    }
  } catch (error) { errors.push(error.message); }
  return { ok: errors.length === 0, errors };
}
// Retire after native split-payload, bounded/open-pipe and ownership proofs plus live
// full-document search -> stamp -> original write-admission verification (issue #525).
export const descriptor = { name: NAME, atomic: true, missingIsIncomplete: true,
  discover, preflight, patchSource, hasPatch, isPatched, reverse: reverseSource };
