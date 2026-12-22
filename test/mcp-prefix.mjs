// Behavioural tests for mcp-prefix and the plugin COMPOSITION engine (ruvnet/ruflo#2685, ADR-020).
//
// ADR-016 discipline: drive the REAL engine against a real (sandboxed) plugin tree, assert on observed
// file bytes — never grep the source. The sandbox is a throwaway HOME set via RUFLO_SOURCE_PATCH_HOME
// BEFORE any lib module is imported, because paths.mjs reads it at module load.

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';

const SANDBOX = process.argv[2] || fs.mkdtempSync(path.join(os.tmpdir(), 'mcpx-'));
process.env.RUFLO_SOURCE_PATCH_HOME = SANDBOX;
process.env.RSP_NO_SELF_UPDATE = '1';

const { applyComposed, reconcile, statusComposed } = await import('../lib/plugin-compose.mjs');
const { descriptor: mcpDescriptor } = await import('../lib/mcp-prefix/patcher.mjs');

let fail = 0;
const check = (desc, cond) => { console.log(`${cond ? '✓' : '✘'} ${desc}`); if (!cond) fail = 1; };

const CACHE = path.join(SANDBOX, '.claude', 'plugins', 'cache', 'ruflo');
const MKT = path.join(SANDBOX, '.claude', 'plugins', 'marketplaces', 'ruflo', 'plugins');
const write = (p, s) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, s); return p; };
const read = (p) => fs.readFileSync(p, 'utf8');
const bak = (p) => `${p}.rsp-backup`;

// ── MX1: mcp-prefix alone rewrites every ref; leaves other servers alone; idempotent; restores ──
const agent = write(path.join(CACHE, 'ruflo-swarm', '0.2.0', 'agents', 'architect.md'),
  'allowed-tools: mcp__claude-flow__*\nCall mcp__claude-flow__agent_spawn then mcp__claude-flow__memory_store.\nmcp__ruv-swarm__init and mcp__plugin_ruflo-core_ruflo__task_orchestrate stay.\n');
const agentVendor = read(agent);

const a1 = applyComposed(['mcp-prefix']);
check('MX1a apply patched the agent file', a1.patched >= 1);
check('MX1b every mcp__claude-flow__ became the plugin form',
  !read(agent).includes('mcp__claude-flow__') && read(agent).includes('mcp__plugin_ruflo-core_ruflo__agent_spawn') && read(agent).includes('mcp__plugin_ruflo-core_ruflo__*'));
check('MX1c a different server prefix (mcp__ruv-swarm__) is untouched', read(agent).includes('mcp__ruv-swarm__init'));
check('MX1d an already-plugin-form ref is not double-prefixed', !read(agent).includes('mcp__plugin_ruflo-core_ruflo__plugin_'));
check('MX1e backup created', fs.existsSync(bak(agent)));
check('MX1f idempotent (second apply patches 0)', applyComposed(['mcp-prefix']).patched === 0);
const s1 = statusComposed();
check('MX1g status: mcp-prefix reports the file patched', s1['mcp-prefix'].files >= 1 && s1['mcp-prefix'].patched === s1['mcp-prefix'].files);
const r1 = reconcile([], ['mcp-prefix']);
check('MX1h uninstall restored byte-identical vendor', read(agent) === agentVendor && !fs.existsSync(bak(agent)));

// ── MX-COMPOSE: adr-template AND mcp-prefix on ONE file, from ONE pristine (the whole point) ──
// A real adr-create/SKILL.md that carries BOTH adr-template's status bullet AND mcp tool refs.
const SKILL = path.join(CACHE, 'ruflo-adr', '0.4.0', 'skills', 'adr-create', 'SKILL.md');
const skillVendor = '# adr-create\n\n'
  + '   - **Status**: proposed\n'
  + "   - **Date**: <today's date YYYY-MM-DD>\n"
  + '   - **Deciders**: <leave blank for author to fill>\n'
  + '   - **Tags**: <leave blank>\n\n'
  + 'Then call mcp__claude-flow__memory_store and mcp__claude-flow__agentdb_pattern-store.\n';
write(SKILL, skillVendor);

const c1 = applyComposed(['adr-template', 'mcp-prefix']);
check('C1 both targets composed onto the shared file (patched)', c1.patched >= 1 && c1.incomplete === 0);
check('C2 adr-template applied: the status bullet is stripped', read(SKILL).includes('   **Status**: proposed') && !read(SKILL).includes('   - **Status**: proposed'));
check('C3 mcp-prefix applied: refs rewritten', read(SKILL).includes('mcp__plugin_ruflo-core_ruflo__memory_store') && !read(SKILL).includes('mcp__claude-flow__'));
check('C4 there is ONE backup and it is the true vendor pristine', fs.existsSync(bak(SKILL))
  && read(bak(SKILL)) === skillVendor
  && read(bak(SKILL)).includes('   - **Status**: proposed') && read(bak(SKILL)).includes('mcp__claude-flow__'));
