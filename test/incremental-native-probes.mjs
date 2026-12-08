// Native resolver code is retained source, staged before each isolated process.
// The resolver locates a disposable executable; it never launches Ruflo/store/hooks.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import cp, { spawnSync } from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';
import { pathToFileURL } from 'node:url';
import { patchSource } from '../lib/brain-scratch-preservation/patcher.mjs';
import { captureInputs } from '../lib/composition-inputs.mjs';
import { nativeWrapperSatisfied } from '../lib/ruflo-wrapper-guard/native.mjs';
import { nativeOwnershipSatisfied } from '../lib/brain-wrapper-ownership/native.mjs';
import { captureSourceWrite, withProtectedMaintenance, maintenanceDenials } from '../lib/protected-source-maintenance.mjs';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { nativeMemoryBridgeSatisfied } from '../lib/cwd/native-memory-bridge.mjs';

const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'rsp-observed-resolver-')));
const publisher = JSON.parse(fs.readFileSync(new URL('./fixtures/brain-decision-mcp/native-publishers.json', import.meta.url)));
const legacy = JSON.parse(fs.readFileSync(new URL('./fixtures/brain-scratch-native-4.7.14.json', import.meta.url)))['scripts/ruflo-bin.mjs'];
const sources = [...new Set([...publisher.profiles.map(p => p.files['scripts/ruflo-bin.mjs']), legacy, patchSource(legacy).next])];
const moduleUrl = new URL('../lib/ruflo-memory-entries-only/patcher.mjs', import.meta.url).href;
const inputsUrl = new URL('../lib/composition-inputs.mjs', import.meta.url).href;
const healthUrl = new URL('../lib/incremental-health.mjs', import.meta.url).href;
const runner = `
import assert from 'node:assert/strict'; import fs from 'node:fs'; import {pathToFileURL} from 'node:url';
import {resolveNativeBinary} from ${JSON.stringify(moduleUrl)};
import {captureInputs,inputObservation} from ${JSON.stringify(inputsUrl)};
import {healthPass,inspectHealthProof} from ${JSON.stringify(healthUrl)};
const file=process.argv[1], mode=process.argv[2];
if(mode==='stale') { await import(pathToFileURL(file)); fs.appendFileSync(file,'\\n// replaced after native ESM import\\n'); }
const proof=captureInputs(()=>resolveNativeBinary(file));
assert.equal(proof.value,process.env.RUFLO_BIN);
if(mode==='known' && process.features.require_module) {
  assert.equal(proof.reusable,true,JSON.stringify(proof.limitations));
  assert(proof.inputs.some(f=>f.path===file && f.op==='readFileSync'));
  const observed=inputObservation(); assert(observed.matches(proof.inputs)); assert(observed.finish());
  assert(observed.matchesEnvironment(proof.environment));
  const originalPath=process.env.PATH, originalBin=process.env.RUFLO_BIN;
  const calls={indirect:0,independent:0};
  const indirect=()=>resolveNativeBinary(file);
  const run=previous=>{
    const pass=healthPass({previous});
    pass.qualify('indirect',{},()=>{calls.indirect++;return {binary:indirect()};});
    pass.qualify('independent',{},()=>{calls.independent++;return {ok:true};});
    return pass.finish();
  };
  try {
    delete process.env.RUFLO_BIN;
    process.env.PATH=process.argv[3]+':'+process.argv[4];
    let current=run(null);
    assert.equal(current.units.indirect.value.binary,process.argv[3]+'/ruflo');
    const absent=process.argv[5]+'-'+file.split('/').at(-1);
    for(const [nextPath,wanted] of [[process.argv[4]+':'+process.argv[3],process.argv[4]+'/ruflo'],
      [absent+':'+process.env.PATH,process.argv[3]+'/ruflo']]) {
      process.env.PATH=nextPath;
      assert.deepEqual(inspectHealthProof(current,null).changed,['indirect']);
      current=run(current); assert.equal(calls.independent,1);
      assert.equal(current.units.indirect.value.binary,wanted);
    }
    fs.mkdirSync(absent);fs.writeFileSync(absent+'/ruflo','inert; never executed');
    assert.deepEqual(inspectHealthProof(current,null).changed,['indirect']);
    current=run(current);assert.equal(current.units.indirect.value.binary,absent+'/ruflo');
    process.env.RUFLO_BIN=originalBin;
    assert.deepEqual(inspectHealthProof(current,null).changed,['indirect']);
    current=run(current); assert.equal(current.units.indirect.value.binary,originalBin);
    assert.equal(calls.independent,1); assert.equal(inspectHealthProof(current,null).settled,true);
    const again=run(current); assert.deepEqual(again.changed,[]);
  } finally {process.env.PATH=originalPath;process.env.RUFLO_BIN=originalBin;}
} else assert.equal(proof.reusable,false);
assert.equal(globalThis.__unreviewedNativeModule,undefined,'unknown module top level must stay in child');
console.log('PASS '+mode);
`;
try {
  const control = path.join(root, 'control'); fs.mkdirSync(control);
  const preload = fileURLToPath(new URL('./guard-real-runtime.mjs', import.meta.url));
  const protection = { writableSources: [], nodePreloads: process.env.NODE_OPTIONS ? [captureSourceWrite(preload)] : [] };
  for (const name of ['native-4.7.6.mjs', 'native-4.7.14.mjs']) {
    const body = fs.readFileSync(new URL('./fixtures/brain-wrapper-ownership/' + name, import.meta.url), 'utf8') + "\n// The bridge's previous bytes";
    withProtectedMaintenance(protection, control, () => {
      const proof = captureInputs(() => nativeOwnershipSatisfied(body));
      assert.equal(proof.value, true, JSON.stringify(maintenanceDenials()));
      assert.equal(proof.reusable, true, proof.limitations.join('; '));
      assert.deepEqual(maintenanceDenials(), []);
    });
    console.log('PASS actual protected native wrapper ownership proof ' + name);
  }
  const provenance = JSON.parse(fs.readFileSync(new URL('./fixtures/protected-source-maintenance/memory-bridge-native.provenance.json', import.meta.url)));
  const compressed = fs.readFileSync(new URL('./fixtures/protected-source-maintenance/memory-bridge-native.js.gz', import.meta.url));
  assert.equal(createHash('sha256').update(compressed).digest('hex'), provenance.gzipSha256);
  const bridge = gunzipSync(compressed); assert.equal(bridge.length, provenance.bytes);
  assert.equal(createHash('sha256').update(bridge).digest('hex'), provenance.sha256);
  const originalSpawn = cp.spawnSync; let bridgeChild;
  cp.spawnSync = (...args) => { bridgeChild = originalSpawn(...args); return bridgeChild; };
  syncBuiltinESMExports();
  try { withProtectedMaintenance(protection, control, () => {
    const proof = captureInputs(() => nativeMemoryBridgeSatisfied(bridge.toString()));
    assert.equal(proof.value, true, JSON.stringify({ denials: maintenanceDenials(), stderr: bridgeChild?.stderr, status: bridgeChild?.status }));
    assert.equal(proof.reusable, true, proof.limitations.join('; '));
    assert.deepEqual(maintenanceDenials(), []);
  }); } finally { cp.spawnSync = originalSpawn; syncBuiltinESMExports(); }
  console.log('PASS exact published bridge native fake-registry lifecycle and aliases under protection');
  const bin = path.join(root, 'ruflo'); fs.writeFileSync(bin, 'inert; never executed');
  const env = { ...process.env, HOME: root, RUFLO_SOURCE_PATCH_HOME: root,
    RUFLO_NPX_ROOT: path.join(root, 'npx'), RUFLO_GLOBAL_ROOT: path.join(root, 'global'), RUFLO_BIN: bin };
  const directories = ['first-bin', 'second-bin', 'absent-bin'].map(name => path.join(root, name));
  for (const directory of directories.slice(0, 2)) {
    fs.mkdirSync(directory); fs.writeFileSync(path.join(directory, 'ruflo'), 'inert; never executed');
  }
  for (const [index, source] of sources.entries()) {
    const file = path.join(root, `known-${index}.mjs`); fs.writeFileSync(file, source);
    const result = spawnSync(process.execPath, ['--input-type=module', '-e', runner, file, 'known', ...directories],
      { encoding: 'utf8', env, timeout: 10000 });
    assert.equal(result.status, 0, result.stderr); console.log(result.stdout.trim());
  }
  for (const [mode, source] of [
    ['unknown', sources[0] + '\nglobalThis.__unreviewedNativeModule=true;\n'],
    ['stale', sources[0]],
    ['side-import', sources[0] + '\nimport "./side.mjs";\n'],
  ]) {
    fs.writeFileSync(path.join(root, 'side.mjs'), 'globalThis.__unreviewedNativeModule=true;');
    const file = path.join(root, mode + '.mjs'); fs.writeFileSync(file, source);
    const result = spawnSync(process.execPath, ['--input-type=module', '-e', runner, file, mode],
      { encoding: 'utf8', env, timeout: 10000 });
    assert.equal(result.status, 0, result.stderr); console.log(result.stdout.trim());
  }
  const wrapper = fs.readFileSync(new URL('./fixtures/ruflo-wrapper-3.71.1.mjs', import.meta.url), 'utf8');
  const originalPath = process.env.PATH, spawn = cp.spawnSync; let children = 0;
  try {
    cp.spawnSync = function(...args) { children++; return spawn.apply(this, args); };
    syncBuiltinESMExports();
    process.env.PATH = directories[0] + path.delimiter + originalPath;
    const first = captureInputs(() => nativeWrapperSatisfied(wrapper));
    assert.equal(first.value, true); assert.equal(first.reusable, true); assert.ok(children > 0);
    const atA = children;
    process.env.PATH = directories[1] + path.delimiter + originalPath;
    const changed = captureInputs(() => nativeWrapperSatisfied(wrapper));
    assert.equal(changed.value, true); assert.equal(changed.reusable, true); assert.ok(children > atA);
    const atB = children;
    const unchanged = captureInputs(() => nativeWrapperSatisfied(wrapper));
    assert.equal(unchanged.value, true); assert.equal(unchanged.reusable, true); assert.equal(children, atB);
    assert.notDeepEqual(first.environment, changed.environment);
    assert.deepEqual(changed.environment, unchanged.environment);
    console.log('PASS actual cached native probe executes children for changed PATH and reuses unchanged PATH');
  } finally { process.env.PATH = originalPath; cp.spawnSync = spawn; syncBuiltinESMExports(); }
} finally { fs.rmSync(root, { recursive: true, force: true }); }
