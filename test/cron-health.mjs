import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const sandbox = fs.realpathSync(process.argv[2]);
process.env.RUFLO_SOURCE_PATCH_HOME = path.join(sandbox, 'home');
process.env.RUFLO_NPX_ROOT = path.join(sandbox, 'npx');
process.env.RUFLO_GLOBAL_ROOT = path.join(sandbox, 'global');
const { cronServiceState, readCrontab } = await import('../lib/cwd/cron-health.mjs');
const { monitorHealthProblems, monitorHealth } = await import('../lib/cwd/health.mjs');
const { MONITOR_META_PATH, HEARTBEAT_PATH } = await import('../lib/cwd/paths.mjs');
const unit = (name, load, active, sub, pid) =>
  `Id=${name}\nLoadState=${load}\nActiveState=${active}\nSubState=${sub}\nMainPID=${pid}\n`;
const masked = unit('cron.service', 'masked', 'inactive', 'dead', 0);
const missing = unit('crond.service', 'not-found', 'inactive', 'dead', 0);
assert.deepEqual(cronServiceState(() => `${masked}\n${missing}`),
  { state: 'stopped', reason: 'cron.service is masked/inactive' });
assert.equal(cronServiceState(() => unit('cron.service', 'loaded', 'active', 'running', 123)).state, 'running');
assert.equal(cronServiceState(() => `${masked}\n${unit('crond.service', 'loaded', 'active', 'running', 321)}`).state, 'running');
assert.equal(cronServiceState(() => unit('cron.service', 'loaded', 'active', 'exited', 0)).state, 'unknown');
assert.equal(cronServiceState(() => { throw new Error('no system bus'); }).state, 'unknown');
assert.equal(cronServiceState(() => '').state, 'unknown');
assert.equal(readCrontab(() => '0 3 * * * backup\n'), '0 3 * * * backup\n');
assert.equal(readCrontab(() => { throw Object.assign(new Error('none'), { status: 1, stderr: 'no crontab for fixture\n' }); }), '');
assert.throws(() => readCrontab(() => { throw new Error('permission denied'); }), /cannot read existing crontab/);
fs.mkdirSync(path.dirname(MONITOR_META_PATH), { recursive: true });
fs.writeFileSync(MONITOR_META_PATH, JSON.stringify({ script: fileURLToPath(import.meta.url), node: process.execPath, intervalSec: 300 }));
assert.ok(monitorHealthProblems(Date.now(), () => false).some(line => line.includes('NOT loaded')));
assert.ok(monitorHealthProblems(Date.now(), () => null).some(line => line.includes('unverified')));
assert.ok(monitorHealthProblems(Date.now(), () => ({ loaded: false, reason: 'cron.service is masked/inactive' }))
  .some(line => line.includes('masked/inactive')));
assert.deepEqual(monitorHealthProblems(Date.now(), () => true, 'darwin'), []);
for (const probe of [() => null, () => true, () => ({ loaded: false, reason: 'cron.service is masked/inactive' })]) {
  const health = monitorHealth({ probeLoaded: probe, platform: 'linux' });
  assert.ok(health.problems.length);
  assert.equal(health.recoverable, false, 'scheduler uncertainty must not rewrite a crontab on every prompt');
}
assert.equal(monitorHealth({ probeLoaded: () => false, platform: 'linux' }).recoverable, true);
const validMeta = fs.readFileSync(MONITOR_META_PATH, 'utf8');
fs.writeFileSync(MONITOR_META_PATH, JSON.stringify({ ...JSON.parse(validMeta), node: '/missing/node' }));
assert.equal(monitorHealth({ probeLoaded: () => true, platform: 'linux' }).recoverable, true);
assert.equal(monitorHealth({ probeLoaded: () => null, platform: 'linux' }).recoverable, false);
fs.writeFileSync(MONITOR_META_PATH, validMeta);
fs.writeFileSync(HEARTBEAT_PATH, 'current tick');
assert.deepEqual(monitorHealth({ probeLoaded: () => { throw new Error('fresh tick must not probe'); }, platform: 'linux' }),
  { problems: [], recoverable: false });
const afterManualRun = monitorHealth({ verifyScheduler: true, platform: 'linux',
  probeLoaded: () => ({ loaded: false, reason: 'cron.service is masked/inactive' }) });
assert.ok(afterManualRun.problems.some(line => line.includes('masked/inactive')));
assert.equal(afterManualRun.recoverable, false);
// Exercise the real Linux default probe and notifier together. Replace only OS
// commands in an isolated child; no real cron or installed runtime is touched.
fs.rmSync(HEARTBEAT_PATH);
for (const output of [masked, '', unit('cron.service', 'loaded', 'active', 'running', 123)]) {
  const audit = path.join(sandbox, 'cron-writes.json');
  const child = spawnSync(process.execPath, ['--input-type=module'], {
    encoding: 'utf8', env: { ...process.env, RSP_NO_MONITOR_RECOVER: '' },
    input: `
      import cp from 'node:child_process';
      import fs from 'node:fs';
      import { syncBuiltinESMExports } from 'node:module';
      Object.defineProperty(process, 'platform', { value: 'linux' });
      let writes = 0;
      cp.execFileSync = (command, args) => {
        if (command === 'crontab' && args[0] === '-l') return ${JSON.stringify(fileURLToPath(import.meta.url))};
        if (command === 'crontab' && args[0] === '-') { writes++; return ''; }
        if (command === 'systemctl') return ${JSON.stringify(output)};
        throw new Error('unexpected OS operation: ' + command);
      };
      syncBuiltinESMExports();
      process.on('exit', () => fs.writeFileSync(${JSON.stringify(audit)}, JSON.stringify({ writes })));
      await import(${JSON.stringify(new URL('../lib/cwd/notify.mjs', import.meta.url).href)});
    `,
  });
  assert.equal(child.status, 0, child.stderr);
  assert.equal(JSON.parse(fs.readFileSync(audit)).writes, 0, 'uncertain scheduler must remain report-only');
  assert.match(child.stdout, /heartbeat is stale|scheduler execution is unverified/);
  fs.rmSync(path.join(path.dirname(MONITOR_META_PATH), 'notify-state.json'), { force: true });
}
console.log('PASS cron running/masked/stopped/unknown and stale monitor health; no service mutations');
