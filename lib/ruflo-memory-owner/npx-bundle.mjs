// ADR-006. The wrapper can resolve a nested implementation ahead of a
// different hoisted sibling. Verify the executing bin's own dist before import.
import path from 'node:path';
import fs from 'node:fs';
import { NATIVE_ANCHOR_HASHES, readAnchorSource } from '../ruflo-policy-anchor-copy/layout-profile.mjs';
import { NPX_ROOT } from '../cwd/paths.mjs';

// Both published releases have identical entry and owner/anchor sources.
export const qualifiedOwnerVersion = version => version === '3.87.0' || version === '3.88.0';

// Never derive the expected hashes from the live cache or its backups.
export const paired = Object.freeze({
  'mcp-client.js': '34eda788df31f1ce3ccb4f6dd90ff8544a1b632bc990995d36dbc32bfbeeea6b',
  'commands/policy.js': '38e757f3f30bf0fb2aecb9732349a649fb3098e7d7c7888dabda6a1c27d00481',
  'services/policy-anchor-log.js': '9d650d204fe40d5c1a7d74698396b9798665c233cd0b7d81da79509951d407e2',
  'services/policy-ledger-anchor.js': '73fb054af6bafa3b5c5915cad6a3ff5e37d9a588a7b4e6f0d1dd69c65f3c0244',
  'services/policy-runtime.js': '2a36418d7150516394e854d2deb4dd02b2725cdea146c3c421b3854207b09212',
});

export function selectedEntry(file) {
  if (typeof file !== 'string' || !file.endsWith(path.sep + path.join('node_modules', '@claude-flow', 'cli', 'bin', 'cli.js'))
      || !(file.startsWith(NPX_ROOT + path.sep) || file.split(path.sep).includes('_npx'))) return false;
  const manifest = path.resolve(path.dirname(file), '../package.json');
  const pkg = JSON.parse(fs.readFileSync(manifest, 'utf8'));
  return pkg.name === '@claude-flow/cli' && qualifiedOwnerVersion(pkg.version);
}

// Anchor removal retains owner forwarding. Only complete byte sets qualify,
// even while reconcile runs before the desired-state file changes.
const ownerOnly = {
  ...NATIVE_ANCHOR_HASHES,
  'mcp-client.js': paired['mcp-client.js'],
  'services/policy-anchor-log.js': 'ec228a3d0046a2f83f4339834ebeefbce87a42b5e2461e2df75b5cc0d4303f3d',
  'services/policy-runtime.js': '9aaa1b346c90bb136ba58d591676143a6469375b4da3fa46366e7149e6e2fb64',
};

export const clientImport = "  const { listMCPTools, callMCPTool, hasTool } = await import('../dist/src/mcp-client.js');";
export const bundleGuard = `  // ruflo-source-patch (ruflo#4654): resolved npx owner bundle.
  {
    const fs = await import('node:fs');
    const { createHash } = await import('node:crypto');
    const sourceHash = bytes => createHash('sha256').update(bytes).digest('hex');
    ${readAnchorSource.toString()}
    const checked = [];
    const profiles = ${JSON.stringify([paired, ownerOnly])};
    const runtime = "services/policy-runtime.js";
    let selected;
    for (const member of new Set([runtime, ...Object.keys(profiles[0])])) {
      const file = fileURLToPath(new URL('../dist/src/' + member, import.meta.url));
      const row = readAnchorSource(file);
      selected ??= profiles.find(profile => profile[runtime] === row.sha256);
      if (selected?.[member] !== row.sha256) throw Error('npx-owner-bundle-mismatch: ' + file);
      checked.push(row);
    }
    for (const row of checked) {
      if (readAnchorSource(row.path).identity !== row.identity) throw Error('npx-owner-bundle-changed: ' + row.path);
    }
  }
`;
