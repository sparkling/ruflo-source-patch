// Optional host-wide checks on the existing monitor. Native Brain owns updates.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { createHash, randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { HOME_BASE, NPX_ROOT, STABLE_DIR, GLOBAL_ROOTS } from './paths.mjs';
import { currentVersion, isNewer } from './update-check.mjs';
import { paired, qualifiedOwnerVersion } from '../ruflo-memory-owner/npx-bundle.mjs';
import { readAnchorSource } from '../ruflo-policy-anchor-copy/layout-profile.mjs';
import { inventory, protectedCacheKeys } from './package-maintenance.mjs';
import { withPatchMutationLock, readState } from './state.mjs';
import { withProtectedMaintenance, captureSourceWrite } from '../protected-source-maintenance.mjs';
import { applyComposed, COMPOSE_TARGETS } from '../plugin-compose.mjs';
import * as brain from '../brain-host-recovery/patcher.mjs';
import * as hooks from '../ruflo-swarm-codex-hooks/patcher.mjs';
import { reconsiderRetired } from '../retirement-regression.mjs';
import { codexBrainCache } from '../brain-managed-memory-boundary/discovery.mjs';
import { manageCodexMarketplace, marketplaceHead, observeBundles } from './codex-marketplace.mjs';

const read = file => fs.readFileSync(file, 'utf8');
const json = file => JSON.parse(read(file));
const receipt = path.join(STABLE_DIR, 'shared-runtime.json');
const prefix = path.join(HOME_BASE, '.npm-global');
const modules = path.join(prefix, 'lib/node_modules');
const cache = path.join(HOME_BASE, '.cache/ruvnet-brain');
const cli = '@claude-flow/cli', patch = '@sparkleideas/ruflo-source-patch';
const version = /^\d+\.\d+\.\d+$/;
const consoleId = 'ruflo-console@ruflo';
const cliBin = path.join(modules, cli, 'bin/cli.js');
const profileBase = path.join(HOME_BASE, process.platform === 'darwin'
  ? 'Library/Application Support' : '.local/share', 'ai.ruflo.desktop/runtime/profile/claude-profiles');

// Console runs a separate CLI even when the core plugin already uses the
// correct stdio server. RuPro profiles share plugins but have private options.
function ensureClaudeRoute(dir) {
  const file = path.join(dir, 'settings.json');
  const parent = fs.lstatSync(dir);
  if (!parent.isDirectory() || parent.uid !== process.getuid() || parent.mode & 0o022 ||
      fs.realpathSync(dir) !== dir)
    throw Error('Unsafe Claude configuration directory');
  const before = readAnchorSource(file);
  const stat = fs.lstatSync(file);
  if (stat.uid !== process.getuid()) throw Error('Foreign Claude settings');
  let settings;
  try { settings = JSON.parse(before.source); } catch { throw Error('Invalid Claude settings JSON'); }
  const object = v => {
    if (!v || typeof v !== 'object' || Array.isArray(v)) throw Error('Invalid Claude settings object');
    return v;
  };
  const section = (v, key) => object(Object.hasOwn(v, key) ? v[key] : (v[key] = {}));
  const pretty = JSON.stringify(settings, null, 2);
  const compact = JSON.stringify(settings);
  const env = section(object(settings), 'env');
  const options = section(section(section(settings, 'pluginConfigs'), consoleId), 'options');
  if (env.RUFLO_MCP_CLI_OVERRIDE === cliBin && env.RUFLO_MCP_SKIP_NPX === '1' && options.cli === 'ruflo')
    return false;
  // Refuse lossy reserialization, including duplicate keys. Never copy a
  // profile's other settings into another account or into monitor output.
  if (![pretty, compact].includes(before.source.trim())) throw Error('Lossless Claude settings edit unavailable');
  env.RUFLO_MCP_CLI_OVERRIDE = cliBin;
  env.RUFLO_MCP_SKIP_NPX = '1';
  options.cli = 'ruflo';
  const content = JSON.stringify(settings, null, 2) + '\n';
  const tmp = file + '.' + randomUUID() + '.tmp';
  const fd = fs.openSync(tmp, 'wx', 0o600);
  let published = false;
  try {
    try {
      fs.writeFileSync(fd, content);
      fs.fchmodSync(fd, stat.mode & 0o777);
      fs.fsyncSync(fd);
    } finally { fs.closeSync(fd); }
    if (readAnchorSource(file).identity !== before.identity || readAnchorSource(tmp).source !== content)
      throw Error('Claude settings changed during repair');
    fs.renameSync(tmp, file);
    published = true;
  } finally { if (!published) fs.rmSync(tmp, { force: true }); }
  if (readAnchorSource(file).source !== content) throw Error('Claude settings readback failed');
  return true;
}

