import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import child from 'node:child_process';
import { createHash } from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { captureSourceWrite, withProtectedMaintenance, maintenanceDenials,
  protectedSourceProbe, protectedQualification } from '../lib/protected-source-maintenance.mjs';
import { DAEMON_COMMAND_REL, NATIVE_DAEMON } from './daemon-fixtures.mjs';

const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'rsp-native-corrections-')));
const control = path.join(root, 'home/.ruflo-source-patch');
fs.mkdirSync(control, { recursive: true });
Object.assign(process.env, { RUFLO_SOURCE_PATCH_HOME: path.join(root, 'home'),
  RUFLO_NPX_ROOT: path.join(root, 'npx'), RUFLO_GLOBAL_ROOT: path.join(root, 'global'),
  RSP_CODEX_HOME: path.join(root, 'codex'), RSP_RUVNET_BRAIN_HOME: path.join(root, 'brain'),
  RSP_RUVNET_BRAIN_RUNTIME: path.join(root, 'runtime'), RSP_RUVNET_BRAIN_MARKETPLACE: path.join(root, 'marketplace') });
const { apply, composeCliContribution } = await import('../lib/cwd/patch-library.mjs');
const { WITHDRAWN_VECTOR_ENTRIES } = await import('../lib/cwd/native-vector-storage.mjs');
const { writeIfChanged, restoreFromBackup } = await import('../lib/pristine.mjs');
const { captureInputs, sourceBoundProbe } = await import('../lib/composition-inputs.mjs');
const preload = fileURLToPath(new URL('./guard-real-runtime.mjs', import.meta.url));
const nodePreloads = process.env.NODE_OPTIONS ? [captureSourceWrite(preload)] : [];
const policy = files => ({ writableSources: files.map(captureSourceWrite), nodePreloads });
const run = (files, operation) => withProtectedMaintenance(policy(files), control, operation);
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const identity = file => Object.fromEntries(['dev', 'ino', 'mode', 'nlink', 'uid', 'gid', 'size', 'mtimeNs', 'ctimeNs']
  .map(key => [key, String(fs.lstatSync(file, { bigint: true })[key])]));