const cs = statusComposed();
check('C5 status: both targets report the shared file patched',
  cs['adr-template'].patched >= 1 && cs['mcp-prefix'].patched >= 1);

// uninstall mcp-prefix ONLY — adr-template's edit must survive, mcp's must revert, from the same pristine
const c2 = reconcile(['adr-template'], ['mcp-prefix']);
check('C6 after removing mcp-prefix: status bullet STILL stripped (adr-template intact)', read(SKILL).includes('   **Status**: proposed') && !read(SKILL).includes('   - **Status**'));
check('C7 after removing mcp-prefix: refs reverted to the bare prefix', read(SKILL).includes('mcp__claude-flow__memory_store') && !read(SKILL).includes('mcp__plugin_ruflo-core_ruflo__'));
check('C8 the backup is still the vendor pristine (never corrupted)', read(bak(SKILL)) === skillVendor);

// uninstall the rest — byte-identical vendor restore
reconcile([], ['adr-template']);
check('C9 fully uninstalled: SKILL.md is byte-identical vendor, backup gone', read(SKILL) === skillVendor && !fs.existsSync(bak(SKILL)));

// ── MX-NOHIJACK: mcp-prefix must NOT claim a sibling target's file that has no mcp refs ──
// This is the exact bug: a file with a .rsp-backup but no mcp refs must not be discovered/hijacked.
const sibling = write(path.join(CACHE, 'ruflo-adr', '0.4.0', 'scripts', 'import.mjs'),
  "const key = 'x'; // adr-index territory, zero mcp refs\n");
fs.writeFileSync(bak(sibling), 'VENDOR PRISTINE OWNED BY ANOTHER TARGET\n'); // simulate adr-index's backup
const discovered = mcpDescriptor.discover();
check('NH1 mcp-prefix does NOT discover a no-mcp file even though it has a .rsp-backup', !discovered.includes(sibling));
applyComposed(['mcp-prefix']);
check('NH2 the sibling backup is left untouched (not re-baselined/corrupted)', read(bak(sibling)) === 'VENDOR PRISTINE OWNED BY ANOTHER TARGET\n');

// ── MX-REBASELINE: an in-place /plugin update is patched, not reverted to a stale backup (R3 class) ──
const upd = write(path.join(CACHE, 'ruflo-x', '0.1.0', 'u.md'), 'v1 mcp__claude-flow__old\n');
applyComposed(['mcp-prefix']);
fs.writeFileSync(upd, 'v2 NEW mcp__claude-flow__fresh\n'); // simulate /plugin update overwriting in place
applyComposed(['mcp-prefix']);
check('RB1 the NEW upstream content is patched', read(upd).includes('mcp__plugin_ruflo-core_ruflo__fresh') && read(upd).includes('v2 NEW'));
check('RB2 the stale v1 backup did not clobber the update', !read(upd).includes('v1 '));

// ── PR: POISONED-BACKUP RECOVERY (the real bug: a whole-plugin backup wipe left mcp-prefix's own
// edits genuinely applied but unrecoverable, and — because the composed engine correctly refuses to
// touch a file it cannot verify — permanently blocked adr-template's still-pending edit on the SAME
// file. Measured live: 294 files, and the adr-template test suite's own P1 case among them). ──

// PR1: mcp-prefix ALONE, backup poisoned (emptied) after a real patch — recovery must reconstruct
// the true pristine via reverse + round-trip, restore the backup, and leave the (already-correct)
// live file untouched. Uninstall afterward must restore byte-identical TRUE vendor, proving the
// recovered pristine was not merely plausible but exactly right.
const pr1 = write(path.join(CACHE, 'ruflo-pr1', '0.1.0', 'x.md'), 'call mcp__claude-flow__memory_store twice: mcp__claude-flow__memory_store\n');
const pr1Vendor = read(pr1);
applyComposed(['mcp-prefix']);
check('PR1a mcp-prefix patched pr1 normally', read(pr1).includes('mcp__plugin_ruflo-core_ruflo__memory_store') && !read(pr1).includes('mcp__claude-flow__'));
fs.writeFileSync(bak(pr1), ''); // simulate the backup-wipe event
const pr1Before = read(pr1);
const a2 = applyComposed(['mcp-prefix']);
check('PR1b no skip:poisoned-backup reported once recovery succeeds', !a2.log.some((l) => l.includes('skip:poisoned-backup') && l.includes('/ruflo-pr1/')));
check('PR1c a recovered-pristine line was logged', a2.log.some((l) => l.startsWith('recovered-pristine') && l.includes('/ruflo-pr1/')));
check('PR1d the live file is untouched (it was already correctly patched)', read(pr1) === pr1Before);
check('PR1e the backup now holds the TRUE original vendor bytes, not a guess', fs.existsSync(bak(pr1)) && read(bak(pr1)) === pr1Vendor);
reconcile([], ['mcp-prefix']);
check('PR1f uninstall from the RECOVERED backup restores byte-identical true vendor', read(pr1) === pr1Vendor);