export function manageClaudeRoutes(root = profileBase, problems = []) {
  const dirs = [path.join(HOME_BASE, '.claude')];
  if (fs.existsSync(root)) {
    if (fs.realpathSync(root) !== root) throw Error('Unsafe RuPro profile alias');
    for (const name of fs.readdirSync(root).sort()) {
      if (/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(name))
        dirs.push(path.join(root, name, 'home'));
    }
  }
  let verified = 0, repaired = 0;
  for (const dir of dirs) {
    try {
      if (ensureClaudeRoute(dir)) repaired++;
      verified++;
    } catch (error) {
      problems.push('Claude route ' + dir + ': ' + error.message.split('\n')[0].slice(0, 300));
    }
  }
  return { verified, repaired, failed: dirs.length - verified };
}

// Inspect both npm layouts even for current versions and retained state-bearing
// trees. Never import their code or use a mismatch as deletion authority.
export function checkAlternateBundles() {
  const drift = [];
  if (!fs.existsSync(NPX_ROOT)) return drift;
  for (const key of fs.readdirSync(NPX_ROOT).filter(k => /^[0-9a-f]{16}$/.test(k)).sort()) {
    for (const layout of ['node_modules', 'node_modules/ruflo/node_modules']) {
      const rel = path.join(key, layout, cli), root = path.join(NPX_ROOT, rel);
      if (!fs.existsSync(root)) continue;
      try {
        if (!qualifiedOwnerVersion(JSON.parse(checkedFile(path.join(root, 'package.json'))).version) ||
            Object.entries(paired).some(([name, hash]) => digest(checkedFile(path.join(root,'dist/src',name))) !== hash))
          drift.push(rel);
      } catch { drift.push(rel); }
    }
  }
  return drift;
}

export function checkBoot(active, proof) {
  if (!version.test(active) || proof?.desiredVersion !== active ||
      proof.consoleRuntime?.runtimeVersion !== active || proof.consoleRuntime.state !== 'ready') return false;
  return ['claude', 'codex'].every(name => {
    const host = proof.hosts?.[name];
    if (host?.version !== active || host.state !== 'ready') return false;
    const boot = host.bootSurface;
    if (boot !== undefined && (boot?.state !== 'boot-surface-ready' ||
        !Array.isArray(boot.unproven) || boot.unproven.length)) return false;
    // Native host sync omits restart fields entirely for unchanged declarations.
    if (host.restartRequired === undefined || host.restartRequired === false)
      return host.restartScope === undefined && host.sessionSafety !== 'restart-required';
    return host.restartRequired === true && host.restartScope === 'open-sessions' &&
      (name === 'claude' || boot !== undefined);
  });
}

// A successful installer receipt predates later monitor writes. Recheck the
// actual declarations that must stay identical to the native release.
function checkedFile(file) {
  const st = fs.lstatSync(file);
  if (!st.isFile() || st.nlink !== 1 || st.size > 1024 * 1024 || fs.realpathSync(file) !== file)
    throw Error('Unsafe Brain file: ' + file);
  return fs.readFileSync(file);
}
const digest = bytes => createHash('sha256').update(bytes).digest('hex');

export function verifyBootFiles(active) {
  if (active !== '5.5.10') throw Error('Unqualified Brain declarations: ' + active);
  const root = path.join(codexBrainCache(), active);
  const claude = path.join(HOME_BASE, '.claude/plugins/cache/ruvnet-brain/ruvnet-brain', active);
  for (const [file, expected] of [
    [path.join(root,'.codex-plugin/plugin.json'),'bdea9015f4df55dcaf5d7a8c6fdf0f2de88b08211a5b05f06eed7b63ee8ac40b'],
    [path.join(root,'hooks/codex-hooks.json'),'54f6a1686a28b844fbd050210652af1cfde6d597d9766d946a3019dbde3f48f3'],
    [path.join(root,'hooks/hooks.json'),'c3f2a895c4218f63eac1b40ea950dda321f802e6bee16a836f148af0dfb2eb09'],
    [path.join(claude,'.claude-plugin/plugin.json'),'37d9048456cd3b86d84976eb755ca9d0545796d840adf7d7a0039b471bac0727'],
  ]) {
    if (digest(checkedFile(file)) !== expected)
      throw Error('Brain declaration drift: ' + file);
  }
}

