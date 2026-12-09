import assert from 'node:assert/strict';
import vm from 'node:vm';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { nativeFunction, nativeHash } from '../lib/cwd/native-root-contract.mjs';
import { patchSource as logger } from '../lib/hook-failure-log/patcher.mjs';
import { patchSource as inputRepair } from '../lib/brain-codex-input/patcher.mjs';
import { patchSource as timeoutProfile, reverseSource as beforeTimeoutProfile } from '../lib/brain-hook-timeouts/patcher.mjs';
import { patchSource, reverseSource, isPatched, descriptor, nativeSatisfied, preflight } from '../lib/brain-capture-budget/patcher.mjs';
const command = event => `node -e "spawn({env:process.env,timeout:Number(process.argv[1])})" ${event === 'SessionEnd' ? 2500 : 9000} session-snapshot ${event}`;
const hooks = Object.fromEntries(['Stop', 'PreCompact', 'SessionEnd'].map(event => [event,
  [{ hooks: [{ type: 'command', command: command(event), timeout: event === 'SessionEnd' ? 3 : 10 }] }]]));
hooks.Stop[0].hooks.push({ type: 'command', command: 'other hook', timeout: 10 });
const source = JSON.stringify({ hooks }, null, 2);
const result = patchSource(source);
assert.deepEqual(result.missing, []);
assert(isPatched(result.next));
assert.equal(reverseSource(result.next), source);
assert.equal(patchSource(result.next).next, result.next);
const patched = JSON.parse(result.next).hooks;
assert.deepEqual(patched.SessionEnd, hooks.SessionEnd);
assert.deepEqual(patched.Stop[0].hooks[1], hooks.Stop[0].hooks[1]);
for (const event of ['Stop', 'PreCompact']) {
  let observed;
  const js = patched[event][0].hooks[0].command.split('"')[1];
  vm.runInNewContext(js, { process: { env: { EXISTING: 'kept' }, argv: ['node', '9000'] }, spawn: options => { observed = options; } });
  assert.equal(observed.env.EXISTING, 'kept');
  assert.equal(observed.env.RUVNET_CODEX_HOOK_TIMEOUT_MS, '8500');
  assert.equal(observed.timeout, 9000);
  vm.runInNewContext(js, { process: { env: { RUVNET_CODEX_HOOK_TIMEOUT_MS: '2400' }, argv: ['node', '9000'] }, spawn: options => { observed = options; } });
  assert.equal(observed.env.RUVNET_CODEX_HOOK_TIMEOUT_MS, '2400');
}
const previous = descriptor.historicalPatchSource(source).next;
assert.equal(reverseSource(previous), source);
assert(!isPatched(previous));
assert.notEqual(previous, result.next);
assert(patchSource(source.replace('9000 session-snapshot Stop', '5000 session-snapshot Stop')).missing.length);
assert(patchSource(source.replace('env:process.env', 'env:changed')).missing.length);

