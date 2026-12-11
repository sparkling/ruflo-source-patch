// Brain #391: same-version native host repair preserves update/cache/catalog ownership.
import { createHash } from 'node:crypto';
const marker = '// ruflo-source-patch (stuinfla/ruvnet-brain#391): same-version native host repair.\n';
const edits = [
  [`function wirePlugin({ expectedVersion = PACKAGE_VERSION, requireManaged = false } = {}) {`,
    `function wirePlugin({ expectedVersion = PACKAGE_VERSION, requireManaged = false, verifyOnly = false } = {}) {`],
  [`  const addedMarket = before.managed`,
    `  if (!verifyOnly) {
  const addedMarket = before.managed`],
  [`    : ['plugin', 'install', 'ruvnet-brain@ruvnet-brain', '--scope', 'user']);`,
    `    : ['plugin', 'install', 'ruvnet-brain@ruvnet-brain', '--scope', 'user']);
  }`],
  [`  if (installed.installed && versionSatisfies(installed.version, expectedVersion) && installedHookRetirement.ok) {`,
    `  if (installed.installed && (verifyOnly ? installed.version === expectedVersion : versionSatisfies(installed.version, expectedVersion)) && installedHookRetirement.ok) {`],
  [`  const mismatch = installed.installed && !versionSatisfies(installed.version, expectedVersion);`,
    `  const mismatch = installed.installed && (verifyOnly ? installed.version !== expectedVersion : !versionSatisfies(installed.version, expectedVersion));`],
  [`  wireClaude = wirePlugin,`,
    `  // ruflo-source-patch (stuinfla/ruvnet-brain#391): same-version native host repair.
  hostSyncOnly = false,
  wireClaude = wirePlugin,`],
  [`    [apply, '--auto', '--expected-version', PACKAGE_VERSION],`,
    `    hostSyncOnly ? [apply, '--doctor'] : [apply, '--auto', '--expected-version', PACKAGE_VERSION],`],
  [`  let runtimeTransaction;
  try {
    runtimeTransaction = beginConsoleRuntimeTransaction(cacheDir, sourceRoot);`,
    `  let runtimeTransaction;
  let activeBefore;
  const activePath = path.join(brainHome, 'active.json');
  try {
    if (hostSyncOnly) {
      activeBefore = fs.readFileSync(activePath, 'utf8');
      if (JSON.parse(activeBefore)?.version !== PACKAGE_VERSION) throw new Error('Host-only repair requires the exact active package version');
    }
    runtimeTransaction = beginConsoleRuntimeTransaction(cacheDir, sourceRoot);`],
  [`    if (wireClaude === wirePlugin) results.hookRetirement = retireManagedHookRegistrations();`,
    `    if (wireClaude === wirePlugin && !hostSyncOnly) results.hookRetirement = retireManagedHookRegistrations();`],
  [`      ? wirePlugin({ expectedVersion: PACKAGE_VERSION, requireManaged: true })`,
    `      ? wirePlugin({ expectedVersion: PACKAGE_VERSION, requireManaged: true, verifyOnly: hostSyncOnly })`],
  [`  const okApplied = !applied.error && applied.status === 0;`,
    `  const okApplied = !applied.error && applied.status === 0;
  if (hostSyncOnly) {
    try { if (fs.readFileSync(activePath, 'utf8') !== activeBefore) return fail({ error: 'Active runtime changed during host-only repair' }); }
    catch (error) { return fail({ error: 'Active runtime cannot be reverified: ' + error.message }); }
  }`],
  [`      const gens = prunePluginGenerations({ apply: true });`,
    `      const gens = hostSyncOnly ? { removed: [], retired: [], why: 'host-only repair preserves cache assets' } : prunePluginGenerations({ apply: true });`],
  [`    const writeConvergenceReceipt = () => {`,
    `    const writeConvergenceReceipt = () => {
      if (hostSyncOnly && fs.readFileSync(activePath, 'utf8') !== activeBefore) throw new Error('Active runtime changed before host-only receipt publication');`],
  [`    info(c.dim('repairing host shells and managed model catalog without mutating KB bytes…\\n'));
    const convergence = await convergeHostsAfterUpdate(kbDir);`,
    `    info(c.dim('repairing existing same-version host integration without updating runtime, catalogs or caches…\\n'));
    const convergence = await convergeHostsAfterUpdate(kbDir, { hostSyncOnly: true });`],
  [`    try {
      const managed = applyManagedCatalogUpdate({
        routerDir: path.join(os.homedir(), '.claude', 'model-router'),
        packageRoot: REPO_ROOT,
      });
      if (managed.action === 'merged' && managed.added.length) {
        ok(\`model router: added \${managed.added.length} managed model(s) — \${managed.added.join(', ')} (your catalog edits were preserved)\`);
      }
    } catch (error) {
      warn(\`managed model additions were not merged (\${error.message}); your catalog was left unchanged\`);
    }
    refreshManagedRouterDefault();
    if (process.env.RUVNET_NIGHTLY !== '1') {
      const bannerVersion = PACKAGE_VERSION ? \`v\${PACKAGE_VERSION}\` : 'this release';
      console.log(\`\\n  \${c.bold(\`First step — open the RuvNet Brain Console (\${bannerVersion}) with /rnbc:\`)}\`);
      console.log(\`    \${c.cyan('1.')} Just say \${c.bold('"Open the RuvNet Brain Console"')} (or type \${c.bold('/rnbc')} / \${c.bold('/rvbc')} / \${c.bold('$rvbc')} — all open the same console)\`);
      console.log(\`       for the \${c.bold('4-Layer Living Atlas')}, \${c.bold('Ask & Stories')}, \${c.bold('15 Visual Guides')}, \${c.bold('MetaHarness 3×–5× Runway')} & \${c.bold('ruPro Companion')}.\\n\`);
      await offerLaunchConsole();
    }
`,
    `    // Host-only repair never updates catalogs or opens an application.
`]
];
const boundaries = [
  {
    "start": "function wirePlugin(",
    "end": "// \u2500\u2500 step: wire the Codex host",
    "sha256": "2f2fd6d762eefbec82729d5eda41c50f843f8c7ec42c911ed3f64e79f97493e3"
  },
  {
    "start": "export function syncHostsAfterUpdate(",
    "end": "/**\n * The ONE host-convergence entry",
    "sha256": "0eb5a89bde2a09401b1e5ac275fdd5f86f225c39c163411ea872f3eb433db25a"
  },
  {
    "start": "  if (FLAG_HOST_SYNC_ONLY) {",
    "end": "\n  //",
    "sha256": "125c0641eed389a3ee30c11ea4cc8df248752dbffd1cea8a8e786707e9ec6d84"
  }
];
const count = (source, text) => source.split(text).length - 1;
export const restoreHostOnly = source => edits.reduceRight((body, [from, to]) => body.replace(to, () => from), source);
function qualified(source) {
  return boundaries.every(({ start, end, sha256 }) => {
    if (count(source, start) !== 1) return false;
    const a = source.indexOf(start);
    const b = start === '  if (FLAG_HOST_SYNC_ONLY) {' ? source.indexOf('\n  }', a) + 4 : source.indexOf(end, a + start.length);
    return b > a && createHash('sha256').update(source.slice(a, b)).digest('hex') === sha256;
  });
}
export const hostOnlyPatched = source => source.includes(marker.trim())
  && edits.every(([, to]) => count(source, to) === 1) && qualified(restoreHostOnly(source));
export function patchHostOnly(source) {
  if (!source.includes('const FLAG_HOST_SYNC_ONLY =') || !source.includes('export function syncHostsAfterUpdate(')) return null;
  if (hostOnlyPatched(source)) return { next: source, applied: [], missing: [] };
  if (!qualified(source) || !edits.every(([from]) => count(source, from) === 1))
    return { next: source, applied: [], missing: ['reviewed-native-host-only-producer'] };
  return { next: edits.reduce((body, [from, to]) => body.replace(from, () => to), source), applied: ['brain-host-recovery'], missing: [] };
}
