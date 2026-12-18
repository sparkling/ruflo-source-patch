import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'rsp-npx-pair-')));
const cache = path.join(tmp, '_npx');
Object.assign(process.env, { HOME: tmp, XDG_CONFIG_HOME: tmp, RUFLO_SOURCE_PATCH_HOME: tmp, RUFLO_NPX_ROOT: cache, RUFLO_GLOBAL_ROOT: tmp });
const state = await import('../lib/cwd/state.mjs');
const owner = await import('../lib/ruflo-memory-owner/patcher.mjs');
const anchor = await import('../lib/ruflo-policy-anchor-copy/patcher.mjs');
const { paired, bundleGuard, clientImport } = await import('../lib/ruflo-memory-owner/npx-bundle.mjs');
const { isKnownComposition } = await import('../lib/composition-proof.mjs');
const fixture = name => JSON.parse(fs.readFileSync(new URL('./fixtures/' + name, import.meta.url)));
const native = fixture('ruflo-policy-anchor-layout/native-3.82.1.json').files;
const client = fixture('ruflo-memory-owner/client-guardrail-3.85.1.json').members.client;
const raw = { 'mcp-client.js': gunzipSync(Buffer.from(client.gzipBase64, 'base64')).toString() };
for (const [member, row] of Object.entries(native)) raw[member] = row.source;
const nm = path.join(cache, 'fixture/node_modules');
const root = path.join(nm, 'ruflo/node_modules/@claude-flow/cli');
const bin = path.join(root, 'bin/cli.js');
const entry = `import { fileURLToPath } from 'node:url';
const isExplicitMCP = true;
${clientImport}
const tools = _filterAdvertisedMcpTools(listMCPTools());`;
const put = (file, body) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, body, { mode: 0o600 });
};
try {
  const both = [owner.NAME, anchor.NAME];
  state.addPluginTargets(both);
  const manifestFor = version => JSON.stringify({ name: '@claude-flow/cli', version, type: 'module' });
  const prior = owner.patchSource(entry).next;
  for (const version of ['3.87.0', '3.88.0', '3.88.1', '3.88.0-rc.1', '3.89.0']) {
    put(path.join(root, 'package.json'), manifestFor(version));
    assert.equal(owner.patchSource(entry, bin).next.includes(bundleGuard + clientImport),
      version === '3.87.0' || version === '3.88.0', version);
  }
  const manifest = manifestFor('3.88.0');
  put(path.join(root, 'package.json'), manifest);
  const guarded = owner.patchSource(entry, bin).next;
  assert.ok(guarded.includes(bundleGuard + clientImport));
  assert.equal(owner.patchSource(prior, bin).next, guarded);
  assert.equal(owner.reverse(guarded), entry);
  assert.equal(owner.patchSource(guarded, bin).next, guarded);
  assert.ok(isKnownComposition(entry, prior, [owner.descriptor], bin));
  assert.ok(owner.patchSource(guarded.replace('bundle-mismatch', 'other'), bin).missing.length);
  assert.equal(owner.patchSource(entry, path.join(tmp, 'global/node_modules/@claude-flow/cli/bin/cli.js')).next, prior);
  // Execute the generated check, stopping before imports of any real MCP handlers.
  put(bin, guarded.slice(0, guarded.indexOf(clientImport)) + "console.log('verified');");
  const run = () => spawnSync(process.execPath, [bin], { encoding: 'utf8' });
  const check = () => { const r = run(); assert.equal(r.status, 0, r.stderr); assert.equal(r.stdout, 'verified\n'); };
  const bodies = {};
  for (const [member, body] of Object.entries(raw)) {
    let text = body;
    if (member === 'mcp-client.js' || /policy-(runtime|anchor-log)/.test(member)) text = owner.patchSource(text).next;
    if (member !== 'mcp-client.js') text = anchor.patchSource(text).next;
    assert.equal(createHash('sha256').update(text).digest('hex'), paired[member], member);
    bodies[member] = text;
    for (const base of [root, path.join(nm, '@claude-flow/cli')]) put(path.join(base, 'dist/src', member), text);
  }
  check();
  for (const [member, body] of Object.entries(raw)) {
    const file = path.join(root, 'dist/src', member);
    put(file, body);
    const r = run();
    assert.notEqual(r.status, 0); assert.ok(r.stderr.includes('npx-owner-bundle-mismatch: ' + file));
    assert.equal(r.stdout, '');
    put(file, bodies[member]);
  }
  const runtime = path.join(root, 'dist/src/services/policy-runtime.js');
  fs.unlinkSync(runtime);
  assert.notEqual(run().status, 0);
  fs.symlinkSync(path.join(nm, '@claude-flow/cli/dist/src/services/policy-runtime.js'), runtime);
  assert.match(run().stderr, /unsafe-anchor-source/);
  fs.unlinkSync(runtime); put(runtime, bodies['services/policy-runtime.js']); check();
  // Exercise the actual uninstall order, with state still selecting both.
  fs.rmSync(path.join(nm, '@claude-flow'), { recursive: true });
  const { materializeNative } = await import('./fixtures/ruflo-policy-anchor-layout/native-graph.mjs');
  materializeNative(root);
  put(path.join(root, 'package.json'), manifest);
  for (const [name, row] of Object.entries(fixture('ruflo-policy-anchor-layout/native-owner-3.82.1.json').files))
    if (name !== 'bin/cli.js') put(path.join(root, name), row.source);
  put(path.join(root, 'dist/src/mcp-client.js'), raw['mcp-client.js']);
  put(bin, entry);
  const compose = await import('../lib/plugin-compose.mjs');
  const clean = r => assert.equal(r.errors + r.incomplete, 0, JSON.stringify(r));
  const scope = { files: new Set([bin, runtime, path.join(root, 'dist/src/mcp-client.js')]) };
  clean(compose.applyComposed(both, scope));
  assert.equal(fs.readFileSync(bin, 'utf8'), guarded);
  const combined = fs.readFileSync(runtime, 'utf8');
  assert.equal(owner.isPatched(combined, runtime), true, 'owner combined with anchor layout');
  assert.equal(owner.isPatched(combined.replace(owner.PATCH_MARKER, 'changed'), runtime), false);
  assert.equal(owner.isPatched(combined.replace('runtime begin', 'broken start'), runtime), false);
  assert.equal(owner.isPatched(raw['services/policy-runtime.js'], runtime), false);
  // The scope patches entry, client, runtime and the dependent anchor reader.
  const status = () => compose.statusComposed(both)[owner.NAME];
  assert.deepEqual(status(), { files: 10, patched: 4 });
  const alias = path.join(cache, 'alias/node_modules/@claude-flow/cli');
  const { cliDescriptors } = await import('../lib/cwd/composition-adapter.mjs');
  const initializer = path.join(root, 'dist/src/memory/memory-initializer.js');
  const original = fs.readFileSync(initializer, 'utf8');
  const project = () => cliDescriptors([initializer], ['memory', 'cwd'])[0].patchSource(original);
  const single = project();
  assert.ok(single.applied.length);
  fs.mkdirSync(path.dirname(alias), { recursive: true });
  fs.symlinkSync(root, alias);
  assert.deepEqual(project(), single, 'one CLI contribution per physical file');
  assert.deepEqual(status(), { files: 10, patched: 4 }, 'one physical claim per owner');
  put(runtime, raw['services/policy-runtime.js']);
  assert.deepEqual(status(), { files: 10, patched: 3 });
  put(runtime, combined);
  fs.unlinkSync(alias);
  assert.equal(compose.applyComposed(both, scope).patched, 0);
  const probe = path.join(root, 'bin/check.mjs');
  put(probe, guarded.slice(0, guarded.indexOf(clientImport)) + "console.log('verified');");
  const verify = () => spawnSync(process.execPath, [probe], { encoding: 'utf8' });
  assert.equal(verify().stdout, 'verified\n');
  clean(compose.reconcile([owner.NAME], [anchor.NAME]));
  state.removePluginTargets([anchor.NAME]);
  assert.equal(fs.readFileSync(bin, 'utf8'), guarded);
  assert.equal(verify().stdout, 'verified\n');
  put(runtime, bodies['services/policy-runtime.js']);
  assert.match(verify().stderr, /npx-owner-bundle-mismatch/);
  put(runtime, owner.patchSource(raw['services/policy-runtime.js']).next);
  clean(compose.reconcile([], [owner.NAME]));
  assert.equal(fs.readFileSync(bin, 'utf8'), entry);
  console.log('PASS npx owner bundle, same-version member replacements, missing and aliased helper, exact inverse');
} finally { fs.rmSync(tmp, { recursive: true, force: true }); }
