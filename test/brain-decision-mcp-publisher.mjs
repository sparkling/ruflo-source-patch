// Exact native publication in disposable files only; no installer/client startup.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';

const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'rsp-decision-publisher-')));
const home = path.join(root, 'home');
process.env.RUFLO_SOURCE_PATCH_HOME = home;
process.env.RUFLO_NPX_ROOT = path.join(home, 'npx');
process.env.RUFLO_GLOBAL_ROOT = path.join(home, 'global');
process.env.RSP_RUVNET_BRAIN_HOME = path.join(home, '.cache/ruvnet-brain');
process.env.RSP_RUVNET_BRAIN_RUNTIME = path.join(home, '.claude/ruvnet-brain');
process.env.RSP_RUVNET_BRAIN_MARKETPLACE = path.join(home, 'marketplace');
process.env.RSP_CODEX_HOME = path.join(home, '.codex');
const fixture = JSON.parse(fs.readFileSync(new URL('./fixtures/brain-decision-mcp/native-publishers.json', import.meta.url)));
const decisions = JSON.parse(fs.readFileSync(new URL('./fixtures/brain-decision-mcp/native-5.5.2.json', import.meta.url)));
const recalls = JSON.parse(fs.readFileSync(new URL('./fixtures/brain-native-5.4.1.json', import.meta.url))).sources;
const sha = value => crypto.createHash('sha256').update(value).digest('hex');
// Reuse unchanged native bodies; successors bind every member and retain exact
// changed companions. Version equality alone never supplies a dependency proof.
const successors = ['5.5.4', '5.5.5', '5.5.6', '5.5.7'].map(version => {
  const source = JSON.parse(fs.readFileSync(new URL(`./fixtures/brain-decision-mcp/native-publisher-${version}.json`, import.meta.url)));
  assert.equal(source.version, version); return source;
});
for (const successor of successors) {
assert.equal(successor.baseVersion, '5.5.3');
assert.equal(sha(fs.readFileSync(new URL('./fixtures/brain-decision-mcp/native-publishers.json', import.meta.url))), successor.baseFixtureSha256);
assert.equal(sha(successor.package), successor.packageSha256);
const previous = fixture.profiles.find(profile => profile.version === successor.baseVersion);
const successorFiles = { ...previous.files, ...successor.files, '.claude-plugin/plugin.json': successor.manifest };
assert.deepEqual(Object.keys(successorFiles).sort(), Object.keys(successor.sha256).sort());
for (const [relative, source] of Object.entries(successorFiles)) assert.equal(sha(source), successor.sha256[relative]);
assert.deepEqual(Object.fromEntries(Object.entries(previous.cuts).map(([key, cut]) => [key, sha(cut.source)])), successor.cutSha256);
fixture.profiles.push({ ...previous, version: successor.version, provenance: successor.provenance,
  package: successor.package, files: successorFiles, sha256: successor.sha256 });
}
const put = (file, body) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, body); };
const filesBelow = dir => fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
  const file = path.join(dir, entry.name);
  return entry.isDirectory() ? filesBelow(file) : [[file, sha(fs.readFileSync(file))]];
}).sort((a, b) => a[0].localeCompare(b[0]));
try {
  const decision = await import('../lib/brain-decision-mcp/patcher.mjs');
  const discovery = await import('../lib/brain-managed-memory-boundary/discovery.mjs');
  const boundary = await import('../lib/brain-managed-memory-boundary/patcher.mjs');
  const publisher = await import('../lib/brain-managed-memory-boundary/publishers.mjs');
  const transforms = await import('../lib/brain-managed-memory-boundary/transforms.mjs');
  const compose = await import('../lib/plugin-compose.mjs');
  const state = await import('../lib/cwd/state.mjs');
  const recall = await import('../lib/brain-recall-owner-reuse/patcher.mjs');
  const scratch = await import('../lib/brain-scratch-preservation/patcher.mjs');
  const gemini = await import('../lib/brain-gemini-transcript/patcher.mjs');
  const antigravity = await import('../lib/brain-antigravity-hook-contract/patcher.mjs');
  const selected = ['brain-managed-memory-boundary', recall.NAME, decision.NAME];
  const active = path.join(process.env.RSP_RUVNET_BRAIN_HOME, 'versions/5.5.2');
  const activeFile = path.join(process.env.RSP_RUVNET_BRAIN_HOME, 'active.json');
  put(activeFile, JSON.stringify({ version: '5.5.2', generation: 64, codeRoot: 'versions/5.5.2' }));
  put(path.join(active, '.claude-plugin/plugin.json'), JSON.stringify({ name: 'ruvnet-brain', version: '5.5.2' }));
  put(path.join(active, 'mcp/server.mjs'), fixture.profiles[1].files['mcp/server.mjs']);
  put(path.join(active, 'mcp/managed-cli-interface.mjs'), fixture.profiles[1].files['mcp/managed-cli-interface.mjs']);
  for (const spec of decision.SPECS.filter(s => s.relative !== 'mcp/server.mjs')) {
    const source = decisions.files[path.basename(spec.relative)];
    const native = decision.projectPreflight(source, { selected, includePristine: true });
    assert.deepEqual(native.missing, []); put(path.join(active, spec.relative), native.pristine);
  }
  for (const relative of ['scripts/agentdb-recall-reader.mjs', 'scripts/agentdb-recall-process.mjs', 'scripts/learning-store.mjs'])
    put(path.join(active, relative), recalls[relative].source);
  const peripheral = transforms.fixtureSources();
  put(path.join(active, 'scripts/hook-shim.mjs'), peripheral.nativeShim);
  put(path.join(active, 'scripts/hijack-ruvnet.sh'), peripheral.nativeHijack);
  put(path.join(active, 'scripts/hook-input.mjs'), '// inert fixture; never executed');
  state.writeState({ patchTargets: [], pluginTargets: selected });
  const retained = path.join(path.dirname(active), '5.5.1');
  fs.cpSync(active, retained, { recursive: true });
  put(path.join(retained, '.claude-plugin/plugin.json'), JSON.stringify({ name: 'ruvnet-brain', version: '5.5.1' }));
  const retainedKind = () => boundary.discover().find(s => s.root === retained)?.kind;
  assert.equal(retainedKind(), undefined);
  const companion = path.join(retained, 'mcp/managed-cli-generation.mjs');
  put(companion, decision.patchSource(fs.readFileSync(companion, 'utf8')).next);
  assert.equal(retainedKind(), 'mcp', 'retained decision dispatcher needs its MCP predecessor only');
  state.writeState({ patchTargets: [], pluginTargets: selected.filter(n => n !== decision.NAME) });
  assert.equal(retainedKind(), undefined);
  state.writeState({ patchTargets: [], pluginTargets: selected });
  fs.rmSync(retained, { recursive: true });
  // Install the complete existing prerequisite owner, never only its shared caller.
  const predecessor = compose.applyComposed([recall.NAME]);
  assert.equal(predecessor.errors, 0, JSON.stringify(predecessor));
  assert.equal(predecessor.incomplete, 0, JSON.stringify(predecessor));
  const packages = fixture.profiles.map(profile => {
    const packageRoot = path.join(process.env.RUFLO_NPX_ROOT, profile.version, 'node_modules/ruvnet-brain');
    put(path.join(packageRoot, 'package.json'), profile.package);
    for (const [relative, source] of Object.entries(profile.files)) {
      assert.equal(sha(source), profile.sha256[relative]); put(path.join(packageRoot, 'plugin', relative), source);
    }
    for (const cut of Object.values(profile.cuts)) assert.equal(sha(cut.source), cut.sha256);
    // Production hashes qualify these exact native sections. Unrelated native
    // installer top-level behavior is never imported or executed by this test.
    put(path.join(packageRoot, 'bin/install.mjs'), profile.cuts.dependencies.source
      + '\nexport function pruneUnlistedStores() {}\n' + profile.cuts.atomic.source
      + '\nfunction legacyBrainWrapperOwnership() {}\n' + (profile.cuts.host?.source || '')
      + '\n// The exact bytes we own.\n' + profile.cuts.wire.source + '\nconst CODEX_PLUGIN_ID = "inert";');
    return { profile, packageRoot, plugin: path.join(packageRoot, 'plugin') };
  });
  const current = successors.find(profile => profile.version === '5.5.7');
  const currentProfile = packages.find(({ profile }) => profile.version === current.version).profile;
  const shell = path.join(home, '.claude/plugins/cache/ruvnet-brain/ruvnet-brain', current.version);
  for (const [relative, source] of Object.entries(currentProfile.files)) put(path.join(shell, relative), source);
  assert.equal(sha(current.registered.mcpConfig), current.registered.mcpConfigSha256);
  put(path.join(shell, '.mcp.json'), current.registered.mcpConfig);
  const transcript = path.join(shell, 'scripts/native-turn-transcript.mjs');
  const nativeTranscript = fs.readFileSync(transcript, 'utf8');
  assert.equal(sha(nativeTranscript), current.registered.nativeTranscriptSha256);
  const geminiTranscript = gemini.patchSource(nativeTranscript);
  assert.deepEqual(geminiTranscript.missing, []);
  const composedTranscript = antigravity.patchSource(geminiTranscript.next);
  assert.deepEqual(composedTranscript.missing, []);
  assert.equal(sha(composedTranscript.next), current.registered.composedTranscriptSha256);
  assert.equal(gemini.reverseSource(antigravity.reverseSource(composedTranscript.next)), nativeTranscript);
  put(transcript, composedTranscript.next);
  put(path.join(home, '.claude/plugins/installed_plugins.json'), JSON.stringify({ plugins: {
    'ruvnet-brain@ruvnet-brain': [{ scope: 'user', version: current.version, installPath: shell }],
  } }));
  assert.deepEqual(decision.discover().filter(file => file.startsWith(shell + path.sep)).sort(),
    ['mcp/server.mjs', 'mcp/managed-cli-generation.mjs'].map(relative => path.join(shell, relative)).sort());
  assert.equal(discovery.discover().some(s => s.publisher), false, 'other targets retain their original discovery scope');
  for (const { profile, packageRoot, plugin } of packages) {
    assert.equal(publisher.qualifyPublisher(packageRoot).version, profile.version);
    assert.equal(boundary.discover().find(s => s.root === plugin)?.kind, 'mcp', 'publisher is MCP-only');
    assert.deepEqual(decision.discover().filter(file => file.startsWith(plugin + path.sep)).sort(),
      ['mcp/server.mjs', 'mcp/managed-cli-generation.mjs'].map(r => path.join(plugin, r)).sort());
  }
  const currentPackage = packages.find(({ profile }) => profile.version === current.version);
  // 5.5.10 retained these publisher cuts. The new version alone is insufficient.
  const nextRoot = path.join(root,'publisher-5510');
  fs.cpSync(currentPackage.packageRoot,nextRoot,{recursive:true});
  const meta=path.join(nextRoot,'package.json');
  put(meta,JSON.stringify({...JSON.parse(fs.readFileSync(meta)), version:'5.5.10'}));
  assert.throws(()=>publisher.qualifyPublisher(nextRoot),/identity/);
  put(path.join(nextRoot,'plugin/.claude-plugin/plugin.json'),current.manifest.replaceAll('5.5.7','5.5.10'));
  assert.equal(publisher.qualifyPublisher(nextRoot).version,'5.5.10');
  const reader=path.join(nextRoot,'plugin/scripts/native-turn-transcript.mjs');
  put(reader,composedTranscript.next);
  assert.throws(()=>publisher.qualifyPublisher(nextRoot));
  put(reader+'.rsp-backup',nativeTranscript+'// drift');
  assert.throws(()=>publisher.qualifyPublisher(nextRoot));
  put(reader+'.rsp-backup',nativeTranscript);
  assert.equal(publisher.qualifyPublisher(nextRoot).version,'5.5.10');
  put(reader,composedTranscript.next+'// drift');
  assert.throws(()=>publisher.qualifyPublisher(nextRoot),/dependency/);
  put(reader,composedTranscript.next);
  fs.appendFileSync(path.join(nextRoot,'plugin/scripts/ruflo-bin.mjs'),'// unknown');
  assert.throws(()=>publisher.qualifyPublisher(nextRoot),/dependency/);
  // A changed native settings/router companion cannot borrow a previous profile's
  // identity. Qualify the whole current graph, not just its unchanged MCP pair.
  for (const [relative, original] of Object.entries(currentProfile.files)) {
    if (['mcp/server.mjs', 'mcp/managed-cli-generation.mjs'].includes(relative)) continue;
    const file = path.join(currentPackage.plugin, relative);
    put(file, original + '\n/* unqualified companion */');
    assert.throws(() => publisher.qualifyPublisher(currentPackage.packageRoot), undefined, relative);
    put(file, original);
  }
  // Execute the two changed native companions from the copied, pinned graph.
  // Only routing/settings reads are exercised: no hosted request or updater runs.
  const settings = await import(path.join(currentPackage.plugin, 'scripts/user-settings.mjs'));
  const proxy = await import(path.join(currentPackage.plugin, 'mcp/hosted-proxy.mjs'));
  const controls = path.join(root, 'native-dials'), project = path.join(controls, 'project');
  const nested = path.join(project, 'nested'), sibling = project + '-other';
  for (const dir of [nested, sibling]) fs.mkdirSync(dir, { recursive: true });
  const options = { home: controls, cwd: project, brainHome: path.join(controls, 'cache'),
    kbDir: path.join(controls, 'kb'), settingsFile: path.join(controls, 'settings.json'),
    policyFile: path.join(controls, 'policy.json'), projectDialsFile: path.join(controls, 'project-dials.json'),
    env: { RUVNET_BRAIN_STATE_DIR: path.join(controls, 'state') } };
  put(options.settingsFile, JSON.stringify({ version: 1, settings: { corpusMode: 'local' } }));
  put(options.policyFile, '{}');
  const route = extra => {
    const before = filesBelow(controls), result = proxy.resolveRoutingDecision({ ...options, ...extra });
    assert.deepEqual(filesBelow(controls), before, 'native routing does not change these closed-circuit inputs');
    return result;
  };
  assert.equal(route().action, 'local');
  for (const raw of [{ scope: 'all' }, { corpusMode: 'unknown' }, { updatePolicy: 'latest' }, { pinnedVersion: '../x' }])
    assert.equal(settings.validateProjectDials(raw).ok, false);
  const dials = { projects: {
    [project]: { scope: 'project', corpusMode: 'hosted-explicit-only', updatePolicy: 'pinned', pinnedVersion: '5.5.6' },
    [nested]: { scope: 'off', corpusMode: 'hosted' },
  } };
  put(options.projectDialsFile, JSON.stringify(dials));
  const effective = settings.loadEffectiveSettings(options.settingsFile, options);
  assert.equal(effective.projectRoot, project); assert.equal(effective.values.updatePolicy, 'pinned');
  assert.equal(effective.projectDials.pinnedVersion, '5.5.6');
  const hosted = route({ args: { query: 'public fixture query' }, source: 'agent' });
  assert.equal(hosted.action, 'hosted'); assert.equal(hosted.source, 'agent');
  assert.equal(hosted.effective.projectRoot, project);
  assert.equal(route({ source: 'user', env: { ...options.env, RUVNET_HOOK_SOURCE: 'session-start' } }).reason,
    'hosted-explicit-only-blocks-hook', 'trusted hook provenance wins over caller source');
  assert.equal(route({ args: { query: 'PRIVATE_STORES' } }).reason, 'private-store');
  assert.equal(route({ args: { privateOnly: true } }).reason, 'private-store');
  assert.equal(route({ cwd: sibling }).action, 'local', 'a path prefix alone cannot inherit project dials');
  assert.equal(route({ cwd: nested }).reason, 'project-scope-off', 'nearest owner-local scope wins');
  assert.equal(route({ env: { ...options.env, RUVNET_CORPUS_MODE: 'local' } }).action, 'local');
  assert.equal(route({ env: { ...options.env, RUVNET_BRAIN_OFF: '1' } }).reason, 'brain-off');
  put(options.policyFile, JSON.stringify({ airgapped: true, updatePolicy: 'manual' }));
  assert.equal(route({ env: { ...options.env, RUVNET_CORPUS_MODE: 'hosted' } }).reason, 'airgapped');
  assert.equal(settings.loadEffectiveSettings(options.settingsFile, options).values.updatePolicy, 'manual');
  put(options.policyFile, '{');
  assert.equal(route().reason, 'airgapped', 'malformed enterprise policy remains fail-closed');
  put(options.policyFile, '{}'); put(options.projectDialsFile, '{');
  assert.equal(settings.loadProjectDials({ file: options.projectDialsFile, ...options }).healthy, false);
  assert.equal(route().action, 'local', 'malformed project dials do not enable hosted routing');
  assert.equal(settings.validateProjectDials({ updatePolicy: 'manual' }).ok, true);
  put(options.projectDialsFile, JSON.stringify({projects:{[project]:{updatePolicy:'manual'}}}));
  assert.equal(settings.loadEffectiveSettings(options.settingsFile, {...options,cwd:null,projectDir:project}).values.updatePolicy,'manual');
  // Exercise only the released timer's already-imported policy callback. No timer,
  // module import, updater, network or actual publication is invoked.
  const callback = currentProfile.files['mcp/server.mjs'].split('.then(([plane, health, enterpriseMod, settingsMod]) => {')[1].split('\n    })')[0];
  assert(callback && callback.includes("updatePolicy === 'pinned'"));
  let updates = 0, observed;
  const policyCheck = new Function('plane','health','enterpriseMod','settingsMod','os','path','process','SCRIPTS_DIR',callback);
  for (const [enterprisePolicy,effectivePolicy,off,expected] of [
    ['pinned','auto',false,0],['manual','auto',false,0],['auto','pinned',false,0],
    ['auto','manual',false,0],['auto','auto',true,0],['auto','auto',false,1],
  ]) {
    updates=0;observed=null;
    policyCheck({knowledgeAutoUpdate:()=>updates++},{brainState:()=>({off})},
      {loadEnterprisePolicy:()=>({policy:{updatePolicy:enterprisePolicy}})},
      {loadEffectiveSettings:(_file,args)=>{observed=args;return{policy:{},values:{updatePolicy:effectivePolicy}};}},
      {homedir:()=>controls},path,{env:{CLAUDE_PROJECT_DIR:project},cwd:()=>sibling},'/inert/scripts');
    assert.equal(updates,expected);if(observed)assert.equal(observed.cwd,project);
  }
  const first = packages[0], sourceFile = path.join(first.plugin, 'mcp/server.mjs');
  const noSource = path.join(process.env.RUFLO_NPX_ROOT, 'console', 'node_modules/ruvnet-brain');
  put(path.join(noSource, 'package.json'), first.profile.package);
  put(path.join(noSource, 'bin/install.mjs'), fs.readFileSync(path.join(first.packageRoot, 'bin/install.mjs')));
  assert.equal(publisher.publisherSurfaces().some(s => s.publisher.root === noSource), false, 'native no-source console is not a publisher');
  for (const { plugin } of packages) for (const member of
    ['mcp/server.mjs', 'mcp/managed-cli-generation.mjs', 'scripts/project-identity.mjs', '.claude-plugin/plugin.json']) {
    const file = path.join(plugin, member), original = fs.readFileSync(file);
    put(file, original + '\n// foreign'); const before = filesBelow(home), result = boundary.apply();
    assert(result.incomplete > 0, JSON.stringify(result)); assert.deepEqual(filesBelow(home), before);
    put(file, original);
  }
  for (const latest of packages.filter(({ profile }) => successors.some(row => row.version === profile.version))) {
  const latestInstaller = path.join(latest.packageRoot, 'bin/install.mjs');
  const nativeInstaller = fs.readFileSync(latestInstaller, 'utf8');
  for (const key of ['wire', 'dependencies', 'atomic', 'host']) {
    const cut = latest.profile.cuts[key].source;
    put(latestInstaller, nativeInstaller.replace(cut, cut.replace('\n', '\n// foreign publisher copy input\n')));
    assert.throws(() => publisher.qualifyPublisher(latest.packageRoot), /Unqualified native publisher copy wiring/);
    const before = filesBelow(home), refused = compose.applyComposed(selected);
    assert(refused.incomplete > 0, JSON.stringify(refused));
    assert.deepEqual(filesBelow(home), before, 'unqualified copy wiring blocks the whole selected mutation');
    put(latestInstaller, nativeInstaller);
  }
  }
  const missing = path.join(first.plugin, 'scripts/lf-lines.mjs');
  fs.renameSync(missing, missing + '.kept');
  const beforeMissing = filesBelow(home); assert(boundary.apply().incomplete > 0);
  assert.deepEqual(filesBelow(home), beforeMissing); fs.renameSync(missing + '.kept', missing);
  for (const kind of ['symlink', 'hardlink']) {
    fs.renameSync(missing, missing + '.kept');
    if (kind === 'symlink') fs.symlinkSync(missing + '.kept', missing); else fs.linkSync(missing + '.kept', missing);
    assert.throws(() => publisher.qualifyPublisher(first.packageRoot), /Indirect|Unowned/);
    fs.unlinkSync(missing); fs.renameSync(missing + '.kept', missing);
  }
  const packageMetadata = path.join(first.packageRoot, 'package.json'), originalMetadata = fs.readFileSync(packageMetadata);
  put(packageMetadata, JSON.stringify({ name: 'ruvnet-brain', version: '99.0.0' }));
  const beforeUnknown = filesBelow(home); assert(boundary.apply().incomplete > 0);
  assert(decision.discover().includes(sourceFile), 'unknown publisher remains visible to selected qualification');
  assert.equal(decision.preflight(undefined, { selected }).ok, false);
  const unknownStatus = compose.statusComposed(['brain-managed-memory-boundary', decision.NAME]);
  assert.equal(unknownStatus[decision.NAME].applicability.state, 'error');
  assert.equal(unknownStatus['brain-managed-memory-boundary'].applicability.state, 'error');
  assert(compose.applyComposed([decision.NAME]).incomplete > 0, 'ordinary selected mutation refuses unknown publisher');
  assert.deepEqual(filesBelow(home), beforeUnknown); put(packageMetadata, originalMetadata);
  const alias = path.join(root, 'home-alias'); fs.symlinkSync(home, alias);
  assert.equal(publisher.qualifyPublisher(path.join(alias, path.relative(home, first.packageRoot))).root, first.plugin);
  const packageLink = path.join(root, 'package-link'); fs.symlinkSync(first.packageRoot, packageLink);
  assert.throws(() => publisher.qualifyPublisher(packageLink), /Unowned/);
  const stateBefore = fs.readFileSync(path.join(home, '.ruflo-source-patch/state.json'));
  const selectionBefore = fs.readFileSync(activeFile);
  const applied = boundary.apply(); assert.equal(applied.incomplete, 0, JSON.stringify(applied));
  assert.equal(applied.errors, 0, JSON.stringify(applied)); assert.equal(boundary.composerPreflight().ok, true);
  assert.equal(boundary.apply().patched, 0);
  const composed = compose.applyComposed(selected);
  assert.equal(composed.incomplete, 0, JSON.stringify(composed)); assert.equal(composed.errors, 0);
  assert.equal(composed.patched, 0, 'custom and ordinary composition agree');
  for (const relative of ['mcp/server.mjs', 'mcp/managed-cli-generation.mjs'])
    assert(decision.isPatched(fs.readFileSync(path.join(shell, relative), 'utf8')));
  assert.equal(fs.readFileSync(transcript, 'utf8'), composedTranscript.next, 'existing selected transcript siblings remain read-only');
  const helper = path.join(first.plugin, 'mcp/managed-cli-generation.mjs'), exactHelper = fs.readFileSync(helper);
  put(helper, exactHelper + '\n// mutated already-composed companion');
  const beforeEdited = filesBelow(home); assert(boundary.apply().incomplete > 0);
  assert.deepEqual(filesBelow(home), beforeEdited); put(helper, exactHelper);
  for (const { profile, packageRoot, plugin } of packages) {
    const before = filesBelow(packageRoot);
    const bin = path.join(plugin, 'scripts/ruflo-bin.mjs'), originalBin = fs.readFileSync(bin, 'utf8');
    const nativeBin = scratch.reverseSource(originalBin), patchedBin = scratch.patchSource(nativeBin);
    assert.deepEqual(patchedBin.missing, []); assert.equal(scratch.reverseSource(patchedBin.next), nativeBin);
    for (const value of [nativeBin, patchedBin.next]) {
      put(bin, value); assert.equal(publisher.qualifyPublisher(packageRoot).root, plugin);
    }
    put(bin, originalBin); assert.deepEqual(filesBelow(packageRoot), before);
    for (const phase of ['native', 'composed']) {
    const destination = path.join(root, 'published', profile.version, phase), serverDir = path.join(destination, 'mcp');
    const seed = { ...profile.files };
    if (phase === 'composed') for (const relative of ['mcp/server.mjs', 'mcp/managed-cli-generation.mjs',
      'mcp/managed-memory-diagnostic.mjs', 'scripts/managed-memory-policy.mjs']) seed[relative] = fs.readFileSync(path.join(plugin, relative), 'utf8');
    for (const [relative, source] of Object.entries(seed)) put(path.join(destination, relative), source);
    const codexDir = path.join(root, 'codex', profile.version, phase), configPath = path.join(codexDir, 'config.toml');
    const config = '[mcp_servers.ruvnet-brain]\ncommand="node"\nargs=["user-owned"]\n'; put(configPath, config);
    put(path.join(packageRoot, 'plugin/scripts/codex-hook-wrapper.mjs'), '// inert native bridge copy, never executed');
    const context = { fs, path, process, REPO_ROOT: packageRoot,
      // Only populated disposable Codex homes are exercised here. Host detection
      // and native hook-registration retirement are outside the copy contract.
      isVolumeMetadata: () => false,
      legacyBrainWrapperOwnership: () => ({ state: 'verified' }),
      retireManagedHookRegistrations: () => ({ conflicts: [] }),
      CODEX_BLOCK_START: '# --- ruvnet-brain (managed block, installer-rewritten) ---',
      CODEX_BLOCK_END: '# --- end ruvnet-brain ---' };
    const code = Object.values(profile.cuts).map(cut => cut.source.replaceAll('export function ', 'function ')).join('\n');
    const native = vm.runInNewContext(code + '\n({wireCodexHost,serverDependencies});', context);
    if (phase === 'composed') {
      const pair = ['mcp/server.mjs', 'mcp/managed-cli-generation.mjs'];
      const saved = pair.map(relative => fs.readFileSync(path.join(plugin, relative)));
      // Red control: the exact unpatched same-version publisher overwrites a
      // previously repaired destination. A later refetch remains outside this
      // installed-input proof until the named target qualifies/applies it.
      for (const relative of pair) put(path.join(plugin, relative), profile.files[relative]);
      const old = native.wireCodexHost({ codexDir, configPath, serverDir, source: path.join(plugin, 'mcp/server.mjs'),
        hookWrapperPath: path.join(codexDir, 'codex-hook.mjs'), announce: false });
      assert.equal(old.action, 'user-owned');
      for (const relative of pair) assert.equal(fs.readFileSync(path.join(destination, relative), 'utf8'), profile.files[relative]);
      for (let i = 0; i < pair.length; i++) put(path.join(plugin, pair[i]), saved[i]);
      for (const [relative, source] of Object.entries(seed)) put(path.join(destination, relative), source);
    }
    const nativeOrder = native.serverDependencies(sourceFile).map(d => path.relative(first.plugin, d.from));
    assert(nativeOrder.includes('mcp/managed-memory-diagnostic.mjs'));
    assert(nativeOrder.includes('scripts/managed-memory-policy.mjs'));
    const journal = [], rename = fs.renameSync;
    fs.renameSync = (from, to) => {
      const result = rename(from, to);
      if (to.startsWith(destination + path.sep)) {
        journal.push({ relative: path.relative(destination, to), body: fs.readFileSync(to, 'utf8') });
        if (phase === 'composed') assert(decision.isPatched(fs.readFileSync(path.join(serverDir, 'managed-cli-generation.mjs'), 'utf8')),
          'complete producer cannot withdraw the planner during publication over a composed destination');
      }
      return result;
    };
    try {
      for (let iteration = 0; iteration < 2; iteration++) {
        const result = native.wireCodexHost({ codexDir, configPath, serverDir, source: path.join(plugin, 'mcp/server.mjs'),
          hookWrapperPath: path.join(codexDir, 'codex-hook.mjs'), announce: false });
        assert.equal(result.action, 'user-owned'); assert.equal(result.hookWrapperInstalled, true);
        assert.equal(fs.readFileSync(path.join(serverDir, 'server.mjs'), 'utf8'), fs.readFileSync(path.join(plugin, 'mcp/server.mjs'), 'utf8'));
        assert(decision.isPatched(fs.readFileSync(path.join(serverDir, 'managed-cli-generation.mjs'), 'utf8')));
      }
    } finally { fs.renameSync = rename; }
    assert.equal(fs.readFileSync(configPath, 'utf8'), config);
    assert(journal.some(e => e.relative === '.claude-plugin/plugin.json'), 'native non-import resource is preserved');
    assert.equal(journal.filter(e => e.relative === 'mcp/server.mjs').length, 2);
    // Replay the observed atomic rename sequence into an inert mirror and link
    // every intermediate full static graph, without evaluating any Brain module.
    const validation = spawnSync(process.execPath, ['--experimental-vm-modules', '--input-type=module', '-'], {
      encoding: 'utf8', input: `import fs from 'node:fs'; import path from 'node:path'; import vm from 'node:vm';
const root=${JSON.stringify(path.join(root, 'linkage', profile.version, phase))}, seed=${JSON.stringify(seed)}, journal=${JSON.stringify(journal)};
const put=(r,b)=>{const f=path.join(root,r);fs.mkdirSync(path.dirname(f),{recursive:true});fs.writeFileSync(f,b);};
for(const[r,b]of Object.entries(seed))put(r,b);
async function linked(){const cache=new Map();const context=vm.createContext({});
const get=async file=>{if(cache.has(file))return cache.get(file);let m;
if(file.startsWith('node:')){const ns=await import(file),names=Object.keys(ns);m=new vm.SyntheticModule(names,function(){for(const n of names)this.setExport(n,ns[n]);},{context,identifier:file});}
else m=new vm.SourceTextModule(fs.readFileSync(file,'utf8'),{context,identifier:file});cache.set(file,m);return m;};
const entry=await get(path.join(root,'mcp/server.mjs'));await entry.link((spec,parent)=>get(spec.startsWith('node:')?spec:path.resolve(path.dirname(parent.identifier),spec)));}
await linked();for(const e of journal){put(e.relative,e.body);await linked();}`,
    });
    assert.equal(validation.status, 0, validation.stderr);
    }
    for (const [relative, original] of Object.entries(profile.files)) {
      if (['mcp/server.mjs', 'mcp/managed-cli-generation.mjs'].includes(relative)) continue;
      assert.equal(fs.readFileSync(path.join(plugin, relative), 'utf8'), original, 'unrelated native copy input unchanged');
    }
  }
  assert.deepEqual(fs.readFileSync(activeFile), selectionBefore);
  assert.deepEqual(fs.readFileSync(path.join(home, '.ruflo-source-patch/state.json')), stateBefore);
  // Exact contribution inverse restores all producer pair bytes; no native writer is run.
  for (const { profile, plugin } of packages) for (const relative of ['mcp/server.mjs', 'mcp/managed-cli-generation.mjs']) {
    const composed = fs.readFileSync(path.join(plugin, relative), 'utf8');
    const native = relative === 'mcp/server.mjs' ? transforms.reverseMcp(decision.reverseSource(composed)) : decision.reverseSource(composed);
    assert.equal(native, profile.files[relative]);
  }
  state.writeState({ patchTargets: [], pluginTargets: ['brain-managed-memory-boundary'] });
  const withdrew = compose.reconcile(['brain-managed-memory-boundary'], [decision.NAME, recall.NAME]);
  assert.equal(withdrew.errors, 0, JSON.stringify(withdrew)); assert.equal(withdrew.incomplete, 0, JSON.stringify(withdrew));
  put(packageMetadata, JSON.stringify({ name: 'ruvnet-brain', version: '99.0.0' }));
  const unknownOwned = filesBelow(home);
  const boundaryDescriptor = (await import('../lib/brain-managed-memory-boundary/composition.mjs')).descriptor;
  assert(boundaryDescriptor.discover().includes(sourceFile), 'owned unknown publisher remains in withdrawal discovery');
  assert(boundary.restore().incomplete > 0, 'destructive custom restore still requires publisher ownership/profile');
  assert.deepEqual(filesBelow(home), unknownOwned); put(packageMetadata, originalMetadata);
  const remove = fs.rmSync; let removed = 0;
  fs.rmSync = (file, options) => {
    if (file.endsWith('/mcp/managed-memory-diagnostic.mjs')) {
      assert(!fs.readFileSync(path.join(path.dirname(file), 'server.mjs'), 'utf8').includes("from './managed-memory-diagnostic.mjs'")); removed++;
    }
    return remove(file, options);
  };
  let restored; try { restored = boundary.restore(); } finally { fs.rmSync = remove; }
  assert.equal(restored.errors, 0, JSON.stringify(restored)); assert.equal(restored.incomplete, 0, JSON.stringify(restored));
  for (const relative of ['mcp/server.mjs', 'mcp/managed-cli-generation.mjs']) {
    assert.equal(fs.readFileSync(path.join(shell, relative), 'utf8'), currentProfile.files[relative]);
    assert.equal(fs.existsSync(path.join(shell, relative + '.rsp-backup')), false);
  }
  assert.equal(fs.readFileSync(transcript, 'utf8'), composedTranscript.next, 'restoration does not withdraw unrelated selected siblings');
  assert.equal(removed, packages.length + 2, 'publishers, active generation and registered shell restore together');
  for (const { profile, plugin } of packages) {
    for (const relative of ['mcp/server.mjs', 'mcp/managed-cli-generation.mjs'])
      assert.equal(fs.readFileSync(path.join(plugin, relative), 'utf8'), profile.files[relative]);
    assert(!fs.existsSync(path.join(plugin, 'mcp/managed-memory-diagnostic.mjs')));
    assert(!fs.existsSync(path.join(plugin, 'scripts/managed-memory-policy.mjs')));
  }
  // Existing4.7.14 owners retain their boundary-only native publication. Their
  // unsupported #569 is still visible/refused, never reported as planner parity.
  const legacy = fixture.legacy, legacyRoot = path.join(process.env.RUFLO_NPX_ROOT, 'legacy/node_modules/ruvnet-brain');
  put(path.join(legacyRoot, 'package.json'), legacy.package);
  for (const [relative, source] of Object.entries(legacy.files)) {
    assert.equal(sha(source), legacy.sha256[relative]); put(path.join(legacyRoot, 'plugin', relative), source);
  }
  put(path.join(legacyRoot, 'bin/install.mjs'), legacy.cuts.dependencies.source
    + '\nexport function pruneUnlistedStores() {}\n' + legacy.cuts.atomic.source
    + '\nfunction legacyBrainWrapperOwnership() {}\n' + legacy.cuts.wire.source + '\nconst CODEX_PLUGIN_ID = "inert";');
  state.writeState({ patchTargets: [], pluginTargets: selected });
  const reinstall = compose.applyComposed([recall.NAME]);
  assert.equal(reinstall.incomplete, 0, JSON.stringify(reinstall));
  // A legacy producer cannot be admitted as prevention for a modern planner.
  const modernBefore = filesBelow(home), legacyRefusal = boundary.apply();
  assert(legacyRefusal.incomplete > 0, JSON.stringify(legacyRefusal)); assert.deepEqual(filesBelow(home), modernBefore);
  assert(legacyRefusal.log.some(line => line.includes('legacy publisher cannot preserve the selected decision planner')),
    'refusal must be this producer incompatibility, not an unrelated missing prerequisite: ' + JSON.stringify(legacyRefusal));
  const legacyActive = path.join(process.env.RSP_RUVNET_BRAIN_HOME, 'versions/4.7.14');
  fs.cpSync(active, legacyActive, { recursive: true });
  put(path.join(legacyActive, 'mcp/server.mjs'), legacy.files['mcp/server.mjs']);
  put(path.join(legacyActive, '.claude-plugin/plugin.json'), legacy.files['.claude-plugin/plugin.json']);
  put(activeFile, JSON.stringify({ version: '4.7.14', generation: 65, codeRoot: 'versions/4.7.14' }));
  assert.equal(decision.preflight(undefined, { selected }).ok, false, 'legacy planner remains explicitly unsupported');
  assert(decision.discover().some(file => file.startsWith(legacyActive + path.sep)), 'original unsupported members stay in denominator');
  assert(!decision.discover().some(file => file.startsWith(legacyRoot + path.sep)), 'do not manufacture #569 in a legacy publisher');
  const ownedPublisher = packages[0].plugin, ownedServer = path.join(ownedPublisher, 'mcp/server.mjs');
  const unownedBytes = fs.readFileSync(ownedServer, 'utf8');
  put(ownedServer, decision.patchSource(transforms.patchMcp(unownedBytes).next).next);
  assert(decision.discover().includes(ownedServer), 'generation rollback cannot hide already-owned publisher contributions');
  assert.equal(decision.preflight(undefined, { selected }).ok, false);
  const beforeOwnedLegacy = filesBelow(home); assert(boundary.apply().incomplete > 0);
  assert.deepEqual(filesBelow(home), beforeOwnedLegacy, 'unsupported active handler refuses retained owned publication');
  put(ownedServer, unownedBytes);
  const ownedHelper = path.join(ownedPublisher, 'mcp/managed-cli-generation.mjs'), helperBytes = fs.readFileSync(ownedHelper, 'utf8');
  put(ownedHelper, decision.patchSource(helperBytes).next);
  assert(decision.discover().includes(ownedHelper), 'helper-only ownership survives generation rollback');
  put(ownedHelper, helperBytes); fs.renameSync(ownedHelper, ownedHelper + '.kept');
  assert(decision.discover().includes(ownedHelper), 'missing companion stays visible without an enumeration throw');
  assert.equal(decision.preflight(undefined, { selected }).ok, false);
  fs.renameSync(ownedHelper + '.kept', ownedHelper);
  const mixedRegistration = filesBelow(home), mixedRefusal = boundary.apply();
  assert(mixedRefusal.incomplete > 0, 'a registered modern shell does not qualify an unsupported legacy active planner');
  assert.deepEqual(filesBelow(home), mixedRegistration);
  // The following pre-existing scenario is a legacy-only native publication.
  // Retain the newer cache bytes but remove its disposable selection authority.
  put(path.join(home, '.claude/plugins/installed_plugins.json'), JSON.stringify({ plugins: {
    'ruvnet-brain@ruvnet-brain': [],
  } }));
  assert(!decision.discover().some(file => file.startsWith(shell + path.sep)));
  assert.equal(fs.readFileSync(transcript, 'utf8'), composedTranscript.next);
  const legacyApplied = boundary.apply(); assert.equal(legacyApplied.errors, 0, JSON.stringify(legacyApplied));
  assert.equal(legacyApplied.incomplete, 0, JSON.stringify(legacyApplied));
  const legacyServer = fs.readFileSync(path.join(legacyRoot, 'plugin/mcp/server.mjs'), 'utf8');
  assert(transforms.isPatched('mcp', legacyServer)); assert(!decision.hasPatch(legacyServer));
  const legacyDestination = path.join(root, 'legacy-publication'), legacyCodex = path.join(root, 'legacy-codex');
  const legacyConfig = path.join(legacyCodex, 'config.toml'), legacyConfigBytes = '[mcp_servers.ruvnet-brain]\ncommand="node"\n';
  put(legacyConfig, legacyConfigBytes);
  put(path.join(legacyRoot, 'plugin/scripts/codex-hook-wrapper.mjs'), '// inert bridge, never executed');
  const nativeLegacy = vm.runInNewContext(Object.values(legacy.cuts).map(cut => cut.source.replaceAll('export function ', 'function ')).join('\n')
    + '\n({wireCodexHost,serverDependencies});', { fs, path, process, REPO_ROOT: legacyRoot,
      legacyBrainWrapperOwnership: () => ({ state: 'verified' }), retireManagedHookRegistrations: () => ({ conflicts: [] }),
      CODEX_BLOCK_START: '# --- ruvnet-brain (managed block, installer-rewritten) ---', CODEX_BLOCK_END: '# --- end ruvnet-brain ---' });
  for (let i = 0; i < 2; i++) {
    const r = nativeLegacy.wireCodexHost({ codexDir: legacyCodex, configPath: legacyConfig,
      serverDir: path.join(legacyDestination, 'mcp'), source: path.join(legacyRoot, 'plugin/mcp/server.mjs'),
      hookWrapperPath: path.join(legacyCodex, 'codex-hook.mjs'), announce: false });
    assert.equal(r.action, 'user-owned');
    assert.equal(fs.readFileSync(path.join(legacyDestination, 'mcp/server.mjs'), 'utf8'), legacyServer);
    for (const dep of nativeLegacy.serverDependencies(path.join(legacyRoot, 'plugin/mcp/server.mjs')))
      assert.deepEqual(fs.readFileSync(path.resolve(legacyDestination, 'mcp', dep.spec)), fs.readFileSync(dep.from));
  }
  assert.equal(fs.readFileSync(legacyConfig, 'utf8'), legacyConfigBytes);
  console.log('PASS: native publisher full closure, repeated publication, intermediate linkage, ownership/refusal and exact inverse');
} finally { fs.rmSync(root, { recursive: true, force: true }); }