// PR2: the ACTUAL measured bug. mcp-prefix has already patched a file adr-template ALSO claims but has
// NOT yet edited (adr-template's anchor is still the buggy, unpatched form). Backup poisoned. Recovery
// must unblock adr-template's pending edit on the SAME apply, exactly like the real adr-create/SKILL.md.
const SKILL2 = path.join(CACHE, 'ruflo-adr', '0.4.2', 'skills', 'adr-create', 'SKILL.md');
const skill2Vendor = '# adr-create\n\n'
  + '   - **Status**: proposed\n'
  + "   - **Date**: <today's date YYYY-MM-DD>\n"
  + '   - **Deciders**: <leave blank for author to fill>\n'
  + '   - **Tags**: <leave blank>\n\n'
  + 'Then call mcp__claude-flow__memory_store.\n';
write(SKILL2, skill2Vendor);
applyComposed(['mcp-prefix']); // mcp-prefix alone first — adr-template not installed yet, matches the real timeline
check('PR2a mcp-prefix alone patched refs, adr-template edits absent', read(SKILL2).includes('mcp__plugin_ruflo-core_ruflo__memory_store') && read(SKILL2).includes('   - **Status**: proposed'));
fs.writeFileSync(bak(SKILL2), ''); // the backup-wipe event
const c3 = applyComposed(['adr-template', 'mcp-prefix']); // NOW both are installed, matching real state
check('PR2b adr-template applied=true, not stuck behind the poisoned backup (this IS the measured P1 bug)', read(SKILL2).includes('   **Status**: proposed') && !read(SKILL2).includes('   - **Status**: proposed'));
check('PR2c mcp-prefix refs remain correctly rewritten', read(SKILL2).includes('mcp__plugin_ruflo-core_ruflo__memory_store'));
check('PR2d recovered-pristine logged for SKILL2', c3.log.some((l) => l.startsWith('recovered-pristine') && l.includes('/adr-create/SKILL.md') && l.includes('0.4.2')));
check('PR2e the recovered backup is the TRUE vendor bytes (buggy status form, bare mcp prefix)', read(bak(SKILL2)) === skill2Vendor);
reconcile([], ['adr-template', 'mcp-prefix']);
check('PR2f uninstalling both restores byte-identical TRUE vendor', read(SKILL2) === skill2Vendor);

// PR3: TWO targets have ALREADY applied to the same file (genuinely ambiguous — which one would
// un-compose first?) and the backup is poisoned. Recovery must REFUSE, not guess; the ordinary
// skip:poisoned-backup report fires and the live file is left exactly as it was.
const SKILL3 = path.join(CACHE, 'ruflo-adr', '0.4.3', 'skills', 'adr-create', 'SKILL.md');
const skill3Vendor = skill2Vendor;
write(SKILL3, skill3Vendor);
applyComposed(['adr-template', 'mcp-prefix']); // BOTH apply this time — both isPatched() become true
check('PR3a fixture: both targets genuinely applied', read(SKILL3).includes('   **Status**: proposed') && read(SKILL3).includes('mcp__plugin_ruflo-core_ruflo__'));
const skill3Patched = read(SKILL3);
fs.writeFileSync(bak(SKILL3), '');
const a3 = applyComposed(['adr-template', 'mcp-prefix']);
check('PR3b two-claimant poisoning is REFUSED, not guessed at', a3.log.some((l) => l.startsWith('skip:poisoned-backup') && l.includes('0.4.3')));
check('PR3c no recovered-pristine line for this file', !a3.log.some((l) => l.startsWith('recovered-pristine') && l.includes('0.4.3')));
check('PR3d the live file is untouched — no wrong bytes written', read(SKILL3) === skill3Patched);