const guardedSet = 'update-modules-10217de898625ae1676588befcca19fa0ba202a7787eedb5c8e590f2f92c60d8';
// Check the native 5.5.10 Brain-only registration without executing an updater
// or trusting file locations from a stale scheduler. OS activation is separate.
function inspectNightly() {
  const dir = path.join(cache, 'scheduler');
  const r = JSON.parse(checkedFile(path.join(dir, 'registration.json')));
  const runner = '859893c5393fa68f463812b2ef4effc4bdfea86b9f36a207c91bd0765e9473dd';
  const pairs = Object.keys(r.updateModules || {}).sort().map(name => [name, r.updateModules[name]?.sha256]);
  const fingerprint = digest(JSON.stringify(pairs));
  const guarded = fingerprint === '12ebe7eec651ad77bb99c87239db791e40a73b5aa15e3bcfa0d728c6a7cc570e';
  const modules = guarded
    ? guardedSet
    : 'update-modules-123c64570b34d7e73072fb95bca38cf877ec855ee21bb849996c844bec5600fa';
  if (r.schemaVersion !== 2 || r.kind !== 'ruvnet-brain-nightly-scheduler' || r.mode !== undefined ||
      r.identity !== 'com.ruvnet.brain-update' || r.packageTarget?.spec !== 'ruvnet-brain@latest' ||
      r.packageTarget.sha256 !== null || r.bundleTarget != null ||
      (!guarded && fingerprint !== '6ccb60490689b64ac579c2978a5f842b17e346ffd0b44c0dafd40dca8c8e2d88'))
    throw Error('Unqualified Brain nightly registration or module set');
  if (r.runnerSha256 !== runner || r.runnerPath !== path.join(dir, 'nightly-refresh-' + runner + '.mjs') ||
      digest(checkedFile(r.runnerPath)) !== runner) throw Error('Brain nightly runner drift');
  for (const [name, hash] of pairs) {
    const file = path.join(dir, modules, name);
    if (r.updateModules[name].path !== file || digest(checkedFile(file)) !== hash)
      throw Error('Brain nightly module drift: ' + name);
  }
  return { policy: guarded ? 'forward-only' : 'native', record: r };
}
export const verifyNightlyFiles = () => inspectNightly().policy;

// Brain #610. Only the native writer may replace a registration. Qualify
// its entire import closure and destination before loading any of its code.
function restoreNightlyGuard() {
  const source = path.join(HOME_BASE, '.claude/plugins/marketplaces/ruvnet-brain');
  const scripts = path.join(source, 'plugin/scripts'), runnerSource = path.join(source, 'bin/nightly-refresh.mjs');
  const options = { brainHome: cache, moduleSource: scripts, runnerSource };
  const { record, policy } = inspectNightly();
  if (policy !== 'native' || json(path.join(source, 'package.json')).version !== '5.5.10')
    throw Error('Brain nightly source or registration changed');
  const target = path.join(cache, 'scheduler', guardedSet);
  const present = file => fs.lstatSync(file, { throwIfNoEntry: false });
  if (present(target) && (!present(target).isDirectory() || fs.realpathSync(target) !== target))
    throw Error('Unsafe Brain nightly snapshot directory');
  const qualify = (file, hash) => {
    if (digest(checkedFile(file)) !== hash) throw Error('Unqualified Brain nightly source: ' + file);
  };
  const scheduler = path.join(scripts, 'nightly-scheduler.mjs'), locks = path.join(scripts, 'developer-update-lock.mjs');
  qualify(scheduler, 'ed60d5f699e10cf33034dd324e6e5e7f5b7ab406ac1c4073d7ca9962370d8a39');
  qualify(locks, '3f923c3ffe9163e032f1c21e35f098966dd8fffecda482b3eaebd4c0ab85fec3');
  qualify(runnerSource, record.runnerSha256);
  for (const [name, item] of Object.entries(record.updateModules)) {
    const hash = name === 'automatic-update.mjs'
      ? '01e0999e095c1b0a8bb597515da3e546d3027c7c057ae2a45b831fca291ce820' : item.sha256;
    qualify(path.join(scripts, name), hash);
    if (present(path.join(target, name))) qualify(path.join(target, name), hash);
  }
  const load = createRequire(import.meta.url);
  const { acquireDeveloperLock, sharedLockStatus } = load(locks);
  const { refreshNightlyModules, nightlyModuleCurrency, SCHEDULER_VISIBLE_FIELDS } = load(scheduler);
  if (sharedLockStatus(options).state !== 'idle' || process.env.RUVNET_DEVELOPER_UPDATE_TOKEN)
    throw Error('Brain developer update in progress');
  const lock = acquireDeveloperLock(options);
  try {
    if (lock.inherited || ['.update.lock', '.kb.refresh-run.lock', 'host-convergence.lock'].some(n => present(path.join(cache, n))) ||
        json(path.join(cache, 'active.json')).version !== '5.5.10' ||
        JSON.stringify(inspectNightly().record) !== JSON.stringify(record))
      throw Error('Brain update in progress or registration changed');
    const result = refreshNightlyModules(options);
    if (result.state !== 'refreshed') throw Error('Brain nightly refresh: ' + result.state);
    const after = inspectNightly().record;
    if (SCHEDULER_VISIBLE_FIELDS.some(k => JSON.stringify(record[k]) !== JSON.stringify(after[k])) ||
        nightlyModuleCurrency(options).state !== 'current')
      throw Error('Brain nightly registration readback failed');
  } finally { lock.release(); }
}

