import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { patchSource, reverseSource, isPatched, readerSource, preflight } from '../lib/brain-codex-input/patcher.mjs';
import { nativeOwnershipSatisfied } from '../lib/brain-wrapper-ownership/native.mjs';

const native = fs.readFileSync(new URL('./fixtures/brain-codex-input/native-4.7.28.mjs', import.meta.url), 'utf8');
const patched = patchSource(native);
const currentNative = fs.readFileSync(new URL('./fixtures/brain-codex-input/native-5.4.1.mjs', import.meta.url), 'utf8');
assert.deepEqual(patchSource(currentNative), { next: currentNative, applied: [], missing: [] });
assert(isPatched(currentNative));
assert.equal(reverseSource(currentNative), currentNative, 'native reader is never downgraded');
assert(patchSource(currentNative.replace('250)', '251)')).missing.length);
assert.deepEqual(patched.missing, []);
assert(isPatched(patched.next));
assert.equal(reverseSource(patched.next), native);
assert.equal(patchSource(patched.next).next, patched.next);
assert(patchSource(native + native).missing.length);
assert(patchSource(native.replace('250)', '251)')).missing.length);
assert(patchSource(patched.next.replace('250)', '251)')).missing.length);
assert(nativeOwnershipSatisfied(fs.readFileSync(new URL('./fixtures/brain-wrapper-ownership/native-4.7.14.mjs', import.meta.url), 'utf8')
  + "\n// The bridge's previous bytes"));
const sandbox = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'rsp-codex-input-')));
const env = { ...process.env, HOME: sandbox, RUFLO_SOURCE_PATCH_HOME: sandbox,
  RUFLO_GLOBAL_ROOT: path.join(sandbox, 'global/node_modules'),
  RUFLO_NPX_ROOT: path.join(sandbox, '.npm/_npx'),
  RSP_RUVNET_BRAIN_HOME: path.join(sandbox, '.cache/ruvnet-brain'),
  CODEX_HOME: path.join(sandbox, '.codex'), RSP_CODEX_HOME: path.join(sandbox, '.codex'),
  RSP_RUVNET_BRAIN_MARKETPLACE: path.join(sandbox, '.claude/plugins/marketplaces/ruvnet-brain'),
  RSP_RUVNET_BRAIN_RUNTIME: path.join(sandbox, '.claude/ruvnet-brain') };