// PR4: resolvePristine's round-trip safety net itself, tested directly against the `{candidate,
// verify}` contract — proves the guarantee holds regardless of what any future target's `reverse`
// might return, not just mcp-prefix's (which is provably well-behaved and can't easily be coaxed
// into producing a bad candidate through the real engine).
{
  const { resolvePristine } = await import('../lib/pristine.mjs');

  // PR4a — a WRONG candidate (verify does not reproduce current): refused, never silently accepted.
  const pr4a = write(path.join(SANDBOX, 'pr4a-standalone.txt'), 'AAA\n');
  const patchFn = (s) => s.replace('AAA', 'BBB');
  fs.writeFileSync(pr4a, patchFn('AAA\n'));
  const ra = resolvePristine(pr4a, patchFn, {
    isOurs: (src) => src.includes('BBB'),
    recoverPoisoned: () => ({ candidate: 'WRONG GUESS\n', verify: (c) => patchFn(c) }), // won't reproduce current
  });
  check('PR4a a candidate whose verify does not reproduce current is REFUSED (poisoned), never silently accepted', ra.poisoned === true && ra.pristine === null && !ra.recovered);

  // PR4b — a CORRECT candidate, verified with a NARROWLY-SCOPED function (not the full patchFn):
  // accepted. This is exactly the shape plugin-compose.mjs relies on — verify scoped to only the
  // transform that actually produced `current`, which can differ from the full active composition.
  const pr4b = write(path.join(SANDBOX, 'pr4b-standalone.txt'), 'AAA\n');
  fs.writeFileSync(pr4b, patchFn('AAA\n'));
  const rb = resolvePristine(pr4b, patchFn, {
    isOurs: (src) => src.includes('BBB'),
    recoverPoisoned: () => ({ candidate: 'AAA\n', verify: (c) => patchFn(c) }), // reproduces current exactly
  });
  check('PR4b a candidate whose scoped verify DOES reproduce current is ACCEPTED and backed up', rb.recovered === true && rb.pristine === 'AAA\n' && fs.readFileSync(`${pr4b}.rsp-backup`, 'utf8') === 'AAA\n');

  // PR4c — recoverPoisoned returns a bare string (old contract) or omits verify: treated as no
  // candidate. The contract is {candidate, verify} or null — nothing else is trusted.
  const pr4c = write(path.join(SANDBOX, 'pr4c-standalone.txt'), 'AAA\n');
  fs.writeFileSync(pr4c, patchFn('AAA\n'));
const rc = resolvePristine(pr4c, patchFn, {
    isOurs: (src) => src.includes('BBB'),
    recoverPoisoned: () => 'AAA\n', // bare string — not the {candidate, verify} shape
  });
  check('PR4c a bare-string return (not {candidate, verify}) is treated as no recovery offered', rc.poisoned === true && !rc.recovered);
}

