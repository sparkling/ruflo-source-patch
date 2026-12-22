// The reporting suite: every path where a FAILURE could be mistaken for SUCCESS.
//
// sequence-fuzz covers "the library ends up in the right state"; plugin-notify covers the plugin
// patches and the notifier. Neither covered the three fixes that mattered most, and an untested
// notification path is precisely the thing that rots without anyone noticing:
//
//   S  the STABLE COPY — the hook and the monitor execute ~/.ruflo-source-patch/lib, not the
//      package. Nothing refreshed it, and nothing checked it, so a package upgrade changed
//      nothing about what either of them actually ran.
//   E  the ERROR path — a patch that THROWS (EACCES on a global npm root, a read-only fs). It was
//      logged, counted nowhere, matched by no notification regex, and summarised as `nothing to do`.
//   R  adr-reindex — it hard-deletes rows from memory.db, and its only post-condition was
//      `records != 0`, which cannot see the failure it exists to prevent.
//
// Every test here asserts that the tool SAYS SOMETHING. Passing means the failure was announced,
// not that it was avoided.

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawnSync, execFileSync } from 'node:child_process';
import { REPO, findVendorRoot, findVendorFile, pristineBytes, stageNativeRootDependencies } from './fixtures.mjs';
import { verifyInterfaceFixMode } from '../lib/supersede.mjs';
import { legacyDaemonBytes, DAEMON_AUTOSTART_REL } from './daemon-fixtures.mjs';
import * as patchLibrary from '../lib/cwd/patch-library.mjs';
import { stageNativeShellHookDependencies } from '../lib/brain-native/gate-probes.mjs';

const SB = fs.realpathSync(process.argv[2]);
const HOME = path.join(SB, 'home');
const STATE = path.join(HOME, '.ruflo-source-patch');
const STABLE_LIB = path.join(STATE, 'lib');
const REAL = findVendorRoot();
// The REAL home — the sandbox HOME is where we PUT fixtures; the vendor originals live here.
const HOME_REAL = os.homedir();

const FILES = [
  '@claude-flow/cli/dist/src/fs-secure.js',
  '@claude-flow/cli/dist/src/memory/memory-initializer.js',
  '@claude-flow/cli/dist/src/commands/daemon.js',
  '@claude-flow/cli/dist/src/services/daemon-autostart.js',
  '@claude-flow/cli/dist/src/mcp-tools/hooks-tools.js',
  '@claude-flow/cli-core/dist/src/mcp-tools/types.js',
];

const nm = path.join(SB, 'npx', 'h', 'node_modules');
const vendor = (rel) => path.join(nm, rel);

function freshSandbox() {
  fs.rmSync(SB, { recursive: true, force: true });
  fs.mkdirSync(path.join(HOME, '.claude'), { recursive: true });
  fs.writeFileSync(path.join(HOME, '.claude', 'settings.json'), '{}');
  for (const rel of FILES) {
    fs.mkdirSync(path.dirname(vendor(rel)), { recursive: true });
    fs.writeFileSync(vendor(rel), pristineBytes(findVendorFile(REAL, rel)));
  }
  stageNativeRootDependencies(REAL, path.join(nm, '@claude-flow/cli'));
}

const env = { ...process.env, RUFLO_SOURCE_PATCH_HOME: HOME, RUFLO_NPX_ROOT: path.join(SB, 'npx'),
  // Sandbox the GLOBAL npm root too. Without this, nodeModulesDirs() returns the sandbox PLUS the
  // developer's real global node_modules — so on any machine with a global @claude-flow/cli the suite
  // would patch, restore and re-baseline the REAL install (and R1a/R1c would poison its backups),
  // invisibly, because every assertion probes only sandbox paths.
  RUFLO_GLOBAL_ROOT: path.join(SB, 'global') };
const cli = (args) => spawnSync(process.execPath, [path.join(REPO, 'bin', 'cli.mjs'), ...args], { env, encoding: 'utf8' });
const notify = () => spawnSync(process.execPath, [path.join(REPO, 'lib', 'cwd', 'notify.mjs')], { env, encoding: 'utf8', input: '{}' }).stdout.trim();

const fail = (m) => { console.log(`\n✘ ${m}`); process.exit(1); };
const out = (r) => `${r.stdout || ''}${r.stderr || ''}`;

// ─── S: the stable copy ──────────────────────────────────────────────────────
// The hook and the monitor RUN this copy. If it is stale, the whole package is stale — while
// every one of its reporting surfaces (also stale) says everything is fine.

freshSandbox();
const initialCwdInstall = cli(['cwd', 'install']);
if (initialCwdInstall.status !== 0) fail(`S0 initial cwd install failed:\n${out(initialCwdInstall)}`);

// S0 — session-end may only advertise a statePath it actually writes. Upstream returned a plausible
// `.claude/sessions/...` string without a single filesystem write, so the CLI printed success over an
// artifact that did not exist. Pin both halves of the repair in the rendered vendor bytes: the false
// claim is gone, and an atomic project-root write now produces the path returned to the caller.
const sessionTool = fs.readFileSync(vendor('@claude-flow/cli/dist/src/mcp-tools/hooks-tools.js'), 'utf8');
if (sessionTool.includes('statePath: saveState ? `.claude/sessions/${sessionId}.json` : undefined,')) {
  fail('S0 session-end still returns the unwritten relative statePath');
}
for (const required of [
  "const stateDir = join(__rufloResolveRoot(getProjectCwd()), '.claude', 'sessions');",
  "const insightsPath = resolve(join(__rufloResolveRoot(getProjectCwd()), '.claude-flow', 'data', 'pending-insights.jsonl'));",
  "writeFileSync(tempPath, JSON.stringify({ ...snapshot, savedAt:",
  'nodeFs.renameSync(tempPath, statePath);',
  'return { ...snapshot, statePath };',
]) {
  if (!sessionTool.includes(required)) fail(`S0 session snapshot repair is incomplete: missing ${required}`);
}

// S1 — install records WHERE the copy came from. Without provenance, "is it stale?" has no
// answer: diffing against the globally-installed package instead would heal a dev clone BACKWARD
// to the older release, the CLI and the monitor overwriting each other on a timer.
const manifest = path.join(STATE, 'lib-source.json');
if (!fs.existsSync(manifest)) fail('S1 install did not record lib-source.json — provenance unknown');
const recordedRoot = JSON.parse(fs.readFileSync(manifest, 'utf8')).root;
if (recordedRoot !== path.join(REPO, 'lib')) fail(`S1 lib-source.json root=${recordedRoot}, expected ${path.join(REPO, 'lib')}`);

// S2 — the copy is COMPLETE. syncStableCopy() used to enumerate three subtrees by name, so
// lib/dual never reached the stable copy at all — and any freshness check that walked the whole
// package would then have called that absence permanent, unfixable drift.
for (const rel of ['cwd/monitor.mjs', 'cwd/stable.mjs', 'plugin-registry.mjs', 'dual/commands.mjs']) {
  if (!fs.existsSync(path.join(STABLE_LIB, rel))) fail(`S2 stable copy is missing ${rel}`);
}

// S3 — a mutable checkout remains an explicit-publication source. Use an owned
// copy: this suite must never write fixture modules into the real repository.
const checkout = path.join(SB, 'source-checkout'), checkoutLib = path.join(checkout, 'lib');
fs.cpSync(path.join(REPO, 'lib'), checkoutLib, { recursive: true });
fs.copyFileSync(path.join(REPO, 'package.json'), path.join(checkout, 'package.json'));
fs.mkdirSync(path.join(checkout, 'bin')); fs.copyFileSync(path.join(REPO, 'bin/cli.mjs'), path.join(checkout, 'bin/cli.mjs'));
fs.mkdirSync(path.join(checkout, '.git'));
const stableApi = operation => spawnSync(process.execPath, ['--input-type=module', '--eval',
  'import * as stable from ' + JSON.stringify(path.join(REPO, 'lib/cwd/stable.mjs')) + ';' + operation], { env, encoding: 'utf8' });
