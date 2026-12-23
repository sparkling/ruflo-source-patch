import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'rsp-market-')));
process.env.RUFLO_SOURCE_PATCH_HOME = home;
const { manageCodexMarketplace, catalogDigest } = await import('../lib/cwd/codex-marketplace.mjs');
const { requireIdle, stage, activate } = await import('../lib/cwd/codex-catalog-release.mjs');
const profiles = path.join(home, 'accounts');
const config = path.join(home, '.codex/config.toml');
const account = n => path.join(profiles, n+'9049090-c736-4169-b3d5-4df1ccbaeb10/home/config.toml');
const revision = '9'.repeat(40);
const catalog = path.join(home, '.ruflo-source-patch/codex-catalogs', revision);
const source = '[marketplaces.ruflo]\nsource_type = "git"\nsource = "https://github.com/ruvnet/ruflo.git"\nref = "HEAD"\nsparse_paths = [".claude-plugin", "plugins"]\n';
const other = '[hooks.state."example"]\ntrusted_hash = "no change"\n';
const put = (file, body) => {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  fs.writeFileSync(file, body, { mode: 0o600 });
};
const read = f => fs.readFileSync(f, 'utf8');
try {
  const manifest = path.join(catalog, '.claude-plugin/marketplace.json');
  const plugin = path.join(catalog, 'plugins/ruflo-core/.claude-plugin/plugin.json');
  put(manifest, '{"name":"ruflo","plugins":[{"name":"ruflo-core","source":"./plugins/ruflo-core"}]}');
  put(plugin, '{"name":"ruflo-core","version":"0.3.1"}');
  const pin = { revision, digest: catalogDigest(catalog) };
  const run = (problems = []) => manageCodexMarketplace(pin, problems, profiles);
  put(config, source + other);
  put(account(1), source.replace('HEAD','main') + other);
  fs.chmodSync(account(1),0o664);
  put(account(2), other);
  const old = path.join(home,'.codex/plugins/cache/ruflo/ruflo-core/0.3.0/hooks/hooks.json');
  const now = old.replace('0.3.0','0.3.1');
  put(old,'previous'); put(now,'current');
  const snapshot = f => fs.statSync(f).ino;
  const prior = [old,now].map(snapshot);
  const plan = manageCodexMarketplace(pin,[],profiles,{dryRun:true});
  assert.equal(plan.pending,2);
  assert.equal(read(config),source+other);
  const expected = '[marketplaces.ruflo]\nsource_type = "local"\nsource = ' + JSON.stringify(catalog) + '\n' + other;
  assert.equal(run().repaired,2);
  for (const f of [config,account(1)]) assert.equal(read(f), expected);
  assert.equal(read(account(2)),other);
  const inode = snapshot(config);
  assert.equal(run().repaired,0);
  assert.equal(snapshot(config),inode);
  assert.deepEqual([old,now].map(snapshot),prior);
  put(account(3),source);
  put(account(4),source.replace('ruvnet','foreign'));
  put(account(5),source + source);
  put(account(6),'text = """\n' + source + '"""\n');
  put(account(7),source); fs.unlinkSync(account(7)); fs.symlinkSync(config,account(7));
  put(account(8),source); fs.linkSync(account(8),path.join(home,'linked'));
  const problems=[];
  const result = run(problems);
  assert.equal(result.repaired,1);
  assert.equal(result.failed,5);
  assert.equal(problems.length,5);
  assert.equal(read(account(8)),source);
  put(plugin, '{"name":"ruflo-core","version":"0.3.2"}');
  put(config,source);
  assert.throws(run,/digest/);
  assert.equal(read(config),source);
  assert.throws(()=>manageCodexMarketplace({...pin,revision:'../etc'},[],profiles),/pin/);
  requireIdle('Ss node\nZs codex\nZ+ /usr/local/bin/codex\nZ codex-app-serve\n');
  for (const row of ['S codex', 'Sl+ /usr/local/bin/codex', 'R codex-app-serve',
    'T codex-exec', 'D codex-code-mode-host', '? codex', 'Zunknown codex',
    'S /Applications/Some App/bin/codex', 'codex', 'S']) {
    assert.throws(() => requireIdle('Zs codex\n' + row + '\n'), {code:'RSP_CODEX_BUSY'}, row);
  }
  assert.throws(() => requireIdle('  \n'), {code:'RSP_CODEX_BUSY'});
  requireIdle('S node\nSs sshd\n');
  const repo = path.join(home,'.codex/.tmp/marketplaces/ruflo');
  const git = (...args)=>execFileSync('git',['-C',repo,...args],{encoding:'utf8'}).trim();
  put(path.join(repo,'.claude-plugin/marketplace.json'),read(manifest));
  const file = path.join(repo,'plugins/ruflo-core/.claude-plugin/plugin.json');
  put(file,read(plugin));
  put(path.join(repo,'docs/unrelated.svg'),'absent in the sparse checkout');
  git('init','-q');
  git('remote','add','origin','https://github.com/ruvnet/ruflo.git');
  git('add','.');
  const commit = () => git('-c','user.name=fixture','-c','user.email=fixture@example.invalid',
    '-c','commit.gpgsign=false','-c','core.hooksPath=/dev/null','commit','-am','fixture');
  commit();
  const oid = git('rev-parse','HEAD:docs/unrelated.svg');
  const blob = path.join(repo,'.git/objects',oid.slice(0,2),oid.slice(2));
  const parked = path.join(home,'outside-sparse-checkout');
  fs.renameSync(blob,parked);
  const trace = path.join(home,'archive.trace');
  const oldTrace = process.env.GIT_TRACE;
  process.env.GIT_TRACE = trace;
  let wrong;
  try { wrong = stage(repo,git('rev-parse','HEAD')); }
  finally {
    fs.renameSync(parked,blob);
    if (oldTrace === undefined) delete process.env.GIT_TRACE;
    else process.env.GIT_TRACE = oldTrace;
  }
  assert.match(read(trace),/archive .*:plugins\b/);
  assert.match(read(trace),/archive .*:\.claude-plugin\b/);
  const settings = path.join(home,'.ruflo-source-patch/package-maintenance.json');
  put(settings,JSON.stringify({enabled:true,runtimeMode:'shared-only',other:true}));
  assert.throws(()=>activate(wrong,'--enroll'),/would change/);
  assert.equal(read(config),source);
  put(file,'{"name":"ruflo-core","version":"0.3.1"}');
  commit();
  const correct = stage(repo,git('rev-parse','HEAD'));
  assert.equal(activate(correct,'--enroll').repaired,1);
  assert.ok(read(config).includes(correct.revision));
  assert.deepEqual(JSON.parse(read(settings)),{enabled:true,runtimeMode:'shared-only',other:true,codexMarketplace:correct});
  assert.equal(manageCodexMarketplace(wrong,[]).failed,1);
  assert.equal(activate(correct,'--enroll').verified,1);
  assert.deepEqual([old,now].map(snapshot),prior);
  const { observeBundles } = await import('../lib/cwd/codex-marketplace.mjs');
  const { writeIfChanged, restoreFromBackup, resolvePristine } = await import('../lib/pristine.mjs');
  // Hold the process cut deterministic, including on CI with no real Codex.
  const { default: child } = await import('node:child_process');
  const { syncBuiltinESMExports } = await import('node:module');
  const original = child.execFileSync;
  let processes = 'S node\nZs codex\nSl codex\n';
  child.execFileSync = (exe,...args) => exe === '/bin/ps' ? processes : original(exe,...args);
  syncBuiltinESMExports();
  try {
    const before = observeBundles([path.join(home,'.codex')], {}, []);
    assert.equal(Object.keys(before).length,2);
    const alias=path.join(home,'alias'), aliasCache=path.join(alias,'plugins/cache');
    fs.mkdirSync(aliasCache,{recursive:true});
    fs.symlinkSync(path.join(home,'.codex/plugins/cache/ruflo'),path.join(aliasCache,'ruflo'));
    assert.deepEqual(observeBundles([alias,path.join(home,'.codex')],{},[]),before);
    assert.throws(()=>writeIfChanged(now.replace('/.codex/','/alias/'),'edit'),/Codex still running/);
    fs.symlinkSync(plugin,now+'.link');
    assert.throws(()=>observeBundles([alias],before,[]),/Unsafe/);
    fs.unlinkSync(now+'.link');
    assert.equal(writeIfChanged(now,'current'),false);
    assert.throws(()=>writeIfChanged(now,'edit'),/Codex still running/);
    assert.throws(()=>resolvePristine(old,s=>s+'-edit'),/Codex still running/);
    assert.equal(fs.existsSync(old+'.rsp-backup'),false);
    put(old+'.rsp-backup',read(old));
    assert.throws(()=>restoreFromBackup(old),/Codex still running/);
    assert.ok(fs.existsSync(old+'.rsp-backup'));
    const changes=[];
    const sample = () => observeBundles([path.join(home,'.codex')],before,changes);
    assert.deepEqual(sample(),before);
    assert.match(changes.pop(),/changed.*0\.3\.0/);
    fs.unlinkSync(old+'.rsp-backup');
    put(now,'external edit');
    assert.deepEqual(sample(),before);
    assert.match(changes.pop(),/changed.*0\.3\.1/);
    fs.unlinkSync(now);
    fs.rmSync(path.dirname(path.dirname(now)),{recursive:true});
    assert.deepEqual(sample(),before);
    assert.match(changes.pop(),/missing.*0\.3\.1/);
    put(now,'current');
    assert.deepEqual(sample(),before);
    assert.deepEqual(changes,[]);
    const emptyDir = path.join(path.dirname(now),'new');
    fs.mkdirSync(emptyDir);
    assert.deepEqual(sample(),before);
    assert.match(changes.pop(),/changed.*0\.3\.1/);
    fs.rmdirSync(emptyDir);
    const otherCache=now.replace('/.codex/','/.claude/');
    put(otherCache,'old'); assert.equal(writeIfChanged(otherCache,'new'),true);
    const markets = ['.tmp', 'plugins'].map(dir => path.join(home, '.codex', dir, 'marketplaces/ruflo/plugins/ruflo-core'));
    const hooks = markets.map(root => path.join(root, 'scripts/ruflo-hook.cjs'));
    for (const hook of hooks) {
      put(hook, 'original');
      assert.equal(writeIfChanged(hook, 'original'), false);
      const sibling = hook.replace('/.codex/', '/.claude/');
      put(sibling, 'old');
      assert.equal(writeIfChanged(sibling, 'new'), true);
    }
    const override = process.env.RSP_RUFLO_CODEX_MARKETPLACE;
    const custom = path.join(home, 'custom-ruflo');
    try {
      process.env.RSP_RUFLO_CODEX_MARKETPLACE = custom;
      const hook = path.join(custom, 'plugins/ruflo-core/scripts/ruflo-hook.cjs');
      put(hook, 'original');
      assert.throws(() => writeIfChanged(hook,'edit'), {code:'RSP_CODEX_BUSY'});
      assert.equal(read(hook), 'original');
      const adjacent = path.join(custom + '-other', 'plugins/ruflo-core/scripts/ruflo-hook.cjs');
      put(adjacent, 'old');
      assert.equal(writeIfChanged(adjacent, 'new'), true);
    } finally {
      if (override === undefined) delete process.env.RSP_RUFLO_CODEX_MARKETPLACE;
      else process.env.RSP_RUFLO_CODEX_MARKETPLACE = override;
    }
    for (const key of ['RSP_CODEX_HOME', 'CODEX_HOME']) {
      const previous = process.env[key];
      const profile = path.join(profiles, key);
      const hook = path.join(profile, '.tmp/marketplaces/ruflo/plugins/ruflo-core/scripts/ruflo-hook.cjs');
      put(hook, 'original');
      try {
        process.env[key] = profile;
        assert.throws(() => resolvePristine(hook, s => s + '-edit'), { code: 'RSP_CODEX_BUSY' });
        assert(!fs.existsSync(hook + '.rsp-backup'));
        put(hook + '.rsp-backup', 'original');
        assert.throws(() => restoreFromBackup(hook), { code: 'RSP_CODEX_BUSY' });
        assert.equal(read(hook + '.rsp-backup'), 'original');
      } finally {
        if (previous === undefined) delete process.env[key];
        else process.env[key] = previous;
      }
    }
    // A reader can start during staging, after the first process check.
    for (const target of [now, ...hooks].flatMap(f => [f, f+'.rsp-backup'])) {
      processes = 'S node\nZs codex\n';
      const sync = fs.fsyncSync;
      fs.fsyncSync = fd => { sync(fd); processes = 'Sl codex\n'; };
      try { assert.throws(() => writeIfChanged(target,'edit'), {code:'RSP_CODEX_BUSY'}); }
      finally { fs.fsyncSync = sync; }
      assert.equal(processes, 'Sl codex\n');
      assert.equal(read(now), 'current');
      assert.equal(fs.existsSync(now+'.rsp-backup'), false);
      for (const hook of hooks) {
        assert.equal(read(hook), 'original');
        assert(!fs.existsSync(hook+'.rsp-backup'));
      }
      assert.deepEqual(sample(),before);
      assert.deepEqual(changes,[]);
    }
    processes = 'S node\nZs codex\n';
    assert.equal(writeIfChanged(now,'edit'),true);
    assert.notDeepEqual(sample(),before);
    assert.deepEqual(changes,[]);
    const root=path.dirname(path.dirname(now));
    put(path.join(root,'.claude-plugin/plugin.json'),read(file));
    put(path.join(root,'commands/ruflo-status.md'),'---\ndescription: Status\n---\n$ARGUMENTS\ndoctor status doctor --fix');
    process.env.RSP_CODEX_HOME=path.join(home,'.codex');
    const skills=await import('../lib/codex-skills/patcher.mjs');
    const spawn=child.spawnSync;
    child.spawnSync=()=>({status:0,stdout:JSON.stringify({installed:[{
      pluginId:'ruflo-core@ruflo',installed:true,enabled:true,name:'ruflo-core',
      marketplaceName:'ruflo',version:'0.3.1',source:{path:root},
    }]})});
    syncBuiltinESMExports();
    try {
      processes='S codex\n';
      const frozen=observeBundles([alias],{},[]);
      assert.match(skills.apply('ruflo-codex-skills').log.join(' '),/Codex still running/);
      assert.equal(fs.existsSync(path.join(root,'skills')),false);
      assert.deepEqual(observeBundles([alias],{},[]),frozen);
      processes='S node\n';
      assert.equal(skills.apply('ruflo-codex-skills').patched,1);
      const added=observeBundles([alias],{},[]);
      processes='S codex\n';
      assert.match(skills.restore('ruflo-codex-skills').log.join(' '),/Codex still running/);
      assert.deepEqual(observeBundles([alias],{},[]),added);
      assert.equal(skills.status('ruflo-codex-skills').patched,1);
    } finally { child.spawnSync=spawn; syncBuiltinESMExports(); }
  } finally { child.execFileSync=original; syncBuiltinESMExports(); }
  console.log('PASS Codex marketplace default, profiles, no cache eviction, idempotence, unsafe sources and drift');
} finally { fs.rmSync(home,{recursive:true,force:true}); }
