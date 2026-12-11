import assert from 'node:assert/strict';
import vm from 'node:vm';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'rsp-learning-receipts-')));
Object.assign(process.env, {
  RUFLO_SOURCE_PATCH_HOME: tmp, RUFLO_NPX_ROOT: path.join(tmp, 'npx'),
  RUFLO_GLOBAL_ROOT: path.join(tmp, 'global'), RSP_CODEX_HOME: path.join(tmp, '.codex'),
  RSP_RUVNET_BRAIN_HOME: path.join(tmp, '.cache/ruvnet-brain'),
  RSP_RUVNET_BRAIN_MARKETPLACE: path.join(tmp, '.claude/plugins/marketplaces/ruvnet-brain'),
  RSP_RUVNET_BRAIN_RUNTIME: path.join(tmp, '.claude/ruvnet-brain'),
});
try {
const { EDITS, patchSource, reverseSource, isPatched } = await import('../lib/brain-learning-receipts/patcher.mjs');

// Exercise the native producer/child boundaries without a live memory driver.
const fixture = `function parent() {
${EDITS[0][1]} '--observe', {});
}
function child(o) {
${EDITS[1][1]}
}`;
const patched = patchSource(fixture);
assert.deepEqual(patched.missing, []);
assert(isPatched(patched.next));
assert.equal(reverseSource(patched.next), fixture);
assert.equal(patchSource(patched.next).next, patched.next);
assert(patchSource(fixture.replace('14_000', '15_000')).missing.length);
assert(patchSource(fixture + EDITS[0][1]).missing.length);

let fail = true, marks = 0, submitted = 0, writes = 0;
const context = vm.createContext({ binary: 'inert', context: { enabled: true },
  brainHome: '/inert', key: 'key', process: { env: {} },
  defaultBrainHome: () => '/inert', observationKey: () => 'key',
  learningContext: () => ({ enabled: true }),
  markCaptured: () => marks++, detachLearning: () => { submitted++; return true; },
  recordLearningObservation: () => { writes++; if (fail) throw Error('exact readback unavailable'); },
});
vm.runInContext(patched.next, context, { timeout: 1000 });
assert.equal(vm.runInContext('parent()', context), true);
assert.equal(submitted, 1);
assert.equal(marks, 0, 'submission is not a successful capture');
assert.throws(() => vm.runInContext("child({tool:'Bash', action:'git status', session:'s'})", context));
assert.equal(marks, 0, 'uncertain/failed write cannot suppress later capture');
fail = false;
vm.runInContext("child({tool:'Bash', action:'git status', session:'s'})", context);
assert.equal(writes, 2);
assert.equal(marks, 1, 'only a verified write creates a marker');
console.log('brain-learning-receipts: passed');

const { readFileSync } = await import('node:fs');
const { nativeLearningReceipts } = await import('../lib/brain-learning-receipts/native.mjs');
const native = readFileSync(new URL('./fixtures/brain-learning-receipts/native-4.7.28.mjs', import.meta.url), 'utf8');
assert(nativeLearningReceipts(native), 'upstream native replacement passes');
const launch = await import('../lib/brain-capture-launch/patcher.mjs');
const nativeModern = JSON.parse(readFileSync(new URL('./fixtures/brain-native-5.5.2.json', import.meta.url), 'utf8')).sources['scripts/learn-capture.mjs'].source;
for (const source of [native, nativeModern]) {
  const candidate = launch.patchSource(source);
  assert.deepEqual(candidate.missing, []);
  assert(nativeLearningReceipts(candidate.next), 'event cwd preserves native verified acknowledgement');
  assert(!nativeLearningReceipts(candidate.next.replace('    if (!context.enabled) return;', '    if (false) return;')));
  assert(!nativeLearningReceipts(candidate.next.replace('    markCaptured(brainHome, observationKey(observation)); // acknowledged', '    void 0; // acknowledged')));
  assert(!nativeLearningReceipts(candidate.next.replace('      return detachLearning(', '      markCaptured(brainHome, key);\n      return detachLearning(')));
}
assert(!nativeLearningReceipts(native.replace('markInFlight(brainHome, key); // NOT', 'markCaptured(brainHome, key); // NOT')), 'early parent acknowledgement rejected');
assert(!nativeLearningReceipts(native.replace('    recordLearningObservation(binary, context, observation, { env: process.env', '    markCaptured(brainHome, observationKey(observation));\n    recordLearningObservation(binary, context, observation, { env: process.env')), 'early child acknowledgement rejected');
assert(!nativeLearningReceipts(native.replace('    if (!context.enabled) return;', '    if (false) return;')), 'withdrawn consent respected');
assert(!nativeLearningReceipts(native.replace('if (observation) clearInFlight', 'if (false) clearInFlight')), 'pending marker released after failure');
assert(!nativeLearningReceipts(native.replace('    markCaptured(brainHome, observationKey(observation)); // acknowledged', '    void 0; // acknowledged')), 'successful capture must acknowledge');

// 4.7.14 has no acknowledgement/coalescing state to repair. Qualify its exact
// published source without adding the later marker or detached-slot machinery.
const preMarker = readFileSync(new URL('./fixtures/brain-learning-receipts/native-4.7.14.mjs', import.meta.url), 'utf8');
assert(nativeLearningReceipts(preMarker));
assert(!nativeLearningReceipts(preMarker + '\n// unreviewed edit\n'));
assert(!nativeLearningReceipts(preMarker.replace('    if (!context.enabled) return;', '    if (false) return;')));
assert(!nativeLearningReceipts(preMarker.replace('    recordLearningObservation(binary, context, { tool:', '    markCaptured();\n    recordLearningObservation(binary, context, { tool:')));
assert(!/markCaptured|recentlyCaptured|markInFlight/.test(preMarker));
const parentBody = preMarker.match(/export function captureLearning\([\s\S]*?\n\}/)[0].replace('export ', '');
const childBody = preMarker.match(/function runDetached\([\s\S]*?\n\}/)[0];
for (const enabled of [true, false]) for (const failure of [true, false]) {
  const events = [];
  const sandbox = vm.createContext({ process: { env: { RUVNET_LEARN_OBSERVATION: JSON.stringify({ tool: 'Bash', action: 'git status' }) } },
    learningContext: () => ({ enabled }), resolveRuflo: () => 'inert', safeAction: () => 'git status',
    detachLearning: () => { events.push('detach'); return true; },
    recordHookFailure: () => events.push('failure'),
    recordLearningObservation: (_binary, _context, _observation, options) => {
      assert(options.deadline > Date.now());
      if (options.allowed) assert.equal(options.allowed(), enabled);
      events.push('readback'); if (failure) throw Error('readback unavailable');
    }, distillObservations: () => { throw Error('unexpected distillation'); },
  });
  vm.runInContext(parentBody + '\n' + childBody, sandbox, { timeout: 1000 });
  const run = code => vm.runInContext(code, sandbox, { timeout: 1000 });
  assert.equal(run("captureLearning({tool_name:'Bash'}, {detach:true})"), enabled);
  assert.deepEqual(events, enabled ? ['detach'] : [], 'submission never acknowledges persistence');
  events.length = 0;
  run("runDetached('--observe')");
  assert.deepEqual(events, enabled ? (failure ? ['readback', 'failure'] : ['readback']) : []);
  events.length = 0;
  assert.equal(run("captureLearning({tool_name:'Bash'}, {detach:false})"), enabled && !failure);
  assert.deepEqual(events, enabled ? (failure ? ['readback', 'failure'] : ['readback']) : []);
  events.length = 0;
  assert.equal(run("captureLearning({tool_name:'Bash', tool_response:{is_error:true}}, {detach:true})"), false);
  assert.deepEqual(events, [], 'failed tool outcome is never dispatched');
}

// Actual retirement must preserve already-native bytes instead of trying an
// incompatible sibling's transformation. Every active/registered/owned claimant
// still qualifies before and after the no-write retirement operation.
const receipts = await import('../lib/brain-learning-receipts/patcher.mjs');
const diagnostics = await import('../lib/brain-capture-diagnostics/patcher.mjs');
const { VENDOR_SPECS } = await import('../lib/brain-managed-memory-boundary/transforms.mjs');
const { evaluate, retireSuperseded, SUPERSEDED_BY } = await import('../lib/supersede.mjs');
const { readState, writeState, withPatchMutationLock } = await import('../lib/cwd/state.mjs');
const target = receipts.NAME, sibling = diagnostics.NAME;
const write = (file, text) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); };
const surface = (root, version, captureSource) => {
  write(path.join(root, '.claude-plugin/plugin.json'), JSON.stringify({ name: 'ruvnet-brain', version }));
  for (const relative of [...VENDOR_SPECS.map(spec => spec.relative), 'scripts/hook-input.mjs',
    ...diagnostics.SPECS.map(spec => spec.relative)]) write(path.join(root, relative), `// inert unproved ${relative}\n`);
  write(path.join(root, 'scripts/learn-capture.mjs'), captureSource);
};
const snapshot = root => Object.fromEntries(fs.readdirSync(root, { recursive: true, withFileTypes: true })
  .filter(entry => entry.isFile()).map(entry => {
    const file = path.join(entry.parentPath, entry.name);
    return [path.relative(root, file), fs.readFileSync(file, 'utf8')];
  }).sort(([a], [b]) => a.localeCompare(b)));