const publishCheckout = () => {
  const result = stableApi('stable.syncLibFrom(' + JSON.stringify(checkoutLib) + ');');
  if (result.status !== 0) fail('owned checkout publication failed:\n' + out(result));
};
const activeLib = () => path.join(JSON.parse(fs.readFileSync(manifest, 'utf8')).generation, 'lib');
publishCheckout();
const victim = path.join(checkoutLib, 'cwd/monitor.mjs');
const legacyVictim = fs.readFileSync(path.join(STABLE_LIB, 'cwd/monitor.mjs'), 'utf8');
fs.appendFileSync(victim, '\n// owned checkout moved on\n');
const chk = cli(['monitor', 'check']);
if (/STALE-LIB/.test(out(chk))) fail('S3 mutable distributor drift was treated as an immutable release:\n' + out(chk));
if (chk.status !== 0) fail('S3 monitor check failed solely because its distributor is a mutable checkout');

// S4 — status names the manual review boundary rather than claiming currency.
const manualStatus = out(cli(['monitor', 'status']));
if (!/stable:\s+manual/.test(manualStatus) || !/mutable Git checkout/.test(manualStatus)) {
  fail('S4 status did not disclose the mutable-checkout boundary:\n' + manualStatus);
}

// S5/S6 — an explicit native publication selects the new complete generation;
// an ordinary tick never publishes mutable checkout edits into it.
const refreshedCli = spawnSync(process.execPath, [path.join(checkout, 'bin/cli.mjs'), 'cwd', 'install'], { env, encoding: 'utf8' });
if (refreshedCli.status !== 0) fail('S5 subsequent common CLI refresh failed:\n' + out(refreshedCli));
if (!fs.readFileSync(path.join(activeLib(), 'cwd/monitor.mjs'), 'utf8').includes('owned checkout moved on')) fail('S5 explicit publication omitted changed source');
if (fs.readFileSync(path.join(STABLE_LIB, 'cwd/monitor.mjs'), 'utf8') !== legacyVictim) fail('S5 publication rewrote a retained dependency');
const beforeTick = activeLib();
fs.appendFileSync(victim, '\n// another owned edit\n');
spawnSync(process.execPath, [path.join(REPO, 'lib/cwd/monitor-run.mjs')], { env, encoding: 'utf8' });
if (activeLib() !== beforeTick) fail('S6 monitor deployed mutable checkout bytes');
publishCheckout();
if (!fs.readFileSync(path.join(activeLib(), 'cwd/monitor.mjs'), 'utf8').includes('another owned edit')) fail('S6 explicit publication failed');

// S7 — removed members disappear from the new graph, while older graphs stay
// intact for loaded readers. Membership is never a reader-retirement proof.
for (const rel of ['monitor.mjs', 'cwd/removed-upstream.mjs']) fs.writeFileSync(path.join(checkoutLib, rel), '// retained fixture\n');
publishCheckout();
const previousGraph = activeLib();
for (const rel of ['monitor.mjs', 'cwd/removed-upstream.mjs']) fs.unlinkSync(path.join(checkoutLib, rel));
publishCheckout();
const prune = stableApi('stable.pruneStaleModules();');
if (prune.status !== 0) fail('S7 native prune refused valid publication:\n' + out(prune));
for (const rel of ['monitor.mjs', 'cwd/removed-upstream.mjs']) {
  if (fs.existsSync(path.join(activeLib(), rel))) fail('S7 deleted member entered new graph');
  if (!fs.existsSync(path.join(previousGraph, rel))) fail('S7 prune deleted a retained reader dependency');
}

// S8 — a shipped root module survives a basename collision, entirely in the fixture.
const pkgCollide = path.join(checkoutLib, 'state.mjs');
fs.writeFileSync(pkgCollide, '// owned root collision fixture\n'); publishCheckout();
const collisionGraph = activeLib();
if (!fs.existsSync(path.join(collisionGraph, 'state.mjs')) || !fs.existsSync(path.join(collisionGraph, 'cwd/state.mjs'))) fail('S8 shipped collision member was lost');
fs.unlinkSync(pkgCollide); publishCheckout();
if (!fs.existsSync(path.join(collisionGraph, 'state.mjs'))) fail('S8 removed collision was collected without reader custody');

// S9 — every asset type reaches the executable graph and stays readable there.
const stableSkill = fs.readFileSync(path.join(activeLib(), 'adr-reindex/SKILL.md'), 'utf8');
if (!stableSkill.includes('ruflo-source-patch')) fail('S9 executable SKILL.md lost its ownership marker');

// Actual immutable-graph corruption must remain a loud failure even when the
// distributor happens to be a checkout. No automatic overwrite masks it.
const damaged = path.join(activeLib(), 'cwd/monitor.mjs'), pristineGraph = fs.readFileSync(damaged);
fs.appendFileSync(damaged, '\n// injected graph drift\n');
const damagedCheck = cli(['monitor', 'check']);
if (damagedCheck.status === 0 || !/STALE-LIB/.test(out(damagedCheck))) fail('S10 immutable graph corruption looked healthy:\n' + out(damagedCheck));
const refused = stableApi('stable.syncLibFrom(' + JSON.stringify(checkoutLib) + ');');
if (refused.status === 0 || !/generation content changed/.test(out(refused))) fail('S10 publication hid unknown generation drift');
fs.writeFileSync(damaged, pristineGraph); // only the owned corruption fixture
console.log('✔ stable publication (provenance, complete assets, manual checkout, explicit publication, retained generations, drift refusal)');
// A patch that THROWS. Previously: logged, counted nowhere, matched by none of the three
// (divergent) problem regexes, and summarised as `nothing to do`.

freshSandbox();
cli(['cwd', 'install']);
cli(['cwd', 'uninstall']);

// Make the write fail. writeIfChanged() writes a temp file into the target's DIRECTORY and
// renames, so a read-only directory is what produces the EACCES.
//
// Lock the session snapshot directory: this cwd patch still writes hooks-tools.
// Native root consumers contribute no writes and cannot reproduce EACCES.
const lockedDir = path.dirname(vendor('@claude-flow/cli/dist/src/mcp-tools/hooks-tools.js'));
fs.chmodSync(lockedDir, 0o555);
let r;
try {
  r = cli(['cwd', 'install']);
} finally {
  fs.chmodSync(lockedDir, 0o755); // always restore, or the sandbox cannot be cleaned up
}

// E1 — it is COUNTED and SUMMARISED. `nothing to do` over a total failure to patch was the
// actual output before this.
if (!/ERRORS/.test(out(r))) fail(`E1 a throwing patch was not reported in the summary:\n${out(r)}`);
// The error must be COUNTED, not merely logged — that is the whole fix. (The old assertion here checked
// for `nothing to do`, which is unreachable: two of the three cwd files patch fine, so report() always
// prints `patched 2, …` regardless of whether errors are counted. A dead assertion.)
if (!/ERRORS 1\b/.test(out(r))) fail(`E1 the error was not COUNTED — expected 'ERRORS 1' in the summary:\n${out(r)}`);

// E2 — and it FAILS. `make install` must not print "done" over this.
if (r.status === 0) fail('E2 `cwd install` exited 0 despite a vendor write failure');

// E3 — the line reaches the notifier. isProblem() is the single shared predicate now; it used to
// be three regex copies, none of which matched an `error ` line.
const { isProblem, isFailure } = await import(`file://${path.join(REPO, 'lib', 'cwd', 'problems.mjs')}`);
const errLine = 'error /some/vendor/file.js: EACCES: permission denied';
if (!isProblem(errLine)) fail('E3 isProblem() does not match an `error ` line — the notifier will never announce it');
if (!isFailure(errLine)) fail('E3 isFailure() does not match an `error ` line — the monitor will never log it');

console.log('✔ error path (E1 counted + summarised, E2 exits nonzero, E3 reaches the notifier)');

// ─── R: adr-reindex ──────────────────────────────────────────────────────────
// It hard-deletes rows from memory.db through raw sqlite3. It depends on the `memory` target for
// that to be safe, and its post-condition must be able to see a reconcile that did not happen.

const haveSqlite = spawnSync('sqlite3', ['-version']).status === 0;