export function reconcileNightly(active, enabled, verify = verifyNightlyFiles, refresh = restoreNightlyGuard) {
  const policy = verify();
  if (!enabled || active !== '5.5.10' || policy !== 'native') return policy;
  refresh();
  if (verify() !== 'forward-only') throw Error('Brain nightly guard failed readback');
  return 'forward-only';
}

// A known newer installation is safe to retain only with its boot and
// scheduler evidence. An unguarded nightly could undo that very proof.
export function checkBrainRegistry(report) {
  const latest = report.registry['ruvnet-brain'];
  if (latest === report.brain) return;
  if (report.brain === '5.5.10' && report.boot === 'verified' && report.nightlyFiles === 'verified'
      && report.brainUpdatePolicy === 'forward-only' && version.test(latest) && isNewer(report.brain, latest)) {
    report.brainUpdate = { state: 'deferred', reason: 'installed version ahead of npm latest', latest, active: report.brain };
    return;
  }
  report.problems.push('ruvnet-brain latest ' + latest + ', installed ' + report.brain);
}

export function disposable(entry, versions) {
  if (entry.unsafe || entry.managedState || !/^[0-9a-f]{16}$/.test(entry.key)) return false;
  const names = entry.packages.map(p => p.name).sort().join(',');
  if (![cli, patch, 'ruflo', '@claude-flow/aidefence,ruflo'].includes(names)) return false;
  return entry.packages.some(p => version.test(p.version) && versions[p.name] && isNewer(versions[p.name], p.version));
}

// Only the two known, packaged metadata paths are admissible. Never descend
// through aliases or open a database while classifying an npm extraction.
export function containsState(root, rel = '') {
  for (const item of fs.readdirSync(path.join(root,rel), { withFileTypes: true })) {
    const file = path.join(rel,item.name);
    if (item.name === '.claude-flow' && /\/node_modules\/@ruvector\/graph-transformer(?:\/npm\/linux-x64-gnu)?\/\.claude-flow$/.test('/'+file)
        && item.isDirectory() && fs.readdirSync(path.join(root,file)).join() === '.trend-cache.json') continue;
    if (item.isFile() && file === 'node_modules/@claude-flow/cli/.claude/proven-config.signed.rvf') continue;
    if (/^(?:\.swarm|\.claude-flow|\.git|\.env)$|\.(?:sqlite3?|db|rvf)(?:-|$)/i.test(item.name)) return true;
    if (item.isDirectory() && containsState(root,file)) return true;
  }
  return false;
}