const snapshot = file => ({ body: fs.readFileSync(file).toString('base64'), identity: identity(file) });
const put = (file, body, mode = 0o644) => {
  fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, body); fs.chmodSync(file, mode);
};
const file = path.join(root, 'global', DAEMON_COMMAND_REL), backup = file + '.rsp-backup';
const pristine = NATIVE_DAEMON.get(DAEMON_COMMAND_REL);
const patched = Buffer.concat([Buffer.from('// ruflo-source-patch:patched\n'), pristine]);
function reset(current = patched, saved = pristine, sourceMode = 0o644, backupMode = 0o751) {
  for (const name of [file, backup]) if (fs.existsSync(name)) fs.unlinkSync(name);
  put(file, current, sourceMode); put(backup, saved, backupMode);
}
const restore = () => apply([], { files: [file] });
const succeeded = result => { assert.equal(result.errors, 0, result.log.join('\n')); assert.equal(result.restored, 1); };
const diagnosticsOnly = process.argv.includes('--diagnostics-only');
let failures = 0, checks = 0, restoration = false;
const nativeResults = [];
function check(name, operation) {
  if (diagnosticsOnly && restoration) return;
  checks++;
  try { operation(); console.log(`PASS ${name}`); }
  catch (error) { failures++; console.error(`FAIL ${name}: ${error.stack}`); }
}
function observedSpawn(operation) {
  const spawn = child.spawnSync;
  child.spawnSync = (...args) => {
    const result = spawn(...args);
    nativeResults.push({ executable: args[0], argv: args[1], status: result.status,
      signal: result.signal, stderr: String(result.stderr || ''), fd3: String(result.output?.[3] || '') });
    return result;
  };
  try { return operation(); } finally { child.spawnSync = spawn; }
}
try {
  check('real Node permission failure without fd3 keeps bounded native cause on the failed unit', () => {
    const foreign = path.join(root, 'ungranted.txt'); put(foreign, 'fixture only');
    const argv = ['-e', `/* source-marker-not-for-diagnostic */ require('node:fs').readFileSync(${JSON.stringify(foreign)})`];
    let notices, message;
    const captured = observedSpawn(() => run([], () => captureInputs(() => {
      try {
        protectedQualification('preflight:permission-fixture', () => sourceBoundProbe([process.execPath], () =>
          child.spawnSync(process.execPath, argv, { encoding: 'utf8' })));
        assert.fail('native permission violation was accepted');
      } catch (error) { message = error.message; }
      notices = maintenanceDenials(); return { ok: false, errors: [message] };
    })));
    const actual = nativeResults.at(-1);
    assert.equal(actual.status, 1); assert.equal(actual.fd3, '');
    assert.match(actual.stderr, /ERR_ACCESS_DENIED/);
    const notice = notices.find(entry => entry.native?.code === 'ERR_ACCESS_DENIED');
    assert.ok(notice, 'native cause missing'); assert.equal(notice.unit, 'preflight:permission-fixture');
    assert.equal(notice.native.operation, 'FileSystemRead');
    // The native read was denied at the parent on Node 24.22 and at
    // the file on 24.24. Require exactly the resource this child reported.
    const reported = actual.stderr.split(/\r?\n/).filter(line => line.startsWith('  resource: '));
    assert.ok([root, foreign].includes(notice.native.resource));
    assert.deepEqual(reported, [`  resource: '${notice.native.resource}'`]);
    assert.equal(notice.native.helper.nodeSha256, hash(fs.readFileSync(process.execPath)));
    assert.equal(notice.native.helper.argvSha256, hash(JSON.stringify(argv)));
    assert.match(message, /ERR_ACCESS_DENIED/); assert.ok(message.length < 1800);
    assert.ok(!message.includes('source-marker-not-for-diagnostic'));
    assert.ok(!message.includes('node:internal')); assert.ok(!message.includes('--permission'));
    assert.equal(captured.reusable, false); assert.ok(captured.limitations.length > 0);
  });
  check('structured fd3 refusals are retained exactly, even when caught in the child', () => {
    observedSpawn(() => run([], () => protectedSourceProbe([process.execPath], () => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rsp-native-fd3-'));
      try {
        const target = path.join(dir, 'target'), alias = path.join(dir, 'alias'); fs.writeFileSync(target, 'fixture');
        assert.throws(() => protectedQualification('preflight:fd3-fixture', () => child.spawnSync(process.execPath,
          ['-e', `try { require('node:fs').symlinkSync(${JSON.stringify(target)},${JSON.stringify(alias)}) } catch {}`],
          { encoding: 'utf8' })), /native helper denied effect/);
        const raw = JSON.parse(nativeResults.at(-1).fd3.trim());
        assert.deepEqual(maintenanceDenials()[0], { ...raw, unit: 'preflight:fd3-fixture', message: `helper ${raw.message}` });
        assert.equal(fs.existsSync(alias), false);
      } finally { fs.rmSync(dir, { recursive: true }); }
    })));
  });
  check('uncaught native permission error retains both fd3 notice and bounded native cause', () => {
    observedSpawn(() => run([], () => protectedSourceProbe([process.execPath], () => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rsp-native-mixed-'));
      try {
        const target = path.join(dir, 'target'), alias = path.join(dir, 'alias'); fs.writeFileSync(target, 'fixture');
        const argv = ['-e', `require('node:fs').symlinkSync(${JSON.stringify(target)},${JSON.stringify(alias)})`];
        assert.throws(() => protectedQualification('preflight:mixed-fixture', () =>
          child.spawnSync(process.execPath, argv, { encoding: 'utf8' })), /native helper denied effect/);
        const actual = nativeResults.at(-1), raw = JSON.parse(actual.fd3.trim());
        assert.equal(actual.status, 1); assert.match(actual.stderr, /ERR_ACCESS_DENIED/);
        assert.deepEqual(maintenanceDenials()[0], { ...raw, unit: 'preflight:mixed-fixture', message: `helper ${raw.message}` });
        const detail = maintenanceDenials().find(entry => entry.native?.code === 'ERR_ACCESS_DENIED');
        assert.ok(detail, 'simultaneous native cause missing'); assert.equal(detail.unit, 'preflight:mixed-fixture');
        // This real Node error supplies empty fields, not an inferred path or
        // operation. Preserve them separately from the richer fd3 notice.
        assert.equal(detail.native.operation, ''); assert.equal(detail.native.resource, '');
        assert.ok(actual.stderr.includes(`permission: '${detail.native.operation}'`));
        assert.equal(detail.native.helper.argvSha256, hash(JSON.stringify(argv)));
        assert.equal(fs.existsSync(alias), false);
      } finally { fs.rmSync(dir, { recursive: true }); }
    })));
  });
  check('native resource diagnostics are bounded and credential filenames are redacted', () => {
    for (const resource of [path.join(root, '.credentials.json'), path.join(root, 'long-' + 'x'.repeat(1200))]) {
      observedSpawn(() => run([], () => protectedSourceProbe([process.execPath], () => {
        assert.throws(() => child.spawnSync(process.execPath, ['-e',
          `require('node:fs').accessSync(${JSON.stringify(resource)})`], { encoding: 'utf8' }), /native helper denied effect/);
        const notice = maintenanceDenials().at(-1); assert.equal(notice.native.code, 'ERR_ACCESS_DENIED');
        assert.equal(nativeResults.at(-1).fd3, ''); assert.match(nativeResults.at(-1).stderr, /ERR_ACCESS_DENIED/);
        assert.ok(notice.message.length < 1800); assert.ok(!/[\x00-\x1f\x7f]/.test(notice.message));
        if (resource.endsWith('.credentials.json')) assert.equal(notice.native.resource, '[protected input]');
        else assert.equal(notice.native.resource, resource.slice(0, 512));
      })));
    }
  });
  check('exact native helper still succeeds inside its owned fixture', () => {
    observedSpawn(() => run([], () => protectedSourceProbe([process.execPath], () => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rsp-native-ok-'));
      try {
        const target = path.join(dir, 'allowed');
        const result = child.spawnSync(process.execPath, ['-e',
          `require('node:fs').writeFileSync(${JSON.stringify(target)},'ok');process.stdout.write('native-ok')`], { encoding: 'utf8' });
        assert.equal(result.status, 0, result.stderr); assert.equal(result.stdout, 'native-ok');
        assert.equal(fs.readFileSync(target, 'utf8'), 'ok'); assert.deepEqual(maintenanceDenials(), []);
      } finally { fs.rmSync(dir, { recursive: true }); }
    })));
  });
  restoration = true;
  for (const entry of WITHDRAWN_VECTOR_ENTRIES) {
    for (const change of ['live', 'backup', 'replaced backup']) check(`withdrawal protects ${entry.id} from a concurrent change to ${change}`, () => {
      const source = path.join(root, 'global', ...entry.suffix), saved = source + '.rsp-backup';
      const upstream = entry.edits.map(edit => edit.find).join('\n');
      const prior = composeCliContribution(upstream, [entry]);
      assert.deepEqual(prior.missing, []);
      put(source, prior.next);
      put(saved, upstream);
      const sync = fs.fsyncSync;
      let inserted = false, result;
      fs.fsyncSync = fd => {
        sync(fd);
        if (inserted) return;
        inserted = true;
        if (change === 'replaced backup') {
          put(saved + '.new', upstream);
          fs.renameSync(saved + '.new', saved);
        } else fs.appendFileSync(change === 'live' ? source : saved, '\n// new edit');
      };
      try { result = apply([], { files: [source] }); }
      finally { fs.fsyncSync = sync; }
      assert.ok(inserted);
      assert.equal(result.restored, 0);
      assert.equal(result.errors, 1);
      assert.equal(fs.readFileSync(source, 'utf8'), prior.next + (change === 'live' ? '\n// new edit' : ''));
      assert.equal(fs.readFileSync(saved, 'utf8'), upstream + (change === 'backup' ? '\n// new edit' : ''));
    });
  }
  for (const writer of ['plugin', 'cli']) for (const event of ['occupied', 'replaced', 'reused', 'rewritten', 'appended', 'mode-changed']) {
    check(`${writer} leaves another writer's ${event} staging file intact`, () => {
      reset();
      const before = [snapshot(file), snapshot(backup)];
      const peer = file + '.other-writer';
      if (['occupied', 'replaced', 'reused'].includes(event)) put(peer, 'independent output', 0o600);
      const original = { openSync: fs.openSync, fsyncSync: fs.fsyncSync, renameSync: fs.renameSync };
      const prefix = path.join(path.dirname(file), `.${path.basename(file)}.rsp-tmp-`);
      let stage, injected, failed;
      function insert() {
        original.renameSync(peer, stage);
        injected = snapshot(stage);
      }
      fs.openSync = (name, flags, ...args) => {
        if ((flags === 'wx' || (flags & fs.constants.O_EXCL)) && String(name).startsWith(prefix)) {
          stage = name;
          if (event === 'occupied') insert();
        }
        return original.openSync(name, flags, ...args);
      };
      fs.fsyncSync = fd => {
        original.fsyncSync(fd);
        if (stage && !injected && event === 'replaced') insert();
        if (!stage || injected || !['rewritten', 'appended', 'mode-changed'].includes(event)) return;
        const originalBytes = fs.readFileSync(stage);
        if (event === 'rewritten') {
          originalBytes[0] ^= 1;
          fs.writeFileSync(stage, originalBytes);
        } else if (event === 'appended') fs.appendFileSync(stage, '!');
        else fs.chmodSync(stage, 0o600);
        assert.equal(fs.lstatSync(stage).ino, fs.fstatSync(fd).ino);
        injected = snapshot(stage);
      };
      fs.renameSync = (from, to) => {
        original.renameSync(from, to);
        if (from === stage && event === 'reused') insert();
      };
      try {
        if (writer === 'cli') failed = restore().errors !== 0;
        else {
          try { writeIfChanged(file, 'new hook', { expectedCurrent: patched.toString() }); failed = false; }
          catch (error) { assert.ok(['EEXIST', 'RSP_CONCURRENT_CHANGE'].includes(error.code)); failed = true; }
        }
      } finally { Object.assign(fs, original); }
      try {
        assert.ok(injected);
        assert.equal(failed, event !== 'reused');
        assert.deepEqual(snapshot(stage), injected);
        if (failed) assert.deepEqual([snapshot(file), snapshot(backup)], before);
        else assert.deepEqual(fs.readFileSync(file), writer === 'cli' ? pristine : Buffer.from('new hook'));
      } finally { if (injected && fs.existsSync(stage)) fs.unlinkSync(stage); }
    });
  }
  for (const change of ['content', 'mode', 'new backup', 'new live inode', 'extra live link']) {
    check(`plugin restore retains recovery evidence on a late ${change} change`, () => {
      reset();
      const rename = fs.renameSync;
      let observed, result;
      fs.renameSync = (from, to) => {
        rename(from, to);
        if (to !== file) return;
        if (change === 'content') fs.writeFileSync(file, 'concurrent update');
        if (change === 'mode') fs.chmodSync(file, 0o600);
        if (change === 'new live inode') {
          put(file + '.incoming', pristine, 0o644);
          rename(file + '.incoming', file);
        }
        if (change === 'extra live link') fs.linkSync(file, file + '.linked');
        if (change === 'new backup') {
          put(backup + '.incoming', pristine, 0o751);
          rename(backup + '.incoming', backup);
        }
        observed = [snapshot(file), snapshot(backup)];
      };
      try {
        result = restoreFromBackup(file, {
          isKnownPatched: (saved, current) => saved === pristine.toString() && current === patched.toString(),
        });
        assert.ok(observed);
        assert.equal(result.restored, false);
        assert.equal(result.unresolved, true);
        assert.deepEqual([snapshot(file), snapshot(backup)], observed);
      } finally {
        fs.renameSync = rename;
        if (change === 'extra live link') fs.unlinkSync(file + '.linked');
      }
    });
  }
  check('restore atomically publishes exact backup bytes and mode with both grants', () => {
    reset(); const before = snapshot(file); succeeded(run([file, backup], restore));
    assert.deepEqual(fs.readFileSync(file), pristine); assert.equal(fs.statSync(file).mode & 0o7777, 0o751);
    assert.notEqual(snapshot(file).identity.ino, before.identity.ino); assert.equal(fs.existsSync(backup), false);
    assert.equal(fs.readdirSync(path.dirname(file)).some(name => name.includes('.rsp-tmp-')), false);
  });
  check('missing either sibling grant leaves source and backup unchanged', () => {
    for (const grants of [[file], [backup], []]) {
      reset(); const before = [snapshot(file), snapshot(backup)];
      const result = run(grants, restore); assert.equal(result.errors, 1); assert.equal(result.restored, 0);
      assert.deepEqual([snapshot(file), snapshot(backup)], before);
    }
  });
  check('restore preserves non-ASCII and raw bytes; same-body mode drift still uses atomic publication', () => {
    const bytes = Buffer.concat([Buffer.from('// café λ\n'), Buffer.from([0, 0xff, 0x80, 0x0a])]);
    reset(patched, bytes, 0o644, 0o750); succeeded(run([file, backup], restore));
    assert.deepEqual(fs.readFileSync(file), bytes); assert.equal(fs.statSync(file).mode & 0o7777, 0o750);
    reset(patched, patched, 0o644, 0o750); const before = snapshot(file);
    succeeded(run([file, backup], restore)); assert.deepEqual(fs.readFileSync(file), patched);
    assert.equal(fs.statSync(file).mode & 0o7777, 0o750); assert.notEqual(snapshot(file).identity.ino, before.identity.ino);
  });
  check('source or backup replacement and hardlink changes refuse before source publication', () => {
    for (const target of [file, backup]) for (const kind of ['replace', 'hardlink']) {
      reset(); const grant = policy([file, backup]), rawRename = fs.renameSync, rawLink = fs.linkSync, rawUnlink = fs.unlinkSync;
      const extra = target + '.fixture-peer'; put(extra, fs.readFileSync(target));
      const bodies = [snapshot(file).body, snapshot(backup).body]; let before;
      withProtectedMaintenance(grant, control, () => {
        if (kind === 'replace') rawRename(extra, target);
        else { rawUnlink(extra); rawLink(target, extra); }
        before = [file, backup].map((name, index) => ({ body: bodies[index], identity: identity(name) }));
        const result = restore();
        assert.equal(result.errors, 1, `${target} ${kind}: ${JSON.stringify(result)}`); assert.equal(result.restored, 0);
      });
      assert.deepEqual([snapshot(file), snapshot(backup)], before);
      if (fs.existsSync(extra)) fs.unlinkSync(extra);
    }
  });
  check('atomic publication failure retains the backup and original source', () => {
    reset(); const before = [snapshot(file), snapshot(backup)];
    run([file, backup], () => {
      const rename = fs.renameSync; fs.renameSync = (from, to) => {
        if (to === file) throw Object.assign(Error('fixture atomic failure'), { code: 'EIO' });
        return rename(from, to);
      };
      try { const result = restore(); assert.equal(result.errors, 1); assert.equal(result.restored, 0); }
      finally { fs.renameSync = rename; }
    });
    assert.deepEqual([snapshot(file), snapshot(backup)], before);
  });
  check('source or backup changes after staging refuse the atomic swap', () => {
    for (const target of [file, backup]) {
      reset(); const extra = target + '.staging-peer'; put(extra, fs.readFileSync(target), fs.statSync(target).mode & 0o7777);
      const rawRename = fs.renameSync; let injected = false;
      const result = run([file, backup], () => {
        const fsync = fs.fsyncSync; fs.fsyncSync = fd => {
          const value = fsync(fd); if (!injected) { rawRename(extra, target); injected = true; } return value;
        };
        try { return restore(); } finally { fs.fsyncSync = fsync; }
      });
      assert.equal(injected, true); assert.equal(result.errors, 1, result.log.join('\n')); assert.equal(result.restored, 0);
      assert.deepEqual(fs.readFileSync(file), patched); assert.deepEqual(fs.readFileSync(backup), pristine);
      const prefix = `.${path.basename(file)}.rsp-tmp-${process.pid}`;
      const staged = fs.readdirSync(path.dirname(file)).filter(name => name.startsWith(prefix));
      // Replacement of the admitted source also refuses its temporary cleanup.
      // Keep that honest partial effect; only this disposable fixture cleans up
      // after protection has unwound. The publisher does not bypass custody.
      assert.equal(staged.length, Number(target === file));
      for (const name of staged) {
        const entry = path.join(path.dirname(file), name);
        assert.deepEqual(fs.readFileSync(entry), pristine); fs.unlinkSync(entry);
      }
    }
  });
  check('post-publication body or mode readback failure preserves the backup', () => {
    for (const kind of ['body', 'mode']) {
      reset(); const beforeBackup = snapshot(backup), rawWrite = fs.writeFileSync, rawChmod = fs.chmodSync;
      run([file, backup], () => {
        const rename = fs.renameSync; fs.renameSync = (from, to) => {
          const result = rename(from, to);
          if (to === file) { if (kind === 'body') rawWrite(file, 'injected corruption'); else rawChmod(file, 0o600); }
          return result;
        };
        try { const result = restore(); assert.equal(result.errors, 1); assert.equal(result.restored, 0); }
        finally { fs.renameSync = rename; }
      });
      assert.deepEqual(snapshot(backup), beforeBackup);
    }
  });
  check('final coupled admission refuses same-byte source replacement or hardlink, including no-op restoration', () => {
    for (const noOp of [false, true]) for (const kind of ['replace', 'hardlink']) {
      reset(patched, noOp ? patched : pristine, noOp ? 0o751 : 0o644, 0o751);
      const extra = file + '.readback-peer', rawRename = fs.renameSync, rawLink = fs.linkSync;
      if (kind === 'replace') put(extra, fs.readFileSync(backup), 0o751);
      const beforeBackup = snapshot(backup); let injected = false;
      const result = run([file, backup], () => {
        const read = fs.readFileSync; let sourceBufferReads = 0;
        fs.readFileSync = (...args) => {
          const value = read(...args);
          if (args[0] === file && Buffer.isBuffer(value) && ++sourceBufferReads === 2) {
            if (kind === 'replace') rawRename(extra, file); else rawLink(file, extra);
            injected = true;
          }
          return value;
        };
        try { return restore(); } finally { fs.readFileSync = read; }
      });
      assert.equal(injected, true, `${noOp}/${kind}: ${JSON.stringify(result)}`);
      assert.equal(result.errors, 1, result.log.join('\n')); assert.equal(result.restored, 0);
      assert.deepEqual(snapshot(backup), beforeBackup);
      if (fs.existsSync(extra)) fs.unlinkSync(extra);
    }
  });
  check('already exact source avoids replacement; qualified native source retains its historical backup', () => {
    reset(patched, patched, 0o751, 0o751); const same = snapshot(file);
    succeeded(run([file, backup], restore)); assert.deepEqual(snapshot(file), same); assert.equal(fs.existsSync(backup), false);
    const published = JSON.parse(fs.readFileSync(new URL('./fixtures/native-init/3.85.1.json', import.meta.url)));
    const packageRoot = path.join(root, 'global/@claude-flow/cli');
    for (const member of Object.values(published.members)) {
      const bytes = gunzipSync(Buffer.from(member.gzipBase64, 'base64'));
      assert.equal(bytes.length, member.size); assert.equal(hash(bytes), member.sha256);
      put(path.join(packageRoot, member.path.replace(/^package\//, '')), bytes);
    }
    put(path.join(packageRoot, 'package.json'), JSON.stringify({ name: published.package, version: published.version }));
    const nativeFile = path.join(packageRoot, published.members.executor.path.replace(/^package\//, ''));
    const nativeBackup = nativeFile + '.rsp-backup'; put(nativeBackup, 'historical backup', 0o600);
    const before = [snapshot(nativeFile), snapshot(nativeBackup)], result = run([], () => apply([], { files: [nativeFile] }));
    assert.equal(result.errors, 0, result.log.join('\n')); assert.equal(result.restored, 0);
    assert.match(result.log.join('\n'), /preserved-upstream/); assert.deepEqual([snapshot(nativeFile), snapshot(nativeBackup)], before);
  });
} finally {
  // Only inert fixture diagnostics are retained; production diagnostics never
  // include raw helper argv, source excerpts, stacks or complete stderr.
  console.log(JSON.stringify({ nativeFixtures: nativeResults, diagnosticsOnly, checks, failures }));
  fs.rmSync(root, { recursive: true, force: true });
}
process.exitCode = failures ? 1 : 0;
