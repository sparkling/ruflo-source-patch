import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const sandbox = fs.realpathSync(process.argv[2]);
process.env.RUFLO_SOURCE_PATCH_HOME = path.join(sandbox, 'home');
const api = await import('../lib/cwd/user-monitor.mjs');
const { scheduledComposition, monitorScratch, monitorEnvironment } = await import('../lib/cwd/monitor.mjs');
{
  const home = path.join(sandbox, 'private-scratch');
  const root = path.join(home, '.rsp');
  fs.mkdirSync(root, { recursive: true, mode: 0o700 });
  if (!/^\/(?:private\/)?tmp(?:\/|$)/.test(home)) {
    const first = monitorScratch(home), second = monitorScratch(home);
    assert.equal(path.dirname(first), root);
    assert.notEqual(first, second);
    const defaults = {};
    monitorEnvironment(first, defaults);
    assert.deepEqual(defaults, { TMPDIR: first, TMP: first, TEMP: first, NODE_DISABLE_COMPILE_CACHE: '1' });
    const explicit = { NODE_COMPILE_CACHE: second };
    monitorEnvironment(first, explicit);
    assert.equal(explicit.NODE_COMPILE_CACHE, second);
    assert.equal(explicit.NODE_DISABLE_COMPILE_CACHE, undefined);
    fs.rmdirSync(first);
    fs.rmdirSync(second);
  }
  fs.chmodSync(root, 0o755);
  assert.throws(() => monitorScratch(home), /private disk/);
  fs.rmdirSync(root);
  fs.symlinkSync(home, root);
  assert.throws(() => monitorScratch(home), /private disk/);
  fs.unlinkSync(root);
}
{
  const seen = [];
  const harness = { compose() { seen.push('compose'); return { patched: 0, incomplete: 2, errors: 0 }; },
    report(values) { seen.push(values); }, append(values) { seen.push(values); }, log() {} };
  const shared = { problems: ['inventory finding'] };
  assert.equal(scheduledComposition({ runtimeMode: 'shared-only' }, shared, harness), 1);
  assert.deepEqual(seen.splice(0), [['inventory finding']]);
  assert.equal(scheduledComposition({ runtimeMode: 'shared-only', composeInstalled: true }, shared, harness), 1);
  assert.deepEqual(seen.splice(0), ['compose', ['inventory finding']]);
  assert.equal(scheduledComposition({ runtimeMode: 'shared-and-normal' }, shared, harness), 1);
  assert.deepEqual(seen.splice(0), ['compose', ['inventory finding']]);
  assert.throws(() => scheduledComposition({ runtimeMode: 'shared-only', composeInstalled: 'yes' }, shared, harness));
  assert.equal(scheduledComposition({ runtimeMode: 'shared-only', composeInstalled: true }, { problems: [] },
    { ...harness, compose() { return { patched: 1, incomplete: 0, errors: 0 }; } }), 0);
  const advisory = { problems: ['ruflo latest 3.88.1, installed 3.88.0'], ownerBundle: 'verified',
    ruflo: '3.88.0', registry: { ruflo: '3.88.1' } };
  const policy = { runtimeMode: 'shared-only', composeInstalled: true };
  const clean = { ...harness, compose: () => ({ patched: 0, incomplete: 0, errors: 0 }) };
  const deferred = { ...harness,
    compose: () => ({ patched: 0, incomplete: 13, errors: 13, deferred: true }) };
  for (const [config, inventory] of [[undefined, undefined], [{ runtimeMode: 'shared-and-normal' }, advisory], [policy, advisory]]) {
    assert.equal(scheduledComposition(config, inventory, clean), 0);
    for (const flag of ['incomplete', 'errors', 'skipped']) {
      const failed = { ...clean, compose: () => ({ ...clean.compose(), [flag]: 1 }) };
      assert.equal(scheduledComposition(config, inventory, failed), 1, flag);
    }
  }
  assert.equal(scheduledComposition(policy, advisory, clean), 0);
  assert.deepEqual(seen.at(-1), advisory.problems);
  assert.equal(scheduledComposition(policy, { ...advisory, ownerBundle: undefined }, clean), 1);
  assert.equal(scheduledComposition(policy, { ...advisory, problems: [...advisory.problems, 'boot pending'] }, clean), 1);
  assert.equal(scheduledComposition(policy, advisory, harness), 1);
  assert.equal(scheduledComposition(policy, { problems: [] }, deferred), 75,
    'Codex-busy deferral uses EX_TEMPFAIL for the systemd success mapping');
}
const files = [api.USER_SERVICE, api.USER_TIMER].map(name => path.join(api.USER_UNIT_DIR, name));
const options = { node: '/opt/node $x%y/bin/node', script: '/private tmp/monitor.mjs',
  stderr: path.join(sandbox, 'monitor log'), secs: 300, searchPath: '/usr/bin:/bin' };