if (!haveSqlite) {
  console.log('· adr-reindex (SKIPPED — sqlite3 not on PATH)');
} else {
  // R1 — `adr-reindex install` REFUSES without the `memory` target. A declared prerequisite that
  // is never checked is decoration; the dependency must be discovered at install time, not at the
  // moment someone finally needs a reconcile.
  freshSandbox();
  cli(['cwd', 'install']); // something installed, but NOT memory
  const noMem = cli(['adr-reindex', 'install']);
  if (noMem.status === 0) fail('R1 `adr-reindex install` succeeded without the memory target');
  if (!/requires the memory/.test(out(noMem))) fail(`R1 the missing prerequisite was not named:\n${out(noMem)}`);

  // R2 — and it installs once `memory` is there.
  cli(['memory', 'install']);
  if (cli(['adr-reindex', 'install']).status !== 0) fail('R2 `adr-reindex install` failed WITH the memory target installed');

  // ── the script itself, against a hermetic project ──
  // A fake plugin whose import.mjs writes a CONTROLLED number of rows. That is what lets us test
  // the post-condition against a rebuild that silently reconciled nothing — the real importer
  // shells out to the ruflo CLI, which we neither need nor want here.
  const SCRIPT = path.join(STATE, 'adr-reindex', 'ruflo-adr-reindex.sh');

  function project(nAdrs) {
    const P = path.join(SB, `proj-${nAdrs}-${Math.random().toString(36).slice(2, 7)}`);
    fs.mkdirSync(path.join(P, 'docs', 'adr'), { recursive: true });
    fs.mkdirSync(path.join(P, '.swarm'), { recursive: true });
    execFileSync('git', ['init', '-q'], { cwd: P });
    for (let i = 1; i <= nAdrs; i++) {
      fs.writeFileSync(path.join(P, 'docs', 'adr', `ADR-00${i}-x.md`), `# ADR-00${i}\n\n**Status**: accepted\n`);
    }
    const db = path.join(P, '.swarm', 'memory.db');
    execFileSync('sqlite3', [db, 'CREATE TABLE memory_entries (namespace TEXT, key TEXT, value TEXT);']);
    // Pre-existing rows, including an ORPHAN — the thing a rebuild exists to reap.
    execFileSync('sqlite3', [db,
      "INSERT INTO memory_entries VALUES ('adr-patterns','ADR-001::x','{}'),('adr-patterns','ADR-999::gone','{}');"]);
    return { P, db };
  }

  // A fake ruflo-adr plugin: import.mjs inserts exactly `rows` records, verify.mjs is a no-op.
  function fakePlugin(rows) {
    const dir = path.join(HOME, '.claude', 'plugins', 'cache', 'ruflo', 'ruflo-adr', '9.9.9', 'scripts');
    fs.rmSync(path.dirname(dir), { recursive: true, force: true });
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'import.mjs'), `
import { execFileSync } from 'node:child_process';
import path from 'node:path';
const db = path.join(process.env.ADR_ROOT, '.swarm', 'memory.db');
const vals = Array.from({length: ${rows}}, (_, i) => \`('adr-patterns','ADR-\${i}::x','{}')\`).join(',');
if (${rows} > 0) execFileSync('sqlite3', [db, \`INSERT INTO memory_entries VALUES \${vals};\`]);
console.log('fake importer stored ${rows}');
`);
    fs.writeFileSync(path.join(dir, 'verify.mjs'), "console.log('fake verify ok');\n");
  }

  // The `memory` patch must LOOK installed to the script. It requires the current fail-closed
  // markers, not merely the old wrapper or state.json (which records only what was requested).
  // The legacy shell guard also inspects node's installation prefix. Give it a
  // fixture prefix instead of consulting an unrelated real global CLI.
  const fixturePrefix = path.join(SB, 'node-prefix');
  fs.mkdirSync(path.join(fixturePrefix, 'bin'), {recursive:true});
  fs.symlinkSync(process.execPath, path.join(fixturePrefix, 'bin', 'node'));
  const memInit = path.join(fixturePrefix, 'lib', 'node_modules', '@claude-flow', 'cli', 'dist', 'src', 'memory', 'memory-initializer.js');
  const setMemoryPatch = (patched) => {
    fs.mkdirSync(path.dirname(memInit), { recursive: true });
    fs.writeFileSync(memInit, patched
      ? "e.code = 'RSP_MEMORY_LOCK_UNAVAILABLE';\n"
        + 'const __rufloLockScope = new __rufloAsyncLocalStorage();\n'
        + 'storeEntry = __rufloGuard(storeEntry);\n'
      : 'export function storeEntry(){}\n');
  };

  const runScript = (P) => spawnSync('bash', [SCRIPT, P], { env: { ...env, HOME,
    PATH: path.join(fixturePrefix, 'bin') + path.delimiter + process.env.PATH }, encoding: 'utf8' });
  const rows = (db) => execFileSync('sqlite3', [db, "SELECT count(*) FROM memory_entries WHERE namespace='adr-patterns';"], { encoding: 'utf8' }).trim();

  // R3 — the script REFUSES when nothing honours <db>.rsp-lock, and deletes NOTHING.
  // A lock is a convention: it works only because the other side takes it, and the other side
  // takes it only when memory/write-lock is in the CLI. Without that, the delete races a daemon
  // that can resurrect every row — so refusing beats gambling the index.
  setMemoryPatch(false);
  fakePlugin(2);
  const { P: p1, db: db1 } = project(2);
  const unpatched = runScript(p1);
  if (unpatched.status === 0) fail('R3 the script ran with the memory patch absent');
  if (!/memory. patch target is not installed/.test(out(unpatched))) fail(`R3 the reason was not given:\n${out(unpatched)}`);
  if (rows(db1) !== '2') fail(`R3 it deleted rows before refusing — the index must be untouched (found ${rows(db1)})`);

  // R4 — the happy path: with memory present, it reaps the orphan and reconciles.
  setMemoryPatch(true);
  const { P: p2, db: db2 } = project(2);
  const ok = runScript(p2);
  if (ok.status !== 0) fail(`R4 a valid rebuild failed:\n${out(ok)}`);
  if (rows(db2) !== '2') fail(`R4 expected 2 records for 2 ADR files, found ${rows(db2)} — the orphan was not reaped`);

  // R5 — a rebuild that RECONCILED NOTHING is caught. This is the whole point: if a concurrent
  // writer flushes a pre-delete image back, the re-import upserts cleanly on top of the
  // resurrected rows, every store reports ok, and `records != 0` — the OLD post-condition — is
  // perfectly satisfied while the orphans it was run to reap are still sitting there.
  fakePlugin(5); // importer writes 5 rows for 2 ADR files: the delete did not stick
  const { P: p3, db: db3 } = project(2);
  const tooMany = runScript(p3);
  if (tooMany.status === 0) fail('R5 a rebuild that reconciled NOTHING exited 0');
  if (!/NOT reconciled/.test(out(tooMany))) fail(`R5 the mismatch was not reported:\n${out(tooMany)}`);
  if (!/DELETE did not stick/.test(out(tooMany))) fail('R5 the likely cause (a clobbered delete) was not named');

  // R6 — and the other direction: stores silently failing.
  fakePlugin(1); // 1 row for 2 ADR files
  const { P: p4 } = project(2);
  const tooFew = runScript(p4);
  if (tooFew.status === 0) fail('R6 a rebuild that stored too few records exited 0');
  if (!/Fewer rows than files/.test(out(tooFew))) fail(`R6 the mismatch was not reported:\n${out(tooFew)}`);

  // R7 — SKILL.md's failure table QUOTES the script's error strings, and an agent MATCHES on them. If the
  // script re-words a message and the table does not, the agent falls through to no row at all and is left
  // to improvise on a failed reconcile. A quote that has drifted is worse than no quote.
  const skillSrc = fs.readFileSync(path.join(REPO, 'lib', 'adr-reindex', 'SKILL.md'), 'utf8');
  const scriptSrc = fs.readFileSync(path.join(REPO, 'lib', 'adr-reindex', 'ruflo-adr-reindex.sh'), 'utf8');

  // every `backticked` string in the table's Message column must appear verbatim in the script
  const quoted = [...skillSrc.matchAll(/^\| `([^`]+)`/gm)].map((m) => m[1]).filter((q) => q.length > 20);
  if (quoted.length < 4) fail(`R7 the SKILL.md failure table has only ${quoted.length} quoted messages. Did it lose its decision table?`);
  for (const q of quoted) {
    // The doc writes <root> where the script interpolates $ROOT, so compare the literal PREFIX before the
    // first placeholder. That is the part an agent actually matches on.
    const needle = q.replace(/^the /, '').split(/<[^>]+>/)[0].trim();
    if (needle.length > 15 && !scriptSrc.includes(needle)) {
      fail(`R7 SKILL.md quotes a message the script never prints:\n    "${needle}"\n`
        + '   An agent matches on these strings. A drifted quote sends it to no row at all.');
    }
  }

  console.log('✔ adr-reindex (R1 prerequisite enforced, R2 installs with it, R3 refuses + deletes nothing, R4 reconciles, R5 catches a clobbered delete, R6 catches failed stores, R7 SKILL.md quotes the script verbatim)');
}

// ─── K: the /adr-reindex SKILL ───────────────────────────────────────────────
// It ADDS a file to someone else's plugin, which makes it the one target with no pristine to
// restore — and the one that can destroy work that isn't ours if it gets `uninstall` wrong.

const pluginRoot = (ver = '0.3.0') => path.join(HOME, '.claude', 'plugins', 'cache', 'ruflo', 'ruflo-adr', ver);
const skillFile = (ver) => path.join(pluginRoot(ver), 'skills', 'adr-reindex', 'SKILL.md');

function fakeAdrPlugin() {
  const p = pluginRoot();
  fs.mkdirSync(path.join(p, '.claude-plugin'), { recursive: true });
  // Discovery keys on the plugin MANIFEST, not on our skill — keying on the thing we are about to
  // create would find nothing on a fresh install and silently patch zero copies.
  fs.writeFileSync(path.join(p, '.claude-plugin', 'plugin.json'), JSON.stringify({ name: 'ruflo-adr', version: '0.3.0' }));
}

freshSandbox();
fakeAdrPlugin();

// K1 — it REFUSES without the `memory` target. The rebuild hard-deletes rows; without the write lock
// a concurrent writer can resurrect every one of them.
cli(['cwd', 'install']);
const noMemK = cli(['adr-reindex', 'install']);
if (noMemK.status === 0) fail('K1 `adr-reindex install` succeeded without the memory target');
if (fs.existsSync(skillFile())) fail('K1 it installed the skill anyway, having just refused');

// K2 — with `memory`, both halves land: the skill (so `/adr-reindex` exists) AND the script it calls.
// A skill whose script is missing is a slash command that errors.
cli(['memory', 'install']);
const okK = cli(['adr-reindex', 'install']);
if (okK.status !== 0) fail(`K2 install failed with memory present:\n${out(okK)}`);
if (!fs.existsSync(skillFile())) fail('K2 the SKILL.md was not installed into the plugin');
if (!fs.existsSync(path.join(STATE, 'adr-reindex', 'ruflo-adr-reindex.sh'))) fail('K2 the script was not materialized — /adr-reindex would invoke nothing');

// K3 — it SURVIVES a `/plugin update`. This is the whole reason it is a plugin target and not a
// script one: an update re-fetches ruflo-adr wholesale and deletes the skill, silently, and the
// slash command would simply stop existing with nothing to read.
fs.rmSync(path.dirname(skillFile()), { recursive: true, force: true });
spawnSync(process.execPath, [path.join(REPO, 'lib', 'cwd', 'monitor-run.mjs')], { env, encoding: 'utf8' });
if (!fs.existsSync(skillFile())) fail('K3 a `/plugin update` wiped the skill and the monitor did not put it back');

// K4 — `uninstall` removes OUR skill...
cli(['adr-reindex', 'uninstall']);
if (fs.existsSync(skillFile())) fail('K4 uninstall left the skill behind');

// K5 — ...but NEVER deletes a skill we did not write. There is no backup here: the file is ours or it
// is upstream's, and getting that wrong destroys someone else's work outright. If ruflo-adr ever ships
// its own adr-reindex, theirs must survive both our install and our uninstall.
const theirs = '---\nname: adr-reindex\n---\n\n# upstream shipped their own\n';
fs.mkdirSync(path.dirname(skillFile()), { recursive: true });
fs.writeFileSync(skillFile(), theirs);

const overK = cli(['adr-reindex', 'install']);
if (fs.readFileSync(skillFile(), 'utf8') !== theirs) fail('K5 install OVERWROTE an upstream-owned skill');
if (!/upstream-owns-it/.test(out(overK))) fail(`K5 it did not say it was yielding to upstream:\n${out(overK)}`);

cli(['adr-reindex', 'uninstall']);
if (!fs.existsSync(skillFile())) fail('K5 uninstall DELETED an upstream-owned skill — destroyed work that was not ours');

console.log('✔ /adr-reindex skill (K1 memory required, K2 skill+script both land, K3 survives a /plugin update, K4 uninstall removes ours, K5 never touches upstream\'s)');

// ─── H: legacy hooks — the ones our own uninstall could not see ──────────────
// installHook() self-heals a MARKED hook. An UNMARKED hook of ours is invisible to every path here:
// install won't touch it, uninstall won't remove it. It outlives `uninstall` itself.

freshSandbox();
const settingsPath = path.join(HOME, '.claude', 'settings.json');
const readHooks = (ev) => (JSON.parse(fs.readFileSync(settingsPath, 'utf8')).hooks?.[ev] || [])
  .flatMap((g) => g.hooks || []);

// Two dead, UNMARKED SessionStart hooks pointing at the pre-flat-copy layout (no `cwd/` segment) —
// exactly what was found live: `node` fired at a path that had not existed for weeks, every session,
// and nothing could clean them up because they predate the marker.
const deadCmd = `node "${path.join(STATE, 'lib', 'session-start.mjs')}"`;
const foreign = 'node "/somewhere/else/not-ours.mjs"';
fs.writeFileSync(settingsPath, JSON.stringify({
  hooks: {
    SessionStart: [
      { hooks: [{ type: 'command', command: deadCmd, timeout: 5000 }] },
      { hooks: [{ type: 'command', command: deadCmd, timeout: 5000 }] },
      { hooks: [{ type: 'command', command: foreign, timeout: 5000 }] },
    ],
  },
}, null, 2));

cli(['cwd', 'install']);
const after = readHooks('SessionStart').map((h) => h.command);

// H5 — the dead unmarked copies of OURS are reaped.
if (after.includes(deadCmd)) fail(`H5 a dead legacy hook of ours survived install:\n  ${after.join('\n  ')}`);

// H6 — and somebody ELSE's hook on the same event is untouched. The ownership test is "does it point
// inside OUR stable dir", which is ours by construction; everything else is none of our business.
if (!after.includes(foreign)) fail('H6 install deleted a hook that was not ours');

// H7 — exactly ONE of ours is registered, not one-per-layout-change.
const ours = after.filter((c) => c.includes(path.join(STATE, 'lib')));
if (ours.length !== 1) fail(`H7 expected exactly 1 hook of ours, found ${ours.length}: ${ours.join(', ')}`);
if (!ours[0].includes(path.join('lib', 'cwd', 'session-start.mjs'))) fail(`H7 the surviving hook is not the current one: ${ours[0]}`);

// H8 — uninstall leaves none of ours behind, and still does not touch theirs.
cli(['cwd', 'uninstall']);
const post = readHooks('SessionStart').map((h) => h.command);
if (post.some((c) => c.includes(STATE))) fail(`H8 uninstall left our hooks behind: ${post.join(', ')}`);
if (!post.includes(foreign)) fail('H8 uninstall deleted a hook that was not ours');

console.log('✔ legacy hooks (H5 dead unmarked copies reaped, H6 foreign hooks untouched, H7 exactly one of ours, H8 uninstall leaves none)');

// ─── V: verify-interface — the gate that could not be opened ─────────────────
// Behavioural, not textual. Asserting "the regex string changed" would pass on a patch that broke the
// gate entirely; the only thing worth testing is what the SCRIPT DOES with a command.

const brainDir = path.join(HOME, '.claude', 'plugins', 'marketplaces', 'ruvnet-brain', 'plugin', 'scripts');
const brainScript = path.join(brainDir, 'verify-interface.sh');

// The real vendor file: its .rsp-backup if the patch is installed on this machine, else the file itself
// (pristineBytes refuses a patched file with no backup, so it can never fabricate a baseline).
const REAL_BRAIN = path.join(HOME_REAL, '.claude', 'plugins', 'marketplaces', 'ruvnet-brain', 'plugin', 'scripts', 'verify-interface.sh');

// `verify-interface` is RETIRED (ADR-010): ruvnet-brain v3.2.9+ ships its own independent rewrite
// (real JSON parsing, not our regex approach at all), and our patch is uninstalled wherever that
// fix is present. `pristineBytes()`'s "is this patched" check only recognises OUR OWN signature, so
// on a machine where our patch is retired and upstream's rewrite is what's actually installed, it
// cannot tell "upstream's own fix" apart from "a genuinely buggy, unpatched vendor copy" — both lack
// our v2 regex string — and would hand V1 a fixture that LOOKS like vendor pristine but is actually
// already fixed, making the block-prose assertion below fail for the right underlying reason (there
// is no bug left to reproduce) reported the wrong way (as a broken fixture). Check for upstream's OWN
// fix markers explicitly and skip with the true reason instead.
let viFixtureBytes = null;
if (fs.existsSync(REAL_BRAIN) || fs.existsSync(`${REAL_BRAIN}.rsp-backup`)) {
  viFixtureBytes = pristineBytes(REAL_BRAIN, 'verifyInterface').toString('utf8');
}
const viFixMode = viFixtureBytes === null ? null : verifyInterfaceFixMode(viFixtureBytes);
if (viFixtureBytes === null) {
  console.log('· verify-interface (SKIPPED — the ruvnet-brain plugin is not installed)');
} else if (viFixMode) {
  if (viFixMode === 'advisory-only') {
    freshSandbox();
    fs.mkdirSync(brainDir, { recursive: true });
    fs.writeFileSync(brainScript, viFixtureBytes);
    fs.chmodSync(brainScript, 0o755);
    stageNativeShellHookDependencies(REAL_BRAIN, brainDir, viFixtureBytes);
    const profileDir = path.join(HOME, '.claude', 'model-router');
    fs.mkdirSync(profileDir, { recursive: true });
    fs.writeFileSync(path.join(profileDir, 'profile.json'), '{}');
    const payload = JSON.stringify({
      tool_name: 'Bash',
      command: 'echo another ruflo process is writing',
      tool_input: { command: 'echo another ruflo process is writing' },
    });
    const probe = spawnSync('bash', [brainScript], {
      input: payload, encoding: 'utf8', env: { ...process.env, HOME },
    });
    let context = '';
    try { context = JSON.parse(probe.stdout).hookSpecificOutput?.additionalContext || ''; } catch {}
    if (probe.status !== 0 || !context.includes('raw Bash is never blocked')) {
      fail(`V0 advisory replacement is not runnable as claimed: status=${probe.status}, stdout=${probe.stdout}, stderr=${probe.stderr}`);
    }
  }
  console.log(`· verify-interface (SKIPPED — ruvnet-brain ships a runnable ${viFixMode} replacement; our patch is retired, ADR-010; no buggy vendor copy is available on this machine)`);
} else {
  freshSandbox();
  fs.mkdirSync(brainDir, { recursive: true });
  fs.writeFileSync(brainScript, viFixtureBytes);
  fs.chmodSync(brainScript, 0o755);

  // The gate exits 0 immediately when the model-router profile is absent — so without this file the
  // hook allows EVERYTHING, V1 passes for the wrong reason, and every assertion below is vacuous.
  // (V1 caught exactly that on the first run. A test that cannot fail is worth nothing.)
  const profileDir = path.join(HOME, '.claude', 'model-router');
  fs.mkdirSync(profileDir, { recursive: true });
  fs.writeFileSync(path.join(profileDir, 'profile.json'), '{}');

  // Drive the gate the way Claude Code does: the proposed command, as JSON, on stdin. Exit 0 = allowed,
  // nonzero = blocked.
  const gate = (command) => {
    const payload = JSON.stringify({ tool_name: 'Bash', command, tool_input: { command } });
    return spawnSync('bash', [brainScript], { input: payload, encoding: 'utf8', env: { ...process.env, HOME } }).status === 0;
  };

  // V1 — BEFORE the patch, the gate blocks a command it has no business seeing. If this does not block,
  // the fixture is wrong and everything below would pass vacuously.
  //
  // The probe is PROSE, deliberately. UPSTREAM ADOPTED v1 OF THIS PATCH (ruvnet-brain 2.7.x ships its
  // regex and comments verbatim), so on a current plugin the vendor file is no longer the ORIGINAL buggy
  // version and `ruflo-source-patch adr-index status` is already allowed by it. Probing with that would
  // report "fixture is not buggy" on a fixture that is still buggy — just differently.
  //
  // Prose is the one false positive BOTH shapes still have: the original regex and v1's both anchor the
  // tool to "after any whitespace". So this holds whichever version the plugin happens to ship, and it
  // is precisely what v2 fixes.
  if (gate('echo could not take the lock, another ruflo process is writing')) {
    fail('V1 the UNPATCHED gate allowed prose that names ruflo — fixture is not a buggy version, the rest of this suite would be vacuous');
  }

  const r = cli(['verify-interface', 'install']);
  if (r.status !== 0) fail(`V2 install failed:\n${out(r)}`);
  // 5 edits on the original vendor file; 4 on a 2.7.x one, where upstream already ships the reachable
  // override and that edit reports done() before it is applied. Both are complete — an edit that is
  // ALREADY PRESENT is not a missing edit, and `missing` (which is what makes it INCOMPLETE) is empty.
  if (!/[45]\/5 edits/.test(out(r))) fail(`V2 not all edits applied:\n${out(r)}`);

  // NO DOUBLE QUOTES IN THESE FIXTURES, AND THAT IS NOT A STYLE CHOICE.
  //
  // Upstream parses the hook's JSON payload with a REGEX: `"command"…"([^"]*)"`. A `[^"]*` class cannot
  // cross a quote, so a command containing an escaped `"` is silently TRUNCATED at the first one:
  //
  //     {"command":"echo \"another ruflo process is writing\""}   ->   CMD = 'echo \'
  //
  // The gate then sees no tool name and exits 0. So ANY fixture with an embedded double quote passes
  // whatever the regex does — it never reaches the regex. Two of these cases were written that way and
  // were therefore vacuous; so was the `git commit -m "…"` case, which had been green since the day it
  // was added. A test that cannot fail is worth nothing, and this suite has now been bitten by that
  // twice. Single quotes and bare words keep the command intact all the way to MATCH_RE.
  const shouldPass = [
    ['a DIFFERENT binary', 'ruflo-source-patch adr-index status'],
    ['a grep over a source tree', 'grep -rn ruflo-source-patch lib/'],
    ['English prose in a commit message', "git commit -m 'ruflo-adr-reindex.sh was the old copy'"],
    ['PROSE: a word before the tool name', 'echo could not take the lock, another ruflo process is writing'],
    ['PROSE: a trailing comment', "python3 -c 'print(1)'  # the ruflo memory store is slow"],
    ['PROSE: a heredoc body', 'cat <<EOF\nwait: another ruflo daemon start is in flight\nEOF'],
    ['the tool named as an ARGUMENT, not run', 'grep ruflo memory ./notes.txt'],
  ];
  for (const [why, cmd] of shouldPass) {
    if (!gate(cmd)) fail(`V3 still blocked (${why}): ${cmd}`);
  }

  // V4 — THE GATE STILL WORKS. This is the one that matters: a patch that merely disabled the check
  // would sail through V3, and so would an anchor tightened until it matches nothing. An unread
  // interface must still block — in every form a real invocation is actually written.
  const shouldBlock = [
    ['bare', 'ruflo some-unread-command sub'],
    ['via npx, with a version', 'npx ruflo@latest some-unread-command sub'],
    ['after a shell separator', 'cd /tmp && ruflo some-unread-command sub'],
    ['behind an env assignment', 'DEBUG=1 ruflo some-unread-command sub'],
    ['indented', '  ruflo some-unread-command sub'],
  ];
  for (const [why, cmd] of shouldBlock) {
    if (gate(cmd)) fail(`V4 the patched gate no longer blocks an unread interface (${why}): ${cmd} — we broke it instead of fixing it`);
  }

  // V5 — the documented override is reachable at last. The block message tells you to write it on the
  // command; the check read it from the hook's own environment, where a caller can never put it.
  if (!gate('RUVNET_SKIP_INTERFACE_CHECK=1 ruflo memory search -q x')) {
    fail('V5 the documented override still does not work');
  }

  // V6 — uninstall restores the vendor bytes exactly, and the gate goes back to its old behaviour.
  cli(['verify-interface', 'uninstall']);
  if (!fs.readFileSync(brainScript).equals(pristineBytes(REAL_BRAIN, 'verifyInterface'))) {
    fail('V6 uninstall did not restore the vendor file byte-for-byte');
  }
  if (fs.existsSync(`${brainScript}.rsp-backup`)) fail('V6 uninstall left a backup behind');

  // V7 — UPSTREAM RE-WORDS ONE ANCHORED LINE. This is not hypothetical: it is what every plugin update
  // does, and `resolvePristine` will adopt the new bytes as pristine and re-derive the patch against
  // them. Four of the five edits still match — INCLUDING the regex, which shifts the capture groups its
  // readers use (bash ERE has no non-capturing groups). The fifth, a reader, does not.
  //
  // We used to WRITE that: the gate then read BASH_REMATCH[1] — now the boundary character, not the tool
  // — and blocked on garbage, on every command. It reported INCOMPLETE and exited nonzero, so it was
  // loud. But the vendor file was already corrupted, and only `uninstall` got you out. Loud-but-broken
  // is not the bar.
  //
  // These edits are INTERDEPENDENT: all of them land, or none do.
  cli(['verify-interface', 'uninstall']);
  const pristineBrain = pristineBytes(REAL_BRAIN, 'verifyInterface').toString('utf8');
  // Whichever shape the installed plugin ships: the ORIGINAL reader (BASH_REMATCH[1]) or the one from
  // v1, which upstream adopted (BASH_REMATCH[2]). Hard-coding [1] would silently skip this test on a
  // current plugin — it would not fail, it would just stop meaning anything.
  const readerAnchor = ['TOOL="${BASH_REMATCH[1]}"; SUB=', 'TOOL="${BASH_REMATCH[2]}"; SUB=']
    .find((a) => pristineBrain.includes(a));
  if (!readerAnchor) fail('V7 fixture: no known reader anchor — the test cannot mean anything');

  // upstream reformats that one line (an extra space). Every other anchor is untouched.
  fs.writeFileSync(brainScript, pristineBrain.replace(readerAnchor, readerAnchor.replace('; SUB=', ';  SUB=')));
  const partial = cli(['verify-interface', 'install']);

  const onDisk = fs.readFileSync(brainScript, 'utf8');
  if (onDisk.includes('MATCH_RE="(^|[;&|(])')) {
    fail('V7 a PARTIAL patch was written — the regex landed and shifted the capture groups, but its reader did not move. The gate now blocks on garbage.');
  }
  if (!/INCOMPLETE/.test(out(partial))) fail(`V7 the partial match was not reported:\n${out(partial)}`);
  if (!/NOTHING WRITTEN/.test(out(partial))) fail('V7 it did not say the file was left untouched');
  if (partial.status === 0) fail('V7 exited 0 on a partial match — it must fail');

  console.log('✔ verify-interface (V1 buggy fixture proven, V2 every edit applied, V3 false positives gone incl. PROSE, V4 the gate STILL blocks incl. npx/env/separator forms, V5 override reachable, V6 clean restore, V7 a partial match writes NOTHING)');
}