function removeObsolete(versions, run, npm, report) {
  const entries = inventory().filter(e => disposable(e, versions));
  if (!entries.length) return;
  if (path.join(run(npm, ['config', 'get', 'cache']).trim(), '_npx') !== NPX_ROOT ||
      fs.realpathSync(NPX_ROOT) !== NPX_ROOT) throw Error('npm cache root differs');
  for (const entry of entries) {
    const root = path.join(NPX_ROOT, entry.key);
    const before = fs.lstatSync(root);
    if (before.uid !== process.getuid() || !before.isDirectory() ||
        fs.readdirSync(root).sort().join(',') !== 'node_modules,package-lock.json,package.json' ||
        ['node_modules','package.json','package-lock.json'].some(n => fs.lstatSync(path.join(root,n)).isSymbolicLink()) ||
        Object.keys(json(path.join(root, 'package.json')).dependencies).length !== entry.packages.length ||
        containsState(root) || protectedCacheKeys(run).has(entry.key)) {
      report.problems.push('Retained referenced or non-disposable npm cache ' + entry.key); continue;
    }
    const current = inventory().find(e => e.key === entry.key);
    if (JSON.stringify(current) !== JSON.stringify(entry) || fs.lstatSync(root).ino !== before.ino)
      throw Error('Cache changed before removal ' + entry.key);
    run(npm, ['cache', 'npx', 'rm', entry.key]);
    if (fs.existsSync(root)) throw Error('npm retained ' + entry.key);
    report.removed.push(entry.key);
  }
}

function repairHost(report) {
  if (['.update.lock','developer-update.lock','host-convergence.lock'].some(n => fs.existsSync(path.join(cache,n))))
    throw Error('Brain update in progress');
  const state = readState(), files = [];
  for (const target of [brain, hooks]) {
    if (!state.pluginTargets.includes(target.NAME) && !(state.all && state.retired[target.NAME])) continue;
    const candidates = target.discover().filter(file => target === hooks ||
      file.endsWith('/bin/install.mjs') || file.endsWith('/scripts/codex-fresh-host-proof.mjs') ||
      file.endsWith('/scripts/automatic-update.mjs'));
    if (target === brain) {
      const policy = brain.preflight(candidates.filter(file => file.endsWith('/scripts/automatic-update.mjs')));
      if (!policy.ok) throw Error(policy.errors.join('; '));
    }
    const dirty = candidates.filter(file => !target.isPatched(read(file), file));
    if (!dirty.length) continue;
    const pre = target.preflight(candidates);
    if (!pre.ok) throw Error(pre.errors.join('; '));
    if (state.retired[target.NAME]) {
      const reason = reconsiderRetired();
      if (reason.errors || !readState().pluginTargets.includes(target.NAME)) throw Error(reason.log.join('; '));
    }
    files.push(...dirty);
  }
  if (!files.length) return;
  const desired = readState(), targets = desired.pluginTargets.filter(n => COMPOSE_TARGETS.includes(n));
  const writableSources = files.flatMap(f => [captureSourceWrite(f), captureSourceWrite(f + '.rsp-backup')]);
  const result = withProtectedMaintenance({ writableSources }, STABLE_DIR,
    () => applyComposed(targets, { files, cliTargets: desired.patchTargets }));
  report.repaired += result.patched;
  if (result.errors || result.incomplete || result.skipped ||
      files.some(f => !(f.endsWith('/hooks/hooks.json') ? hooks : brain).isPatched(read(f), f)))
    throw Error('Host repair incomplete: ' + result.log.join('; '));
}

