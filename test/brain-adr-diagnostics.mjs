import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
const sandbox = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'rsp-adr-diagnostics-')));
for (const [key, folder] of Object.entries({ RUFLO_SOURCE_PATCH_HOME: 'home', RUFLO_NPX_ROOT: 'npx',
  RUFLO_GLOBAL_ROOT: 'global', RSP_CODEX_HOME: 'codex', RSP_RUVNET_BRAIN_HOME: 'brain',
  RSP_RUVNET_BRAIN_MARKETPLACE: 'marketplace', RSP_RUVNET_BRAIN_RUNTIME: 'runtime', CLAUDE_PLUGIN_ROOT: 'plugin' }))
  process.env[key] = path.join(sandbox, folder);
process.env.CODEX_HOME = process.env.RSP_CODEX_HOME;
fs.mkdirSync(process.env.RUFLO_SOURCE_PATCH_HOME);
const patcher = await import('../lib/brain-adr-diagnostics/patcher.mjs');
const envelope = await import('../lib/brain-adr-envelope/patcher.mjs');
const { NAME, SPEC, patchSource, reverseSource, isPatched } = patcher;
const nativeAdr = SPEC.edits[0][0], fixedAdr = patchSource(nativeAdr).next;
assert.equal(patchSource(nativeAdr).missing.length, 0);
assert(isPatched(fixedAdr));
assert.equal(reverseSource(fixedAdr), nativeAdr);
assert.equal(patchSource(fixedAdr).next, fixedAdr);
for (const source of [nativeAdr + nativeAdr, nativeAdr.replace('owningEditedCheckout', 'otherCheckout'),
  fixedAdr.replace('input-parse', 'unknown-phase'), patcher.PATCH_MARKER + '\n' + nativeAdr])
  assert(patchSource(source).missing.length, 'unknown, duplicate or partial ownership refuses');