const root = path.join(process.env.RSP_RUVNET_BRAIN_HOME, 'versions/4.7.14');
const capture = path.join(root, 'scripts/learn-capture.mjs');
surface(root, '4.7.14', preMarker);
write(path.join(process.env.RSP_RUVNET_BRAIN_HOME, 'active.json'), JSON.stringify({ version: '4.7.14', codeRoot: 'versions/4.7.14' }));
const select = () => withPatchMutationLock(() => writeState({ patchTargets: [],
  pluginTargets: [target, sibling], retired: {}, retirementHistory: {}, all: true }));
const retire = () => withPatchMutationLock(() => retireSuperseded(readState(), { targets: [target] }));
const refused = expected => {
  select(); const before = readState();
  assert.equal(evaluate(target).state, expected);
  assert.equal(retire().retired, 0);
  assert.deepEqual(readState(), before, 'unproved claimant must not change desired state');
};
select();
assert.equal(evaluate(target).state, 'superseded');
const before = snapshot(root);
const result = retire();
assert.equal(result.errors, 0, JSON.stringify(result));
assert.equal(result.retired, 1);
assert(!result.log.some(line => /INCOMPLETE|skip:bundle-preflight/.test(line)));
assert.deepEqual(snapshot(root), before, 'native and incompatible sibling bytes are untouched');
assert.equal(fs.existsSync(capture + '.rsp-backup'), false, 'retirement creates no backup');
assert.deepEqual(readState().pluginTargets, [sibling]);
assert.equal(readState().all, true);
assert(readState().retired[target].evidence.includes('1 physical'));
assert.equal(retire().retired, 0, 'terminal retirement does not repeat');
select(); write(capture + '.rsp-backup', '// unknown historical evidence\n');
const withBackup = snapshot(root);
assert.equal(retire().retired, 1);
assert.deepEqual(snapshot(root), withBackup, 'historical evidence is neither restored nor removed');

