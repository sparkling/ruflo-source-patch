// Observe the existing owner's source/resource tree and literal local imports.
// Shared coordinators are boundaries: their code is shared, their imports do
// not make every independent target a dependency of every other target.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { performance } from 'node:perf_hooks';

const lib = path.dirname(fileURLToPath(import.meta.url));
const coordinators = new Set(['plugin-compose.mjs', 'plugin-registry.mjs', 'supersede.mjs',
  'brain-native/supersede.mjs', 'native-retirements.mjs', 'cwd/commands.mjs', 'cwd/monitor.mjs', 'cwd/state.mjs']);
const inside = file => file.startsWith(lib + path.sep);
export function assertImplementationFresh(file) {
  if (fs.statSync(file).ctimeMs >= Math.floor(performance.timeOrigin))
    throw Error('Patch implementation changed since process start; qualification requires a fresh process');
}

export function observeImplementation(entries) {
  const seen = new Set(), directories = new Set();
  function directory(dir) {
    if (dir === lib || directories.has(dir)) return;
    directories.add(dir);
    for (const item of fs.readdirSync(dir, { withFileTypes: true })) {
      const file = path.join(dir, item.name);
      if (item.isDirectory()) directory(file);
      else if (item.isFile()) visit(file);
      else throw Error('Indirect patch implementation resource');
    }
  }
  function visit(file) {
    file = path.resolve(file);
    if (!inside(file) || seen.has(file)) return;
    seen.add(file);
    assertImplementationFresh(file);
    const source = fs.readFileSync(file, 'utf8');
    if (coordinators.has(path.relative(lib, file))) return;
    if (!/\.(?:mjs|cjs|js)$/.test(file)) return;
    // Existing package modules use literal relative ESM imports. Directory
    // resources cover templates read at module initialization as well.
    for (const match of source.matchAll(/^\s*(?:import|export)\s+[^;'"\x60]*?\sfrom\s*['"](\.[^'"]+)['"]/gm)) {
      const dependency = path.resolve(path.dirname(file), match[1]);
      if (inside(dependency) && fs.existsSync(dependency)) {
        visit(dependency);
      }
    }
    for (const match of source.matchAll(/new URL\(\s*['"](\.[^'"]+)['"]\s*,\s*import\.meta\.url\s*\)/g)) {
      const resource = path.resolve(path.dirname(file), match[1]);
      if (inside(resource) && fs.existsSync(resource) && fs.statSync(resource).isFile()) visit(resource);
    }
  }
  for (const entry of entries) {
    const file = path.resolve(entry); visit(file);
    if (!coordinators.has(path.relative(lib, file))) directory(path.dirname(file));
  }
  return [...seen];
}

export function targetImplementation(name) {
  const relative = name === 'brain-grounding-multifile' ? 'brain-grounding-code/multifile.mjs'
    : name === 'brain-managed-memory-boundary' ? 'brain-managed-memory-boundary/composition.mjs'
    : `${name}/patcher.mjs`;
  return path.join(lib, relative);
}
export function retirementImplementation(name) {
  const owner = name === 'daemon' ? 'cwd/daemon-supersede.mjs'
    : name === 'init' ? 'cwd/native-init-contract.mjs'
    : name === 'ruflo-codex-skills' ? 'codex-skills/patcher.mjs' : path.relative(lib, targetImplementation(name));
  const shared = ['supersede.mjs', 'brain-native/supersede.mjs', 'native-retirements.mjs'];
  if (['brain-grounding-evidence', 'brain-dual-host-stdin'].includes(name)) shared.push('brain-native/gate-probes.mjs');
  if (['brain-console-provider-keys', 'brain-memory-doctor-roots'].includes(name)) shared.push('brain-native/probes.mjs');
  if (['ruflo-policy-ledger', 'ruflo-policy-serialization'].includes(name)) shared.push('policy-native-proof.mjs');
  return [...shared, owner].map(file => path.join(lib, file));
}
export const sharedImplementation = ['brain-native/progression-scope.mjs', 'composition-inputs.mjs', 'protected-source-maintenance.mjs', 'incremental-health.mjs',
  'composition-code.mjs', 'installed-source-health.mjs', 'cwd/incremental-reapply.mjs', 'composition-proof.mjs', 'plugin-compose.mjs', 'pristine.mjs',
  'path-containment.mjs', 'cwd/state.mjs', 'cwd/paths.mjs'].map(file => path.join(lib, file));