// ─── A: an AMBIGUOUS anchor is refused, not guessed at ───────────────────────
// Every anchor is unique in today's vendor files. That is a MEASUREMENT, not a promise: anchor
// uniqueness is a property of UPSTREAM'S code, which we do not control and cannot guarantee for any
// future release.
//
// Duplicate one and the two apply mechanisms fail in opposite directions — `split().join()` patches
// EVERY occurrence; `.replace()` silently takes the FIRST, which may not be the one that matters. Both
// are guesses. Neither is acceptable in someone else's code.

freshSandbox();

// UPSTREAM RESTRUCTURES: our anchored line now appears twice (they extracted a helper, duplicated a
// guard, whatever). The patch is no longer able to say WHERE it belongs.
const amb = vendor(DAEMON_AUTOSTART_REL);
const ambSrc = legacyDaemonBytes(DAEMON_AUTOSTART_REL, fs.readFileSync(amb), patchLibrary).toString('utf8')
  .replace(/^[ \t]+const projectRoot = resolveDaemonProjectRoot\(startDir\);\n/m, '');
// A REAL anchor from the shipped entry table, not an invented string — a made-up needle would prove
// nothing about the anchors we actually rely on.
const anchor = 'export function ensureDaemonRunning(projectRoot, opts = {}) {\n    try {';
if (!ambSrc.includes(anchor)) fail(`A1 fixture: the vendor file no longer contains ${anchor} — this test cannot mean anything`);