write(capture, preMarker + '\n// unproved source\n'); refused('live');
write(capture, preMarker + '\n// ' + receipts.PATCH_MARKER + '\n'); refused('live');
fs.unlinkSync(capture); refused('unknown');
const foreign = path.join(tmp, 'foreign-capture.mjs'); write(foreign, preMarker);
fs.symlinkSync(foreign, capture); refused('unknown'); fs.unlinkSync(capture); write(capture, preMarker);
const scripts = path.join(root, 'scripts'), retainedScripts = path.join(root, 'retained-scripts');
const foreignScripts = path.join(tmp, 'foreign-scripts');
fs.cpSync(scripts, foreignScripts, { recursive: true });
fs.renameSync(scripts, retainedScripts); fs.symlinkSync(foreignScripts, scripts);
try {
  refused('unknown');
  assert(evaluate(target).evidence.includes('escapes its selected Brain root'));
} finally { fs.unlinkSync(scripts); fs.renameSync(retainedScripts, scripts); }

const oldRoot = path.join(process.env.RSP_RUVNET_BRAIN_HOME, 'versions/4.7.13');
surface(oldRoot, '4.7.13', preMarker + '\n// ' + receipts.PATCH_MARKER + '\n');
refused('live');
fs.unlinkSync(path.join(oldRoot, 'mcp/server.mjs'));
refused('live'); // An unrelated absent sibling cannot hide this owned capture.
fs.rmSync(oldRoot, { recursive: true });
const shell = path.join(tmp, '.claude/plugins/cache/ruvnet-brain/ruvnet-brain/5.0.0');
const other = path.join(shell, 'scripts/learn-capture.mjs');
write(path.join(shell, '.claude-plugin/plugin.json'), JSON.stringify({ name: 'ruvnet-brain', version: '5.0.0' }));
write(path.join(shell, 'scripts/hook-shim.mjs'), '// registered native shell\n');
write(path.join(tmp, '.claude/plugins/installed_plugins.json'), JSON.stringify({
  plugins: { 'ruvnet-brain@ruvnet-brain': [{ installPath: shell }] },
}));
write(other, '// unproved registered capture\n'); refused('live');
fs.unlinkSync(other); refused('unknown');
fs.symlinkSync(foreign, other); refused('unknown'); fs.unlinkSync(other);
write(other, preMarker);
write(path.join(shell, '.claude-plugin/plugin.json'), JSON.stringify({ name: 'foreign-plugin', version: '5.0.0' }));
refused('unknown');
write(path.join(shell, '.claude-plugin/plugin.json'), JSON.stringify({ name: 'ruvnet-brain', version: '5.0.0' }));
select(); assert(evaluate(target).evidence.includes('2 physical'));
const allNative = { active: snapshot(root), registered: snapshot(shell) };
assert.equal(retire().retired, 1);
assert.deepEqual({ active: snapshot(root), registered: snapshot(shell) }, allNative);
// A registered native shell cannot stand in for the unenumerated owned set
// when the native generation selector is absent.
surface(oldRoot, '4.7.13', preMarker + '\n// ' + receipts.PATCH_MARKER + '\n');
const activeFile = path.join(process.env.RSP_RUVNET_BRAIN_HOME, 'active.json');
const activeBefore = fs.readFileSync(activeFile, 'utf8');
fs.unlinkSync(activeFile);
try { refused('unknown'); }
finally { write(activeFile, activeBefore); fs.rmSync(oldRoot, { recursive: true }); }