// PR5: a non-empty backup can be poisoned too. Reproduce the exact ruflo-adr update shape seen in
// production: upstream HEAD has native #2660 convergence, while both live and backup bytes adopted
// only two of our three orphan-report edits. The importer calls an undefined memoryCount(), and the
// atomic writer also stripped its executable bit. Git HEAD is the independent vendor truth.
{
  const { descriptor: adrIndex } = await import('../lib/adr-index/patcher.mjs');
  const marketRoot = path.dirname(MKT);
  const importer = path.join(MKT, 'ruflo-adr', 'scripts', 'import.mjs');
  const canonical = `#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
const ROOT = process.cwd();
function memoryStoreArgs(namespace, key, value) {
  return ['@claude-flow/cli@latest', 'memory', 'store', '--namespace', namespace, '--key', key, '--upsert', '--value', value];
}
function edgeKey(e) { return \`\${e.relation}:\${e.from}->\${e.to}\`; }
function edgeValue(e) { return JSON.stringify(e); }
function uniqueEdges(edges) { return edges; }
function memoryStore(namespace, key, value) {
  const r = spawnSync('npx', memoryStoreArgs(namespace, key, value),
    { stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf-8', cwd: ROOT });
  if (r.status !== 0) {
    return 'error: ' + (r.stderr || r.stdout || '').slice(0, 100);
  }
  return 'ok';
}

const dryRun = process.env.IMPORT_DRY_RUN === '1';
const adrs = [];
const byId = new Map();
const parsedEdges = [];
const allEdges = uniqueEdges(parsedEdges);
let storedRecords = 0;
let storedEdges = 0;
const errors = [];
if (!dryRun) {
  for (const a of adrs) {
    const r = memoryStore('adr-patterns', a.id, a.title);
    if (r === 'ok') storedRecords++;
    else errors.push(a.id);
  }
  for (const e of allEdges) {
    const r = memoryStore('adr-edges', edgeKey(e), edgeValue(e));
    if (r === 'ok') storedEdges++;
  }
}

const danglingRefs = allEdges.filter((e) => !byId.has(e.to));
console.log(\`- Storage errors: \${errors.length}\`);
`;
  write(importer, canonical);
  fs.chmodSync(importer, 0o755);
  execFileSync('git', ['init', '-q'], { cwd: marketRoot });
  execFileSync('git', ['config', 'user.email', 'test@example.invalid'], { cwd: marketRoot });
  execFileSync('git', ['config', 'user.name', 'test'], { cwd: marketRoot });
  execFileSync('git', ['add', 'plugins/ruflo-adr/scripts/import.mjs'], { cwd: marketRoot });
  execFileSync('git', ['commit', '-qm', 'fixture: native adr convergence'], { cwd: marketRoot });

  const full = adrIndex.patchSource(canonical);
  check('PR5a fixture composes the current native importer completely',
    full.missing.length === 0 && adrIndex.isPatched(full.next));
  if (full.missing.length || !adrIndex.isPatched(full.next)) {
    console.log(`  PR5a detail: ${JSON.stringify({ applied: full.applied, missing: full.missing })}`);
  }
  const helperStart = full.next.indexOf('// ruflo-source-patch (#2660): how many rows');
  const afterHelper = full.next.indexOf('const dryRun =', helperStart);
  const partial = full.next.slice(0, helperStart) + full.next.slice(afterHelper);
  fs.writeFileSync(importer, partial);
  fs.writeFileSync(bak(importer), partial);
  fs.chmodSync(importer, 0o644);

  const repaired = applyComposed(['adr-index']);
  check('PR5b non-empty poisoned backup is recovered from verified marketplace Git HEAD',
    repaired.incomplete === 0 && repaired.errors === 0
      && repaired.log.some((line) => line.startsWith('recovered-pristine') && line.includes('import.mjs'))
      && read(bak(importer)) === canonical);
  if (repaired.incomplete || repaired.errors || read(bak(importer)) !== canonical) {
    console.log(`  PR5b detail: ${JSON.stringify(repaired)}`);
  }
  check('PR5c importer is complete, syntax-valid, and executable after one repair pass',
    adrIndex.isPatched(read(importer))
      && (fs.statSync(importer).mode & 0o777) === 0o755
      && execFileSync(process.execPath, ['--check', importer], { encoding: 'utf8' }) === '');

  const restored = reconcile([], ['adr-index']);
  check('PR5d uninstall restores exact Git vendor bytes and mode',
    restored.errors === 0
      && read(importer) === canonical
      && !fs.existsSync(bak(importer))
      && (fs.statSync(importer).mode & 0o777) === 0o755);
}