// duplicate the whole function signature line
fs.writeFileSync(amb, ambSrc.replace(anchor, `${anchor}\n// upstream duplicated this below\n${anchor}`));

const ambRun = cli(['cwd', 'install']);

// A1 — it REFUSES, and says why. Silently patching both (or arbitrarily the first) is the failure mode.
if (!/ambiguous-anchor|anchor-not-found/.test(out(ambRun))) {
  fail(`A1 a duplicated anchor was not reported — it guessed:\n${out(ambRun)}`);
}

// A2 — and the notifier will actually say it, rather than it dying in a log nobody reads.
if (!isProblem('skip:ambiguous-anchor cwd/x (/f.js) — anchor occurs 2x')) {
  fail('A2 an ambiguous anchor does not match the shared problem predicate — the notifier will never announce it');
}

console.log('✔ ambiguous anchors (A1 a duplicated anchor is refused, not guessed at; A2 it reaches the notifier)');

// ─── M: `make install` covers every target that exists ───────────────────────
// This package OPENED with a commit fixing "make install never installed the ADR patches it claimed
// to". Then verify-interface was added in 4.2.0 and the Makefile was not touched — so `make install`
// silently stopped covering everything again, exactly as before. Twice is a pattern, and a pattern
// needs a test, not another apology.
//
// The Makefile is checked against the CODE's target list, never against a list typed here — a
// hardcoded expectation would need updating by the same person who forgot the Makefile.
{
  const makefile = fs.readFileSync(path.join(REPO, 'Makefile'), 'utf8');
  const installBlock = makefile.split(/^install: /m)[1]?.split(/^\w+:/m)[0] || '';
  const uninstallBlock = makefile.split(/^uninstall:/m)[1]?.split(/^\w+:/m)[0] || '';

  const { PATCH_TARGETS } = await import(`file://${path.join(REPO, 'lib', 'cwd', 'patch-library.mjs')}`);
  const { PLUGIN_TARGETS } = await import(`file://${path.join(REPO, 'lib', 'plugin-registry.mjs')}`);

  // M1 — `make install`/`uninstall` DELEGATE to `all`. The Makefile used to hand-list seven target
  // lines that drifted from the code twice (the ADR patches, then verify-interface). Now there is one
  // source of truth: `all`, whose set is BUILT from PATCH_TARGETS + the plugin keys (see M2), so the
  // Makefile cannot list a different set than the code — it lists no set at all.
  if (!/ruflo-source-patch all install\b/.test(installBlock)) {
    fail('M1 `make install` does not delegate to `all install` — the one-shot must have a single source of truth');
  }
  if (!/ruflo-source-patch all uninstall\b/.test(uninstallBlock)) {
    fail('M1 `make uninstall` does not delegate to `all uninstall`');
  }

  // M2 — BEHAVIOURAL, and stronger than the old grep: `all install` actually records EVERY patch target
  // in state.json, and `all uninstall` removes them. The old test proved the Makefile CONTAINED a line;
  // this proves the command DOES the thing. (Plugin targets discover real plugins the sandbox does not
  // stub, so their coverage is guaranteed by construction — `all` iterates the real PATCH_TARGETS +
  // Object.keys(PLUGIN_PATCH_TARGETS) — and asserted here on the patch set that IS installable in a box.)
  freshSandbox();
  const legacyConfig = path.join(HOME, '.codex/config.toml');
  fs.mkdirSync(path.dirname(legacyConfig), { recursive: true });
  fs.writeFileSync(legacyConfig, `[mcp_servers.ruflo]\ncommand = ${JSON.stringify(path.join(HOME, '.npm-global/bin/ruflo'))}\nargs = ["mcp", "start"]\n`);
  const allInstalled = cli(['all', 'install']);
  if (!fs.readFileSync(legacyConfig, 'utf8').includes('command = "npx"')) fail('M2 all install skipped wrapper registration repair');
  // A named install composes the entire desired set. Calling it once per target
  // used to hold the global writer lock for minutes over unchanged vendor bytes.
  const summaries = [...out(allInstalled).matchAll(/^\[([^\]]+)\] patched: .*skipped:/gm)];
  const batches = summaries.filter(row => row[1].includes('+'));
  const named = summaries.filter(row => !row[1].includes('+')).map(row => row[1]);
  if (batches.length !== 1 || named.length !== 0) {
    fail(`M2 expected one shared composition including custom wrappers: ${out(allInstalled)}`);
  }
  const repairAt = out(allInstalled).indexOf('[ruflo-wrapper-guard] restored missing legacy MCP launcher');
  if (repairAt < 0 || repairAt > batches[0].index) fail('M2 wrapper preparation must precede the shared composition');
  const boundary = out(allInstalled).indexOf('[brain-managed-memory-boundary] patched:');
  if (boundary < 0 || boundary > batches[0].index) fail('M2 boundary transaction must precede plugin composition');
  if (/INCOMPLETE|ERRORS:/.test(out(allInstalled)) && allInstalled.status === 0) {
    fail('M2 batched incomplete/error result was reported as successful');
  }
  let recorded = [];
  try { recorded = JSON.parse(fs.readFileSync(path.join(STATE, 'state.json'), 'utf8')).patchTargets || []; } catch { /* none */ }
  const missing = PATCH_TARGETS.filter((t) => !recorded.includes(t));
  if (missing.length) fail(`M2 \`all install\` did not install every patch target — missing: ${missing.join(', ')} (state=[${recorded}])`);
  const desired = JSON.parse(fs.readFileSync(path.join(STATE, 'state.json'), 'utf8'));
  const missingPlugins = PLUGIN_TARGETS.filter(t => !desired.pluginTargets.includes(t) && !desired.retired?.[t]);
  if (missingPlugins.length) fail(`M2 batch omitted plugin targets: ${missingPlugins.join(', ')}`);

  const savedConfig = legacyConfig + '.fixture';
  fs.renameSync(legacyConfig, savedConfig); fs.symlinkSync(savedConfig, legacyConfig);
  const refusedRepair = cli(['all', 'install']);
  if (refusedRepair.status === 0 || !out(refusedRepair).includes('MCP repair failed:')) fail('M2 all install hid wrapper preflight refusal');
  if (!fs.lstatSync(legacyConfig).isSymbolicLink()) fail('M2 refused wrapper repair changed linked config');
  fs.unlinkSync(legacyConfig); fs.renameSync(savedConfig, legacyConfig);

  cli(['all', 'uninstall']);
  let left = [];
  try { left = JSON.parse(fs.readFileSync(path.join(STATE, 'state.json'), 'utf8')).patchTargets || []; } catch { /* none */ }
  if (left.length) fail(`M2 \`all uninstall\` left patch targets behind: ${left.join(', ')}`);

  // M3 — `all` REFUSES a nonsense action rather than silently doing nothing.
  const badAll = cli(['all', 'frobnicate']);
  if (badAll.status === 0) fail('M3 `all frobnicate` exited 0 — an unknown action must fail');
  if (!/install \| uninstall \| status/.test(out(badAll))) fail('M3 `all` did not name its valid actions on a bad one');

  console.log(`✔ make install (M1 delegates to \`all\`, M2 \`all install\` records every patch target + \`all uninstall\` clears them, M3 bad action refused)`);
}