// A source replacement during qualification must fail the existing stat guard.
select();
const originalRead = fs.readFileSync, originalStat = fs.lstatSync;
let qualified = false, changed = false;
try {
  fs.lstatSync = (file, options) => {
    const stat = originalStat(file, options);
    if (file === capture && options?.bigint) qualified = true;
    return stat;
  };
  fs.readFileSync = (file, ...args) => {
    const text = originalRead(file, ...args);
    if (file === capture && qualified && !changed) { changed = true; write(capture, preMarker + '\n// raced\n'); }
    return text;
  };
  const raced = evaluate(target);
  assert.equal(changed, true);
  assert.equal(raced.state, 'unknown');
  assert(raced.evidence.includes('changed during qualification'));
} finally { fs.readFileSync = originalRead; fs.lstatSync = originalStat; write(capture, preMarker); }

// Post-retirement proof still guards the state transition if a claimant changes
// after the first proof. Only this disposable fixture introduces that change.
const originalRetire = SUPERSEDED_BY[target].retire;
try {
  SUPERSEDED_BY[target].retire = () => {
    const result = originalRetire(); write(other, '// changed after first proof\n'); return result;
  };
  const selected = readState(), afterChange = retire();
  assert.equal(afterChange.errors, 1);
  assert.equal(afterChange.retired, 0);
  assert(afterChange.log.some(line => line.includes('post-reconciliation proof')));
  assert.deepEqual(readState(), selected);
} finally { SUPERSEDED_BY[target].retire = originalRetire; }
console.log('brain-learning-receipts: complete native retirement, sibling/history preservation, claimant refusals and both freshness boundaries passed');
} finally { fs.rmSync(tmp, { recursive: true, force: true }); }