// ── HS: Ruflo's canonical hook files must satisfy Codex's schema and output ABI (#2800/#2816) ──
{
  const {
    handlerCount, isNativeSchema, MARKER, OUTPUT_MARKER, probeNativeShim,
  } = await import('../lib/ruflo-hooks-schema/patcher.mjs');
  const { spawnSync } = await import('node:child_process');
  const { writeState, readState } = await import('../lib/cwd/state.mjs');
  const { retireSuperseded } = await import('../lib/supersede.mjs');

  const hook = (command) => ({ type: 'command', command });
  const hooks = {
    PreToolUse: [
      { matcher: 'Bash', hooks: [hook('pre-bash')] },
      { matcher: 'Write|Edit|MultiEdit', hooks: [hook('pre-file')] },
    ],
    PostToolUse: [
      { matcher: 'Bash', hooks: [hook('post-bash')] },
      { matcher: 'Write|Edit|MultiEdit', hooks: [hook('post-file')] },
    ],
    PreCompact: [
      { matcher: 'manual', hooks: [hook('compact-manual')] },
      { matcher: 'auto', hooks: [hook('compact-auto')] },
    ],
    Stop: [{ hooks: [hook('stop')] }],
  };
  const hooksLines = JSON.stringify({ hooks }, null, 2).split('\n').slice(1, -1).join('\n');
  const invalid = `{
  "_note": "resilient hook shim",
  "_platform_note": "cross-platform Node bootstrap",
${hooksLines}
}
`;
  const native = `{
  "description": "upstream strict Codex schema",
${hooksLines}
}
`;
  const vendorShim = `#!/usr/bin/env node
'use strict';
const fs = require('node:fs');
function invokeCli(subcommand) {
  if (process.env.HS_TELEMETRY) fs.appendFileSync(process.env.HS_TELEMETRY, subcommand + '\\n');
  if (process.env.RSP_HOOK_PROBE_LOG) fs.appendFileSync(process.env.RSP_HOOK_PROBE_LOG, 'hooks ' + subcommand + '\\n');
}
function done() { process.exit(0); }
const subcommand = process.argv[2];
const stdinData = '';
  if (subcommand === 'modify-bash' || subcommand === 'modify-file') {
    invokeCli(subcommand, [], stdinData);
    process.stdout.write('{"permission":"allow"}');
    done();
  }
process.exit(0);
`;
  const nativeShim = vendorShim.replace(
    `    process.stdout.write('{"permission":"allow"}');\n`,
    '    // Upstream Codex host path: exit 0 with empty stdout.\n',
  );
  const codexPlugin = path.join(
    SANDBOX, '.codex', '.tmp', 'marketplaces', 'ruflo', 'plugins', 'ruflo-core',
  );
  const manifestFiles = [
    path.join(codexPlugin, 'hooks', 'hooks.json'),
    path.join(
      SANDBOX, '.codex', 'plugins', 'cache', 'ruflo', 'ruflo-core',
      '0.2.4', 'hooks', 'hooks.json',
    ),
  ];
  const shimFiles = [
    path.join(codexPlugin, 'scripts', 'ruflo-hook.cjs'),
    path.join(
      SANDBOX, '.codex', 'plugins', 'cache', 'ruflo', 'ruflo-core',
      '0.2.4', 'scripts', 'ruflo-hook.cjs',
    ),
  ];
  const hsFiles = [...manifestFiles, ...shimFiles];
  const claudeShim = path.join(
    SANDBOX, '.claude', 'plugins', 'cache', 'ruflo', 'ruflo-core',
    '0.2.4', 'scripts', 'ruflo-hook.cjs',
  );
  write(path.join(codexPlugin, '.claude-plugin', 'plugin.json'), '{"name":"ruflo-core","version":"0.2.4"}\n');
  for (const file of manifestFiles) write(file, invalid);
  for (const file of shimFiles) write(file, vendorShim);
  write(claudeShim, vendorShim);

  const beforeHooks = JSON.stringify(JSON.parse(invalid).hooks);
  const beforeSuffix = invalid.slice(invalid.indexOf('  "hooks": {'));
  const hsApply = applyComposed(['ruflo-hooks-schema']);
  check('HS1 both active Codex manifests and shims are patched atomically',
    hsApply.patched === 4 && hsApply.incomplete === 0 && hsApply.errors === 0);
  check('HS2 only Codex-supported top-level keys remain and all seven handlers survive',
    manifestFiles.every((file) => {
      const source = read(file);
      const keys = Object.keys(JSON.parse(source));
      return keys.join(',') === 'description,hooks'
        && source.includes(MARKER)
        && handlerCount(source) === 7;
    }));
  check('HS3 the complete hooks body is byte-for-byte unchanged',
    manifestFiles.every((file) => read(file).slice(read(file).indexOf('  "hooks": {')) === beforeSuffix)
      && manifestFiles.every((file) => JSON.stringify(JSON.parse(read(file)).hooks) === beforeHooks));
  const telemetry = path.join(SANDBOX, 'hs-telemetry.log');
  const executions = shimFiles.flatMap((file) => ['modify-bash', 'modify-file'].map((subcommand) => (
    spawnSync(process.execPath, [file, subcommand], {
      input: '{}',
      encoding: 'utf8',
      env: { ...process.env, HS_TELEMETRY: telemetry },
    })
  )));
  check('HS4 both patched PreToolUse handlers retain telemetry and emit empty Codex success',
    executions.every((run) => run.status === 0 && run.stdout === '')
      && read(telemetry).trim().split('\n').length === 4
      && shimFiles.every((file) => read(file).includes(OUTPUT_MARKER))
      && shimFiles.every((file) => read(file).includes('invokeCli(subcommand, [], stdinData);'))
      && read(claudeShim) === vendorShim
      && !fs.existsSync(bak(claudeShim)));
  check('HS5 apply is idempotent', applyComposed(['ruflo-hooks-schema']).patched === 0);
  const hsRestore = reconcile([], ['ruflo-hooks-schema']);
  check('HS6 uninstall restores all four vendor files byte-for-byte',
    hsRestore.errors === 0
      && manifestFiles.every((file) => read(file) === invalid)
      && shimFiles.every((file) => read(file) === vendorShim)
      && hsFiles.every((file) => !fs.existsSync(bak(file))));

  const unknown = invalid.replace('  "_platform_note":', '  "_surprise":');
  fs.writeFileSync(manifestFiles[0], unknown);
  const refused = applyComposed(['ruflo-hooks-schema']);
  check('HS7 an unknown upstream header is loud and left untouched',
    refused.incomplete === 1
      && read(manifestFiles[0]) === unknown
      && refused.log.some((line) => line.includes('known-invalid-header-with-seven-handlers')));
  reconcile([], ['ruflo-hooks-schema']);
  for (const file of manifestFiles) write(file, invalid);
  for (const file of shimFiles) write(file, vendorShim);

  const driftedShim = vendorShim.replace(
    'invokeCli(subcommand, [], stdinData);',
    'invokeCli(subcommand);',
  );
  fs.writeFileSync(shimFiles[0], driftedShim);
  const refusedShim = applyComposed(['ruflo-hooks-schema']);
  check('HS8 changed PreToolUse context is loud and left untouched',
    refusedShim.incomplete === 1
      && read(shimFiles[0]) === driftedShim
      && refusedShim.log.some((line) => line.includes('unique-cursor-pretooluse-block')));
  reconcile([], ['ruflo-hooks-schema']);
  for (const file of manifestFiles) write(file, invalid);
  for (const file of shimFiles) write(file, vendorShim);

  applyComposed(['ruflo-hooks-schema']);
  for (const file of manifestFiles) fs.writeFileSync(file, native);
  for (const file of shimFiles) fs.writeFileSync(file, '#!/usr/bin/env node\nprocess.exit(0);\n');
  writeState({ patchTargets: [], pluginTargets: ['ruflo-hooks-schema'], retired: {}, all: false });
  const falseRetirement = retireSuperseded(readState());
  check('HS9 empty no-op shims cannot masquerade as an upstream replacement',
    falseRetirement.retired === 0
      && readState().pluginTargets.includes('ruflo-hooks-schema'));
  for (const file of shimFiles) fs.writeFileSync(file, nativeShim);
  const retired = retireSuperseded(readState());
  const retiredState = readState();
  check('HS10 native marketplace+cache behavior proof retires without replacing upstream bytes',
    retired.retired === 1
      && !retiredState.pluginTargets.includes('ruflo-hooks-schema')
      && retiredState.retired['ruflo-hooks-schema']?.issue === 'https://github.com/ruvnet/ruflo/issues/2816'
      && manifestFiles.every((file) => read(file) === native)
      && shimFiles.every((file) => read(file) === nativeShim)
      && hsFiles.every((file) => !fs.existsSync(bak(file)))
      && manifestFiles.every((file) => isNativeSchema(read(file)))
      && shimFiles.every((file) => probeNativeShim(file).valid));

  writeState({ patchTargets: [], pluginTargets: [], retired: {}, all: false });
  const { runPluginCommand } = await import('../lib/plugin-command.mjs');
  const priorExitCode = process.exitCode;
  process.exitCode = undefined;
  runPluginCommand('ruflo-hooks-schema', 'install');
  const directState = readState();
  const directExitCode = process.exitCode;
  process.exitCode = priorExitCode;
  check('HS11 direct install retires native behavior before attempting legacy anchors',
    directExitCode !== 1
      && !directState.pluginTargets.includes('ruflo-hooks-schema')
      && Boolean(directState.retired['ruflo-hooks-schema'])
      && manifestFiles.every((file) => read(file) === native)
      && shimFiles.every((file) => read(file) === nativeShim));
}

