// Native resolver code is retained source, staged before each isolated process.
// The resolver locates a disposable executable; it never launches Ruflo/store/hooks.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { patchSource } from '../lib/brain-scratch-preservation/patcher.mjs';

const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'rsp-observed-resolver-')));
const publisher = JSON.parse(fs.readFileSync(new URL('./fixtures/brain-decision-mcp/native-publishers.json', import.meta.url)));
const legacy = JSON.parse(fs.readFileSync(new URL('./fixtures/brain-scratch-native-4.7.14.json', import.meta.url)))['scripts/ruflo-bin.mjs'];
const sources = [...new Set([...publisher.profiles.map(p => p.files['scripts/ruflo-bin.mjs']), legacy, patchSource(legacy).next])];
const moduleUrl = new URL('../lib/ruflo-memory-entries-only/patcher.mjs', import.meta.url).href;
const inputsUrl = new URL('../lib/composition-inputs.mjs', import.meta.url).href;
const runner = `
import assert from 'node:assert/strict'; import fs from 'node:fs'; import {pathToFileURL} from 'node:url';
import {resolveNativeBinary} from ${JSON.stringify(moduleUrl)};
import {captureInputs,inputObservation} from ${JSON.stringify(inputsUrl)};
const file=process.argv[1], mode=process.argv[2];
if(mode==='stale') { await import(pathToFileURL(file)); fs.appendFileSync(file,'\\n// replaced after native ESM import\\n'); }
const proof=captureInputs(()=>resolveNativeBinary(file));
assert.equal(proof.value,process.env.RUFLO_BIN);
if(mode==='known' && process.features.require_module) {
  assert.equal(proof.reusable,true,JSON.stringify(proof.limitations));
  assert(proof.inputs.some(f=>f.path===file && f.op==='readFileSync'));
  const observed=inputObservation(); assert(observed.matches(proof.inputs)); assert(observed.finish());
} else assert.equal(proof.reusable,false);
assert.equal(globalThis.__unreviewedNativeModule,undefined,'unknown module top level must stay in child');
console.log('PASS '+mode);
`;
try {
  const bin = path.join(root, 'ruflo'); fs.writeFileSync(bin, 'inert; never executed');
  const env = { ...process.env, HOME: root, RUFLO_SOURCE_PATCH_HOME: root,
    RUFLO_NPX_ROOT: path.join(root, 'npx'), RUFLO_GLOBAL_ROOT: path.join(root, 'global'), RUFLO_BIN: bin };
  for (const [index, source] of sources.entries()) {
    const file = path.join(root, `known-${index}.mjs`); fs.writeFileSync(file, source);
    const result = spawnSync(process.execPath, ['--input-type=module', '-e', runner, file, 'known'],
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
} finally { fs.rmSync(root, { recursive: true, force: true }); }