const published = JSON.parse(fs.readFileSync(new URL('./fixtures/brain-native-5.4.1.json', import.meta.url))).sources;
const native = published['hooks/codex-hooks.json'].source;
// Exact released source from commit5323670b, retained by the current upstream audit.
const wrapper = fs.readFileSync(new URL('./fixtures/brain-capture-budget/codex-wrapper-5.5.6.mjs', import.meta.url), 'utf8');
const legacyWrapper = fs.readFileSync(new URL('./fixtures/brain-codex-input/native-4.7.28.mjs', import.meta.url), 'utf8');
assert.equal(nativeHash(wrapper), '7b3434dce3e44477cad53cfd81612053cd9dbc3ea2f45baa44bccf898797895a');
assert.equal(nativeHash(legacyWrapper), 'd3c650ec9f211629d8a8aadb4d4dd0016d9e3ee0cc7a989c86f5629fefef664d');
assert.equal(nativeHash(inputRepair(legacyWrapper).next), '02947903886c56558e688bf9f7a517b49e6a0fde22cb76c8b335ce082de75b7a');
assert.equal(nativeHash(native), '54f6a1686a28b844fbd050210652af1cfde6d597d9766d946a3019dbde3f48f3');
for (const bytes of [native, logger(native).next]) {
  assert(nativeSatisfied(bytes));
  assert.deepEqual(patchSource(bytes), { next: bytes, applied: [], missing: [] });
  assert.equal(reverseSource(bytes), bytes);
}
const oldContribution = descriptor.historicalPatchSource(native, '').next;
assert.notEqual(oldContribution, native);
assert.equal(reverseSource(oldContribution), native);
assert(!nativeSatisfied(oldContribution), 'owned compatibility is not native replacement');
for (const mutate of [
  d => { d.hooks.Stop.find(g => g.hooks.some(h => h.command.endsWith('session-snapshot Stop'))).hooks
    .find(h => h.command.endsWith('session-snapshot Stop')).timeout = 11; },
  d => { d.hooks.SessionEnd[0].hooks[0].timeout = 4; },
  d => { delete d.hooks.PreCompact; },
]) {
  const changed = JSON.parse(native); mutate(changed);
  assert(!nativeSatisfied(JSON.stringify(changed, null, 2) + '\n'));
}
assert(!nativeSatisfied(native + '\n// unknown edit'));
const timeoutSource = nativeFunction(wrapper, 'timeoutFor');
for (const event of ['Stop', 'PreCompact', 'SessionEnd']) for (const override of [null, '2400', '33000', '0', '', 'invalid']) {
  const row = JSON.parse(native).hooks[event].flatMap(group => group.hooks)
    .find(hook => hook.command.endsWith('session-snapshot ' + event));
  const match = row.command.match(/^node -e "([\s\S]*)" (\d+) session-snapshot (\S+)$/);
  assert(match); let spawned;
  const env = override === null ? {} : { RUVNET_CODEX_HOOK_TIMEOUT_MS: override };
  const processFixture = { env, execPath: '/fixture/node', argv: ['node', match[2], 'session-snapshot', event],
    exit: code => assert.equal(code, 0) };
  const modules = { 'node:fs': { statSync: () => ({ isFile: () => true }) }, 'node:os': { homedir: () => '/fixture' },
    'node:path': path, 'node:child_process': { spawnSync: (...args) => { spawned = args; return { status: 0 }; } } };
  vm.runInNewContext(match[1], { process: processFixture, require: name => { assert(Object.hasOwn(modules, name)); return modules[name]; } }, { timeout: 1000 });
  assert.equal(spawned[2].env, env, 'native launcher preserves explicit environment');
  const budget = vm.runInNewContext(timeoutSource + '\ntimeoutFor("session-snapshot", event)', { process: { env }, event }, { timeout: 1000 });
  assert.equal(budget, Number(override) > 0 ? Number(override) : event === 'SessionEnd' ? 2200 : 8500);
  assert.equal(spawned[2].timeout, event === 'SessionEnd' ? 2500 : 9000);
  assert.equal(row.timeout, event === 'SessionEnd' ? 3 : 10);
}