assert.equal(envelope.SPECS.length, 2, 'transport keeps its original two-member responsibility');
assert(!envelope.hasPatch(fixedAdr), 'new diagnostic ownership cannot claim old transport provenance');
const event = { cwd: '/fixture', tool_name: 'Edit', tool_input: { new_string: 'fixture', file_path: '/fixture/source.mjs' } };
const huge = Buffer.from(JSON.stringify({ ...event, tool_input: { new_string: 'x'.repeat(1100000), file_path: '/fixture/TAIL.mjs' } }));
async function inspectAdr(source, { raw = JSON.stringify(event), fail = '', code = '', message = '', stale = [], skipped = '', scope = true } = {}) {
  let stderr = '', owningCalls = 0, evaluationCalls = 0, seenDeadline;
  const failure = () => { const error = Error(message || 'fixture secret/path must not escape'); error.code = code; throw error; };
  const context = { Date: { now: () => 1000 },
    process: { env: { RUVNET_DECISION_DEADLINE: '1250' }, exitCode: 0, stderr: { write: s => { stderr += s; } } },
    fs: { readFileSync: () => fail === 'read' ? failure() : raw },
    owningEditedCheckout: (payload, deadline) => { owningCalls++; seenDeadline = deadline;
      if (fail === 'scope') failure(); return scope ? { root: '/fixture', rel: 'source.mjs' } : null; },
    boundedStaleGovernorsOf: async (_scope, deadline) => { evaluationCalls++; assert.equal(deadline, 1250);
      if (fail === 'evaluation') failure(); return { stale, skipped }; },
    refusalText: () => 'fixture stale ADR refusal',
  };
  await vm.runInNewContext(`(async () => { ${source} })()`, context);
  return { status: context.process.exitCode, stderr, owningCalls, evaluationCalls, seenDeadline };
}
const phaseCases = [
  [{ fail: 'read' }, 'ADR input read unavailable'],
  [{ raw: '{"private":' }, 'ADR input JSON invalid or incomplete'],
  [{ raw: huge.subarray(0, 1048576).toString() }, 'ADR input JSON invalid or incomplete'],
  [{ fail: 'scope' }, 'ADR owning-checkout inspection unavailable'],
  [{ fail: 'scope', message: 'ADR scope deadline exceeded' }, 'ADR owning-checkout deadline exceeded'],
  [{ fail: 'scope', code: 'ETIMEDOUT' }, 'ADR owning-checkout timed out'],
  [{ fail: 'evaluation' }, 'ADR currency evaluation unavailable'],
];
for (const [options, reason] of phaseCases) {
  const before = await inspectAdr(nativeAdr, options), after = await inspectAdr(fixedAdr, options);
  assert.equal(before.status, 3); assert.equal(after.status, before.status);
  assert.equal(after.stderr, reason + '; no currency verdict was obtained.\n');
  assert.equal(after.owningCalls, before.owningCalls); assert.equal(after.evaluationCalls, before.evaluationCalls);
  if (options.fail === 'read' || options.raw) assert.equal(after.owningCalls, 0, 'input failure cannot claim checkout inspection');
  assert(!after.stderr.includes('fixture secret/path'));
}
for (const options of [{}, { scope: false }, { stale: ['governing ADR'] }, { skipped: 'ADR evaluation deadline exceeded' },
  { raw: JSON.stringify({ ...event, tool_input: { new_string: 'x'.repeat(900000), file_path: '/fixture/TAIL.mjs' } }) }]) {
  assert.deepEqual(await inspectAdr(fixedAdr, options), await inspectAdr(nativeAdr, options),
    'allow/not-applicable/stale refusal/evaluator skip/large complete input preserve native outcomes and inherited deadline');
}
try {
  const write = (file, body) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, body); };
  const { fixtureSources, VENDOR_SPECS } = await import('../lib/brain-managed-memory-boundary/transforms.mjs');
  const fixtures = fixtureSources();
  const roots = [path.join(process.env.RSP_RUVNET_BRAIN_HOME, 'versions/5.5.2'),
    path.join(process.env.RSP_CODEX_HOME, 'plugins/cache/ruvnet-brain/ruvnet-brain/5.5.2')];
  const retained = path.join(process.env.RSP_RUVNET_BRAIN_HOME, 'versions/4.7.14');
  const unselected = path.join(process.env.RSP_RUVNET_BRAIN_HOME, 'versions/4.7.13');
  const nativeShim = fixtures.nativeShim.replace('};', envelope.SPECS[0].edits[0][0] + '\n};');
  const nativeGate = envelope.SPECS[1].edits.map(([from]) => from).join('\n');
  const seed = (root, version, marked = false) => {
    write(path.join(root, '.claude-plugin/plugin.json'), JSON.stringify({ name: 'ruvnet-brain', version }));
    for (const spec of VENDOR_SPECS) write(path.join(root, spec.relative),
      spec.id === 'shim' ? (marked ? envelope.patchSource(nativeShim).next : nativeShim)
        : spec.id === 'hijack' ? fixtures.nativeHijack : fixtures.mcp4310);
    write(path.join(root, 'scripts/hook-input.mjs'), 'export function readStdinBounded() {}');
    write(path.join(root, 'scripts/decision-gate.mjs'), nativeGate);
    write(path.join(root, SPEC.relative), nativeAdr);
  };
  roots.forEach(root => seed(root, '5.5.2'));
  seed(retained, '4.7.14', true); seed(unselected, '4.7.13');
  const active = path.join(process.env.RSP_RUVNET_BRAIN_HOME, 'active.json');
  const activeBytes = JSON.stringify({ version: '5.5.2', codeRoot: 'versions/5.5.2' }); write(active, activeBytes);
  const files = [...roots, retained].map(root => path.join(root, SPEC.relative));
  assert.deepEqual([...patcher.discover()].sort(), [...files].sort(),
    'selected host copies plus retained transport-owned generation; no arbitrary older generation');
  assert(patcher.preflight().ok);
  const compose = await import('../lib/plugin-compose.mjs');
  const state = await import('../lib/cwd/state.mjs');
  const { PLUGIN_TARGETS } = await import('../lib/plugin-registry.mjs');
  const { PATCH_TARGETS } = await import('../lib/cwd/patch-library.mjs');
  const nativeTransport = { reason: 'superseded by native bounded complete decision envelopes',
    evidence: 'retained fixture native transport proof', issue: 'https://github.com/stuinfla/ruvnet-brain/issues/515', at: '2026-11-30T10:20:06.243Z' };
  state.writeState({ patchTargets: PATCH_TARGETS,
    pluginTargets: PLUGIN_TARGETS.filter(name => name !== NAME && name !== envelope.NAME),
    retired: { [envelope.NAME]: nativeTransport }, retirementHistory: {}, all: true });
  assert.deepEqual(state.missingAllTargets(), [NAME], 'new responsibility is normal all-mode adoption');
  const previous = state.readState();
  state.withPatchMutationLock(() => state.addPluginTargets([NAME]));
  const desired = state.readState();
  assert.equal(desired.all, true);
  assert.deepEqual(desired.retired, previous.retired);
  assert.deepEqual(desired.retirementHistory, previous.retirementHistory);
  assert.deepEqual(desired.patchTargets, previous.patchTargets);
  assert.deepEqual(desired.globalRoots, previous.globalRoots);
  assert(!desired.pluginTargets.includes(envelope.NAME), 'transport is not reactivated');
  assert.deepEqual(state.missingAllTargets(), []);
  const invoke = () => state.withPatchMutationLock(() => compose.applyComposed(
    desired.pluginTargets.filter(name => compose.COMPOSE_TARGETS.includes(name)), { files, cliTargets: desired.patchTargets }));
  const missing = files[1]; fs.unlinkSync(missing);
  assert.equal(patcher.discover().length, 3, 'missing selected member stays in the denominator');
  assert(!patcher.preflight().ok);
  const unrelated = compose.applyComposed([envelope.NAME], { files: roots.map(root => path.join(root, 'scripts/hook-shim.mjs')) });
  assert.equal(unrelated.incomplete, 0, unrelated.log.join('\n'));
  assert.equal(unrelated.errors, 0, unrelated.log.join('\n'));
  const refused = invoke();
  assert(refused.incomplete > 0);
  assert(files.every(file => !fs.existsSync(file + '.rsp-backup')), 'missing member cannot leave a partial diagnostic install');
  assert.equal(compose.statusComposed([NAME])[NAME].files, 3);
  write(missing, nativeAdr);
  // Native ownership, leaf/ancestor containment, hardlink and unknown-source negatives.
  const other = path.join(sandbox, 'foreign.mjs'); write(other, nativeAdr);
  for (const kind of ['symlink', 'hardlink', 'unknown']) {
    fs.unlinkSync(missing);
    if (kind === 'symlink') fs.symlinkSync(other, missing);
    else if (kind === 'hardlink') fs.linkSync(other, missing);
    else write(missing, 'unknown native body');
    assert(!patcher.preflight().ok, kind + ' cannot qualify selected native source');
    fs.unlinkSync(missing); write(missing, nativeAdr);
  }
  const realLstat = fs.lstatSync;
  try {
    fs.lstatSync = (file, ...args) => {
      const result = realLstat(file, ...args);
      return file === missing ? new Proxy(result, { get: (target, key) => key === 'uid' ? target.uid + 1 : Reflect.get(target, key) }) : result;
    };
    assert(!patcher.preflight().ok, 'foreign file owner is refused');
  } finally { fs.lstatSync = realLstat; }
  const scripts = path.join(roots[1], 'scripts'), moved = path.join(sandbox, 'foreign-scripts');
  fs.renameSync(scripts, moved); fs.symlinkSync(moved, scripts);
  assert(!patcher.preflight().ok, 'ancestor alias cannot redirect a selected write');
  fs.unlinkSync(scripts); fs.renameSync(moved, scripts);
  fs.unlinkSync(active);
  assert.equal(patcher.discover().length, 0);
  assert(!patcher.preflight().ok, 'selected absence is incomplete, not installed success');
  write(active, activeBytes);
  const transportPaths = [...roots, retained].flatMap(root => envelope.SPECS.map(spec => path.join(root, spec.relative)));
  const transportBefore = transportPaths.map(file => [file, fs.readFileSync(file)]);
  const installed = invoke();
  assert.equal(installed.patched, 3, installed.log.join('\n'));
  assert.equal(installed.incomplete, 0, installed.log.join('\n'));
  assert.equal(installed.errors, 0, installed.log.join('\n'));
  assert.deepEqual(compose.statusComposed([NAME])[NAME], { files: 3, patched: 3 });
  for (const file of files) {
    assert.equal(fs.readFileSync(file, 'utf8'), fixedAdr);
    assert.equal(fs.readFileSync(file + '.rsp-backup', 'utf8'), nativeAdr);
    assert.equal(compose.composeSource(nativeAdr, desired.pluginTargets, { file }), fixedAdr);
  }
  for (const [file, before] of transportBefore) assert.deepEqual(fs.readFileSync(file), before, 'exact subset leaves transport/cap bytes untouched');
  assert.equal(fs.readFileSync(path.join(unselected, SPEC.relative), 'utf8'), nativeAdr);
  assert.equal(invoke().unchanged, 3, 'normal composition is idempotent');
  const { runPluginCommand } = await import('../lib/plugin-command.mjs');
  assert.equal(runPluginCommand(NAME, 'status'), true, 'generic named command has a real status route');
  assert.equal(runPluginCommand(envelope.NAME, 'status'), true, 'old target still reports its retained retirement');
  const removal = compose.reconcile(desired.pluginTargets.filter(name => name !== NAME), [NAME]);
  assert.equal(removal.errors, 0, removal.log.join('\n'));
  assert.equal(removal.incomplete, 0, removal.log.join('\n'));
  files.forEach(file => assert.equal(fs.readFileSync(file, 'utf8'), nativeAdr));
  assert.deepEqual(state.readState().retired, previous.retired, 'no state override or retirement deletion');
  assert.equal(fs.readFileSync(active, 'utf8'), activeBytes);
  console.log('brain-adr-diagnostics: phase/privacy/native status+budget, full desired subset, retired transport, missing/foreign/owned-generation/containment and reversal passed');
} finally { fs.rmSync(sandbox, { recursive: true, force: true }); }
