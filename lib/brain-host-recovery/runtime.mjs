// Read-only proof for a FRESH Codex host. Never acknowledges already-open windows.
export async function rspProveFreshCodexHost(recorded) {
  const host = recorded?.hosts?.codex;
  if (host?.state !== 'ready' || host.restartRequired !== true
    || host.restartScope !== 'unproven' || host.version !== PACKAGE_VERSION
    || recorded.desiredVersion !== PACKAGE_VERSION) return null;
  const reasonPrefix = 'boot-level declarations changed: ';
  const changed = typeof host.sessionSafetyReason === 'string' && host.sessionSafetyReason.startsWith(reasonPrefix)
    ? host.sessionSafetyReason.slice(reasonPrefix.length).split(', ') : [];
  if (!changed.length || changed.some(file => !['hooks/codex-hooks.json', 'hooks/hooks.json'].includes(file))) return null;
  try {
    const plugin = codexPluginStatus();
    if (!plugin.available || !plugin.installed || !plugin.enabled || plugin.version !== PACKAGE_VERSION) return null;
    const root = codexInstalledPluginRoot({ status: plugin });
    if (!root) return null;
    const sourcePath = fs.realpathSync(path.join(root, 'hooks', 'codex-hooks.json'));
    const original = fs.readFileSync(sourcePath, 'utf8');
    const manifest = JSON.parse(original);
    const normalize = event => String(event).replaceAll('_', '').toLowerCase();
    const matcher = value => value === '*' ? null : value ?? null;
    const expected = Object.entries(manifest.hooks || {}).flatMap(([event, groups]) => groups.flatMap(group =>
      group.hooks.map(hook => ({ event: normalize(event), command: hook.command,
        matcher: matcher(group.matcher), timeout: hook.timeout ?? 600, type: hook.type }))));
    if (!expected.length || expected.some(hook => hook.type !== 'command' || typeof hook.command !== 'string')) return null;
    const listed = await codexHooksList();
    if (!listed.ok || !Array.isArray(listed.value?.data) || listed.value.data.length !== 1) return null;
    const group = listed.value.data[0];
    if (group.errors?.length || group.warnings?.length || !Array.isArray(group.hooks)) return null;
    const hooks = group.hooks.filter(hook => hook.pluginId === CODEX_PLUGIN_ID);
    if (hooks.length !== expected.length) return null;
    const remaining = [...expected];
    const keys = new Set();
    for (const hook of hooks) {
      if (hook.enabled !== true || hook.trustStatus !== 'trusted' || hook.handlerType !== 'command'
        || !/^sha256:[a-f0-9]{64}$/.test(hook.currentHash || '') || keys.has(hook.key)
        || fs.realpathSync(hook.sourcePath) !== sourcePath) return null;
      keys.add(hook.key);
      const index = remaining.findIndex(want => want.event === normalize(hook.eventName)
        && want.command === hook.command && want.matcher === matcher(hook.matcher) && want.timeout === hook.timeoutSec);
      if (index < 0) return null;
      remaining.splice(index, 1);
    }
    // Refuse a concurrent update rather than mixing generations in a green verdict.
    if (fs.readFileSync(sourcePath, 'utf8') !== original || codexPluginStatus().version !== plugin.version) return null;
    const current = classifyHostConvergence({ ...recorded, hosts: { ...recorded.hosts,
      codex: { ...host, restartScope: 'open-sessions' } } });
    if (!current.healthy) return null;
    return { ...current, state: 'fresh-host-ready',
      notice: 'Fresh Codex host verified: exact current hook definitions are enabled and trusted. '
        + 'Already-open windows may retain earlier boot declarations; update history is unchanged.' };
  } catch { return null; }
}

export const LEGACY_SCOPE_GUARD = "  const reasonPrefix = 'boot-level declarations changed: ';\n  const changed = typeof host.sessionSafetyReason === 'string' && host.sessionSafetyReason.startsWith(reasonPrefix)\n    ? host.sessionSafetyReason.slice(reasonPrefix.length).split(', ') : [];\n  if (!changed.length || changed.some(file => !['hooks/codex-hooks.json', 'hooks/hooks.json'].includes(file))) return null;\n";

// Serialized into Brain's existing native executable verifier. No client code changes.
export function rspNativeCodexBinary(binary, env, remaining = () => {}) {
  const names = path.isAbsolute(binary) ? [binary] : String(env.PATH || '').split(path.delimiter).map((dir) => path.join(dir, binary));
  const same = (a, b) => ['dev', 'ino', 'mode', 'uid', 'gid', 'nlink', 'size', 'mtimeNs', 'ctimeNs'].every(key => a[key] === b[key]);
  for (const name of names) {
    let fd;
    try {
      remaining();
      const real = fs.realpathSync(name), stat = fs.lstatSync(real, { bigint: true });
      if (!stat.isFile() || stat.size < 4n || stat.size > BigInt(Number.MAX_SAFE_INTEGER)) continue;
      fs.accessSync(real, fs.constants.X_OK);
      fd = fs.openSync(real, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
      if (!same(stat, fs.fstatSync(fd, { bigint: true }))) continue;
      const buffer = Buffer.alloc(64 * 1024), hash = crypto.createHash('sha256'), size = Number(stat.size);
      const header = Buffer.alloc(4); let offset = 0;
      while (offset < size) {
        remaining();
        const count = fs.readSync(fd, buffer, 0, Math.min(buffer.length, size - offset), offset);
        if (!Number.isSafeInteger(count) || count < 1 || count > Math.min(buffer.length, size - offset)) throw new Error('Native executable read is incomplete');
        if (offset < 4) buffer.copy(header, offset, 0, Math.min(count, 4 - offset));
        hash.update(buffer.subarray(0, count)); offset += count;
      }
      remaining();
      if (fs.readSync(fd, buffer, 0, 1, size) !== 0
        || !same(stat, fs.fstatSync(fd, { bigint: true }))
        || !same(stat, fs.lstatSync(real, { bigint: true })) || fs.realpathSync(name) !== real) continue;
      const magic = header.toString('hex');
      if (!['cffaedfe', 'feedfacf', 'cefaedfe', 'feedface', 'cafebabe', 'bebafeca', '7f454c46'].includes(magic) && header.subarray(0, 2).toString() !== 'MZ') continue;
      return { path: real, sha256: hash.digest('hex') };
    } catch { /* try the next executable */ }
    finally { if (fd !== undefined) fs.closeSync(fd); }
  }
  throw new Error('Actual native Codex binary is unavailable');
}