const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'brain-capture-native-')));
const savedHome = process.env.RSP_RUVNET_BRAIN_HOME;
try {
  process.env.RSP_RUVNET_BRAIN_HOME = path.join(root, 'brain');
  const owner = path.join(root, 'native'), file = path.join(owner, 'hooks/codex-hooks.json');
  const dependency = path.join(owner, 'scripts/codex-hook-wrapper.mjs');
  const write = (file, bytes) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, bytes); };
  write(file, native); write(dependency, wrapper);
  assert.deepEqual(preflight([file]), { ok: true, errors: [] });
  for (const bytes of [native, logger(native).next, oldContribution]) {
    write(file, bytes); assert(preflight([file]).ok); assert.equal(fs.readFileSync(file, 'utf8'), bytes);
  }
  write(file, native);
  for (const bytes of [wrapper.replace('return 8_500;', 'return 4_000;'),
    wrapper.replace('return 2_200;', 'return 8_500;'), wrapper.replace('timeout: budgetMs,', 'timeout: 4000,'), wrapper + '\n// unknown']) {
    assert.notEqual(bytes, wrapper); write(dependency, bytes); assert(!preflight([file]).ok);
  }
  fs.unlinkSync(dependency); assert(!preflight([file]).ok);
  const other = path.join(root, 'other.mjs'); write(other, wrapper); fs.symlinkSync(other, dependency);
  assert(!preflight([file]).ok); fs.unlinkSync(dependency); fs.linkSync(other, dependency);
  assert(!preflight([file]).ok); fs.unlinkSync(dependency); write(dependency, wrapper);
  const stable = path.join(process.env.RSP_RUVNET_BRAIN_HOME, 'codex-hook.mjs');
  write(stable, wrapper); assert(preflight([file]).ok);
  write(stable, wrapper.replace('return 2_200;', 'return 8_500;')); assert(!preflight([file]).ok);
  // Exact observed HZ graph: newer shipped manifest/wrapper with the retained
  // 4.7.28 stable wrapper and its independently owned #525 input correction.
  for (const legacy of [legacyWrapper, inputRepair(legacyWrapper).next]) {
    write(stable, legacy); assert(preflight([file]).ok);
    assert(!nativeSatisfied(native, file), 'legacy stable dependency cannot retire capture protection');
    const retained = patchSource(native, file);
    assert.deepEqual(retained.missing, []); assert.equal(retained.next, oldContribution);
    assert.equal(reverseSource(retained.next), native); assert(isPatched(retained.next, file));
    const mitigated = timeoutProfile(retained.next);
    assert.deepEqual(mitigated.missing, []); assert(!mitigated.next.includes('; native capture]'));
    assert.equal(beforeTimeoutProfile(mitigated.next), retained.next);
    assert(!nativeSatisfied(mitigated.next, file));
    for (const event of ['Stop', 'PreCompact', 'SessionEnd']) for (const override of [null, '2400', '33000']) {
      const row = JSON.parse(retained.next).hooks[event].flatMap(g => g.hooks)
        .find(h => h.command.endsWith('session-snapshot ' + event));
      const expression = row.command.match(/-e "([\s\S]*)" \d+ /)[1]; let observed;
      const env = override === null ? {} : { RUVNET_CODEX_HOOK_TIMEOUT_MS: override };
      const modules = { 'node:fs': { statSync: () => ({ isFile: () => true }) }, 'node:os': { homedir: () => '/fixture' },
        'node:path': path, 'node:child_process': { spawnSync: (...args) => { observed = args[2]; return { status: 0 }; } } };
      vm.runInNewContext(expression, { process: { env, execPath: '/fixture/node', argv: ['node', '9000', 'session-snapshot', event], exit: c => assert.equal(c, 0) },
        require: name => { assert(Object.hasOwn(modules, name)); return modules[name]; } }, { timeout: 1000 });
      const budget = vm.runInNewContext(nativeFunction(legacy, 'timeoutFor') + '\ntimeoutFor("session-snapshot", event)',
        { process: { env: observed.env }, event }, { timeout: 1000 });
      assert.equal(budget, override !== null ? Number(override) : event === 'SessionEnd' ? 2200 : 8500);
    }
    write(stable, legacy + '\n// unqualified edit');
    assert(!preflight([file]).ok); assert(patchSource(native, file).missing.length);
    assert(!nativeSatisfied(native, file));
  }
  write(stable, wrapper);
  assert(nativeSatisfied(native, file)); assert.equal(patchSource(native, file).next, native);
  const old = path.join(root, 'old/hooks/codex-hooks.json'); write(old, source);
  assert(preflight([old, file]).ok, 'mixed older compatibility and native input remain installable');
  assert([native, native].every(bytes => nativeSatisfied(bytes)), 'all native bodies pass source recognition');
  assert(![source, native].every(bytes => nativeSatisfied(bytes)), 'one old claimant prevents blanket native retirement');
  const read = fs.readFileSync; let replaced = false;
  fs.readFileSync = function (candidate, ...args) {
    const value = read.call(this, candidate, ...args);
    if (candidate === dependency && !replaced) { replaced = true; fs.writeFileSync(dependency, wrapper + '\n'); }
    return value;
  };
  try { assert(!preflight([file]).ok, 'dependency mutation during qualification refuses'); }
  finally { fs.readFileSync = read; }
} finally {
  if (savedHome === undefined) delete process.env.RSP_RUVNET_BRAIN_HOME; else process.env.RSP_RUVNET_BRAIN_HOME = savedHome;
  fs.rmSync(root, { recursive: true, force: true });
}
console.log('brain-capture-budget: legacy inverse, native budgets/overrides, dependency and mixed-claimant proofs passed');