// ─── RB: a re-baseline tells you WHAT TO DO, not just what happened ──────────
// A re-baseline is the one failure mode with NO automated guard: the anchors still matched, uniquely,
// and the result parses — but a literal string can still match and no longer MEAN the same thing.
// Upstream may have moved our anchored line into a dead path. Nothing here can detect that.
//
// So the notifier must not merely report it. The reader of that text is usually an agent, and it can act
// on instructions — so it gets instructions.

freshSandbox();
cli(['cwd', 'install']);

// UPSTREAM SHIPS A NEW BUILD: the file is replaced with something that still carries our anchors (so the
// patch re-applies) but is otherwise different. This is a re-baseline, not a break.
const rbRel = '@claude-flow/cli/dist/src/mcp-tools/hooks-tools.js';
const rbFile = vendor(rbRel);
const rbPristine = pristineBytes(path.join(REAL, rbRel)).toString('utf8');
fs.writeFileSync(rbFile, `// upstream v9: a new header they added\n${rbPristine}`);

spawnSync(process.execPath, [path.join(REPO, 'lib', 'cwd', 'monitor-run.mjs')], { env, encoding: 'utf8' });

const rbSaid = notify();
if (!/re-baselined/.test(rbSaid)) fail(`RB a vendor file was replaced under us and the notifier never said so:\n${rbSaid || '(silence)'}`);

