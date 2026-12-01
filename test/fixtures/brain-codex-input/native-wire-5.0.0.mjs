export function wireCodexHost({
  codexDir = codexHomeDir(),
  configPath = path.join(codexDir, 'config.toml'),
  serverDir = codexServerDir(),
  source = path.join(__dirname, '..', 'plugin', 'mcp', 'server.mjs'),
  hookWrapperPath = codexHookWrapperPath(codexDir),
  announce = true,
} = {}) {
  let host = false;
  try { host = fs.existsSync(codexDir); } catch { /* unreadable — treat as absent */ }
  // No Codex on this machine is not a warning. Say nothing and change nothing.
  if (!host) return { host: false, action: 'no-host' };

  // Check ownership before retiring registrations or changing any installed bytes.
  const wrapperOwnership = legacyBrainWrapperOwnership(hookWrapperPath, path.dirname(codexDir));
  if (wrapperOwnership.state === 'conflict') {
    if (announce) warn(`Codex hook bridge preserved: ${wrapperOwnership.reason}`);
    return { host: true, action: 'hook-wrapper-ownership-conflict', hookWrapperInstalled: false,
      error: wrapperOwnership.reason };
  }

  if (announce) {
    step('Wiring the Codex host', 'Codex reads MCP servers from ~/.codex/config.toml — the brain was never registered there');
  }
  if (!fs.existsSync(source)) {
    if (announce) warn('MCP server missing from this bundle — Codex left untouched (non-fatal)');
    return { host: true, action: 'no-source' };
  }
  // THE DEPENDENCY LIST IS DERIVED FROM server.mjs ITSELF, never hand-maintained.
  //
  // It used to name `managed-cli-interface.mjs` and `runtime-preferences.mjs` as literals — a second
  // copy of the server's own import graph, and therefore a fact in two places with no producer. It
  // failed exactly the way that always fails: ADR-067 added ONE import to server.mjs, this list did
  // not know, and the Codex host shipped a server whose sibling was absent. The npm-tarball suite
  // caught it as "no reply to initialize in 15s" — a dead server, on the packaging boundary, from a
  // change that looked local.
  //
  // Relative specifiers are preserved verbatim on copy, so `./x.mjs` and `../scripts/y.mjs` both
  // land where the server will look for them, and the walk is transitive because a dependency's own
  // dependency is no less required.
  const deps = serverDependencies(source);
  // Progression capture reads its adapter version from this runtime resource, not an import.
  // Keep it beside the copied plugin scripts, bound to the same source as the MCP shell.
  deps.push({ spec: '../.claude-plugin/plugin.json',
    from: path.resolve(path.dirname(source), '..', '.claude-plugin', 'plugin.json') });
  const missing = deps.filter((d) => !fs.existsSync(d.from));
  if (missing.length) {
    if (announce) warn(`MCP server dependency missing from this bundle (${missing.map((d) => d.spec).join(', ')}) — Codex left untouched (non-fatal)`);
    return { host: true, action: 'no-source' };
  }
  const serverPath = path.join(serverDir, 'server.mjs');
  // Named for the return contract that callers and tests already depend on — RESOLVED from the
  // derived list rather than re-stated, so they cannot drift from what is actually copied.
  const depTarget = (suffix) => {
    const hit = deps.find((d) => d.spec.endsWith(suffix));
    return hit ? path.resolve(serverDir, hit.spec) : null;
  };
  const managedCliPath = depTarget('managed-cli-interface.mjs');
  const runtimePreferencesPath = depTarget('runtime-preferences.mjs');
  fs.mkdirSync(serverDir, { recursive: true });
  // Write-beside-then-rename, both here and for the config below (issue #43): an interrupted plain
  // copy leaves a TORN server.mjs at the exact path a prior install's config already points at, so
  // Codex spawns half a file. rename() over the target is atomic; a failure leaves the old bytes.
  // Copy the dependency first. If the later server swap fails, the previously registered server
  // remains byte-intact and continues to import a backward-compatible module at the same path.
  // Dependencies FIRST, server last: if the server swap fails, the previously registered server
  // remains byte-intact and continues to import backward-compatible modules at the same paths.
  for (const dep of deps) {
    const target = path.resolve(serverDir, dep.spec);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    atomicReplace(target, (tmp) => fs.copyFileSync(dep.from, tmp));
  }
  atomicReplace(serverPath, (tmp) => fs.copyFileSync(source, tmp));
  // The Codex manifest is a real shipped hook surface. Keep its bridge at a stable path outside
  // the versioned cache so a plugin refresh cannot leave Codex pointing at a missing executable.
  // The bridge resolves the active immutable generation on every fire and fails open on every
  // non-contract error; only the two continuity registrations use it.
  const hookWrapperSource = path.join(REPO_ROOT, 'plugin', 'scripts', 'codex-hook-wrapper.mjs');
  if (!fs.existsSync(hookWrapperSource)) {
    if (announce) warn(`Codex hook bridge source missing from this bundle: ${hookWrapperSource}`);
    return { host: true, action: 'hook-wrapper-source-missing' };
  }
  let hookRetirement;
  let hookWrapperBackup = null;
  try {
    fs.mkdirSync(path.dirname(hookWrapperPath), { recursive: true });
    const wrapperStat = (() => { try { return fs.lstatSync(hookWrapperPath); } catch (error) {
      if (error?.code === 'ENOENT') return null; throw error;
    }})();
    if (wrapperStat?.isSymbolicLink()) {
      throw new Error('installer-owned hook bridge path is a symlink; refusing to overwrite it');
    }
    const currentOwnership = legacyBrainWrapperOwnership(hookWrapperPath, path.dirname(codexDir));
    if (currentOwnership.state === 'conflict') throw new Error(currentOwnership.reason);
    hookRetirement = retireManagedHookRegistrations({ home: path.dirname(codexDir), codexDir, wrapperPath: hookWrapperPath });
    if (currentOwnership.state === 'prior-generation' || currentOwnership.state === 'prior-release') hookWrapperBackup = backupPriorWrapper(hookWrapperPath);
    atomicReplace(hookWrapperPath, (tmp) => fs.copyFileSync(hookWrapperSource, tmp));
  } catch (error) {
    if (announce) warn(`could not install the Codex hook bridge at ${hookWrapperPath}: ${error.message}`);
    return { host: true, action: 'hook-wrapper-install-failed', error: error.message };
  }
  if (announce && hookRetirement.conflicts.length) {
    warn(`Preserved ${hookRetirement.conflicts.length} customized or unverified hook entries.`);
  }

  let before = '';
  try { before = fs.readFileSync(configPath, 'utf8'); } catch { /* first run — no config yet */ }
  const { text, action } = mergeCodexConfig(before, serverPath);
  if (action === 'user-owned') {
    if (announce) {
      ok('Codex already declares ruvnet-brain in your own config — left exactly as you wrote it');
      info(`  to hand it to us instead, delete that ${c.bold('[mcp_servers.ruvnet-brain]')} block and re-run this installer`);
    }
    return { host: true, action, serverPath, managedCliPath, runtimePreferencesPath,
      hookWrapperPath, hookWrapperInstalled: true, hookWrapperBackup, hookOwnershipConflicts: hookRetirement.conflicts.length };
  }
  if (text !== before) {
    fs.mkdirSync(path.dirname(configPath), { recursive: true });
    atomicReplace(configPath, (tmp) => fs.writeFileSync(tmp, text));
  }
  if (announce) {
    ok(`search_ruvnet registered for Codex → ${c.bold(configPath)}`);
    info(`  server: ${serverPath} ${c.dim('(persistent copy — the npx dir vanishes)')}`);
    info(`  ${c.dim('only our marked block is written; every other section is byte-preserved')}`);
  }
  return { host: true, action, serverPath, managedCliPath, runtimePreferencesPath,
    hookWrapperPath, hookWrapperInstalled: true, hookWrapperBackup, hookOwnershipConflicts: hookRetirement.conflicts.length,
    changed: text !== before };
}
