// Native publication with controlled import barriers. Lifecycle actions are inert;
// the recovery graph is imported unchanged, but its recovery function is never called.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { Worker } from 'node:worker_threads';
import { fileURLToPath, pathToFileURL } from 'node:url';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
assert.ok(!args.length || (args.length === 1 && path.isAbsolute(args[0]))
  || (args.length === 2 && args[0] === '--retained-lib' && path.isAbsolute(args[1])), 'invalid fixture arguments');
const oldLib = args[0] === '--retained-lib' ? fs.realpathSync(args[1]) : path.join(repo, 'lib');
const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'rsp-generation-imports-')));
const home = path.join(root, 'home'), control = path.join(home, '.ruflo-source-patch'), legacy = path.join(control, 'lib');
Object.assign(process.env, { RUFLO_SOURCE_PATCH_HOME: home, RUFLO_GLOBAL_ROOT: path.join(root, 'global'), RUFLO_NPX_ROOT: path.join(root, 'npx') });
const native = await import('../lib/cwd/stable.mjs');
const sha = bytes => createHash('sha256').update(bytes).digest('hex'), url = file => pathToFileURL(file).href;
const put = (file, body) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, body); };
const checks = [], readers = [], bindings = [], loadTraces = [];
const manifest = () => JSON.parse(fs.readFileSync(path.join(control, 'lib-source.json')));
function packageAt(base, version) { put(path.join(base, '../package.json'), JSON.stringify({ name: '@sparkleideas/ruflo-source-patch', version, type: 'module' })); }
function reset() { fs.rmSync(control, { recursive: true, force: true }); }
function installLegacy(base) {
  fs.cpSync(base, legacy, { recursive: true });
  put(path.join(control, 'lib-source.json'), JSON.stringify({ root: base, version: '1.0.0' }));
}
function actual(source, name, target) {
  const file = path.join(source, 'cwd', name), bytes = fs.readFileSync(file);
  put(path.join(target, 'cwd', name), bytes); bindings.push({ path: file, sha256: sha(bytes), bytes: bytes.length });
}
function lifecycle(base, generation, source) {
  packageAt(base, generation === 'old' ? '1.0.0' : '2.0.0');
  for (const name of ['session-start.mjs', 'monitor-run.mjs', 'notify.mjs']) actual(source, name, base);
  const cwd = path.join(base, 'cwd');
  const prefix = `const emit=operation=>globalThis.fixtureTrace({kind:'action',generation:${JSON.stringify(generation)},operation,module:import.meta.url});\n`;
  put(path.join(cwd, 'commands.mjs'), prefix + "export const reapply=()=>{emit('reapply-inert');return {log:[]}};export const problemsIn=()=>[];\n");
  put(path.join(cwd, 'problems.mjs'), prefix + "export const recordProblems=()=>emit('recordProblems-inert');export const addProblems=()=>emit('addProblems-inert');export const rebaselineGuidance=()=>[];export const isRetirement=()=>false;export const takeProblemsToAnnounce=()=>[];export const takeLiveToAnnounce=()=>[];\n");
  put(path.join(cwd, 'cleanup.mjs'), prefix + "export const strayStateDirs=()=>{emit('cleanup-inert');return []};\n");
  put(path.join(cwd, 'stale-writer.mjs'), prefix + "export const staleWriters=()=>{emit('stale-inert');return []};export const describeStaleWriters=()=>[];export const recoverStaleWriters=()=>{emit('recoverStale-inert');return {detected:[],log:[]}};\n");
  put(path.join(cwd, 'monitor.mjs'), prefix + "export const runOnce=()=>{emit('runOnce-inert')};export const scheduledComposition=runOnce;export const monitorScratch=()=>{throw Error('unexpected live configuration')};export const monitorEnvironment=monitorScratch;export const appendLog=()=>{};\n");
  put(path.join(cwd, 'health.mjs'), prefix + "export const beat=()=>emit('beat-inert');export const monitorHealth=()=>{emit('health-inert');return {problems:[],recoverable:false}};\n");
  put(path.join(cwd, 'package-maintenance.mjs'), prefix + "export const packageMaintenanceStatus=()=>({});export const runPackageMaintenance=()=>{emit('maintenance-inert');return {status:'skipped'}};\n");
  put(path.join(cwd, 'update-check.mjs'), prefix + "export const selfUpdate=async()=>{emit('update-inert');return {updated:false}};\n");
  put(path.join(cwd, 'memory-fence-recovery.mjs'), 'export function recoverOwnedMemoryFence(){throw Error("not a lifecycle fixture operation")}\n');
}
const runner = path.join(root, 'worker.mjs');
put(runner, `import fs from 'node:fs';import {createHash} from 'node:crypto';import {registerHooks} from 'node:module';import {parentPort,workerData} from 'node:worker_threads';
const {cfg,control}=workerData,gate=new Int32Array(control);let blocked=false;
const emit=row=>parentPort.postMessage(row);globalThis.fixtureTrace=emit;
function stop(row){emit(row);while(Atomics.load(gate,0)===0)Atomics.wait(gate,0,0);}
if(cfg.kind==='publisher'){
  const rename=fs.renameSync;fs.renameSync=(a,b)=>{const result=rename(a,b);if(!blocked&&b===cfg.pauseFile){blocked=true;stop({kind:'publication-paused'});}return result;};
  try{const m=await import(cfg.native);const changed=m.syncLibFrom(cfg.source);emit({kind:'published',changed});}
  finally{fs.renameSync=rename;parentPort.close();}
}else{
  const hooks=registerHooks({resolve(s,c,n){if(!blocked&&cfg.pause===s){blocked=true;stop({kind:'blocked',specifier:s,parent:c.parentURL});}return n(s,c);},
  load(u,c,n){const r=n(u,c),b=r.source;if(u.startsWith('file:'))emit({kind:'load',url:u,format:r.format,sha256:b==null?null:createHash('sha256').update(typeof b==='string'?b:Buffer.from(b.buffer??b,b.byteOffset??0,b.byteLength)).digest('hex')});return r;}});
  const m=await import(cfg.entry);emit({kind:'loaded'});
  if(cfg.kind==='lifecycle'){hooks.deregister();parentPort.close();}
  else parentPort.on('message',async message=>{if(message==='exit'){hooks.deregister();parentPort.close();return;}try{const result=await m[cfg.method]();emit({kind:'result',result});}catch(error){emit({kind:'failure',error:error.stack});hooks.deregister();parentPort.close();process.exitCode=1;}});
}\n`);
function start(cfg) {
  const gate = new SharedArrayBuffer(4), worker = new Worker(runner, { workerData: { cfg, control: gate }, env: process.env, stdout: true, stderr: true });
  const rows = []; let terminal, stderr = '', stdout = '';
  worker.stderr.on('data', b => stderr += b); worker.stdout.on('data', b => stdout += b);
  worker.on('error', error => stderr += error.stack); worker.on('message', row => rows.push(row));
  const end = new Promise(resolve => worker.on('exit', code => { terminal = { code, stderr, stdout }; resolve(terminal); }));
  const reader = {
    worker, rows, end,
    release() { Atomics.store(new Int32Array(gate), 0, 1); Atomics.notify(new Int32Array(gate), 0); },
    wait(kind, after = 0) {
      const found = rows.slice(after).find(row => row.kind === kind); if (found) return Promise.resolve(found);
      return new Promise((resolve, reject) => {
        const onRow = row => { if (row.kind === kind) { worker.off('message', onRow); resolve(row); } };
        worker.on('message', onRow); end.then(value => { worker.off('message', onRow); reject(Error(`exited before ${kind}: ${JSON.stringify(value)}`)); });
      });
    },
    async call() { const at = rows.length; worker.postMessage('call'); return this.wait('result', at); },
    async finish() {
      this.release(); if (!terminal && !['lifecycle', 'publisher'].includes(cfg.kind)) worker.postMessage('exit');
      const result = await end; assert.equal(result.code, 0, result.stderr); return result;
    },
  };
  readers.push(reader); return reader;
}
function publish(source, name) {
  return start({ kind: 'publisher', native: url(path.join(repo, 'lib/cwd/stable.mjs')), source, pauseFile: path.join(legacy, 'cwd', name) });
}
function actions(reader, generation) {
  const rows = reader.rows.filter(row => row.kind === 'action'); assert.ok(rows.length);
  assert.ok(rows.every(row => row.generation === generation), JSON.stringify(rows));
}
function trace(reader, roots, label) {
  const loaded = reader.rows.filter(row => row.kind === 'load' && roots.some(root => row.url.startsWith(url(root) + '/')));
  for (const row of loaded) {
    assert.ok(row.sha256, 'loader must expose exact source');
    assert.equal(row.sha256, sha(fs.readFileSync(fileURLToPath(row.url))), 'loaded bytes match retained fixture source');
  }
  loadTraces.push({ label, loaded }); return loaded;
}
async function check(name, fn) { reset(); await fn(); checks.push(name); console.log('✓ ' + name); }
try {
  for (const [name, pause] of [['session-start.mjs', './cleanup.mjs'], ['monitor-run.mjs', './package-maintenance.mjs']]) {
    await check(`native first transition: loaded ${name}, first deferred import after publication and fresh reader during it`, async () => {
      const before = path.join(root, name, 'before/lib'), after = path.join(root, name, 'after/lib');
      lifecycle(before, 'old', oldLib); lifecycle(after, 'next', path.join(repo, 'lib')); installLegacy(before);
      const old = start({ kind: 'lifecycle', entry: url(path.join(legacy, 'cwd', name)), pause });
      const blocked = await old.wait('blocked'); assert.ok(blocked.parent.startsWith(url(legacy))); actions(old, 'old');
      const writer = publish(after, name); await writer.wait('publication-paused');
      assert.equal(manifest().phase, 'prepared'); const next = path.join(manifest().generation, 'lib');
      const fresh = start({ kind: 'lifecycle', entry: url(path.join(legacy, 'cwd', name)) });
      await fresh.finish(); actions(fresh, 'next');
      old.release(); await old.finish(); actions(old, 'old');
      if (name === 'monitor-run.mjs') for (const reader of [old, fresh])
        assert.ok(reader.rows.some(row => row.operation === 'maintenance-inert'));
      assert.ok(old.rows.some(row => row.kind === 'load' && row.url === url(path.join(legacy, 'cwd', pause.slice(2)))));
      assert.ok(fresh.rows.some(row => row.kind === 'load' && row.url === url(path.join(next, 'cwd', pause.slice(2)))));
      // Selectors changed after the old entry load; join its actual loader bytes
      // to the retained preimage, not a later read of the overwritten path.
      for (const row of old.rows.filter(row => row.kind === 'load' && row.url.startsWith(url(legacy) + '/'))) {
        assert.equal(row.sha256, sha(fs.readFileSync(path.join(before, path.relative(legacy, fileURLToPath(row.url))))));
      }
      trace(fresh, [next], `fresh-${name}`); loadTraces.push({ label: `old-${name}`, loaded: old.rows.filter(row => row.kind === 'load') });
      await writer.finish(); assert.equal(manifest().phase, 'complete'); native.pruneStaleModules();
      assert.equal(fs.readFileSync(path.join(legacy, 'cwd', pause.slice(2)), 'utf8'), fs.readFileSync(path.join(before, 'cwd', pause.slice(2)), 'utf8'));
    });
  }
  await check('native notify selector preserves top-level exit and guarded report-only behavior', async () => {
    const after = path.join(root, 'notify/lib'); lifecycle(after, 'next', path.join(repo, 'lib')); native.syncLibFrom(after);
    const reader = start({ kind: 'lifecycle', entry: url(path.join(legacy, 'cwd/notify.mjs')) }); await reader.finish(); actions(reader, 'next');
    assert.ok(!reader.rows.some(row => row.kind === 'load' && row.url.endsWith('/cwd/monitor.mjs')));
  });
  await check('deferred native initializer, cached recovery and import already paused before dependency resolution remain generation-consistent', async () => {
    const before = path.join(root, 'recovery-before/lib'), after = path.join(root, 'recovery-after/lib');
    fs.cpSync(oldLib, before, { recursive: true }); fs.cpSync(path.join(repo, 'lib'), after, { recursive: true });
    packageAt(before, '1.0.0'); packageAt(after, '2.0.0'); installLegacy(before);
    // Retained HZ layout: this unchanged external entry is 0664 while the
    // package and writable selectors are 0644. Publication must not chmod it.
    const retainedAdapter = path.join(legacy, 'codex-hooks/codex-hook-adapter.mjs'); fs.chmodSync(retainedAdapter, 0o664);
    const retainedIdentity = fs.statSync(retainedAdapter, { bigint: true });
    const source = fs.readFileSync(path.join(oldLib, 'cwd/memory-lock-source.mjs'), 'utf8');
    const fragment = source.slice(source.indexOf('            const home ='), source.indexOf('            recoverOwnedMemoryFence(p);'));
    assert.ok(fragment.includes("await import(__rufloReq('node:url').pathToFileURL(helper).href)"));
    bindings.push({ path: path.join(oldLib, 'cwd/memory-lock-source.mjs'), sha256: sha(source), fragmentSha256: sha(fragment) });
    const initializer = path.join(root, 'initializer.mjs');
    put(initializer, `import {createRequire} from 'node:module';const __rufloReq=createRequire(import.meta.url);export async function loadRecovery(){\n${fragment}\nreturn {exportType:typeof recoverOwnedMemoryFence};}\n`);
    const cfg = { kind: 'initializer', entry: url(initializer), method: 'loadRecovery' };
    const cached = start(cfg); await cached.wait('loaded'); assert.equal((await cached.call()).result.exportType, 'function');
    const deferred = start(cfg); await deferred.wait('loaded');
    const inFlight = start({ ...cfg, pause: './state.mjs' }); await inFlight.wait('loaded');
    inFlight.worker.postMessage('call'); await inFlight.wait('blocked');
    const writer = publish(after, 'memory-fence-recovery.mjs'); await writer.wait('publication-paused');
    const next = path.join(manifest().generation, 'lib'); assert.equal(manifest().phase, 'prepared');
    assert.equal((await deferred.call()).result.exportType, 'function');
    const fresh = start(cfg); await fresh.wait('loaded'); assert.equal((await fresh.call()).result.exportType, 'function');
    inFlight.release(); assert.equal((await inFlight.wait('result')).result.exportType, 'function');
    const count = cached.rows.filter(row => row.kind === 'load').length; await cached.call();
    assert.equal(cached.rows.filter(row => row.kind === 'load').length, count);
    for (const [reader, base, label] of [[cached, legacy, 'cached'], [inFlight, legacy, 'in-flight'], [deferred, next, 'deferred'], [fresh, next, 'fresh-during-publication']]) {
      const rows = reader.rows.filter(row => row.kind === 'load' && row.url.startsWith(url(control) + '/'));
      assert.ok(rows.length > 100);
      assert.ok(rows.every(row => row.url.startsWith(url(base) + '/') || (base === next && row.url === url(path.join(legacy, 'cwd/memory-fence-recovery.mjs')))));
      for (const row of rows) {
        const file = fileURLToPath(row.url);
        const expected = base === legacy ? path.join(before, path.relative(legacy, file)) : file;
        assert.equal(row.sha256, sha(fs.readFileSync(expected)), label + ' exact loader-returned bytes');
      }
      loadTraces.push({ label: 'native-recovery-' + label, loaded: rows }); await reader.finish();
    }
    await writer.finish(); native.pruneStaleModules(); assert.deepEqual(native.stableLibDrift(), []);
    const afterIdentity = fs.statSync(retainedAdapter, { bigint: true });
    for (const key of ['dev', 'ino', 'uid', 'gid', 'mode', 'nlink', 'size', 'mtimeNs', 'ctimeNs']) assert.equal(afterIdentity[key], retainedIdentity[key]);
  });
  await check('relative ESM, CJS and assets retain physical generation through native publish, later sync and prune', async () => {
    function graph(base, generation) {
      packageAt(base, generation === 'old' ? '1.0.0' : '2.0.0');
      const entry = "import {createRequire} from 'node:module';import fs from 'node:fs';export async function readGraph(){const m=await import('./dependency.mjs');return {generation:m.generation,cjs:createRequire(import.meta.url)('./asset.cjs'),asset:fs.readFileSync(new URL('./asset.txt',import.meta.url),'utf8'),url:import.meta.url,real:fs.realpathSync(new URL('.',import.meta.url))}}\n";
      for (const name of native.STABLE_ENTRYPOINTS) put(path.join(base, name), entry);
      put(path.join(base, 'cwd/dependency.mjs'), `export const generation=${JSON.stringify(generation)};\n`);
      put(path.join(base, 'cwd/asset.cjs'), `module.exports=${JSON.stringify(generation)};\n`); put(path.join(base, 'cwd/asset.txt'), generation);
    }
    const before = path.join(root, 'assets-before/lib'), after = path.join(root, 'assets-after/lib'); graph(before, 'old'); graph(after, 'next'); installLegacy(before);
    const cfg = { kind: 'assets', entry: url(path.join(legacy, 'cwd/session-start.mjs')), method: 'readGraph' };
    const old = start(cfg); await old.wait('loaded'); const writer = publish(after, 'session-start.mjs'); await writer.wait('publication-paused');
    const next = path.join(manifest().generation, 'lib'); const fresh = start(cfg); await fresh.wait('loaded');
    for (const [reader, generation, base] of [[old, 'old', legacy], [fresh, 'next', next]]) {
      const { result } = await reader.call(); assert.equal(result.generation, generation); assert.equal(result.cjs, generation); assert.equal(result.asset, generation);
      assert.equal(result.url, url(path.join(base, 'cwd/session-start.mjs'))); assert.equal(result.real, path.join(base, 'cwd'));
    }
    await writer.finish(); native.syncLibFrom(after); native.pruneStaleModules();
    assert.equal((await old.call()).result.generation, 'old'); assert.equal((await fresh.call()).result.generation, 'next'); await old.finish(); await fresh.finish();
  });
  console.log(JSON.stringify({ suite: 'stable-generation-imports', passed: checks.length, oldLib, bindings, loadTraces,
    limits: ['Lifecycle actions are inert', 'Initializer dispatch fragment only; no managed recovery invocation', 'Fixture publication is not installed activation or old-publisher custody'] }));
} finally {
  const settled = await Promise.allSettled(readers.map(reader => reader.finish()));
  fs.rmSync(root, { recursive: true, force: true });
  console.log(JSON.stringify({ cleanup: root, absent: !fs.existsSync(root), readers: settled.map(row => row.status) }));
}