// RB1 — it says what CANNOT be verified. Without this, a clean-looking re-apply reads as "all fine".
if (!/does NOT prove it still DOES anything|no automated guard/i.test(rbSaid)) {
  fail(`RB1 the notifier reported the re-baseline but never said the patch's CORRECTNESS is unverified:\n${rbSaid}`);
}

// RB2 — it hands over the actual diff command, with the real paths. "Go look at it" is not an instruction.
if (!/diff .*\.rsp-backup/.test(rbSaid)) fail(`RB2 no diff command was given — the reader has nothing to act on:\n${rbSaid}`);
if (!rbSaid.includes(rbFile)) fail('RB2 the guidance does not name the file that actually changed');

// RB3 — it says what to LOOK for (a dead path / an early return), not merely "check it".
if (!/early return|dead path|no-op that LOOKS applied/i.test(rbSaid)) {
  fail(`RB3 the guidance does not say what to look for in the new code:\n${rbSaid}`);
}

// RB4 — and how to act on the answer, either way.
if (!/uninstall/.test(rbSaid)) fail('RB4 the guidance never says how to back the patch out if it is now wrong');

// RB5 — an ORDINARY problem does NOT get the essay. A warning that always prints a wall of text is a
// warning people learn to scroll past.
//
// Note the fixture has to be a problem that is NOT a re-baseline, and "rewrite the vendor file" is not
// one — replacing the bytes IS what triggers a re-baseline. So: make the write FAIL instead (a read-only
// directory), which produces an `error ` line and no re-baseline at all.
freshSandbox();
cli(['cwd', 'install']);
cli(['cwd', 'uninstall']);
const lockedDir2 = path.dirname(vendor('@claude-flow/cli/dist/src/mcp-tools/hooks-tools.js'));
fs.chmodSync(lockedDir2, 0o555);
try {
  spawnSync(process.execPath, [path.join(REPO, 'lib', 'cwd', 'monitor-run.mjs')], { env, encoding: 'utf8' });
  cli(['cwd', 'install']);
  spawnSync(process.execPath, [path.join(REPO, 'lib', 'cwd', 'monitor-run.mjs')], { env, encoding: 'utf8' });
} finally {
  fs.chmodSync(lockedDir2, 0o755);
}
const plain = notify();
if (!plain.trim()) fail('RB5 fixture: an unwritable vendor dir produced no warning at all — the test would be vacuous');
if (/A VENDOR FILE CHANGED UNDER US/.test(plain)) {
  fail(`RB5 the re-baseline guidance printed for an ordinary problem — it must be reserved for the case it describes:\n${plain}`);
}

console.log('✔ re-baseline guidance (RB names the unverifiable risk, RB2 gives the real diff command, RB3 says what to look for, RB4 how to act, RB5 stays quiet for ordinary problems)');

// ─── the notifier actually speaks ────────────────────────────────────────────
// The end of the chain. Everything above is worthless if the human is never told.

freshSandbox();
cli(['cwd', 'install']);
// A broken anchor, in a file the `cwd` target actually owns: upstream rewrites it, our edits no
// longer match, and the patch is now doing NOTHING to it — while `status` still calls the target
// installed. That silence is the failure; the tick must leave a note the next prompt reads.
fs.writeFileSync(vendor('@claude-flow/cli/dist/src/services/daemon-autostart.js'), 'export function nothing() {}\n');
spawnSync(process.execPath, [path.join(REPO, 'lib', 'cwd', 'monitor-run.mjs')], { env, encoding: 'utf8' });
const said = notify();
if (!said) fail('N a monitor tick that found a problem left the next prompt silent');

console.log('✔ notifier (a problem found by the monitor is announced on the next prompt)');

