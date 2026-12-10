import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const profiles = ['5.5.2', '5.4.1', '5.0.0', '4.7.14', '5.5.7'];
const profileAt = process.argv.indexOf('--profile');
if (profileAt < 0) {
  for (const profile of profiles) {
    const result = spawnSync(process.execPath, [fileURLToPath(import.meta.url), '--profile', profile], { encoding: 'utf8', env: process.env });
    process.stdout.write(result.stdout || ''); process.stderr.write(result.stderr || '');
    assert.equal(result.error, undefined); assert.equal(result.status, 0, profile); assert.equal(result.signal, null);
  }
  process.exit(0);
}
const profile = process.argv[profileAt + 1]; assert(profiles.includes(profile));
const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'rsp-lesson-input-')));
const home = path.join(dir, 'home'), cwd = path.join(dir, 'project'), config = path.join(home, '.config/ruvnet-brain');
const store = path.join(config, 'lessons.json'), state = path.join(config, 'lesson-gate-state.json');
const guard = path.join(here, 'guard-real-runtime.mjs'), bin = path.join(dir, 'bin');
const env = { HOME: home, PATH: bin + ':/usr/bin:/bin', NODE_OPTIONS: `--import=${guard}`,
  RUVNET_CONFIG_ROOT: config, RUVNET_LESSON_STORE: store, RUVNET_LESSON_GATE_STATE: state,
  RUFLO_SOURCE_PATCH_HOME: home, RSP_RUVNET_BRAIN_HOME: path.join(home, '.cache/ruvnet-brain'),
  RSP_RUVNET_BRAIN_RUNTIME: path.join(home, '.cache/ruvnet-brain/runtime'),
  RSP_RUVNET_BRAIN_MARKETPLACE: path.join(home, 'marketplace'),
  RSP_CODEX_HOME: path.join(home, '.codex'), CODEX_HOME: path.join(home, '.codex'),
  CLAUDE_PLUGIN_ROOT: path.join(dir, 'unused-plugin'), RUFLO_GLOBAL_ROOT: path.join(home, 'global'),
  RUFLO_NPX_ROOT: path.join(home, 'npx'), RSP_NO_SELF_UPDATE: '1', RSP_NO_MONITOR_RECOVER: '1',
  RSP_NO_LAUNCHCTL: '1', RSP_NO_STALE_WRITER_KILL: '1', RSP_NO_HOST_AUTO_UPDATE: '1',
  GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' };
const previous = Object.fromEntries(Object.keys(env).map(key => [key, process.env[key]]));
const sha = value => createHash('sha256').update(value).digest('hex');
const read = file => fs.readFileSync(file, 'utf8');
const sourceFixtures = JSON.parse(read(path.join(here, 'fixtures/brain-lesson-input/native.json')));
const gateFixtures = path.join(here, 'fixtures/brain-lesson-read-diagnostics');
const native = path.join(dir, 'native/scripts'), patched = path.join(dir, 'patched/scripts');
let cases = 0;
const check = (name, body) => { body(); cases++; };
const lesson = { id: 'fixture-lesson', statement: 'Retain exact evidence before changing code.', trigger: 'write-code',
  enforcement: 'review', evidence: ['synthetic fixture'], origin: 'user-stated', status: 'active', projects: [] };
function lessons(row = lesson) { fs.writeFileSync(store, JSON.stringify({ lessons: row ? [row] : [] })); fs.rmSync(state, { force: true }); }
function execute(root, command, args, input = '{}', overrides = {}) {
  const result = spawnSync(command, args, { cwd, env: { ...env, ...overrides }, input, encoding: 'utf8', timeout: 5000, maxBuffer: 3 * 1048576 });
  assert.equal(result.error, undefined, `${path.basename(root)}: ${result.error?.message}`);
  assert.equal(result.signal, null); return result;
}
const shell = (root, event, input = '{}', overrides) => execute(root, '/bin/bash', [path.join(root, 'lesson-hooks.sh'), event], input, overrides);
const cli = (root, mode, input = '{}', overrides) => mode.startsWith('lesson-')
  ? gate(root, ['--' + (mode === 'lesson-command-v1' ? 'lesson-command-only-v1' : mode)], input, overrides)
  : execute(root, process.execPath, [path.join(root, 'hook-input.mjs'), mode], input, overrides);
const gate = (root, args, input = '{}', overrides) => execute(root, process.execPath, [path.join(root, 'lesson-gate.mjs'), ...args], input, overrides);
function payload(bytes, tail = { session_id: 'late-session', tool_input: { command: 'echo harmless' } }) {
  const empty = JSON.stringify({ padding: '', ...tail });
  return JSON.stringify({ padding: 'x'.repeat(bytes - Buffer.byteLength(empty)), ...tail });
}
async function stream(root, { chunks = [], interval = 10, close = false, env: overrides = {}, mode = 'lesson-envelope-v1' } = {}) {
  if (overrides?.RUVNET_DECISION_DEADLINE === 'short') overrides = { ...overrides, RUVNET_DECISION_DEADLINE: String(Date.now() + 200) };
  const child = spawn(process.execPath, [path.join(root, 'lesson-gate.mjs'), '--' + mode], { cwd, env: { ...env, ...overrides }, stdio: 'pipe' });
  let stdout = '', stderr = '', index = 0;
  child.stdout.on('data', chunk => { stdout += chunk; }); child.stderr.on('data', chunk => { stderr += chunk; });
  child.stdin.on('error', () => {}); // A rejected synthetic over-cap pipe is expected, never retried.
  const timer = setInterval(() => {
    if (index < chunks.length) child.stdin.write(chunks[index++]);
    else if (close) { child.stdin.end(); clearInterval(timer); }
  }, interval);
  return await new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('close', (code, signal) => { clearInterval(timer); child.stdin.destroy(); resolve({ status: code, signal, stdout, stderr }); });
  });
}
try {
  for (const root of [home, cwd, config, bin, native, patched]) fs.mkdirSync(root, { recursive: true });
  fs.symlinkSync(process.execPath, path.join(bin, 'node')); Object.assign(process.env, env);
  const patcher = await import('../lib/brain-lesson-input/patcher.mjs');
  const readDiagnostics = await import('../lib/brain-lesson-read-diagnostics/patcher.mjs');
  const gemini = await import('../lib/brain-gemini-transcript/patcher.mjs');
  const antigravity = await import('../lib/brain-antigravity-hook-contract/patcher.mjs');
  const family = profiles.indexOf(profile);
  const helperKey = family === 0 ? 'helper-modern' : family === 3 ? 'helper-legacy' : 'helper-middle';
  const bodies = profile === '5.5.7' ? { 'lesson-hooks.sh': sourceFixtures['shell-557'],
    'hook-input.mjs': sourceFixtures['helper-557'], 'lesson-gate.mjs': sourceFixtures['gate-557'] } : { 'lesson-hooks.sh': sourceFixtures[family < 2 ? 'shell-modern' : 'shell-legacy'],
    'hook-input.mjs': sourceFixtures[helperKey],
    'lesson-gate.mjs': read(path.join(gateFixtures, family === 3 ? '4.7.14/lesson-gate.mjs' : 'lesson-gate.mjs')) };
  for (const [name, source] of Object.entries(bodies)) {
    check('exact profile/transform/inverse ' + name, () => {
      assert.equal(sha(source), patcher.FAMILIES[family][patcher.FAMILY_RELATIVES.indexOf('scripts/' + name)]);
      const result = patcher.patchSource(source);
      if (name === 'hook-input.mjs') {
        assert.equal(result.next, source); assert(!patcher.isPatched(source));
        fs.writeFileSync(path.join(native, name), source); fs.writeFileSync(path.join(patched, name), source); return;
      }
      assert.deepEqual(result.missing, []); assert(patcher.isPatched(result.next)); assert.equal(patcher.reverse(result.next), source);
      assert.equal(patcher.patchSource(result.next).next, result.next);
      assert(patcher.patchSource(source + '\n// foreign').missing.length);
      assert(!patcher.isPatched(result.next + '\n// foreign'));
      fs.writeFileSync(path.join(native, name), source); fs.writeFileSync(path.join(patched, name), result.next);
    });
  }
  for (const name of fs.readdirSync(gateFixtures).filter(name => name.endsWith('.mjs') && name !== 'lesson-gate.mjs')) {
    const legacy = path.join(gateFixtures, '4.7.14', name);
    const source = profile === '5.5.7' && name === 'lesson-store.mjs' ? sourceFixtures['store-557']
      : read(family === 3 && fs.existsSync(legacy) ? legacy : path.join(gateFixtures, name));
    for (const root of [native, patched]) fs.writeFileSync(path.join(root, name), source);
  }
  // Only the direct-invocation identity is fixture plumbing; native parser/gate/store bodies are exact.
  const entrypoint = "import {fileURLToPath} from 'node:url'; export const isDirectInvocation = value => fileURLToPath(value) === process.argv[1];\n";
  for (const root of [native, patched]) fs.writeFileSync(path.join(root, 'entrypoint.mjs'), entrypoint);
  lessons();
  check('default native gate and helper contracts', () => {
    for (const [before, after] of [[gate(native, ['--json', '--trigger', 'write-code']), gate(patched, ['--json', '--trigger', 'write-code'])],
      [cli(native, 'command', '{"command":"echo native"}'), cli(patched, 'command', '{"command":"echo native"}')]])
      for (const key of ['status', 'stdout', 'stderr']) assert.equal(after[key], before[key]);
  });
  check('native ignored events remain ignored without parsing input', () => {
    for (const event of ['Stop', 'unknown-event']) {
      const before = shell(native, event, 'not-json'), after = shell(patched, event, 'not-json');
      for (const key of ['status', 'stdout', 'stderr']) assert.equal(after[key], before[key]);
    }
  });
  for (const size of [1024, 292663, 617730, 1048576]) check('full envelope ' + size, () => {
    const input = payload(size); const result = cli(patched, 'lesson-envelope-v1', input);
    assert.equal(result.status, 0); assert.equal(result.stderr, ''); assert.equal(result.stdout, input);
    lessons(); const run = shell(patched, 'PreToolUse-write', input);
    assert.equal(run.status, 0); assert.equal(run.stderr, ''); assert(run.stdout.includes('fixture-lesson') || run.stdout.includes(lesson.statement));
    assert.equal(JSON.parse(read(state)).sessions['late-session'].shown[lesson.id], 1);
  });
  check('Unicode bytes and exact command/session beyond argv limits', () => {
    const session = 's'.repeat(150000), command = 'echo ' + '😀漢字'.repeat(17000) + '; git push origin main';
    const input = JSON.stringify({ session_id: session, tool_input: { command } });
    assert.equal(cli(patched, 'lesson-command-v1', input).stdout, command);
    lessons({ ...lesson, trigger: 'ship' });
    const run = shell(patched, 'PreToolUse-bash', input); assert.equal(run.status, 0); assert.equal(run.stderr, '');
    assert.equal(JSON.parse(read(state)).sessions[session].shown[lesson.id], 1);
  });
  check('scope, real blocking and candidate semantics', () => {
    lessons({ ...lesson, trigger: 'mutate-machine' });
    assert.equal(shell(patched, 'PreToolUse-bash', '{"session_id":"scope","command":"git status"}').stdout, '');
    lessons({ ...lesson, enforcement: 'block', check: 'synthetic opt-in' });
    fs.writeFileSync(path.join(config, 'blocking-optin.json'), JSON.stringify({ blocking: [lesson.id] }));
    let run = shell(patched, 'PreToolUse-write'); assert.equal(run.status, 2); assert(run.stderr.includes(lesson.statement));
    lessons({ ...lesson, enforcement: 'block', check: 'synthetic opt-in' });
    run = shell(patched, 'PreToolUse-write', '{}', { RUVNET_EMIT_CANDIDATES: '1' });
    assert.equal(run.status, 0); assert.equal(run.stderr, ''); assert.equal(JSON.parse(run.stdout).effect, 'block');
    fs.unlinkSync(path.join(config, 'blocking-optin.json'));
  });
  for (const input of [payload(1048577), '{"private":"canary"', '[]', 'null', '', Buffer.from([123, 34, 120, 34, 58, 34, 255, 34, 125])])
    check('invalid/incomplete input has no gate effects', () => {
      lessons(); const run = shell(patched, 'PreToolUse-write', input);
      assert.notEqual(run.status, 0); assert.equal(run.stdout, ''); assert(!run.stderr.includes('canary')); assert(!fs.existsSync(state));
    });
  check('expired inherited deadline', () => {
    lessons(); const run = shell(patched, 'PreToolUse-write', '{}', { RUVNET_DECISION_DEADLINE: String(Date.now() - 1) });
    assert.notEqual(run.status, 0); assert(!fs.existsSync(state)); assert.equal(run.stdout, '');
  });
  for (const setup of [
    { chunks: ['{"valid":true}'], close: false },
    { chunks: [payload(1048576)], close: false },
    { chunks: [], close: false },
    { chunks: ['{', ...Array(40).fill(' '), '}'], interval: 15, close: true, env: { RUVNET_DECISION_DEADLINE: 'short' } },
  ]) {
    const result = await stream(patched, setup);
    assert.equal(result.status, 1); assert.equal(result.signal, null); assert.equal(result.stdout, ''); cases++;
  }
  // The shared helper remains byte-identical, including its prefix-reader defaults.
  const helperBody = bodies['hook-input.mjs'];
  const readerStart = helperBody.indexOf('export function readStdinBounded(');
  const readerSource = helperBody.slice(readerStart, helperBody.indexOf('\n}\n', readerStart) + 2).replace('export function', 'function');
  for (const scenario of ['legacy-cap', 'legacy-idle', 'legacy-error']) {
    const stdin = new EventEmitter(); stdin.pause = stdin.resume = () => {};
    const timers = [];
    const reader = vm.runInNewContext(readerSource + '\nreadStdinBounded', {
      process: { stdin }, Buffer, Promise,
      setTimeout: (callback, ms) => { const timer = { callback, ms }; timers.push(timer); return timer; }, clearTimeout: () => {},
    });
    const pending = reader({ maxBytes: 4 });
    if (scenario === 'legacy-cap') stdin.emit('data', Buffer.from('abcdef'));
    if (scenario === 'legacy-idle') { stdin.emit('data', Buffer.from('abc')); timers.find(t => t.ms === 50).callback(); }
    if (scenario === 'legacy-error') { stdin.emit('data', Buffer.from('abc')); stdin.emit('error', Error('PRIVATE-CANARY')); }
    assert.equal((await pending).toString(), scenario === 'legacy-cap' ? 'abcd' : 'abc'); cases++;
  }
  // Every fixed old/new shell+gate pair, with the unchanged native helper.
  for (let mask = 0; mask < 4; mask++) check('mixed pair ' + mask, () => {
    const root = path.join(dir, 'mixed-' + mask, 'scripts'); fs.cpSync(native, root, { recursive: true });
    for (const [i, name] of ['lesson-hooks.sh', 'lesson-gate.mjs'].entries())
      if (mask & (1 << i)) fs.copyFileSync(path.join(patched, name), path.join(root, name));
    lessons(); const run = shell(root, 'PreToolUse-write', '{"session_id":"mixed"}');
    if (mask === 1) { assert.notEqual(run.status, 0); assert.equal(run.stdout, ''); assert(!fs.existsSync(state)); }
    else { assert.equal(run.status, 0); assert(run.stdout.length); }
    assert.equal(read(path.join(root, 'hook-input.mjs')), helperBody);
  });
  check('new gate refuses unavailable native helper before effects', () => {
    const root = path.join(dir, 'mixed-2/scripts'); fs.unlinkSync(path.join(root, 'hook-input.mjs')); lessons();
    const run = gate(root, ['--lesson-input-v1', '--trigger', 'write-code', '--event', 'PreToolUse']);
    assert.equal(run.status, 1); assert.equal(run.stdout, ''); assert(!fs.existsSync(state));
  });
  const noReadMarker = path.join(dir, 'unexpected-lesson-read');
  const noReadPreload = path.join(dir, 'no-lesson-read.mjs');
  fs.writeFileSync(noReadPreload, `import fs from 'node:fs';
const original=fs.readFileSync;
fs.readFileSync=function(file,...args){if([process.env.RUVNET_LESSON_STORE,process.env.RUVNET_LESSON_GATE_STATE].includes(String(file))){fs.writeFileSync(${JSON.stringify(noReadMarker)},'unexpected');throw Error('fixture read forbidden');}return original.call(this,file,...args);};`);
  check('envelope/command modes precede all lesson and frequency reads', () => {
    lessons(); const input = payload(617730, {session_id:'scope',command:'echo exact'});
    const options = { NODE_OPTIONS: env.NODE_OPTIONS + ' --import=' + noReadPreload };
    for (const [mode, expected] of [['--lesson-envelope-v1',input],['--lesson-command-only-v1','echo exact']]) {
      const run = gate(patched,[mode,'--event','PreToolUse','--trigger','write-code','--json'],input,options);
      assert.equal(run.status,0); assert.equal(run.stdout,expected); assert.equal(run.stderr,'');
    }
    assert(!fs.existsSync(noReadMarker)); assert(!fs.existsSync(state));
  });
  for (const mode of ['late-end','stream-error']) {
    const preload = path.join(dir, mode + '.mjs');
    fs.writeFileSync(preload, mode === 'late-end'
      ? "const original=Date.now;process.stdin.once('end',()=>{Date.now=()=>original()+10000;});\n"
      : "process.stdin.once('resume',()=>process.stdin.destroy(Error('PRIVATE-CANARY')));\n");
    lessons();
    const result = await stream(patched,{chunks:[payload(1024)],close:mode==='late-end',env:{NODE_OPTIONS:env.NODE_OPTIONS+' --import='+preload}});
    assert.equal(result.status,1); assert.equal(result.stdout,''); assert.equal(result.stderr,'Lesson input unavailable or incomplete\n'); assert(!fs.existsSync(state)); cases++;
  }
  const compose = await import('../lib/plugin-compose.mjs');
  check('exact #572 and helper sibling compositions', () => {
    const gateSource = bodies['lesson-gate.mjs'];
    const first = readDiagnostics.patchSource(gateSource).next, next = patcher.patchSource(first).next;
    assert(readDiagnostics.isPatched(next)); assert(patcher.isPatched(next));
    assert.equal(readDiagnostics.patchSource(patcher.patchSource(gateSource).next).next, next);
    assert.equal(readDiagnostics.reverseSource(next), patcher.patchSource(gateSource).next);
    assert.equal(patcher.reverse(next), first);
    assert(!readDiagnostics.isPatched(next.replace('--lesson-input-v1', '--partial-input')));
    if (profile === '5.5.7') assert.equal(first, gateSource, 'native same-read gate needs no diagnostic overlay');
    else {
      const brokenRead = next.replace(readDiagnostics.SPECS[1].edits[1][2], readDiagnostics.SPECS[1].edits[1][1]);
      assert(patcher.patchSource(brokenRead).missing.length, 'partial sibling is never silently stripped');
    }
    for (const names of (profile === '5.5.7' ? [] : [[gemini.NAME], [antigravity.NAME], [gemini.NAME, antigravity.NAME]])) {
      const before = compose.composeSource(bodies['hook-input.mjs'], names);
      const after = compose.composeSource(bodies['hook-input.mjs'], [...names, patcher.NAME]);
      assert.equal(after, before, 'new target never changes the shared helper'); assert(!patcher.isPatched(after));
      for (const sibling of [gemini, antigravity].filter(s => names.includes(s.NAME))) {
        assert(sibling.isPatched(after)); assert.equal(sibling.patchSource(after).next, after);
      }
      assert.equal(patcher.nativeSource(after), bodies['hook-input.mjs']);
    }
  });
  const brain = env.RSP_RUVNET_BRAIN_HOME, active = path.join(brain, 'versions', profile);
  assert.deepEqual(patcher.discover(), []); assert(!patcher.preflight().ok); cases++;
  fs.mkdirSync(path.join(active, '.claude-plugin'), { recursive: true });
  fs.cpSync(native, path.join(active, 'scripts'), { recursive: true });
  fs.writeFileSync(path.join(active, '.claude-plugin/plugin.json'), JSON.stringify({ name: 'ruvnet-brain', version: profile }));
  fs.writeFileSync(path.join(brain, 'active.json'), JSON.stringify({ version: profile, codeRoot: 'versions/' + profile }));
  const members = patcher.RELATIVES.map(relative => path.join(active, relative));
  const gateFile = members[1], helperFile = path.join(active, patcher.HELPER_RELATIVE);
  const helperIdentity = () => { const s = fs.statSync(helperFile); return [sha(fs.readFileSync(helperFile)), s.dev, s.ino, s.mode, s.mtimeMs, s.ctimeMs, fs.existsSync(helperFile + '.rsp-backup')]; };
  const { VENDOR_SPECS } = await import('../lib/brain-managed-memory-boundary/transforms.mjs');
  for (const { relative } of VENDOR_SPECS) { const file = path.join(active, relative); if (!fs.existsSync(file)) { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, '// inert native discovery identity\n'); } }
  check('complete selected owner and pair closure', () => {
    if (profile === '5.5.7') {
      const file = path.join(active, 'scripts/lesson-store.mjs'), current = read(file);
      fs.writeFileSync(file, read(path.join(gateFixtures, 'lesson-store.mjs')));
      assert(!readDiagnostics.preflight().ok, 'recognized old store cannot join the native modern gate');
      fs.writeFileSync(file, current);
      assert(readDiagnostics.preflight().ok);
    }
    assert(patcher.preflight().ok); assert.deepEqual(patcher.discover(), members);
    assert.deepEqual(patcher.bundles([gateFile])[0].files, members);
    assert.deepEqual(compose.compositionBundles(patcher.descriptor, [members[1]]), [members]);
  });
  check('selected missing/foreign/indirect/family member refusal', () => {
    const file = members[0], source = read(file); fs.unlinkSync(file); assert(!patcher.preflight().ok);
    fs.writeFileSync(file, source + '\n// foreign'); assert(!patcher.preflight().ok);
    fs.unlinkSync(file); fs.symlinkSync(path.join(native, 'lesson-hooks.sh'), file); assert(!patcher.preflight().ok);
    fs.unlinkSync(file); fs.writeFileSync(file, source);
    const alias = path.join(dir, 'hardlink'); fs.linkSync(file, alias); assert(!patcher.preflight().ok); fs.unlinkSync(alias);
    const helper = read(helperFile); fs.writeFileSync(helperFile, sourceFixtures[family === 3 ? 'helper-modern' : 'helper-legacy']);
    assert(!patcher.preflight().ok); fs.writeFileSync(helperFile, helper);
  });
  check('read-only helper completeness, exact bytes and physical ownership', () => {
    const helper = read(helperFile);
    for (const shape of ['missing', 'foreign', 'symlink', 'hardlink']) {
      fs.unlinkSync(helperFile);
      const alias = path.join(dir, 'helper-hardlink');
      if (shape === 'foreign') fs.writeFileSync(helperFile, helper + '\n// foreign');
      if (shape === 'symlink') fs.symlinkSync(path.join(native, 'hook-input.mjs'), helperFile);
      if (shape === 'hardlink') { fs.writeFileSync(helperFile, helper); fs.linkSync(helperFile, alias); }
      const proof = patcher.preflight(members);
      assert(!proof.ok, shape); assert.deepEqual(proof.blockedFiles, members);
      fs.rmSync(helperFile, { force: true }); fs.rmSync(alias, { force: true }); fs.writeFileSync(helperFile, helper);
    }
    assert(patcher.preflight().ok); assert(!fs.existsSync(helperFile + '.rsp-backup'));
  });
  const forge = await import('../lib/brain-forge-jsonl/patcher.mjs');
  check('unrelated composition does not globally require lesson members', () => {
    const before = members.map(read); for (const file of members) fs.unlinkSync(file);
    assert(members.every(file => patcher.discover().includes(file))); assert(!patcher.preflight().ok);
    const forgeFile = path.join(brain, 'kb/forge-guard.mjs'); fs.mkdirSync(path.dirname(forgeFile), { recursive: true });
    fs.copyFileSync(path.join(here, 'fixtures/brain-forge-jsonl/forge-guard.mjs'), forgeFile);
    const result = compose.applyComposed([forge.NAME], { files: [forgeFile], cliTargets: [] });
    assert.equal(result.errors + result.incomplete, 0, JSON.stringify(result));
    assert(members.every(file => !fs.existsSync(file)));
    members.forEach((file, index) => fs.writeFileSync(file, before[index]));
  });
  check('actual composer install, repeat, either removal order', () => {
    const desired = [readDiagnostics.NAME, patcher.NAME, ...(profile === '5.5.7' ? [] : [gemini.NAME, antigravity.NAME])];
    const helperBefore = helperIdentity();
    const storeFile = path.join(active, 'scripts/lesson-store.mjs'), storeBefore = read(storeFile);
    const before = members.map(read);
    fs.writeFileSync(storeFile, storeBefore + '\n// foreign sibling');
    let result = compose.applyComposed(desired, { files: [members[1]], cliTargets: [] });
    assert(result.incomplete > 0); assert.deepEqual(members.map(read), before, 'a refused #572 sibling preserves all #577 members');
    assert(members.every(file => !fs.existsSync(file + '.rsp-backup')));
    fs.writeFileSync(storeFile, storeBefore);
    result = compose.applyComposed(desired, { files: [members[1]], cliTargets: [] });
    assert.equal(result.errors, 0, JSON.stringify(result)); assert.equal(result.incomplete || 0, 0, JSON.stringify(result));
    assert(patcher.preflight().ok); assert(readDiagnostics.preflight().ok);
    const sources = [...members, path.join(active, 'scripts/lesson-store.mjs')];
    const backups = sources.map(file => read(file + '.rsp-backup'));
    result = compose.applyComposed(desired, { files: [gateFile], cliTargets: [] }); assert.equal(result.errors, 0);
    for (const removed of [readDiagnostics.NAME, patcher.NAME]) {
      const remaining = desired.filter(name => name !== removed);
      result = compose.reconcile(remaining, [removed]);
      assert.equal(result.errors, 0, JSON.stringify(result)); assert.equal(result.incomplete || 0, 0, JSON.stringify(result));
      if (removed === patcher.NAME) {
        assert.equal(read(members[0]), before[0]); assert(!fs.existsSync(members[0] + '.rsp-backup'));
        assert(readDiagnostics.isPatched(read(gateFile))); assert(readDiagnostics.preflight().ok);
      } else {
        assert.equal(read(storeFile), storeBefore); assert(!fs.existsSync(storeFile + '.rsp-backup'));
        assert(patcher.preflight().ok); assert(patcher.isPatched(read(gateFile)));
      }
      assert.deepEqual(helperIdentity(), helperBefore);
      result = compose.applyComposed(desired, { files: [gateFile], cliTargets: [] });
      assert.equal(result.errors, 0, JSON.stringify(result)); assert(patcher.preflight().ok); assert(readDiagnostics.preflight().ok);
      assert.deepEqual(sources.map(file => read(file + '.rsp-backup')), backups);
    }
    result = compose.reconcile([readDiagnostics.NAME, gemini.NAME, antigravity.NAME], [patcher.NAME]);
    assert.equal(result.errors, 0); assert(!patcher.hasPatch(read(members[0]))); assert(!patcher.hasPatch(read(gateFile)));
    assert(readDiagnostics.isPatched(read(gateFile))); assert(readDiagnostics.preflight().ok);
    result = compose.applyComposed(desired, { files: [members[0]], cliTargets: [] });
    assert.equal(result.errors, 0); assert(patcher.preflight().ok); assert(readDiagnostics.preflight().ok);
    assert.deepEqual(helperIdentity(), helperBefore, 'composition/reconcile never writes helper or its backup');
    const protectedBefore = members.map(read), protectedBackups = members.map(file => read(file + '.rsp-backup'));
    fs.writeFileSync(storeFile, storeBefore + '\n// refused surviving reader');
    result = compose.reconcile([readDiagnostics.NAME, gemini.NAME, antigravity.NAME], [patcher.NAME]);
    assert(result.incomplete > 0); assert.deepEqual(members.map(read), protectedBefore);
    fs.writeFileSync(storeFile, readDiagnostics.patchSource(storeBefore).next);
    fs.unlinkSync(helperFile);
    result = compose.reconcile([readDiagnostics.NAME, gemini.NAME, antigravity.NAME], [patcher.NAME]);
    assert(result.incomplete > 0); assert.equal(read(members[0]), protectedBefore[0]); assert.equal(read(gateFile), protectedBefore[1]);
    assert.deepEqual(members.map(file => read(file + '.rsp-backup')), protectedBackups);
    fs.writeFileSync(helperFile, bodies['hook-input.mjs']);
    assert.equal(sha(fs.readFileSync(helperFile)), helperBefore[0]); assert(!fs.existsSync(helperFile + '.rsp-backup')); // deletion/recreation above is fixture-owned
  });
  check('existing helper sibling overlays and pristine backup remain read-only', () => {
    const desired = [readDiagnostics.NAME, patcher.NAME, ...(profile === '5.5.7' ? [] : [gemini.NAME, antigravity.NAME])];
    const backup = helperFile + '.rsp-backup';
    for (const selected of (profile === '5.5.7' ? [] : [[gemini.NAME], [antigravity.NAME], [gemini.NAME, antigravity.NAME]])) {
      const composed = compose.composeSource(bodies['hook-input.mjs'], selected);
      fs.writeFileSync(helperFile, composed); fs.writeFileSync(backup, bodies['hook-input.mjs']);
      assert(patcher.preflight().ok);
      const before = helperIdentity(), stat = fs.statSync(backup);
      const result = compose.applyComposed(desired, { files: members, cliTargets: [] });
      assert.equal(result.errors + result.incomplete, 0, JSON.stringify(result));
      assert.deepEqual(helperIdentity(), before); assert.equal(read(backup), bodies['hook-input.mjs']);
      const after = fs.statSync(backup);
      for (const field of ['dev', 'ino', 'mode', 'mtimeMs', 'ctimeMs']) assert.equal(after[field], stat[field]);
      fs.unlinkSync(backup);
    }
    fs.writeFileSync(helperFile, bodies['hook-input.mjs']);
  });
  check('independent qualified owner survives another owner refusal', () => {
    const other = path.join(env.RSP_CODEX_HOME, 'plugins/cache/ruvnet-brain/ruvnet-brain', profile);
    fs.mkdirSync(path.join(other, '.claude-plugin'), { recursive: true });
    fs.cpSync(native, path.join(other, 'scripts'), { recursive: true });
    fs.writeFileSync(path.join(other, '.claude-plugin/plugin.json'), JSON.stringify({ name: 'ruvnet-brain', version: profile }));
    const goodMembers = patcher.RELATIVES.map(relative => path.join(other, relative));
    const badBefore = members.map(read); fs.writeFileSync(members[0], badBefore[0] + '\n// foreign owner member');
    const result = compose.applyComposed([readDiagnostics.NAME, patcher.NAME], { files: goodMembers, cliTargets: [] });
    assert.equal(result.errors + result.incomplete, 0, JSON.stringify(result)); assert(patcher.preflight(goodMembers).ok);
    assert.equal(read(path.join(other, patcher.HELPER_RELATIVE)), bodies['hook-input.mjs']);
    assert(!fs.existsSync(path.join(other, patcher.HELPER_RELATIVE) + '.rsp-backup'));
    assert.equal(read(members[0]), badBefore[0] + '\n// foreign owner member');
    assert.deepEqual(members.slice(1).map(read), badBefore.slice(1)); fs.writeFileSync(members[0], badBefore[0]);
  });
  console.log(`brain-lesson-input ${profile}: ${cases} cases passed`);
} finally {
  for (const [key, value] of Object.entries(previous)) value === undefined ? delete process.env[key] : process.env[key] = value;
  fs.rmSync(dir, { recursive: true, force: true });
}
