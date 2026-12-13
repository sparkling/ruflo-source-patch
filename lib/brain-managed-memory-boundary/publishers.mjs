// #569: admit only reviewed native publishers as MCP source surfaces. Native
// wireCodexHost remains the publisher; this code never runs it or selects a version.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { discover as discoverInstallers } from '../brain-console-lifecycle/discovery.mjs';
import { existingPathRelative } from '../path-containment.mjs';
import { PUBLISHER_PROFILES } from './publisher-profiles.mjs';

const sha = value => createHash('sha256').update(value).digest('hex');
const section = (source, from, to) => {
  const start = source.indexOf(from), end = source.indexOf(to, start);
  if (start < 0 || end < start || source.indexOf(from, start + 1) >= 0) return '';
  return source.slice(start, end).trimEnd() + '\n';
};
function ownedMember(root, relative) {
  const file = path.join(root, relative);
  if (existingPathRelative(root, file) !== relative) throw Error(`Indirect native publisher member: ${file}`);
  let cursor = root;
  for (const part of relative.split('/')) {
    cursor = path.join(cursor, part);
    const stat = fs.lstatSync(cursor);
    if (stat.isSymbolicLink() || (process.getuid && stat.uid !== process.getuid())
        || (cursor === file ? !stat.isFile() || stat.nlink !== 1 : !stat.isDirectory()))
      throw Error(`Unowned native publisher member: ${cursor}`);
  }
  return fs.readFileSync(file, 'utf8');
}
export function qualifyPublisher(packageRoot) {
  const requested = path.resolve(packageRoot), stat = fs.lstatSync(requested);
  if (!stat.isDirectory() || stat.isSymbolicLink() || (process.getuid && stat.uid !== process.getuid()))
    throw Error(`Unowned native publisher package: ${requested}`);
  // Configured account-home ancestors may be aliases. Package/member links may not.
  const root = fs.realpathSync(requested);
  const metadata = JSON.parse(ownedMember(root, 'package.json'));
  const manifest = JSON.parse(ownedMember(root, 'plugin/.claude-plugin/plugin.json'));
  const profile = PUBLISHER_PROFILES.find(row => row.version === metadata.version);
  if (!profile || metadata.name !== 'ruvnet-brain' || manifest.name !== metadata.name
      || manifest.version !== metadata.version) throw Error(`Unqualified native publisher identity: ${root}`);
  const installer = ownedMember(root, 'bin/install.mjs');
  if (sha(section(installer, 'export function wireCodexHost({', '\nconst CODEX_PLUGIN_ID =')) !== profile.wire
      || sha(section(installer, 'export function serverDependencies(', '\nexport function pruneUnlistedStores'))
        !== '6cfb1e626d9bdd0501cf00eee8dec4712bce160c3cafe381f48ba5b759019aae'
      || sha(section(installer, 'function atomicReplace(', '\nfunction legacyBrainWrapperOwnership('))
        !== '5ce04517f396bb899be6e1a78bd639d7af7b72afdb28dbf94cbebbcaa7362f6f'
      || profile.wire !== 'df2c6af1a107874c65aab31088f52d5a954314574941e06c7377d3ba3a9724ae'
        && sha(section(installer, 'export function hasCodexHost(', '\n// The exact bytes we own.'))
          !== '785d15a3b4240f3af174f2ddda511cdbfb95591324280135d96e9e2b80765f60')
    throw Error(`Unqualified native publisher copy wiring: ${root}`);
  // Every native static dependency/resource is bound. Pair composition is proved
  // by the existing #102/#569 transaction; additions are that transaction's owned files.
  for (const [relative, expected] of Object.entries(profile.members)) {
    const accepted = relative === 'scripts/ruflo-bin.mjs'
      // Exact #335 inverse/replay is exercised with both native source families.
      ? ['1de9b7b40bfc1c0420138db048794527233647bc61fb3b3e5ca8bb9c8ffc44d9',
        '20e15362a2fdb6dfba3a3cc6db9144c07791b50359759500f89e8554f98f9616'] : [expected];
    const actual = sha(ownedMember(root, 'plugin/' + relative));
    // The Claude marketplace can be both publisher and live hook source.
    // Admit the exact verified Gemini + Antigravity pair only with its inverse.
    if (profile.version === '5.5.10' && relative === 'scripts/native-turn-transcript.mjs'
        && actual === 'c33896ce52c62da05f1be8bf4a93c8cb2c7d9e479dcb5ac28d044530e03d4b68'
        && sha(ownedMember(root, 'plugin/' + relative + '.rsp-backup')) === expected) continue;
    if (!accepted.includes(actual))
      throw Error(`Unqualified native publisher dependency: ${path.join(root, 'plugin', relative)}`);
  }
  for (const relative of ['mcp/server.mjs', 'mcp/managed-cli-generation.mjs']) ownedMember(root, 'plugin/' + relative);
  return { root: path.join(root, 'plugin'), version: metadata.version, kind: 'mcp',
    label: `native publisher ${metadata.version}`, publisher: { root, profile } };
}
export function publisherSurfaces({ qualify = true } = {}) {
  const found = new Map();
  for (const installer of discoverInstallers({ allInstallerVersions: true }).filter(file => file.endsWith('/bin/install.mjs'))) {
    // Console-only payloads omit this source. Native wireCodexHost returns
    // no-source before publication; they are not hidden executable publishers.
    try { fs.lstatSync(path.join(path.dirname(path.dirname(installer)), 'plugin/mcp/server.mjs')); }
    catch (error) { if (error.code === 'ENOENT') continue; throw error; }
    const requested = path.dirname(path.dirname(installer)), root = fs.realpathSync(requested);
    // Enumeration is not admission. Historical-owner discovery must also retain
    // unknown inputs without blocking an unrelated selected target's preflight.
    const candidate = qualify ? qualifyPublisher(requested) : { root: path.join(root, 'plugin'), kind: 'mcp',
      label: 'native publisher input', publisher: { root: requested } };
    found.set(candidate.root, candidate);
  }
  return [...found.values()];
}
export function publisherPreflight(files) {
  const errors = [];
  const physical = files?.map(file => { try { return fs.realpathSync(file); } catch { return path.resolve(file); } });
  for (const surface of publisherSurfaces({ qualify: false })) {
    if (physical && !physical.some(file => file.startsWith(surface.root + path.sep))) continue;
    try { qualifyPublisher(surface.publisher.root); } catch (error) { errors.push(error.message); }
  }
  return { ok: errors.length === 0, errors };
}
export function publisherApplicability() {
  const proof = publisherPreflight();
  return proof.ok ? { state: 'applicable' } : { state: 'error', reason: proof.errors.join('; ') };
}