let active = false;
let dropIns = '';
let failRestart = false;
const calls = [];
function run(command, args) {
  assert.equal(command, 'systemctl');
  assert.equal(args[0], '--user');
  calls.push(args);
  if (args.includes('--property=Version')) return '255';
  if (args[1] === 'show') {
    const file = path.join(api.USER_UNIT_DIR, args[2]);
    if (!fs.existsSync(file)) return 'LoadState=not-found\n';
    return `LoadState=loaded\nActiveState=${active ? 'active' : 'inactive'}\nSubState=${active ? 'waiting' : 'dead'}\nFragmentPath=${file}\nDropInPaths=${dropIns}\nNeedDaemonReload=no\nUnitFileState=enabled\n`;
  }
  if (args[1] === 'restart') {
    assert.equal(args[2], api.USER_TIMER, 'never restart the in-flight monitor service');
    if (failRestart) throw new Error('fixture timer activation failed');
    active = true;
  }
  if (args[1] === 'disable') active = false;
  return '';
}
assert.equal(api.userManagerAvailable(run), true);
assert.equal(api.userManagerAvailable(() => { throw new Error('no user bus'); }), false);
const bodies = api.userMonitorUnits(options);
assert.match(bodies.timer, /OnActiveSec=300s\nOnUnitInactiveSec=300s/);
assert.doesNotMatch(bodies.timer, /OnBootSec|OnStartupSec/);
assert.match(bodies.service, /TimeoutStartSec=0/);
assert.match(bodies.service, /SuccessExitStatus=75/);
assert.doesNotMatch(bodies.service, /ExecStop|KillMode|Restart=/);
assert.equal(api.installUserMonitor(options, run).ok, true);
assert.deepEqual(api.recordedUserCommand(), { node: options.node, script: options.script });
assert.equal(api.userMonitorState(run).loaded, true);
assert.ok(calls.every(args => !args.includes('unmask') && !args.includes('cron.service')));
assert.ok(calls.filter(args => ['enable', 'restart'].includes(args[1])).every(args => args[2] === api.USER_TIMER));
assert.equal(api.installUserMonitor(options, run).ok, true, 'repeat installation remains scoped');
dropIns = '/unreviewed/extra.conf';
assert.equal(api.userMonitorState(run).loaded, null);
const before = files.map(file => fs.readFileSync(file));
const beforeCalls = calls.length;
assert.equal(api.installUserMonitor(options, run).ok, false);
assert.deepEqual(files.map(file => fs.readFileSync(file)), before);
assert.ok(calls.slice(beforeCalls).every(args => args[1] === 'show'));
const removalCalls = calls.length;
assert.equal(api.uninstallUserMonitor(run).removed, false);
assert.ok(calls.slice(removalCalls).every(args => args[1] === 'show'));
assert.ok(files.every(file => fs.existsSync(file)));
dropIns = '';
failRestart = true;
assert.match(api.installUserMonitor(options, run).why, /activation failed/);
failRestart = false;
assert.equal(api.uninstallUserMonitor(run).removed, true);
assert.ok(files.every(file => !fs.existsSync(file)));
assert.ok(calls.filter(args => args[1] === 'disable').every(args => args.at(-1) === api.USER_TIMER));
fs.writeFileSync(files[0], '# an unrelated owner\n');
assert.equal(api.installUserMonitor(options, run).ok, false);
assert.equal(fs.readFileSync(files[0], 'utf8'), '# an unrelated owner\n');
fs.rmSync(files[0]);
fs.symlinkSync('/dev/null', files[1]);
assert.equal(api.installUserMonitor(options, run).ok, false);
assert.ok(fs.lstatSync(files[1]).isSymbolicLink());
for (const bad of [{ ...options, secs: 1 }, { ...options, script: '/tmp/a\nExecStart=/bin/false' },
  { ...options, node: 'relative' }, { ...options, searchPath: '/bin\nEnvironment=TOKEN=x' }]) {
  assert.throws(() => api.userMonitorUnits(bad));
}
const childHome = path.join(sandbox, 'integration-home');
const child = spawnSync(process.execPath, ['--input-type=module'], {
  encoding: 'utf8', env: { ...process.env, RUFLO_SOURCE_PATCH_HOME: childHome,
    RUFLO_NPX_ROOT: path.join(sandbox, 'npx'), RUFLO_GLOBAL_ROOT: path.join(sandbox, 'global') },
  input: `
    import assert from 'node:assert/strict';
    import fs from 'node:fs'; import path from 'node:path';
    import cp from 'node:child_process'; import { syncBuiltinESMExports } from 'node:module';
    Object.defineProperty(process, 'platform', { value: 'linux' });
    const home = process.env.RUFLO_SOURCE_PATCH_HOME;
    const root = path.join(home, '.ruflo-source-patch');
    const script = path.join(root, 'lib/cwd/monitor-run.mjs');
    const meta = path.join(root, 'monitor.json');
    const units = path.join(home, '.config/systemd/user');
    fs.mkdirSync(path.dirname(script), { recursive: true }); fs.writeFileSync(script, '// inert');
    const oldMeta = JSON.stringify({ scheduler: 'cron', node: process.execPath, script, intervalSec: 300 });
    fs.writeFileSync(meta, oldMeta);
    const otherJob = '30 3 * * * native-brain-job';
    const oldCron = otherJob + '\\n*/5 * * * * node old-monitor # ruflo-source-patch monitor\\n';
    let cron = oldCron, readFailure = false;
    const calls = [];
    cp.execFileSync = (cmd, args, opts) => {
      calls.push([cmd, ...args]);
      if (cmd === 'crontab' && args[0] === '-l') {
        if (readFailure) throw new Error('fixture crontab read denied'); return cron;
      }
      if (cmd === 'crontab' && args[0] === '-') { cron = opts.input; return ''; }
      if (cmd === process.execPath) return 'v24.14.1';
      assert.equal(cmd, 'systemctl'); assert.equal(args[0], '--user');
      if (args.includes('--property=Version')) return '255';
      if (args[1] === 'show') {
        const file = path.join(units, args[2]);
        return fs.existsSync(file) ? 'LoadState=loaded\\nActiveState=active\\nSubState=waiting\\nNeedDaemonReload=no\\nUnitFileState=enabled\\nFragmentPath=' + file + '\\nDropInPaths=\\n' : 'LoadState=not-found\\n';
      }
      assert.ok(['daemon-reload', 'enable', 'restart', 'disable'].includes(args[1]));
      assert.ok(!args.includes('ruflo-source-patch-monitor.service')); return '';
    };
    syncBuiltinESMExports(); delete process.env.RSP_NO_LAUNCHCTL;
    const mon = await import(${JSON.stringify(new URL('../lib/cwd/monitor.mjs', import.meta.url).href)});
    fs.mkdirSync(units, { recursive: true });
    const service = path.join(units, 'ruflo-source-patch-monitor.service');
    fs.writeFileSync(service, '# another owner');
    assert.equal(mon.installMonitor().ok, false);
    assert.equal(fs.readFileSync(meta, 'utf8'), oldMeta); assert.equal(cron, oldCron);
    fs.rmSync(service);
    const rename = fs.renameSync;
    fs.renameSync = (a,b) => { if (b === meta) throw new Error('fixture metadata failure'); return rename(a,b); };
    assert.match(mon.installMonitor().why, /ownership metadata failed/);
    assert.equal(fs.readFileSync(meta, 'utf8'), oldMeta); assert.equal(cron, oldCron);
    fs.renameSync = rename;
    assert.equal(mon.installMonitor().ok, true);
    assert.equal(JSON.parse(fs.readFileSync(meta)).scheduler, 'systemd-user');
    assert.equal(cron.trim(), otherJob); assert.equal(mon.monitorScheduled().scheduled, true);
    readFailure = true;
    assert.match(mon.uninstallMonitor().why, /read denied/); assert.ok(fs.existsSync(meta));
    readFailure = false;
    assert.equal(mon.uninstallMonitor().removed, true);
    assert.equal(cron.trim(), otherJob); assert.equal(fs.existsSync(meta), false);
    assert.ok(!calls.some(call => call.includes('unmask') || call.includes('cron.service')));
  `,
});
assert.equal(child.status, 0, child.stderr || child.stdout);
console.log('PASS native user timer install/readback/failure/ownership/mask/removal; no system scheduler or live service operations');
