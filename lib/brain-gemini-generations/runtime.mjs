// Projected into the native host and collector. Uses Brain's existing .in_use protocol only.
export function brainGeminiGenerations({ fs, path, os, spawnSync, process }) {
  const home = os.homedir();
  const parents = ['.claude', '.codex'].map(host => path.join(home, host, 'plugins/cache/ruvnet-brain/ruvnet-brain'));
  const settingsPath = path.join(home, '.gemini/settings.json');
  const env = { ...process.env, TZ: 'UTC', LC_ALL: 'C', LANG: 'C' };
  const owned = new Set();
  let exitRegistered = false;
  const regular = file => {
    const stat = fs.lstatSync(file);
    if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 65536) throw Error('untrusted generation metadata');
    return stat;
  };
  const read = file => { regular(file); return fs.readFileSync(file, 'utf8'); };
  const trustedRoot = root => {
    if (typeof root !== 'string' || !path.isAbsolute(root) || path.resolve(root) !== root
      || !parents.includes(path.dirname(root)) || fs.realpathSync(root) !== root) throw Error('untrusted Brain hook root');
    const stat = fs.lstatSync(root);
    if (!stat.isDirectory() || stat.isSymbolicLink()) throw Error('untrusted Brain generation');
    const manifest = JSON.parse(read(path.join(root, '.claude-plugin/plugin.json')));
    if (manifest.name !== 'ruvnet-brain' || typeof manifest.version !== 'string') throw Error('not a Brain generation');
    regular(path.join(root, 'scripts/hook-shim.mjs'));
    return root;
  };
  const rootsFromHooks = hooks => {
    const roots = new Set();
    for (const hook of hooks) {
      if (hook?.type !== 'command' || hook?.env?.RUVNET_HOOK_HOST !== 'gemini'
        || typeof hook.command !== 'string' || !hook.command.includes('/scripts/hook-shim.mjs')) continue;
      const root = trustedRoot(hook.env.CLAUDE_PLUGIN_ROOT);
      if (!hook.command.includes('${CLAUDE_PLUGIN_ROOT}/scripts/hook-shim.mjs')
        && !hook.command.includes(root + '/scripts/hook-shim.mjs')) throw Error('Brain hook root does not match command');
      roots.add(root);
    }
    return [...roots].sort();
  };
  const leaseDirectory = root => {
    const directory = path.join(trustedRoot(root), '.in_use');
    let stat;
    try { stat = fs.lstatSync(directory); } catch (error) { if (error.code === 'ENOENT') return null; throw error; }
    if (!stat.isDirectory() || stat.isSymbolicLink()) throw Error('untrusted .in_use directory');
    return directory;
  };
  const startTime = pid => {
    // Identical UTC/C-locale incarnation representation to native pluginProcessIdentity.
    if (process.platform === 'win32') return null;
    const result = spawnSync('ps', ['-p', String(pid), '-o', 'lstart='],
      { encoding: 'utf8', env, timeout: 3000, maxBuffer: 65536 });
    return result.status === 0 && String(result.stdout || '').trim() || null;
  };
  const leaseName = pid => 'gemini-' + pid + '.json';
  function acquire(entries) {
    const roots = rootsFromHooks(entries.filter(entry => entry.enabled).map(entry => entry.config));
    const legacy = [], leaseRoots = new Set(owned);
    for (const root of roots) {
      if (leaseDirectory(root)) leaseRoots.add(root);
      else legacy.push(root); // Never turn a legacy no-lease generation into a reapable generation.
    }
    if (!leaseRoots.size) return { leased: [], legacy };
    const procStart = startTime(process.pid);
    if (!procStart) throw Error('Gemini process incarnation is unavailable; generation retention is unverified');
    const allRoots = [...leaseRoots].sort();
    const body = JSON.stringify({ pid: process.pid, procStart, host: 'gemini', roots: allRoots });
    for (const root of allRoots) {
      const directory = leaseDirectory(root);
      if (!directory) throw Error('Brain lease capability changed during acquisition');
      const file = path.join(directory, leaseName(process.pid));
      const temporary = file + '.tmp.' + process.pid;
      try {
        const previous = JSON.parse(read(file));
        if (previous.host !== 'gemini' || previous.pid !== process.pid || previous.procStart !== procStart)
          throw Error('existing Gemini lease has a different or unknown owner');
      } catch (error) { if (error.code !== 'ENOENT') throw error; }
      try {
        fs.writeFileSync(temporary, body, { flag: 'wx', mode: 0o600 });
        fs.renameSync(temporary, file);
        owned.add(root);
      } finally {
        try { fs.unlinkSync(temporary); } catch (error) { if (error.code !== 'ENOENT') throw error; }
      }
    }
    if (!exitRegistered) {
      exitRegistered = true;
      process.once('exit', () => {
        for (const root of owned) try {
          const directory = leaseDirectory(root);
          if (!directory) continue;
          const file = path.join(directory, leaseName(process.pid));
          const lease = JSON.parse(read(file));
          if (lease.host === 'gemini' && lease.pid === process.pid && lease.procStart === procStart) fs.unlinkSync(file);
        } catch { /* Native collector retains uncertainty and removes proven dead incarnations. */ }
      });
    }
    return { leased: allRoots, legacy };
  }
  const settings = () => {
    let raw;
    try { raw = read(settingsPath); } catch (error) { if (error.code === 'ENOENT') return { raw: null, roots: [] }; throw error; }
    const hooks = JSON.parse(raw).hooks || {};
    return { raw, roots: rootsFromHooks(Object.values(hooks).filter(Array.isArray)
      .flatMap(groups => groups.flatMap(group => Array.isArray(group?.hooks) ? group.hooks : []))) };
  };
  const hosts = () => {
    if (process.platform === 'win32' || typeof process.getuid !== 'function') throw Error('Gemini host census unavailable');
    const result = spawnSync('ps', ['-U', String(process.getuid()), '-o', 'pid=', '-o', 'lstart=', '-o', 'command='],
      { encoding: 'utf8', env, timeout: 3000, maxBuffer: 1024 * 1024 });
    if (result.status !== 0 || result.error) throw Error('Gemini host census failed');
    const found = [];
    for (const line of String(result.stdout).split('\n')) {
      if (!line.trim()) continue;
      const parsed = /^\s*(\d+)\s+(.{24})\s+(.*)$/.exec(line);
      if (!parsed) throw Error('Gemini host census is incomplete');
      const [, pid, procStart, command] = parsed;
      // Observe executable hosts, not shell commands merely mentioning Gemini.
      if (/^(?:\S*\/)?gemini(?:\s|$)/.test(command) || (/^(?:\S*\/)?(?:node|bun)(?:\s|$)/.test(command)
        && /(?:@google\/gemini-cli\/(?:bundle\/gemini|dist\/index)\.js|(?:^|\s)(?:\S*\/)?gemini(?:\.js)?(?:\s|$))/.test(command)))
        found.push({ pid: Number(pid), procStart: procStart.trim() });
    }
    return found;
  };
  const coverage = (live, generations, processIdentity) => {
    for (const host of live) {
      let covered = false;
      for (const root of generations) {
        let lease;
        try {
          const directory = leaseDirectory(root);
          if (!directory) continue;
          lease = JSON.parse(read(path.join(directory, leaseName(host.pid))));
        } catch { continue; }
        if (lease.host !== 'gemini' || lease.pid !== host.pid || lease.procStart !== host.procStart
          || !Array.isArray(lease.roots) || !lease.roots.length || lease.roots.length > 128
          || !lease.roots.includes(root) || processIdentity(lease) !== 'live') continue;
        const identity = JSON.stringify(lease.roots);
        try {
          covered = lease.roots.every(other => {
            const directory = leaseDirectory(other);
            if (!directory) return false;
            const peer = JSON.parse(read(path.join(directory, leaseName(host.pid))));
            return peer.host === 'gemini' && peer.pid === host.pid && peer.procStart === host.procStart
              && JSON.stringify(peer.roots) === identity;
          });
        } catch { covered = false; }
        if (covered) break;
      }
      if (!covered) return 'live Gemini host has no complete exact-generation lease';
    }
    return null;
  };
  function collector(active, processIdentity) {
    const original = settings();
    const generations = new Set(active);
    for (const parent of new Set(active.map(root => path.dirname(root)))) {
      for (const name of fs.readdirSync(parent)) {
        try { generations.add(trustedRoot(path.join(parent, name))); } catch { /* Native candidate checks remain authoritative. */ }
      }
    }
    for (const root of original.roots) generations.add(root);
    return {
      roots: original.roots,
      retain(candidate) {
        try {
          const current = settings();
          if (current.raw !== original.raw) return 'Gemini hook configuration changed during collection';
          if (current.roots.includes(candidate)) return 'generation is registered by Gemini';
          const uncertainty = coverage(hosts(), generations, processIdentity);
          if (uncertainty) return uncertainty;
          // Repeat the native lease check after the host census: a host can acquire its lease
          // between the original directory scan and this destructive boundary.
          const directory = leaseDirectory(candidate);
          if (!directory) return 'legacy generation has no liveness lease';
          for (const name of fs.readdirSync(directory)) {
            const lease = JSON.parse(read(path.join(directory, name)));
            if (!Number.isSafeInteger(lease.pid) || lease.pid <= 0 || typeof lease.procStart !== 'string'
              || !lease.procStart.trim() || processIdentity(lease) !== 'dead') return 'generation lease is live or ambiguous';
          }
          if (settings().raw !== original.raw) return 'Gemini hook configuration changed at deletion';
          return null;
        } catch (error) { return 'Gemini generation ownership unavailable: ' + error.message; }
      },
    };
  }
  return { acquire, collector };
}
