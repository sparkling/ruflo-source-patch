// Only inert source files and owned native disposable fixtures are exercised.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { captureSourceWrite, withProtectedMaintenance, assertSourceMutations,
  maintenanceDenials, protectedQualification, protectedSourceProbe } from '../lib/protected-source-maintenance.mjs';
import { writeIfChanged, restoreFromBackup } from '../lib/pristine.mjs';

const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'rsp-protected-')));
process.on('exit', () => fs.rmSync(root, { recursive: true, force: true }));
Object.assign(process.env, { RUFLO_SOURCE_PATCH_HOME: root, RUFLO_NPX_ROOT: path.join(root, 'npx'),
  RUFLO_GLOBAL_ROOT: path.join(root, 'global'), RSP_CODEX_HOME: path.join(root, '.codex'),
  RSP_RUVNET_BRAIN_HOME: path.join(root, 'brain'), RSP_RUVNET_BRAIN_RUNTIME: path.join(root, 'runtime'),
  RSP_RUVNET_BRAIN_MARKETPLACE: path.join(root, 'marketplace') });
const exportsOwner = await import('../lib/ruflo-codex-mod-exports/patcher.mjs');
const { nativeProfiles } = await import('../lib/ruflo-codex-mod-exports/artifacts.mjs');
const captureOwner = await import('../lib/brain-capture-diagnostics/patcher.mjs');
const captureRoute = await import('../lib/brain-capture-diagnostics/native-route.mjs');
const boundaryOwner = await import('../lib/brain-managed-memory-boundary/patcher.mjs');
const boundaryTransforms = await import('../lib/brain-managed-memory-boundary/transforms.mjs');
const { surfaceFiles } = await import('../lib/brain-managed-memory-boundary/discovery.mjs');
const control = path.join(root, 'control'); fs.mkdirSync(control);
const source = path.join(root, 'plugin.mjs'), backup = source + '.rsp-backup';
const preload = fileURLToPath(new URL('./guard-real-runtime.mjs', import.meta.url));
const nodePreloads = process.env.NODE_OPTIONS ? [captureSourceWrite(preload)] : [];
const policy = files => ({ writableSources: files.map(captureSourceWrite), nodePreloads });
const run = (files, operation) => withProtectedMaintenance(policy(files), control, operation);
const put = (file, body) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, body); };
const snapshot = files => files.map(file => {
  if (!fs.existsSync(file)) return { file, absent: true };
  const stat = fs.statSync(file);
  return { file, mode: stat.mode, ino: stat.ino, nlink: stat.nlink, mtime: stat.mtimeMs, ctime: stat.ctimeMs,
    sha256: createHash('sha256').update(fs.readFileSync(file)).digest('hex') };
});
let failures = 0, checks = 0;
function check(name, operation) {
  checks++;
  try { operation(); console.log(`PASS ${name}`); }
  catch (error) { failures++; console.error(`FAIL ${name}: ${error.stack}`); }
}
try {
  fs.writeFileSync(source, 'native\n');
  check('native atomic plugin writer works with exact source and absent backup custody', () => {
    run([source, backup], () => {
      assertSourceMutations([source, backup]);
      writeIfChanged(backup, 'native\n');
      assert.equal(writeIfChanged(source, 'patched\n'), true);
      assert.equal(writeIfChanged(source, 'patched\n'), false);
    });
    assert.equal(fs.readFileSync(source, 'utf8'), 'patched\n');
    assert.equal(fs.readFileSync(backup, 'utf8'), 'native\n');
  });
  check('ungranted required source effect is recorded even when caught', () => {
    run([], () => {
      assert.throws(() => protectedQualification('file:plugin', () => {
        try { fs.writeFileSync(source, 'corrupt'); } catch { /* emulate a native callback */ }
        return { ok: true };
      }), /protected maintenance refused/);
      assert.equal(maintenanceDenials()[0].write, true);
      assert.equal(maintenanceDenials()[0].unit, 'file:plugin');
    });
    assert.equal(fs.readFileSync(source, 'utf8'), 'patched\n');
  });
  check('exact native lock hard-link publication and owned release are permitted', () => {
    run([], () => {
      const candidate = path.join(control, `state.json.mutation.lock.candidate-${process.pid}-abc`);
      const lock = path.join(control, 'state.json.mutation.lock');
      fs.writeFileSync(candidate, '{"owner":"fixture"}', { flag: 'wx', mode: 0o600 });
      fs.linkSync(candidate, lock); fs.unlinkSync(candidate);
      assert.equal(fs.readFileSync(lock, 'utf8'), '{"owner":"fixture"}'); fs.unlinkSync(lock);
    });
  });
  check('retargeted parent invalidates the grant before a write', () => {
    const dir = path.join(root, 'bound'); fs.mkdirSync(dir);
    const file = path.join(dir, 'source.mjs'); fs.writeFileSync(file, 'original');
    const captured = policy([file]);
    fs.renameSync(dir, dir + '-old'); fs.mkdirSync(dir); fs.writeFileSync(file, 'replacement');
    assert.throws(() => withProtectedMaintenance(captured, control, () => {}), /grant changed/);
    assert.equal(fs.readFileSync(file, 'utf8'), 'replacement');
  });
  check('hard-linked shared source cannot acquire write custody', () => {
    const alias = path.join(root, 'hard.mjs'); fs.linkSync(source, alias);
    try { assert.throws(() => captureSourceWrite(alias), /single-link/); }
    finally { fs.unlinkSync(alias); }
  });
  check('official vendor source, backups and mode changes remain protected', () => {
    const dir = path.join(root, 'node_modules/@google/gemini-cli/bundle'); fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, 'chunk-NATIVE.js'); fs.writeFileSync(file, 'native client');
    assert.throws(() => captureSourceWrite(file), /vendor/);
    run([], () => {
      assert.equal(fs.readFileSync(file, 'utf8'), 'native client');
      for (const operation of [() => fs.writeFileSync(file + '.rsp-backup', 'old'),
        () => fs.chmodSync(file, 0o600), () => fs.unlinkSync(file)]) assert.throws(operation, /vendor/);
    });
  });
  check('native inverse cannot restore historical vendor bytes or delete their backup', () => {
    const file = path.join(root, 'node_modules/@google/gemini-cli/bundle/chunk-HISTORICAL.js');
    fs.writeFileSync(file, 'known historical patch'); fs.writeFileSync(file + '.rsp-backup', 'native original');
    run([], () => assert.throws(() => restoreFromBackup(file, {
      isKnownPatched: (saved, current) => saved === 'native original' && current === 'known historical patch',
      hasPatch: source => source === 'known historical patch',
    }), /vendor/));
    assert.equal(fs.readFileSync(file, 'utf8'), 'known historical patch');
    assert.equal(fs.readFileSync(file + '.rsp-backup', 'utf8'), 'native original');
  });
  check('renamed package and symlink aliases do not grant vendor mutation', () => {
    const dir = path.join(root, 'renamed'); fs.mkdirSync(dir);
    fs.writeFileSync(path.join(dir, 'package.json'), '{"name":"@openai/codex"}');
    const file = path.join(dir, 'entry.js'); fs.writeFileSync(file, 'native');
    const alias = path.join(root, 'alias.mjs'); fs.symlinkSync(file, alias);
    assert.throws(() => captureSourceWrite(alias), /vendor/);
    run([], () => assert.throws(() => fs.writeFileSync(alias, 'bad'), /vendor/));
  });
  check('managed artifact and an innocently named alias are refused before payload reads', () => {
    const file = path.join(root, 'memory.db'), alias = path.join(root, 'pretend.mjs');
    fs.writeFileSync(file, 'inert fixture'); fs.symlinkSync(file, alias);
    run([], () => {
      assert.throws(() => fs.readFileSync(file), /managed/);
      assert.throws(() => fs.readFileSync(alias), /protected physical/);
      assert.throws(() => fs.writeFileSync(file, 'bad'), /managed/);
    });
    assert.equal(fs.readFileSync(file, 'utf8'), 'inert fixture');
  });
  check('dotted credential filename and physical alias are refused before reading inert bytes', () => {
    const file = path.join(root, '.credentials.json'), alias = path.join(root, 'inert-account-source.mjs');
    put(file, 'inert test marker; no credentials'); fs.symlinkSync(file, alias);
    run([], () => {
      assert.throws(() => fs.readFileSync(file), /managed or credential input/);
      assert.throws(() => fs.readFileSync(alias), /protected physical input/);
    });
    assert.equal(fs.readFileSync(file, 'utf8'), 'inert test marker; no credentials');
  });
  check('inert RVF and sidecar names cannot be read or mutated through source maintenance', () => {
    for (const name of ['agentdb.rvf', 'agentdb.rvf-wal', 'agentdb.rvf.lock']) {
      const file = path.join(root, name), alias = path.join(root, name.replaceAll('.', '_') + '.mjs');
      put(file, 'inert managed-artifact marker'); fs.symlinkSync(file, alias);
      run([], () => {
        assert.throws(() => fs.readFileSync(file), /managed or credential input/);
        assert.throws(() => fs.readFileSync(alias), /protected physical input/);
        assert.throws(() => fs.unlinkSync(file), /managed or credential input/);
      });
      assert.equal(fs.readFileSync(file, 'utf8'), 'inert managed-artifact marker');
    }
  });
  check('unowned descriptor cannot be used to read or write a source', () => {
    const fd = fs.openSync(source, 'r+');
    try { run([], () => {
      assert.throws(() => fs.readSync(fd, Buffer.alloc(1), 0, 1, 0), /unowned descriptor/);
      assert.throws(() => fs.writeSync(fd, 'bad'), /unowned descriptor/);
    }); } finally { fs.closeSync(fd); }
  });
  check('a real native child can run an owned inert fixture with original guards', () => {
    run([], () => protectedSourceProbe([source], () => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rsp-owned-proof-'));
      try {
        const fixture = path.join(dir, 'fixture.mjs');
        fs.writeFileSync(fixture, "import fs from 'node:fs'; fs.writeFileSync(new URL('result',import.meta.url),'ok'); console.log('native fixture passed');");
        const result = spawnSync(process.execPath, [fixture], { encoding: 'utf8', timeout: 5000 });
        assert.equal(result.status, 0, String(result.stderr));
        assert.match(result.stdout, /native fixture passed/);
        assert.equal(fs.readFileSync(path.join(dir, 'result'), 'utf8'), 'ok');
      } finally { fs.rmSync(dir, { recursive: true }); }
    }));
  });
  check('a caught child filesystem denial remains an independently recorded refusal', () => {
    run([], () => protectedSourceProbe([source], () => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rsp-denied-proof-'));
      try {
        const fixture = path.join(dir, 'fixture.mjs');
        fs.writeFileSync(fixture, `import fs from 'node:fs'; try { fs.writeFileSync(${JSON.stringify(source)},'bad'); } catch {} console.log('caught');`);
        assert.throws(() => spawnSync(process.execPath, [fixture], { encoding: 'utf8', timeout: 5000 }), /helper denied/);
        assert.ok(maintenanceDenials().some(d => d.message.startsWith('helper ') && d.write));
      } finally { fs.rmSync(dir, { recursive: true }); }
    }));
    assert.equal(fs.readFileSync(source, 'utf8'), 'patched\n');
  });
  check('helper network use and unsupported subprocesses are refused', () => {
    run([], () => protectedSourceProbe([source], () => {
      assert.throws(() => spawnSync('/bin/sh', ['-c', 'true']), /unqualified native helper/);
      assert.throws(() => spawnSync(process.execPath, ['--input-type=module', '-e',
        "import net from 'node:net'; try { net.connect(1,'127.0.0.1'); } catch {}"], { encoding: 'utf8', timeout: 5000 }), /helper denied/);
    }));
  });
  check('native export owner publishes exact absent artifacts through link-before-unlink', () => {
    const profiles = JSON.parse(fs.readFileSync(new URL('./fixtures/ruflo-codex-mod-exports/source-profiles.json', import.meta.url)));
    const [plugin, data] = Object.entries(profiles)[0], owner = path.join(root, 'native-exports');
    const dir = path.join(owner, plugin); fs.mkdirSync(dir, { recursive: true });
    for (const [relative, body] of Object.entries(data.files)) {
      const file = path.join(dir, relative); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, body);
    }
    const surface = { root: dir, owner, plugin, version: data.version }, plan = exportsOwner.prepare(surface);
    const writes = plan.artifacts.flatMap(item => [item.file, ...(item.needsBackup ? [item.file + '.rsp-backup'] : [])]);
    const before = snapshot(writes), manifest = plan.artifacts.find(item => item.relative === '.codex-plugin/plugin.json').file;
    for (const denied of [manifest, ...writes.filter(file => file.endsWith('.rsp-backup'))]) {
      run(writes.filter(file => file !== denied), () => {
        const result = exportsOwner.apply([surface]);
        assert.equal(result.errors, 1, result.log.join('\n'));
        assert.equal(result.patched, 0); assert.equal(result.backups, 0);
        assert.ok(maintenanceDenials().some(row => row.file === denied && row.write));
      });
      assert.deepEqual(snapshot(writes), before, 'late manifest/backup refusal must not strand earlier exports');
    }
    run(writes, () => {
      const result = exportsOwner.apply([surface]);
      assert.equal(result.errors, 0, result.log.join('\n'));
      assert.equal(result.patched, 3); assert.equal(result.incomplete, 0);
    });
    for (const item of exportsOwner.prepare(surface).artifacts) {
      assert.equal(item.absent, undefined); assert.equal(item.upgrade, undefined);
      assert.equal(fs.statSync(item.file).nlink, 1);
    }
    run([], () => assert.equal(exportsOwner.apply([surface]).unchanged, 3));
  });
  check('actual capture preparation refuses the complete archive plan before any earlier archive or backup', () => {
    const native = fs.readFileSync(new URL('./fixtures/brain-capture-diagnostics/session-snapshot-hook.mjs', import.meta.url), 'utf8');
    const next = captureOwner.patchSource(native).next;
    const inline = native.replace(captureRoute.NATIVE_LEARNING_CALL, captureRoute.INLINE_LEARNING_CALL);
    const bad = next.replace(captureRoute.NATIVE_LEARNING_CALL, captureRoute.INLINE_LEARNING_CALL);
    const files = [0, 1].map(n => path.join(root, 'capture-' + n, 'session-snapshot-hook.mjs'));
    const effects = files.flatMap(file => {
      put(file, bad); put(file + '.rsp-backup', inline);
      return [file, file + '.rsp-backup', captureRoute.preservedRoutePath(file, bad),
        captureRoute.preservedRoutePath(file + '.rsp-backup', inline)];
    });
    const before = snapshot(effects), denied = effects.at(-1);
    run(effects.filter(file => file !== denied), () => {
      const result = captureRoute.prepareNativeLearningRoute(files, captureOwner.patchSource);
      assert.ok(result.errors.some(error => error.includes(denied)), JSON.stringify(result));
      assert.ok(maintenanceDenials().some(row => row.file === denied && row.write));
    });
    assert.deepEqual(snapshot(effects), before, 'late protected archive preserves every earlier member and archive');
    run(effects, () => assert.deepEqual(captureRoute.prepareNativeLearningRoute(files, captureOwner.patchSource).errors, []));
    for (const file of files) {
      assert.equal(fs.readFileSync(file, 'utf8'), next);
      assert.equal(fs.readFileSync(file + '.rsp-backup', 'utf8'), native);
      assert.equal(fs.readFileSync(captureRoute.preservedRoutePath(file, bad), 'utf8'), bad);
      assert.equal(fs.readFileSync(captureRoute.preservedRoutePath(file + '.rsp-backup', inline), 'utf8'), inline);
    }
    run([], () => assert.deepEqual(captureRoute.prepareNativeLearningRoute(files, captureOwner.patchSource), { log: [], errors: [] }));
  });
  check('native Codex declaration backup refusal preserves the complete export surface', () => {
    const profiles = JSON.parse(fs.readFileSync(new URL('./fixtures/ruflo-codex-mod-exports/source-profiles.json', import.meta.url)));
    const [plugin, native] = Object.entries(nativeProfiles)[0], old = profiles[plugin];
    const owner = path.join(root, 'native-declarations'), dir = path.join(owner, plugin);
    for (const [relative, body] of Object.entries(old.files)) put(path.join(dir, relative),
      relative === '.claude-plugin/plugin.json' ? body.replace(`"version": "${old.version}"`, `"version": "${native.version}"`) : body);
    for (const [relative, body] of Object.entries(native.artifacts)) put(path.join(dir, relative), body);
    const surface = { root: dir, owner, plugin, version: native.version }, plan = exportsOwner.prepare(surface);
    const writes = plan.artifacts.flatMap(item => [item.file, ...(item.needsBackup ? [item.file + '.rsp-backup'] : [])]);
    const backups = writes.filter(file => file.endsWith('.rsp-backup')); assert.ok(backups.length > 0);
    const before = snapshot(writes);
    for (const denied of backups) {
      run(writes.filter(file => file !== denied), () => {
        const result = exportsOwner.apply([surface]);
        assert.equal(result.errors, 1); assert.equal(result.patched, 0); assert.equal(result.backups, 0);
        assert.ok(maintenanceDenials().some(row => row.file === denied && row.write));
      });
      assert.deepEqual(snapshot(writes), before);
    }
    run(writes, () => {
      const result = exportsOwner.apply([surface]);
      assert.equal(result.errors, 0, result.log.join('\n')); assert.equal(result.patched, 3);
      assert.equal(result.backups, backups.length);
    });
  });
  check('actual #102 complete plan refuses a late companion or server before all source and backup writes', () => {
    const native = boundaryTransforms.fixtureSources(), brain = process.env.RSP_RUVNET_BRAIN_HOME;
    const active = path.join(brain, 'versions/9.9.9'), runtime = process.env.RSP_RUVNET_BRAIN_RUNTIME;
    put(path.join(active, '.claude-plugin/plugin.json'), '{"name":"ruvnet-brain","version":"9.9.9"}');
    put(path.join(brain, 'active.json'), '{"version":"9.9.9","codeRoot":"versions/9.9.9"}');
    put(path.join(active, 'scripts/hijack-ruvnet.sh'), native.hijack);
    put(path.join(active, 'scripts/hook-shim.mjs'), native.shim);
    put(path.join(active, 'scripts/hook-input.mjs'), '// inert peripheral: never executed');
    for (const dir of [active, runtime]) {
      put(path.join(dir, 'mcp/server.mjs'), '// ruvnet-brain MCP server\n' + native.mcp);
      put(path.join(dir, 'mcp/managed-cli-interface.mjs'), 'export const MANAGED_CLI_TOOLS=[]; export async function callManagedCli(){}\n');
    }
    const surfaces = boundaryOwner.discover(); assert.equal(surfaces.length, 2);
    const effects = surfaces.flatMap(surface => {
      const { vendor, additive } = surfaceFiles(surface);
      return [...vendor.flatMap(spec => [path.join(surface.root, spec.relative), path.join(surface.root, spec.relative) + '.rsp-backup']),
        ...additive.map(relative => path.join(surface.root, relative))];
    });
    const before = snapshot(effects);
    for (const denied of ['mcp/managed-memory-diagnostic.mjs', 'mcp/server.mjs'].map(relative => path.join(runtime, relative))) {
      run(effects.filter(file => file !== denied), () => {
        const result = boundaryOwner.apply();
        assert.equal(result.errors, 1, JSON.stringify(result)); assert.equal(result.patched, 0);
        assert.ok(maintenanceDenials().some(row => row.file === denied && row.write), result.log.join('\n'));
      });
      assert.deepEqual(snapshot(effects), before, 'all companions/backups/source stay exact after the late refusal');
    }
    run(effects, () => {
      const result = boundaryOwner.apply();
      assert.equal(result.errors, 0, result.log.join('\n')); assert.equal(result.incomplete, 0);
      assert.equal(result.patched, 9);
    });
    run([], () => {
      const result = boundaryOwner.apply();
      assert.equal(result.errors, 0, result.log.join('\n')); assert.equal(result.unchanged, 9); assert.equal(result.patched, 0);
    });
  });
  check('exact owned publication pair refuses an additional unbound hard link', () => {
    const file = path.join(root, 'additive.mjs'), temp = file + '.fixture.tmp', extra = file + '.unbound';
    const link = fs.linkSync;
    run([file], () => {
      fs.writeFileSync(temp, 'source', { flag: 'wx' }); fs.linkSync(temp, file);
      link(file, extra); // Deliberate external actor in the inert race fixture.
      assert.throws(() => fs.unlinkSync(temp), /unproved publication alias/);
    });
    assert.equal(fs.readFileSync(file, 'utf8'), 'source');
  });
  check('existing direct writes are refused before truncation', () => {
    const before = fs.readFileSync(source);
    run([source], () => assert.throws(() => fs.openSync(source, 'w'), /native atomic publication/));
    assert.deepEqual(fs.readFileSync(source), before);
  });
  check('exclusive creation protects a replacement inserted at the native open boundary', () => {
    const code = `import fs from 'node:fs'; import assert from 'node:assert/strict';
      const root=${JSON.stringify(root)}, file=root+'/raced.mjs', other=root+'/other.mjs';
      fs.writeFileSync(other,'preserve exact bytes'); const open=fs.openSync, link=fs.linkSync;
      let inserted=false; fs.openSync=(name,flags,...args)=>{
        if(name===file && typeof flags==='number' && (flags&fs.constants.O_CREAT) && !inserted){inserted=true;link(other,file);}
        return open(name,flags,...args);
      };
      const h=await import(${JSON.stringify(new URL('../lib/protected-source-maintenance.mjs?race=1', import.meta.url).href)});
      const policy={writableSources:[h.captureSourceWrite(file)],nodePreloads:[h.captureSourceWrite(${JSON.stringify(preload)})]};
      assert.throws(()=>h.withProtectedMaintenance(policy,root+'/control',()=>fs.openSync(file,'w')),e=>e.code==='EEXIST');
      assert(inserted); assert.equal(fs.readFileSync(other,'utf8'),'preserve exact bytes'); console.log('race preserved');`;
    const result = spawnSync(process.execPath, ['--input-type=module', '-e', code], { encoding: 'utf8', timeout: 5000 });
    assert.equal(result.status, 0, result.stderr); assert.match(result.stdout, /race preserved/);
  });
  check('fixture prefix cannot escape tmp through a symlinked parent', () => {
    const alias = path.join(root, 'outside-parent'); fs.symlinkSync(fileURLToPath(new URL('.', import.meta.url)), alias);
    run([], () => protectedSourceProbe([source], () => assert.throws(() =>
      fs.mkdtempSync(path.join(alias, 'rsp-forbidden-created-')), /unqualified fixture creation/)));
  });
} finally { fs.rmSync(root, { recursive: true, force: true }); }
console.log(`${checks - failures}/${checks} protected maintenance checks passed`);
if (failures) process.exitCode = 1;
