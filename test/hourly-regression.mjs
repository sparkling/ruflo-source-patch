import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createServer } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import { checkedCommand, sequencePlan } from './fixtures/sequence-plan.mjs';
import { bounded, plist, suites, sourceFixtures, sourceFixtureCommand } from '../scripts/hourly-regression.mjs';
import { acquireLock } from '../scripts/hourly-regression-lock.mjs';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rsp-hourly-test-'));
const success = { code: 0, signal: null, stopped: null, bytes: 7, tail: 'fixture passed' };
const liveSuccess = { ...success, tail: JSON.stringify({ status: 'verified', targets: [{ target: 'fixture', kind: 'knowledge-source', status: 'verified' }] }) };
const sourceSuccess = { ...success, tail: '# tests 33\n# pass 33\n# fail 0\n# cancelled 0\n# skipped 0\n# todo 0\n' };
const fixtureResult = command => command === 'python3' ? liveSuccess : command === 'ssh' ? sourceSuccess : success;
try {
  // Hash of the original 60 × 8 typed command pairs, captured before partitioning.
  const serialPlan = sequencePlan();
  assert.equal(createHash('sha256').update(JSON.stringify(serialPlan.runs)).digest('hex'),
    'bccf870d12322881bfce5fae006718a39d2fface26bcb0c47b4847108fed525f');
  for (const n of [1, 2, 3, 4]) {
    const groups = Array.from({ length: n }, (_, i) => sequencePlan(`${i + 1}/${n}`));
    assert.deepEqual(groups.flatMap(group => group.runs), serialPlan.runs);
    assert.deepEqual(groups.filter(group => group.regressions), [groups[0]]);
  }
  for (const invalid of ['', '0/2', '1/0', '3/2', '1/5', '1/2/3']) {
    assert.throws(() => sequencePlan(invalid), /Invalid fuzz group/);
  }
  const probe = ['monitor', 'check'];
  assert.equal(checkedCommand(probe, { status: 1 }, 1).status, 1);
  for (const status of [1, 2, 255, null]) {
    assert.throws(() => checkedCommand(probe, { status }), /expected exit 0/);
  }
  assert.throws(() => checkedCommand(probe, { status: 0 }, 1), /expected exit 1/);
  assert.throws(() => checkedCommand(probe, { status: null, signal: 'SIGTERM' }), /SIGTERM/);
  assert.throws(() => checkedCommand(probe, { error: new Error('spawn failed') }), /spawn failed/);
  for (const stream of ['stdout', 'stderr']) {
    const result = { status: 0, [stream]: 'guard: RSP_TEST_PROTECTED_RUNTIME' };
    assert.throws(() => checkedCommand(probe, result), /RSP_TEST_PROTECTED_RUNTIME/);
  }

  // Exercise the actual launcher from a disposable Git repository. The main
  // suite must also work in a release archive without repository metadata.
  const checkout = path.join(root, 'checkout');
  for (const name of ['scripts/hourly-regression.mjs', 'scripts/hourly-regression-lock.mjs',
    'lib/brain-capture-launch/ownership.mjs', 'scripts/run-tests.sh', 'scripts/md-lint.mjs',
    'scripts/hourly-regression-live.py', 'scripts/auto-approve-authorized-hooks.py',
    'test/auto-approve-authorized-hooks.py']) {
    fs.mkdirSync(path.dirname(path.join(checkout, name)), { recursive: true });
    fs.copyFileSync(new URL('../' + name, import.meta.url), path.join(checkout, name));
  }
  const git = (...args) => execFileSync('git', ['-c', 'user.name=Fixture', '-c', 'user.email=test@example.invalid',
    '-c', 'core.hooksPath=/dev/null', ...args], { cwd: checkout, encoding: 'utf8',
    env: { PATH: process.env.PATH, HOME: checkout, GIT_CONFIG_NOSYSTEM: '1', TMPDIR: root } }).trim();
  git('init', '-q');
  const sentinel = path.join(checkout, 'dependency.cjs');
  const commit = label => { fs.writeFileSync(sentinel, label); git('add', '.'); git('commit', '-qm', label); return git('rev-parse', 'HEAD'); };
  const initial = commit('original');
  const { run, suites: localSuites } = await import(pathToFileURL(path.join(checkout, 'scripts/hourly-regression.mjs')));
  localSuites.push('uncommitted-selection');
  fs.writeFileSync(sentinel, 'local edit');
  let fixtureRoot;
  fs.writeFileSync(path.join(root, 'live-targets.json'), JSON.stringify({ enableSource: true }), { mode: 0o600 });
  const skippedSource = await sourceFixtures(async () => ({ ...sourceSuccess,
    tail: sourceSuccess.tail.replace('# skipped 0', '# skipped 1') }), process.cwd());
  assert.equal(skippedSource.report.status, 'not-verified');
  assert(!JSON.stringify(skippedSource).includes('# tests'), 'raw source fixture output must not enter receipts');
  const liveTests = spawnSync('python3', [new URL('./hourly-regression-live.py', import.meta.url).pathname],
    { encoding: 'utf8', timeout: 5000 });
  assert.equal(liveTests.status, 0, liveTests.stderr);
  const rendered = plist({ codex: '/native/codex', state: root, envPath: '/a&b' });
  assert(rendered.includes('<integer>3600</integer>'));
  assert(rendered.includes('<key>ProcessType</key><string>Standard</string>'));
  assert(!rendered.includes('<key>LowPriorityIO</key>'), 'deadline qualification must not inherit forced disk throttling');
  assert(!rendered.includes('<key>Nice</key>'), 'deadline qualification must not inherit forced CPU demotion');
  assert(rendered.includes('/a&amp;b'));
  assert(!rendered.includes('RunAtLoad'));
  assert(!rendered.includes('KeepAlive'));
  assert.throws(() => plist({ codex: 'codex' }), /absolute paths/);
  let count = 0;
  const execute = async (command, args, options) => {
    count++;
    if (command === 'ssh') {
      assert.equal(args.at(-1), sourceFixtureCommand);
      assert.equal(options.timeoutMs, 120000);
      options.output(sourceSuccess.tail);
      return sourceSuccess;
    }
    if (command === 'python3') {
      assert.equal(options.timeoutMs, 315000);
      assert(args[0].endsWith('/scripts/hourly-regression-live.py'));
      assert.equal(options.cwd, fixtureRoot);
      assert.equal(args[0], path.join(fixtureRoot, 'scripts/hourly-regression-live.py'));
      return liveSuccess;
    }
    if (command === '/bin/bash') {
      fixtureRoot = options.cwd;
      const copy = path.join(fixtureRoot, 'dependency.cjs');
      assert.equal(fs.readFileSync(copy, 'utf8'), 'original');
      assert.equal(args[3], path.join(fixtureRoot, 'scripts/run-tests.sh'));
      assert.notEqual(commit('advanced'), initial);
      assert.equal(fs.readFileSync(copy, 'utf8'), 'original', 'advance must not change an in-flight fixture');
      assert.equal(options.env.RSP_TEST_JOBS, '1');
      assert(options.env.TMPDIR.startsWith(path.join(os.homedir(), '.rsp', 'h')));
      assert.equal(options.env.TMP, options.env.TMPDIR);
      assert.equal(options.env.TEMP, options.env.TMPDIR);
      assert.equal(fs.statSync(options.env.TMPDIR).mode & 0o077, 0);
      // Use the same nested socket layout as hook-failure-log-socket.mjs.
      // A long private HOME can still leave enough room for the full name.
      const socketHome = fs.mkdtempSync(path.join(options.env.TMPDIR, 'rsp-hook-log-test-'));
      const socket = path.join(socketHome, 's5');
      const server = createServer();
      try {
        assert(Buffer.byteLength(socket) < (process.platform === 'linux' ? 108 : 104),
          'nested fixture socket needs space for its terminating NUL');
        await new Promise((resolve, reject) => {
          server.once('error', reject);
          server.listen(socket, resolve);
        });
        assert(fs.lstatSync(socket).isSocket(), 'socket must bind at the exact path');
      } finally {
        if (server.listening) await new Promise(resolve => server.close(resolve));
        fs.rmdirSync(socketHome);
      }
      assert.equal(options.timeoutMs, 900000);
      // Run the actual scheduler command against disposable suites, including
      // the sparse executable and a second suite that must retain its old cap.
      const demo = path.join(root, 'mini');
      fs.mkdirSync(path.join(demo, 'scripts'), { recursive: true });
      fs.mkdirSync(path.join(demo, 'test'));
      for (const file of ['scripts/run-tests.sh', 'scripts/md-lint.mjs',
        'scripts/auto-approve-authorized-hooks.py', 'test/auto-approve-authorized-hooks.py'])
        fs.copyFileSync(path.join(options.cwd, file), path.join(demo, file));
      fs.copyFileSync(new URL('./guard-real-runtime.mjs', import.meta.url), path.join(demo, 'test/guard-real-runtime.mjs'));
      for (const [name, mib] of [['brain-host-recovery', 257], ['control', 32]]) {
        fs.writeFileSync(path.join(demo, 'test', name + '.mjs'), `
          import fs from 'node:fs';
          import assert from 'node:assert/strict';
          import path from 'node:path';
          const sandbox = fs.realpathSync(process.argv[2]);
          assert.equal(path.dirname(path.dirname(sandbox)), fs.realpathSync(process.env.TMPDIR),
            'suite escaped the private scratch directory');
          assert.equal(fs.statSync(sandbox).mode & 0o077, 0);
          const fd = fs.openSync(process.argv[2] + '/sparse', 'wx');
          fs.ftruncateSync(fd, ${mib} * 1024 * 1024);
          assert.throws(() => fs.ftruncateSync(fd, ${mib} * 1024 * 1024 + 1), { code: 'EFBIG' });
          fs.closeSync(fd);
        `);
      }
      const before = fs.readdirSync(options.env.TMPDIR);
      const runner = spawnSync(command, [...args.slice(0, 3), path.join(demo, 'scripts/run-tests.sh'),
        '--suite', 'brain-host-recovery', '--suite', 'control'], { cwd: demo, env: options.env, encoding: 'utf8' });
      assert.equal(runner.status, 0, runner.stdout + runner.stderr);
      assert.deepEqual(fs.readdirSync(options.env.TMPDIR), before, 'runner left fixture files behind');

      // The first suite can only finish after the third one starts. The
      // second fails quickly. Its slot must reopen and its failure survive.
      const fixtures = {
        first: `
          const wait = new Int32Array(new SharedArrayBuffer(4));
          for (let i = 0; i < 400 && !fs.existsSync('third-started'); i++) Atomics.wait(wait, 0, 0, 10);
          if (!fs.existsSync('third-started')) throw Error('free slot stayed idle');
          console.log('first done');`,
        second: `console.log('second done'); process.exitCode = 7;`,
        third: `
          const run = process.argv[2] + '/..';
          const receipts = fs.readdirSync(run).filter(name => name.endsWith('.code'));
          if (receipts.length !== 1 || fs.readFileSync(run + '/' + receipts[0], 'utf8').trim() !== '7')
            throw Error('worker limit exceeded');
          fs.writeFileSync('third-started', 'yes', { flag: 'wx' });
          console.log('third done');`,
      };
      for (const [name, source] of Object.entries(fixtures))
        fs.writeFileSync(path.join(demo, 'test', name + '.mjs'), "import fs from 'node:fs';\n" + source);
      const parallel = spawnSync(command, [...args.slice(0, 3), path.join(demo, 'scripts/run-tests.sh'),
        ...Object.keys(fixtures).flatMap(name => ['--suite', name])],
        { cwd: demo, env: { ...options.env, RSP_TEST_JOBS: '2' }, encoding: 'utf8' });
      assert.equal(parallel.status, 1, parallel.stderr);
      assert.deepEqual(parallel.stdout.split('\n').filter(line => / done$| FAILED$/.test(line)),
        ['first done', 'second done', '✘ test/second.mjs FAILED', 'third done'], parallel.stdout);
      fs.writeFileSync(path.join(demo, 'test/repeat.mjs'), `
        import fs from 'node:fs';
        if (fs.existsSync('prior')) console.log('second visit');
        else { fs.writeFileSync('prior', '1'); console.log('first visit'); process.exitCode = 255; }
      `);
      const repeated = spawnSync(command, [...args.slice(0, 3), path.join(demo, 'scripts/run-tests.sh'),
        '--suite', 'repeat', '--suite', 'repeat'], { cwd: demo, env: options.env, encoding: 'utf8' });
      assert.equal(repeated.status, 1, repeated.stderr);
      assert.deepEqual(repeated.stdout.split('\n').slice(0, 3),
        ['first visit', '✘ test/repeat.mjs FAILED', 'second visit']);
      assert.deepEqual(fs.readdirSync(options.env.TMPDIR), before);

      // Each fuzz group gets an ordinary queue slot, scratch directory and result.
      fs.writeFileSync(path.join(demo, 'test/sequence-fuzz.mjs'), `
        const group = process.argv[3] ?? 'serial';
        console.log('group', group, process.argv[2]);
        if (group === '2/4') process.exitCode = 255;
      `);
      const fuzz = (jobs, ...extra) => spawnSync(command, [...args.slice(0, 3), path.join(demo, 'scripts/run-tests.sh'),
        '--suite', 'sequence-fuzz', ...extra], { cwd: demo, env: { ...options.env, RSP_TEST_JOBS: jobs }, encoding: 'utf8' });
      const serial = fuzz('1');
      assert.equal(serial.status, 0, serial.stderr);
      assert.match(serial.stdout, /^group serial /);
      const split = fuzz('4');
      const groups = split.stdout.split('\n').filter(line => line.startsWith('group ')).map(line => line.split(' '));
      assert.deepEqual(groups.map(row => row[1]), ['1/4', '2/4', '3/4', '4/4']);
      assert.equal(new Set(groups.map(row => row.slice(2).join(' '))).size, 4);
      assert.equal(split.status, 1, split.stdout + split.stderr);
      assert.match(split.stdout, /sequence-fuzz\.mjs .*2\/4.* FAILED/);
      fs.writeFileSync(path.join(demo, 'test/neighbour.mjs'), "console.log('other', process.argv.length);");
      const mixed = fuzz('4', '--suite', 'neighbour');
      assert.equal(mixed.status, 0, mixed.stdout + mixed.stderr);
      assert.deepEqual(mixed.stdout.match(/^group \S+|^other \d+/gm), ['group 1/3', 'group 2/3', 'group 3/3', 'other 3']);
      assert.deepEqual(fs.readdirSync(options.env.TMPDIR), before);

      // The install race needs all its contenders, but no unrelated publishers.
      // Check actual runner receipts, independent of process scheduling speed.
      fs.writeFileSync(path.join(demo, 'test/publisher.mjs'), `
        import fs from 'node:fs';
        const run = process.argv[2] + '/..';
        if (fs.existsSync(run + '/0.out') || fs.existsSync(run + '/2.out'))
          throw Error('race started before ordinary suites finished');
        console.log('publisher done');`);
      fs.writeFileSync(path.join(demo, 'test/concurrency.mjs'), `
        import fs from 'node:fs';
        const run = process.argv[2] + '/..';
        if (fs.readFileSync(run + '/1.code', 'utf8').trim() !== '0') throw Error('publisher failed');
        if (fs.existsSync(run + '/0.code')) console.log('second race');
        else { console.log('first race'); process.exitCode = 7; }`);
      const races = spawnSync(command, [...args.slice(0, 3), path.join(demo, 'scripts/run-tests.sh'),
        '--suite', 'concurrency', '--suite', 'publisher', '--suite', 'concurrency'],
        { cwd: demo, env: { ...options.env, RSP_TEST_JOBS: '3' }, encoding: 'utf8' });
      assert.equal(races.status, 1, races.stderr);
      assert.deepEqual(races.stdout.split('\n').slice(0, 4),
        ['first race', '✘ test/concurrency.mjs FAILED', 'publisher done', 'second race'], races.stdout);
      fs.writeFileSync(path.join(demo, 'test/concurrency.mjs'), `
        import fs from 'node:fs';
        console.log('race', fs.readdirSync(process.argv[2] + '/..').filter(f => f.endsWith('.code')).length);`);
      for (const [jobs, extra, expected] of [
        ['3', [], 0], ['1', ['--suite', 'neighbour'], 0], ['3', ['--suite', 'second'], 1],
      ]) {
        const check = spawnSync(command, [...args.slice(0, 3), path.join(demo, 'scripts/run-tests.sh'),
          '--suite', 'concurrency', ...extra], { cwd: demo, env: { ...options.env, RSP_TEST_JOBS: jobs }, encoding: 'utf8' });
        assert.equal(check.status, extra.includes('second') ? 1 : 0, check.stdout + check.stderr);
        assert.equal(check.stdout.split('\n')[0], 'race ' + expected, check.stdout);
      }
      assert.deepEqual(fs.readdirSync(options.env.TMPDIR), before);

      // An otherwise successful suite still needs a conclusive guard check.
      const tools = path.join(demo, 'tools');
      fs.mkdirSync(tools);
      fs.writeFileSync(path.join(tools, 'grep'), '#!/bin/sh\nexit 2\n', { mode: 0o700 });
      fs.writeFileSync(path.join(demo, 'test/clean.mjs'), "console.log('clean output');");
      fs.writeFileSync(path.join(demo, 'test/marker.mjs'), "console.log('RSP_TEST_PROTECTED_RUNTIME');");
      const scan = (suite, env) => spawnSync(command, [...args.slice(0, 3), path.join(demo, 'scripts/run-tests.sh'),
        '--suite', suite], { cwd: demo, env, encoding: 'utf8' });
      const marker = scan('marker', options.env);
      assert.equal(marker.status, 1, marker.stderr);
      assert.match(marker.stdout, /marker\.mjs attempted a real runtime mutation/);
      const unreadable = scan('clean', { ...options.env, PATH: tools + path.delimiter + options.env.PATH });
      assert.equal(unreadable.status, 1, 'a guard scan error must fail the run');
      assert.match(unreadable.stdout, /clean\.mjs guard scan failed/);
      assert.doesNotMatch(unreadable.stdout, /attempted a real runtime mutation/);
      assert.deepEqual(fs.readdirSync(options.env.TMPDIR), before);

      // Bash re-reads a script at byte offsets between compound commands.
      // Grow the suite list in the disposable checkout after selection.
      const script = path.join(demo, 'scripts/run-tests.sh');
      const original = fs.readFileSync(script, 'utf8');
      for (const code of [0, 1]) {
        fs.writeFileSync(script, original);
        fs.writeFileSync(path.join(demo, 'test/edit-runner.mjs'), `
          import fs from 'node:fs';
          const file = new URL('../scripts/run-tests.sh', import.meta.url);
          const source = fs.readFileSync(file, 'utf8');
          fs.writeFileSync(file, source.replace('SUITES=(', 'SUITES=(more-inflight-fixture '));
          console.log('edited runner once');
          process.exitCode = ${code};
        `);
        const changed = spawnSync(command, [...args.slice(0, 3), script, '--suite', 'edit-runner'],
          { cwd: demo, env: options.env, encoding: 'utf8' });
        assert.notEqual(fs.readFileSync(script, 'utf8'), original);
        assert.equal(changed.status, code, changed.stdout + changed.stderr);
        assert.equal(changed.stdout.match(/edited runner once/g)?.length, 1);
        assert.equal(changed.stdout.includes('test/edit-runner.mjs FAILED'), code === 1);
        assert.deepEqual(fs.readdirSync(options.env.TMPDIR), before, 'edited runner left fixtures behind');
      }
      const bad = '# Forbidden — heading\n';
      for (const archive of ['.rupro-ssh-target-evidence', '.shared-reports-20261107']) {
        const dir = path.join(demo, 'scripts', archive);
        fs.mkdirSync(dir);
        fs.writeFileSync(path.join(dir, 'sample.md'), bad);
      }
      const lint = (...files) => spawnSync(process.execPath, ['scripts/md-lint.mjs', ...files], { cwd: demo }).status;
      assert.equal(lint(), 0, 'archived evidence is outside default authoring scope');
      assert.equal(lint('scripts/.shared-reports-20261107/sample.md'), 1);
      fs.writeFileSync(path.join(demo, 'scripts', 'active.md'), bad);
      assert.equal(lint(), 1, 'current scripts documentation is still linted');
      fs.rmSync(demo, { recursive: true });
      assert.deepEqual(args.slice(4), suites.flatMap(s => ['--suite', s]));
      // Concurrent attempts must not start another suite or model process.
      assert.equal(await run({ state: root, execute: () => assert.fail('overlap') }), 75);
      options.output('fixture output\n');
      return { ...success, code: 1, tail: 'fixture FAIL; live probes not performed' };
    }
    assert.equal(command, '/native/codex');
    assert(args.includes('gpt-6.1-sol'));
    assert(args.includes('model_reasoning_effort="medium"'));
    assert(args.includes('model_provider="openai"'));
    assert(args.includes('read-only'));
    assert(!args.some(arg => /ignore-user-config|bypass|openrouter/.test(arg)));
    assert(options.input.includes('Test exit: 1'));
    assert(options.input.includes('never proof of current database/MCP health'));
    assert(options.input.includes('Live read-only result:'));
    assert.equal(options.timeoutMs, undefined, 'elapsed time alone must not cancel the reviewer');
    assert.notEqual(options.cwd, process.cwd());
    return success;
  };
  assert.equal(await run({ state: root, codex: '/native/codex', execute }), 1);
  localSuites.pop();
  assert.equal(count, 4);
  assert.ok(!fs.existsSync(fixtureRoot));
  assert(!fs.existsSync(path.join(root, 'running.lock')));
  const receiptFile = fs.readdirSync(root).find(f => f.startsWith('run-') && f.endsWith('.json'));
  const receipt = JSON.parse(fs.readFileSync(path.join(root, receiptFile)));
  assert.equal(receipt.ok, false);
  assert.equal(receipt.revision, initial);
  assert.equal(receipt.fixtureSource.tree, git('rev-parse', initial + '^{tree}'));
  assert.equal(receipt.fixtureSource.verified, true);
  assert.equal(receipt.fixtureSource.files, git('ls-tree', '-r', '--name-only', initial).split('\n').length);
  assert.equal(receipt.tests.code, 1);
  assert.equal(receipt.live.report.status, 'verified');
  for (const file of fs.readdirSync(root)) if (file !== 'checkout') assert.equal(fs.statSync(path.join(root, file)).mode & 0o777, 0o600);
  assert.equal(fs.statSync(root).mode & 0o777, 0o700);
  // Reviewer errors must remain failures even when fixtures pass.
  let call = 0;
  for (const code of [0, 1]) {
    const state = path.join(root, 'portable-' + code);
    const revision = 'ab'.repeat(20);
    let calls = 0;
    const actual = await run({ state, patchRevision: revision, execute: async (command, args) => {
      assert.equal(command, '/bin/bash', 'isolated suites must never call a live service or reviewer');
      assert.deepEqual(args.slice(4), suites.flatMap(s => ['--suite', s]));
      calls++;
      return { ...success, code };
    } });
    assert.equal(calls, 1);
    assert.equal(actual, code);
    const record = JSON.parse(fs.readFileSync(path.join(state, fs.readdirSync(state).find(f => f.endsWith('.json')))));
    assert.equal(record.revision, revision);
    assert.equal(record.ok, code === 0);
    assert.equal(record.live, undefined);
    assert.equal(record.review, undefined);
    assert.deepEqual(record.suites, suites);
  }
  await assert.rejects(run({ state: root, patchRevision: '../bad', execute: () => assert.fail() }), /revision/);
  const failingReview = async command => (++call === 4 ? { ...success, code: null, stopped: 'timeout' } : fixtureResult(command));
  assert.equal(await run({ state: root, execute: failingReview }), 1);
  assert.equal(await run({ state: path.join(root, 'healthy'), execute: async command => fixtureResult(command) }), 0);
  const originalState = path.join(root, 'original-monitor');
  assert.equal(await run({ state: originalState, execute: async (command, _args, options) => {
    assert.notEqual(command, 'ssh', 'source fixtures stay inactive until private configuration enables them');
    if (command === 'python3') assert.equal(options.timeoutMs, 125000);
    return fixtureResult(command);
  } }), 0);
  const originalFile = fs.readdirSync(originalState).find(file => file.endsWith('.json'));
  const originalReceipt = JSON.parse(fs.readFileSync(path.join(originalState, originalFile)));
  assert.equal(originalReceipt.sourceFixtures.report.status, 'not-enabled');
  assert(originalReceipt.missingCoverage.some(gap => gap.includes('awaiting qualification')));
  assert.equal(await run({ state: path.join(root, 'unverified-live'), execute: async command => command === 'python3'
    ? { ...success, tail: JSON.stringify({ status: 'not-verified', error: 'native-error' }) } : fixtureResult(command) }), 1);
  const deadlineState = path.join(root, 'live-deadline');
  assert.equal(await run({ state: deadlineState, execute: async command => command === 'python3'
    ? { ...liveSuccess, stopped: 'timeout' } : fixtureResult(command) }), 1);
  const deadlineFile = fs.readdirSync(deadlineState).find(file => file.endsWith('.json'));
  assert.equal(JSON.parse(fs.readFileSync(path.join(deadlineState, deadlineFile))).live.report.error,
    'monitor-deadline-completion-unknown', 'outer expiry must override even a partial success response');
  let interruptedCalls = 0;
  assert.equal(await run({ state: path.join(root, 'interrupted'), execute: async () => {
    interruptedCalls++;
    return { ...success, stopped: 'interrupted' };
  } }), 1);
  assert.equal(interruptedCalls, 1, 'interruption must not start a reviewer');
  const broken = path.join(root, 'modified');
  assert.equal(await run({ state: broken, execute: async (command, args, options) => {
    assert.equal(command, '/bin/bash', 'a changed tree must never reach live checks');
    fs.writeFileSync(path.join(options.cwd, 'dependency.cjs'), 'tampered');
    return fixtureResult(command);
  } }), 1);
  const result = dir => JSON.parse(fs.readFileSync(path.join(dir, fs.readdirSync(dir).find(f => /^run-.*\.json$/.test(f)))));
  assert.equal(result(broken).fixtureSource.verified, false);
  const late = path.join(root, 'late');
  assert.equal(await run({ state: late, execute: async (command, args, options) => {
    if (command === 'python3') fs.writeFileSync(path.join(options.cwd, 'extra.js'), 'unexpected');
    return fixtureResult(command);
  } }), 1);
  assert.equal(result(late).fixtureSource.verified, false);
  assert.equal(fs.readFileSync(sentinel, 'utf8'), 'advanced');
  fs.symlinkSync('dependency.cjs', path.join(checkout, 'alias')); commit('linked');
  const unsafe = path.join(root, 'unsafe');
  assert.equal(await run({ state: unsafe, execute: () => assert.fail('unverified input executed') }), 1);
  assert.equal(result(unsafe).fixtureSource.verified, false);
  assert.equal(result(unsafe).tests.code, null);
  assert.ok(!fs.existsSync(path.join(unsafe, 'running.lock')));
  const lockState = path.join(root, 'owner-proofs'); fs.mkdirSync(lockState);
  const release = acquireLock(lockState);
  const ownerFile = path.join(lockState, 'running.lock/owner.json');
  const originalOwner = fs.readFileSync(ownerFile, 'utf8');
  fs.writeFileSync(ownerFile, JSON.stringify({ ...JSON.parse(originalOwner), token: 'b'.repeat(36) }));
  assert.throws(release, /owner changed/);
  assert.equal(JSON.parse(fs.readFileSync(ownerFile)).token, 'b'.repeat(36), 'same-PID replacement must survive old release');
  fs.writeFileSync(ownerFile, originalOwner); release();
  const worker = spawn(process.execPath, ['--input-type=module', '-e',
    `import {acquireLock} from ${JSON.stringify(new URL('../scripts/hourly-regression-lock.mjs', import.meta.url).href)}; acquireLock(process.argv[1]); console.log('ready'); setInterval(()=>{},1000);`, lockState], { stdio: ['ignore', 'pipe', 'pipe'] });
  try {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(Error('worker did not acquire lock')), 3000);
      worker.stdout.once('data', () => { clearTimeout(timer); resolve(); });
      worker.once('error', reject);
    });
    assert.equal(acquireLock(lockState), null, 'actual live worker prevents overlap');
    const dead = new Promise(resolve => worker.once('close', resolve)); worker.kill('SIGKILL'); await dead;
    const recoveredRelease = acquireLock(lockState);
    assert.equal(typeof recoveredRelease, 'function', 'native ESRCH permits fenced dead-worker recovery');
    recoveredRelease();
    fs.mkdirSync(path.join(lockState, 'running.lock'));
    assert.equal(await run({ state: lockState, execute: () => assert.fail('unknown owner must block') }), 75);
    assert.equal(JSON.parse(fs.readFileSync(path.join(lockState, 'last-blocked.json'))).status, 'blocked');
  } finally { worker.kill('SIGKILL'); }
  assert.equal((await bounded(process.execPath, ['-e', 'setInterval(()=>{},1000)'], { timeoutMs: 50 })).stopped, 'timeout');
  assert.equal((await bounded(process.execPath, ['-e', 'setTimeout(()=>{},25)'], {})).code, 0);
  assert.equal((await bounded(process.execPath, ['-e', 'process.stdout.write("x".repeat(10000));setInterval(()=>{},1000)'], { timeoutMs: 3000, maxBytes: 10 })).stopped, 'output-limit');
  assert.equal((await bounded('/nonexistent/rsp-hourly-command', [], { timeoutMs: 100 })).code, -2);
  for (const name of ['../not-a-suite', 'sequence-plan']) {
    const invalid = spawnSync('/bin/bash', ['scripts/run-tests.sh', '--suite', name], { encoding: 'utf8' });
    assert.equal(invalid.status, 2);
    assert.match(invalid.stderr, /usage:/);
  }
  console.log('✔ hourly runner: fixture selection, lock, bounded children, failure receipts, private logs and inactive hourly plist');
} finally { fs.rmSync(root, { recursive: true, force: true }); }