export function checkSharedRuntime({ npm, manageClaude = false, codexMarketplace, firstInstalls, run = (file, args) => execFileSync(file, args, {
  encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore','pipe','pipe'],
  env: { ...process.env, PATH: path.dirname(process.execPath) + ':' + process.env.PATH },
}) }) {
  if (!path.isAbsolute(npm) || path.basename(npm) !== 'npm') throw Error('Expected an absolute npm path');
  const now = Date.now(), report = { at: new Date(now).toISOString(), removed: [], repaired: 0, problems: [] };
  const attempt = fn => { try { fn(); } catch (e) { report.problems.push(e.message.split('\n')[0].slice(0,500)); } };
  attempt(() => {
    const previous = fs.existsSync(receipt) && json(receipt).registry;
    if (previous && now >= previous.at && now - previous.at < 3600000) report.registry = previous;
    else {
      const registry = { at: now };
      for (const name of ['ruflo', cli, 'ruvnet-brain']) {
        const v = run(npm, ['view', name + '@latest', 'version', '--prefer-online']).trim();
        if (!version.test(v)) throw Error('Invalid npm version for ' + name);
        registry[name] = v;
      }
      report.registry = registry;
    }
  });
  if (codexMarketplace) attempt(() => {
    const previous = fs.existsSync(receipt) && json(receipt).codexUpstream;
    report.codexUpstream = previous && now >= previous.at && now - previous.at < 3600000
      ? previous : { at: now, revision: marketplaceHead() };
    if (report.codexUpstream.revision !== codexMarketplace.revision)
      report.problems.push('Codex Ruflo marketplace revision available for maintenance: ' + report.codexUpstream.revision);
  });
  return withPatchMutationLock(() => {
    if (codexMarketplace) attempt(() => {
      report.codexBundles = fs.existsSync(receipt) ? json(receipt).codexBundles ?? {} : {};
      report.codexMarketplace = manageCodexMarketplace(codexMarketplace, report.problems, undefined, {
        observe(homes) {
          attempt(() => { report.codexBundles = observeBundles(homes, report.codexBundles, report.problems, firstInstalls); });
        },
      });
      report.repaired += report.codexMarketplace.repaired;
    });
    attempt(() => {
      const v = json(path.join(modules,'ruflo/package.json')).version;
      report.ruflo = v;
      if (!qualifiedOwnerVersion(v) || v !== json(path.join(modules,cli,'package.json')).version ||
          fs.existsSync(path.join(modules,'ruflo/node_modules',cli)) ||
          fs.realpathSync(path.join(prefix,'bin/ruflo')) !== path.join(modules,'ruflo/bin/ruflo.js'))
        throw Error('Unqualified Ruflo wrapper or CLI version');
      for (const [file, hash] of Object.entries(paired))
        if (readAnchorSource(path.join(modules,cli,'dist/src',file)).sha256 !== hash)
          throw Error('Ruflo owner bundle drift: ' + file);
      report.ownerBundle = 'verified';
      if (manageClaude) attempt(() => {
        const wrapper = path.join(modules, 'ruflo/bin/ruflo.js');
        if (fs.realpathSync(path.join(HOME_BASE,'.local/bin/ruflo')) !== wrapper ||
            readAnchorSource(wrapper).sha256 !== '0c7c95627029df1a9b7cef2f1d892262446b289b390205205289bcf9cad74ca3' ||
            readAnchorSource(cliBin).sha256 !== 'c9dfb903a66725d727eb5c80ee82882f8c162cf6aa6aec376a38bbe98ab924fc')
          throw Error('Unqualified Claude Ruflo launcher');
        fs.accessSync(wrapper, fs.constants.X_OK);
        fs.accessSync(cliBin, fs.constants.X_OK);
        report.claudeRoutes = manageClaudeRoutes(profileBase, report.problems);
        report.repaired += report.claudeRoutes.repaired;
      });
      for (const root of GLOBAL_ROOTS) for (const name of ['ruflo', cli, 'ruflo/node_modules/' + cli]) {
        const file = path.join(root,name,'package.json');
        if (fs.existsSync(file) && json(file).version !== v) report.problems.push('Other Ruflo version at ' + file);
      }
      removeObsolete({ ruflo: v, [cli]: v, [patch]: currentVersion() }, run, npm, report);
    });
    attempt(() => { report.alternateBundleDrift = checkAlternateBundles(); });
    let hostReady = false;
    attempt(() => {
      repairHost(report);
      hostReady = readState().pluginTargets.includes(brain.NAME);
    });
    attempt(() => {
      report.brain = json(path.join(cache,'active.json')).version;
      if (!checkBoot(report.brain, json(path.join(cache,'host-convergence.json')))) throw Error('Brain boot proof pending');
      verifyBootFiles(report.brain);
      report.boot = 'verified';
    });
    attempt(() => {
      report.brainUpdatePolicy = reconcileNightly(report.brain, hostReady);
      report.nightlyFiles = 'verified';
    });
    if (report.registry) checkBrainRegistry(report);
    if (report.registry) for (const [name,v] of [['ruflo',report.ruflo],[cli,report.ruflo]])
      if (report.registry[name] !== v) report.problems.push(name + ' latest ' + report.registry[name] + ', installed ' + v);
    const tmp = receipt + '.' + process.pid;
    fs.writeFileSync(tmp, JSON.stringify(report,null,2) + '\n', { flag:'wx', mode:0o600 });
    fs.renameSync(tmp, receipt);
    return report;
  });
}