async function run(source, bytes, chunkSize, hold = false) {
  // A slow child can receive every write as one complete JSON value. Signal
  // after the original readable handler drains the first incomplete piece.
  const split = bytes.length > chunkSize;
  const script = readerSource(source) + `
    import { writeSync } from 'node:fs';
    const pending = readHookInput();
    if (${split}) process.stdin.once('readable', () => writeSync(3, '1'));
    process.stdout.write(await pending, () => process.exit(0));`;
  const child = spawn(process.execPath, ['--input-type=module', '-e', script], { env, stdio: ['pipe', 'pipe', 'pipe', 'pipe'] });
  const chunks = []; let err = '';
  child.stdout.on('data', b => chunks.push(b)); child.stderr.on('data', b => { err += b; });
  child.stdin.on('error', () => {});
  const completed = new Promise((resolve, reject) => {
    const timer = setTimeout(() => { child.kill(); reject(Error('reader exceeded bounded deadline')); }, 3000);
    child.once('error', reject);
    child.once('close', code => { clearTimeout(timer); code === 0 ? resolve(Buffer.concat(chunks)) : reject(Error(err || 'exit ' + code)); });
  });
  const first = split && new Promise(resolve => child.stdio[3].once('data', () => resolve(true)));
  for (let start = 0; start < bytes.length && child.exitCode === null; start += chunkSize) {
    child.stdin.write(bytes.subarray(start, start + chunkSize));
    if (start === 0 && split) assert(await Promise.race([first, completed.then(() => false)]), 'first input reached the reader');
  }
  if (!hold) child.stdin.end();
  return completed;
}
try {
  const large = Buffer.from(JSON.stringify({ value: 'x'.repeat(12000) }));
  const broken = await run(native, large, 4096);
  assert.equal(broken.length, large.length * 2, 'pristine split pipe duplicates every chunk');
  assert.throws(() => JSON.parse(broken));
  for (const size of [4096, 8192, 65536]) {
    assert.deepEqual(await run(patched.next, large, size, true), large, 'full JSON without EOF');
  }
  const unicode = Buffer.from(JSON.stringify({ value: 'é🙂'.repeat(1900) }));
  assert.deepEqual(await run(patched.next, unicode, 4097), unicode, 'split UTF-8 bytes preserved');
  const small = Buffer.from('{"safe":true}');
  assert.deepEqual(await run(patched.next, small, 4096), small);
  const partial = Buffer.from('{"incomplete":');
  assert.deepEqual(await run(patched.next, partial, 4096, true), partial, 'idle returns unchanged incomplete input');
  const invalid = Buffer.from('not JSON');
  assert.deepEqual(await run(patched.next, invalid, 4096), invalid);
  const oversized = Buffer.alloc(1100000, 120);
  const limited = await run(patched.next, oversized, oversized.length);
  assert.equal(limited.length, 1024 * 1024, 'native input cap retained');
  assert.throws(() => JSON.parse(limited));
  for (const [bytes, size, hold] of [[large, 4096, true], [unicode, 4097, true],
    [partial, 4096, true], [invalid, 4096, false]])
    assert.deepEqual(await run(currentNative, bytes, size, hold), bytes, 'published native reader contract');
  assert.equal((await run(currentNative, oversized, oversized.length)).length, 1024 * 1024);
  // No stream events: exercise the unchanged polling fallback without a live pipe.
  const pollSource = readerSource(patched.next)
    + '\nconst b = await readHookInput(); globalThis.result = b.toString();';
  const { runInNewContext } = await import('node:vm');
  let pending = Buffer.from('{"polled":true}');
  const stream = { on() {}, once() {}, off() {}, pause() {}, resume() {},
    read() { const next = pending; pending = null; return next; } };
  const ctx = { process: { stdin: stream }, Buffer, setTimeout, clearTimeout, setInterval, clearInterval };
  await runInNewContext('(async () => {' + pollSource + '})()', ctx);
  assert.equal(ctx.result, '{"polled":true}');
  let alternate = false;
  stream.read = () => { alternate = !alternate; return alternate ? Buffer.from('x') : null; };
  const started = Date.now();
  await runInNewContext('(async () => {' + pollSource + '})()', ctx);
  assert(Date.now() - started < 1500, 'hard deadline bounds continuously arriving invalid chunks');
  assert(ctx.result.length > 1);

  const brain = env.RSP_RUVNET_BRAIN_HOME;
  const stable = path.join(brain, 'codex-hook.mjs');
  const active = path.join(brain, 'versions/4.7.28');
  const retained = path.join(brain, 'versions/4.7.27');
  const write = (file, value) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, value); };
  for (const [root, version, suffix] of [[active, '4.7.28', 'active'], [retained, '4.7.27', 'retained']]) {
    write(path.join(root, '.claude-plugin/plugin.json'), JSON.stringify({ name: 'ruvnet-brain', version }));
    write(path.join(root, 'scripts/codex-hook-wrapper.mjs'), native + '\n// ' + suffix);
  }
  write(path.join(brain, 'active.json'), JSON.stringify({ version: '4.7.28', codeRoot: active }));
  const oldFile = path.join(retained, 'scripts/codex-hook-wrapper.mjs');
  write(stable, fs.readFileSync(oldFile));
  const module = fileURLToPath(new URL('../lib/brain-codex-input/patcher.mjs', import.meta.url));
  const probe = (probeEnv = env, physical = false) => {
    const p = spawnSync(process.execPath, ['--input-type=module', '-e',
      `import fs from 'node:fs'; import {discover,preflight} from ${JSON.stringify(module)}; const files=discover().map(file=>${physical} ? fs.realpathSync(file) : file); console.log(JSON.stringify({files,...preflight(files)}));`], { env: probeEnv, encoding: 'utf8' });
    assert.equal(p.status, 0, p.stderr); return JSON.parse(p.stdout);
  };
  const before = probe(); assert.equal(before.ok, true, JSON.stringify(before)); assert.equal(before.files.length, 3);
  const compose = fileURLToPath(new URL('../lib/plugin-compose.mjs', import.meta.url));
  const composition = expression => {
    const p = spawnSync(process.execPath, ['--input-type=module', '-e',
      `import {applyComposed,reconcile} from ${JSON.stringify(compose)}; console.log(JSON.stringify(${expression}));`], { env, encoding: 'utf8' });
    assert.equal(p.status, 0, p.stderr); const result = JSON.parse(p.stdout);
    assert.equal(result.errors, 0, JSON.stringify(result));
    assert.equal(result.incomplete || 0, 0, JSON.stringify(result)); return result;
  };
  assert.equal(composition("applyComposed(['brain-codex-input'])").patched, 3);
  assert.equal(composition("applyComposed(['brain-codex-input'])").patched, 0);
  assert.deepEqual(fs.readFileSync(stable), fs.readFileSync(oldFile), 'native retained-generation ownership preserved');
  assert.equal(probe().ok, true);
  assert.equal(preflight([stable]).ok, false, 'stable-only patch cannot break retained ownership');
  assert.equal(composition("reconcile([], ['brain-codex-input'])").restored, 3);
  assert.equal(fs.readFileSync(oldFile, 'utf8'), native + '\n// retained');
  assert.equal(probe().ok, true);
  // Native npm host-sync copies its shipped template even when the active Spine
  // is newer. This exact producer can own a stable wrapper absent from versions/.
  const producer = path.join(env.RUFLO_NPX_ROOT, 'known/node_modules/ruvnet-brain');
  const producerFile = path.join(producer, 'plugin/scripts/codex-hook-wrapper.mjs');
  const installerFile = path.join(producer, 'bin/install.mjs');
  const ownership = fs.readFileSync(new URL('./fixtures/brain-wrapper-ownership/native-4.7.14.mjs', import.meta.url), 'utf8');
  const wiring = fs.readFileSync(new URL('./fixtures/brain-codex-input/native-wire-5.0.0.mjs', import.meta.url), 'utf8');
  const installer = ownership + "\n// The bridge's previous bytes\n" + wiring + "\nconst CODEX_PLUGIN_ID = 'ruvnet-brain@ruvnet-brain';\n";
  write(path.join(producer, 'package.json'), JSON.stringify({ name: 'ruvnet-brain', version: '5.0.0' }));
  write(installerFile, installer); write(producerFile, native + '\n// shipped');
  write(stable, fs.readFileSync(producerFile));
  const produced = probe(); assert(produced.ok, JSON.stringify(produced));
  assert(produced.files.includes(producerFile), 'shipped native template participates in ownership');
  const originals = new Map(produced.files.map(file => [file, fs.readFileSync(file)]));
  assert.equal(composition("applyComposed(['brain-codex-input'])").patched, produced.files.length);
  assert.deepEqual(fs.readFileSync(stable), fs.readFileSync(producerFile));
  assert(probe().ok, 'patched stable/template retain exact native owner equality');
  assert.equal(composition("applyComposed(['brain-codex-input'])").patched, 0);
  assert.equal(composition("reconcile([], ['brain-codex-input'])").restored, produced.files.length);
  for (const [file, bytes] of originals) assert.deepEqual(fs.readFileSync(file), bytes);
  assert.equal(preflight([stable]).ok, false, 'omitted producer cannot authorize a stable-only write');
  const alias = path.join(sandbox, 'account-alias'); fs.symlinkSync(sandbox, alias);
  const aliasEnv = { ...env, RSP_RUVNET_BRAIN_HOME: path.join(alias, '.cache/ruvnet-brain'),
    RUFLO_NPX_ROOT: path.join(alias, '.npm/_npx') };
  assert.equal(probe(aliasEnv).ok, true, 'approved account ancestor alias preserves native ownership');
  assert.equal(probe(aliasEnv, true).ok, true, 'physical composer claims match lexical producer discovery');
  fs.renameSync(producer, producer + '-actual'); fs.symlinkSync(producer + '-actual', producer);
  assert.equal(probe(aliasEnv).ok, false, 'a symlink at the package root remains refused');
  fs.unlinkSync(producer); fs.renameSync(producer + '-actual', producer);
  write(installerFile, installer.replace('fs.copyFileSync(hookWrapperSource, tmp)', 'fs.copyFileSync(source, tmp)'));
  assert.equal(probe().ok, false, 'foreign native producer wiring refuses');
  write(installerFile, installer);
  write(path.join(producer, 'package.json'), JSON.stringify({ name: 'foreign', version: '5.0.0' }));
  assert.equal(probe().ok, false, 'unrelated package cannot own the stable bridge');
  write(path.join(producer, 'package.json'), JSON.stringify({ name: 'ruvnet-brain', version: '5.0.0' }));
  fs.linkSync(producerFile, path.join(sandbox, 'producer-link'));
  assert.equal(probe().ok, false, 'hardlinked producer refuses');
  fs.unlinkSync(path.join(sandbox, 'producer-link'));
  fs.unlinkSync(producerFile); fs.symlinkSync(oldFile, producerFile);
  assert.equal(probe().ok, false, 'linked producer refuses');
  fs.unlinkSync(producerFile); write(producerFile, native + '\n// shipped');
  fs.appendFileSync(stable, '\n// foreign'); assert.equal(probe().ok, false);
  // No claim that a different future native producer recognizes a patched-only
  // historical wrapper. Exact framework reversal restores its published proof.
  const { runInNewContext: ownershipVm } = await import('node:vm');
  const crypto = await import('node:crypto');
  const historyFile = path.join(producer, 'data/codex-hook-wrapper-history.json');
  write(historyFile, JSON.stringify({ schemaVersion: 1, kind: 'ruvnet-brain-codex-hook-wrapper-history',
    wrappers: [{ sha256: crypto.createHash('sha256').update(native).digest('hex'), bytes: Buffer.byteLength(native), tags: ['v4.7.10'] }] }));
  const nativeOwner = () => ownershipVm(ownership + '\nlegacyBrainWrapperOwnership(wrapper, home)', {
    fs, path, crypto, process, REPO_ROOT: producer, wrapper: stable, home: sandbox,
  }, { timeout: 1000 });
  write(stable, patched.next); write(producerFile, currentNative);
  assert.equal(nativeOwner().state, 'conflict', 'different native producer must not mistake an unknown patched wrapper for published bytes');
  write(stable, reverseSource(patched.next));
  assert.equal(nativeOwner().state, 'prior-release', 'exact restoration recovers the native published-history ownership proof');
  // Exact public91db4ade / installed5.5.3 producer: only host detection changed.
  // It ships a fixed reader and must remain a native no-op, with strict provenance.
  const host = fs.readFileSync(new URL('./fixtures/brain-codex-input/native-host-5.5.3.mjs', import.meta.url), 'utf8');
  const modernWiring = wiring.replace("  let host = false;\n  try { host = fs.existsSync(codexDir); } catch { /* unreadable — treat as absent */ }",
    '  const host = hasCodexHost(codexDir);');
  const modernInstaller = ownership + "\n// The bridge's previous bytes\n" + host
    + '\n// The exact bytes we own.\n' + modernWiring + "\nconst CODEX_PLUGIN_ID = 'ruvnet-brain@ruvnet-brain';\n";
  write(installerFile, modernInstaller); write(producerFile, currentNative); write(stable, currentNative);
  assert(probe().ok, 'qualified fixed native producer must not block retirement');
  composition("applyComposed(['brain-codex-input'])");
  assert.equal(fs.readFileSync(stable, 'utf8'), currentNative);
  assert.equal(fs.readFileSync(producerFile, 'utf8'), currentNative);
  assert.equal(fs.readFileSync(installerFile, 'utf8'), modernInstaller);
  composition("reconcile([], ['brain-codex-input'])");
  write(installerFile, modernInstaller.replace('if (!st.isDirectory()) return false;', 'if (!st.isDirectory()) return true;'));
  assert.equal(probe().ok, false, 'unknown host-presence helper refuses');
  write(installerFile, installer);
  write(stable, fs.readFileSync(oldFile));
  fs.rmSync(producer, { recursive: true });
  fs.appendFileSync(stable, '\n// foreign');
  assert.equal(probe().ok, false);
  for (const file of before.files) fs.unlinkSync(file);
  assert.deepEqual(probe(), { files: [], ok: true, errors: [] }, 'unrelated Claude-only surfaces do not require a Codex wrapper');
  console.log('Brain #525: original split-input corruption reproduced; exact bounded single-reader input, open pipe, UTF-8, polling, drift/reversal and stable retained ownership PASS');
} finally { fs.rmSync(sandbox, { recursive: true, force: true }); }