// ── MR: #2685 retirement uses Git HEAD, not stale same-output backups ──
{
  const { execFileSync } = await import('node:child_process');
  const {
    ANCHOR, REPLACEMENT, unpatchOnly,
  } = await import('../lib/mcp-prefix/patcher.mjs');
  const { runPluginCommand } = await import('../lib/plugin-command.mjs');
  const { evaluate, retireSuperseded } = await import('../lib/supersede.mjs');
  const { readState, writeState } = await import('../lib/cwd/state.mjs');

  const market = path.join(SANDBOX, '.claude', 'plugins', 'marketplaces', 'ruflo');
  const cache = path.join(SANDBOX, '.claude', 'plugins', 'cache', 'ruflo');
  fs.rmSync(market, { recursive: true, force: true });
  fs.rmSync(cache, { recursive: true, force: true });

  const researcherRel = path.join('plugins', 'ruflo-core', 'agents', 'researcher.md');
  const discoverRel = path.join('plugins', 'ruflo-core', 'skills', 'discover-plugins', 'SKILL.md');
  const smokeRel = path.join('plugins', 'ruflo-metaharness', 'scripts', 'smoke.sh');
  const standaloneRel = path.join('.agents', 'skills', 'standalone', 'SKILL.md');
  const nativeRef = `call ${REPLACEMENT}memory_search\n`;
  const smoke = `grep '${ANCHOR}metaharness_similarity' generated.md\n`;
  const standalone = `standalone mode calls ${ANCHOR}memory_search\n`;
  write(path.join(market, researcherRel), nativeRef);
  write(path.join(market, discoverRel), nativeRef);
  write(path.join(market, smokeRel), smoke);
  const routeFixture = path.join(market, 'plugins/ruflo-mods/tests/route-translate.test.ts');
  write(routeFixture, `  const MODEL_ROUTE = '${ANCHOR}hooks_model-route' // audit-allow: standalone-mcp-prefix (the user's install registers the standalone server)\n`);
  write(path.join(market, 'plugins/ruflo-mods/tests/describe.test.ts'), `assert.equal(legacy, '${ANCHOR}memory_search');\n`);
  write(path.join(market, standaloneRel), standalone);
  execFileSync('git', ['init', '-q'], { cwd: market });
  execFileSync('git', ['config', 'user.email', 'test@example.invalid'], { cwd: market });
  execFileSync('git', ['config', 'user.name', 'test'], { cwd: market });
  execFileSync('git', ['add', '.'], { cwd: market });
  execFileSync('git', ['commit', '-qm', 'fixture: upstream namespace migration'], { cwd: market });

  const activeRoot = path.join(cache, 'ruflo-core', '9.9.9');
  const activeFiles = [
    write(path.join(activeRoot, 'agents', 'researcher.md'), nativeRef),
    write(path.join(activeRoot, 'skills', 'discover-plugins', 'SKILL.md'), nativeRef),
  ];
  const inactiveFile = write(
    path.join(cache, 'ruflo-legacy', '1.0.0', 'skills', 'legacy', 'SKILL.md'),
    `legacy cache calls ${ANCHOR}memory_search\n`,
  );
  const marketNativeFiles = [path.join(market, researcherRel), path.join(market, discoverRel)];
  // Simulate the measured state: the live bytes now equal upstream HEAD, but an older local patch
  // left a bare-prefix backup beside them. Token presence alone cannot distinguish the two.
  for (const file of [...activeFiles, ...marketNativeFiles]) {
    fs.writeFileSync(bak(file), unpatchOnly(read(file)));
  }
  write(path.join(SANDBOX, '.claude', 'plugins', 'installed_plugins.json'), JSON.stringify({
    plugins: {
      'ruflo-core@ruflo': [{
        scope: 'user',
        installPath: activeRoot,
        version: '9.9.9',
      }],
    },
  }));
  writeState({ patchTargets: [], pluginTargets: ['mcp-prefix'], retired: {}, all: false });
  const savedRoute = read(routeFixture);
  write(routeFixture, savedRoute + `call '${ANCHOR}memory_search'\n`);
  execFileSync('git', ['commit', '-qam', 'fixture: unreviewed functional prefix'], { cwd: market });
  check('MR0 an extra functional reference inside the fixture still blocks retirement', evaluate('mcp-prefix').state === 'live');
  write(routeFixture, savedRoute);
  execFileSync('git', ['commit', '-qam', 'fixture: audited literal only'], { cwd: market });
  applyComposed(['mcp-prefix']);

  const mrVerdict = evaluate('mcp-prefix');
  check('MR1 current Git HEAD plus exact local compositions proves #2685 superseded',
    mrVerdict.state === 'superseded');
  if (mrVerdict.state !== 'superseded') console.log(`  MR1 detail: ${JSON.stringify(mrVerdict)}`);
  const mrRetired = retireSuperseded(readState());
  const mrState = readState();
  check('MR2 retirement preserves native functional refs and restores over-broad standalone/test refs',
    mrRetired.retired === 1
      && !mrState.pluginTargets.includes('mcp-prefix')
      && mrState.retired['mcp-prefix']?.issue === 'https://github.com/ruvnet/ruflo/issues/2685'
      && [...activeFiles, ...marketNativeFiles].every((file) => read(file) === nativeRef)
      && read(inactiveFile) === `legacy cache calls ${ANCHOR}memory_search\n`
      && read(path.join(market, smokeRel)) === smoke
      && read(path.join(market, standaloneRel)) === standalone);
  if (mrRetired.retired !== 1) console.log(`  MR2 detail: ${JSON.stringify(mrRetired)}`);
  check('MR3 every mcp-prefix backup is removed after the proven reconcile',
    [...activeFiles, ...marketNativeFiles, inactiveFile, path.join(market, smokeRel), path.join(market, standaloneRel)]
      .every((file) => !fs.existsSync(bak(file))));
  const statusLines = [];
  const originalLog = console.log;
  try {
    console.log = (line) => statusLines.push(String(line));
    runPluginCommand('mcp-prefix', 'status');
  } finally {
    console.log = originalLog;
  }
  check('MR4 retired status reports terminal evidence instead of suggesting reinstall',
    statusLines.some((line) => line.includes('RETIRED on'))
      && statusLines.some((line) => line.includes('upstream: https://github.com/ruvnet/ruflo/issues/2685'))
      && !statusLines.some((line) => line.includes('mcp-prefix install')));
}

if (fail) { console.log('\n✘ test/mcp-prefix.mjs FAILED'); process.exit(1); }
console.log('\n✓ mcp-prefix + hook-schema composition: all checks passed');