// ─── OA: an OPTIONAL anchor's absence must not drop the PRESENT sibling ───────
// Four entries (commands-agent/hooks/neural, ruvector-lora-adapter) anchor TWO independent state
// dirs — `.claude-flow` and `.swarm` — and a given upstream build may write only one of them
// (measured: neural.js at 4×.claude-flow / 0×.swarm in one release). The bug: the absent sibling
// marked the WHOLE entry `skip:anchor-not-found`, so the PRESENT sibling's call sites shipped
// unpatched — real cwd drift, wearing the label of a moved anchor. `optional: true` fixes it: the
// present dir patches, the absent one is a no-op, and (require-any) a file anchoring NEITHER still
// screams. These tests are the mutation guard: revert the filter or entryApplied fix and OA1/OA2 go red.
const NEURAL = '@claude-flow/cli/dist/src/commands/agent.js';
const CF = "process.cwd(), '.claude-flow'";
const SW = "process.cwd(), '.swarm'";
const CF_DONE = "__rufloResolveRoot(process.cwd()), '.claude-flow'";
const SW_DONE = "__rufloResolveRoot(process.cwd()), '.swarm'";
const neuralPristine = pristineBytes(path.join(REAL, NEURAL)).toString('utf8');
if (!neuralPristine.includes(CF) || !neuralPristine.includes(SW)) {
  fail(`OA fixture: ${NEURAL} on this machine does not contain BOTH paired anchors, so the "one absent"\n`
    + '  scenario cannot be constructed here. Pick another paired entry (agent/hooks/lora-adapter) whose\n'
    + '  vendor file still carries both `.claude-flow` and `.swarm`.');
}
// strip one anchor by rewriting ONLY its literal, leaving the file otherwise intact
const without = (src, anchor) => src.split(anchor).join(anchor.replace('process.cwd()', 'ELSEWHERE()'));

// OA1 — `.swarm` absent, `.claude-flow` present: the .claude-flow sites MUST patch, silently and
// completely, and neither the log nor the byte-check (monitor check) may report a problem.
freshSandbox();
fs.writeFileSync(vendor(NEURAL), without(neuralPristine, SW));
const oa1 = cli(['cwd', 'install']);
const oa1file = fs.readFileSync(vendor(NEURAL), 'utf8');
if (!oa1file.includes(CF_DONE)) fail(`OA1 the PRESENT .claude-flow anchor was left unpatched when .swarm was absent:\n${out(oa1)}`);
if (/skip:anchor-not-found .*commands-agent/.test(out(oa1))) fail(`OA1 an absent OPTIONAL sibling was reported as a moved anchor:\n${out(oa1)}`);
if (cli(['monitor', 'check']).status !== 0) fail(`OA1 monitor check reports drift though the entry is fully applied for this build:\n${out(cli(['monitor', 'check']))}`);

// OA2 — the mirror: `.claude-flow` absent, `.swarm` present.
freshSandbox();
fs.writeFileSync(vendor(NEURAL), without(neuralPristine, CF));
const oa2 = cli(['cwd', 'install']);
if (!fs.readFileSync(vendor(NEURAL), 'utf8').includes(SW_DONE)) fail(`OA2 the PRESENT .swarm anchor was left unpatched when .claude-flow was absent:\n${out(oa2)}`);
if (/skip:anchor-not-found .*commands-agent/.test(out(oa2))) fail(`OA2 an absent OPTIONAL sibling was reported as a moved anchor:\n${out(oa2)}`);
if (cli(['monitor', 'check']).status !== 0) fail('OA2 monitor check reports drift though the entry is fully applied for this build');

// OA3 — NEVER HIDE DRIFT. A paired file that anchors NEITHER dir is not a benign no-op: the file we
// patch BECAUSE it writes state no longer does. It must be loud (skip:anchor-not-found), reach the
// notifier, fail the gate, and leave the file pristine — the exact opposite of OA1/OA2.
freshSandbox();
const neuralWithoutAnyOwnedState = without(without(neuralPristine, CF), SW);
fs.writeFileSync(vendor(NEURAL), neuralWithoutAnyOwnedState);
const oa3 = cli(['cwd', 'install']);
if (!/skip:anchor-not-found .*commands-agent/.test(out(oa3))) fail(`OA3 a file anchoring NEITHER state dir was NOT reported — optional went too far:\n${out(oa3)}`);
if (fs.readFileSync(vendor(NEURAL), 'utf8').includes('__rufloResolveRoot')) fail('OA3 a skipped entry still wrote patched bytes');
if (cli(['monitor', 'check']).status === 0) fail('OA3 monitor check passed a file that anchors none of its state dirs');
if (!isProblem(`skip:anchor-not-found state/commands-agent (${vendor(NEURAL)}) — no state-dir anchor present`)) {
  fail('OA3 the require-any skip does not match the shared problem predicate — the notifier will never announce it');
}

console.log('✔ optional anchors (OA1 present .claude-flow patches when .swarm absent, OA2 the mirror, OA3 a file anchoring NEITHER still screams + fails the gate)');

// ─── AL: the npm hidden-alias package layout must be COVERED, not silenced ────
// npx installs a full second copy of a package under `@scope/.pkg-<hash>` when versions must coexist.
// discover() joined `@claude-flow/cli` literally and never found it, so that copy — daemon.js and all —
// shipped UNPATCHED, and scanUncoveredBuilds correctly flagged it. The wrong fix is to silence the
// warning; the right one is scopedAliasPaths(), which reaches the alias dir so it is actually patched,
// AFTER which identifying it by package.json `name` (not the dir string) stops the now-false warning.
freshSandbox();
const aliasMemory = pristineBytes(path.join(REAL, '@claude-flow/cli/dist/src/memory/memory-initializer.js')).toString()
  .replace('_memoryRootCache = resolveMemoryRoot(getProjectRoot());', '_memoryRootCache = resolveMemoryRoot(process.cwd());');
const aliasRoot = path.join(nm, '@claude-flow', '.cli-TESTHASH01');
fs.mkdirSync(path.join(aliasRoot, 'dist', 'src', 'memory'), { recursive: true });
fs.mkdirSync(path.join(aliasRoot, 'dist', 'src', 'commands'), { recursive: true });
fs.writeFileSync(path.join(aliasRoot, 'package.json'), JSON.stringify({ name: '@claude-flow/cli', version: '9.9.9' }));
fs.writeFileSync(path.join(aliasRoot, 'dist', 'src', 'memory', 'memory-initializer.js'),
  aliasMemory);
fs.writeFileSync(path.join(aliasRoot, 'dist', 'src', 'commands', 'daemon.js'), 'export function daemon() {}\n');
// a STRANGER wearing the same `.cli-` prefix but a foreign package name — must NOT be patched, and
// must STILL be flagged uncovered (proves disambiguation is by name, and the detector still bites).
const evilRoot = path.join(nm, '@claude-flow', '.cli-EVILHASH9');
fs.mkdirSync(path.join(evilRoot, 'dist', 'src', 'memory'), { recursive: true });
fs.mkdirSync(path.join(evilRoot, 'dist', 'src', 'commands'), { recursive: true });
fs.writeFileSync(path.join(evilRoot, 'package.json'), JSON.stringify({ name: '@stranger/cli', version: '6.6.6' }));
fs.writeFileSync(path.join(evilRoot, 'dist', 'src', 'memory', 'memory-initializer.js'),
  aliasMemory);
fs.writeFileSync(path.join(evilRoot, 'dist', 'src', 'commands', 'daemon.js'), 'export function daemon() {}\n');

cli(['cwd', 'install']);

// AL1 — the alias copy (name @claude-flow/cli) is genuinely PATCHED, not merely un-warned.
if (!fs.readFileSync(path.join(aliasRoot, 'dist', 'src', 'memory', 'memory-initializer.js'), 'utf8').includes('__rufloResolveRoot')) {
  fail('AL1 the npm hidden-alias copy was NOT patched — discover() still misses the `.pkg-<hash>` layout');
}
// AL2 — a foreign package sharing the `.cli-` prefix is left alone (name disambiguation, not prefix).
if (fs.readFileSync(path.join(evilRoot, 'dist', 'src', 'memory', 'memory-initializer.js'), 'utf8').includes('__rufloResolveRoot')) {
  fail('AL2 a `.cli-` dir whose package.json name is @stranger/cli was patched — alias matching trusts the prefix, not the name');
}
const alChk = cli(['monitor', 'check']);
// AL3 — the covered alias is no longer falsely flagged; the stranger STILL is (by its real name).
if (/uncovered ruflo CLI: @claude-flow\/cli\b/.test(out(alChk))) fail(`AL3 the now-patched alias dir is still reported uncovered:\n${out(alChk)}`);
if (!/uncovered ruflo CLI:.*@stranger\/cli/.test(out(alChk))) fail(`AL3 a genuinely uncovered daemon-spawning CLI is NOT flagged:\n${out(alChk)}`);

console.log('✔ alias-dir coverage (AL1 `.cli-<hash>` copy is patched, AL2 a foreign name sharing the prefix is untouched, AL3 covered stops warning while a real stranger still does)');
