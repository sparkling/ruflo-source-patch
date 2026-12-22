// The native turn/checkpoint lifecycle removed the whole progression pipeline.
// Keep installer intent (in particular the suspension) for older or mixed bundles.
// A partial install or a missing anchor alone must never withdraw a claimant.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { discover } from '../brain-managed-memory-boundary/discovery.mjs';

const targets = new Set(['brain-transition-notice', 'brain-transition-validation',
  'brain-progression-collision', 'brain-progression-suspension', 'brain-outbox-streaming',
  'brain-continuity-summary', 'brain-managed-cli-capture', 'brain-managed-cli-diagnostics']);
const legacy = ['project-transition-hook', 'continuity-journal', 'project-capture-queue',
  ...['hook', 'store', 'session-start', 'contract', 'outbox', 'producer', 'suspension']
    .map(name => 'project-progression-' + name)].map(name => 'scripts/' + name + '.mjs');

// Reviewed native sources in the 5.5.2 fixtures and the corresponding exact
// composition with the independent capture, restore and Antigravity patches.
const lifecycle = {
  'scripts/session-snapshot-hook.mjs': ['b10edeaa1c88d5eee509b9341c6654b4a40bc5a3a60de87e66a2aa8323ce9f69',
    'c8620a33fd567a40d1e7e6bcf47346644e9e09a3e9b56d3b0b5e02027be87c04'],
  'scripts/turn-outcome-capture.mjs': ['25e2a8e81f37a981b5076b2d44b2a6ad733989543d2f2972a2020e81cb46c0fc',
    '259ef1e5a37f6c81b401cf408d8c864db119f817364a7a520983988c6c72cc5a'],
  'scripts/ruflo-memory-hooks.mjs': ['91b33270b017dc3a62e8ffb6a41eae5bf2a9000951549ff52ad2303fbee38cd4',
    'f75166cf84a83a3e3757493ca3828f9870ad9a58918e0aabf416375bb1ff84b6'],
};
const shell = {
  'mcp/managed-cli-interface.mjs': ['64a20bad3597026c62258476f2f583be6182517ccd87462fade4542cf42fcabc'],
  'scripts/capability-claim-evidence.mjs': ['e0d7738547ac3bf5b69034da421294141075d7bb9d25d8e3b4ccccd021e9af7d'],
};

function matches(root, entries) {
  return Object.entries(entries).every(([relative, digests]) => {
    const file = path.join(root, relative);
    if (fs.realpathSync(file) !== file || !fs.lstatSync(file).isFile()) return false;
    return digests.includes(createHash('sha256').update(fs.readFileSync(file)).digest('hex'));
  });
}

function removed(files) {
  if (!files.length) return false;
  const roots = new Set(files.map(file => path.dirname(path.dirname(file))));
  const surfaces = discover({ includeOwned: false, requiredRelatives: [] });
  if (!surfaces.some(s => s.kind === 'full')) return false;
  for (const { root, kind } of surfaces) {
    if (kind === 'full' && (!roots.has(root) || !matches(root, lifecycle))) return false;
    if (!matches(root, shell)) return false;
    for (const name of legacy) {
      const file = path.join(root, name);
      if (fs.lstatSync(file, { throwIfNoEntry: false }) ||
          fs.lstatSync(file + '.rsp-backup', { throwIfNoEntry: false })) return false;
    }
    roots.delete(root);
  }
  return roots.size === 0;
}

// This is applicability at each observation, never a permanent retirement or
// permission to change policy. Keep both surviving diagnostic members in scope.
export function progressionScope(descriptor) {
  if (!targets.has(descriptor.name)) return descriptor;
  const diagnostics = descriptor.name === 'brain-managed-cli-diagnostics';
  function scope() {
    const files = descriptor.discover();
    try {
      if (removed(files)) return { removed: true, files: diagnostics
        ? files.filter(file => !file.endsWith('/project-progression-hook.mjs')) : [] };
    } catch { /* incomplete or unreadable installation keeps the original proof */ }
    return { removed: false, files };
  }
  return {
    ...descriptor,
    discover: () => scope().files,
    preflight: (...args) => scope().removed ? { ok: true, errors: [] } : descriptor.preflight(...args),
    ...(descriptor.prepare && { prepare: (...args) => scope().removed ? undefined : descriptor.prepare(...args) }),
    ...(!diagnostics && { applicability: () => scope().removed
      ? { state: 'not-applicable', reason: 'Reviewed turn/checkpoint sources with no legacy progression pipeline' }
      : { state: 'applicable' } }),
  };
}
