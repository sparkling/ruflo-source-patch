// Exact Brain5.5.7 read-only status from bin/install.mjs at13e90e8156c960a73857053954add15d4b943702.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export function claudePluginStatus({ home = os.homedir() } = {}) {
  const registry = path.join(home, '.claude', 'plugins', 'installed_plugins.json');
  let sawUserRecord = false;
  try {
    const doc = JSON.parse(fs.readFileSync(registry, 'utf8'));
    const rows = doc?.plugins?.['ruvnet-brain@ruvnet-brain'];
    const row = Array.isArray(rows) ? rows.find((candidate) => candidate?.scope === 'user') : null;
    if (!row?.installPath) return { managed: false, installed: false, version: null };
    sawUserRecord = true;
    const realHome = fs.realpathSync(home);
    // Issue #570: if ~/.claude (or its plugin cache) is a symlink, canonicalize it the same way
    // `row.installPath` is canonicalized so a valid symlinked cache is recognized while real escapes fail.
    const rawCacheRoot = path.join(realHome, '.claude', 'plugins', 'cache', 'ruvnet-brain', 'ruvnet-brain');
    const rawClaudeDir = path.join(realHome, '.claude');
    let cacheRoot = rawCacheRoot;
    try {
      if (fs.existsSync(rawCacheRoot)) cacheRoot = fs.realpathSync(rawCacheRoot);
      else if (fs.existsSync(rawClaudeDir)) cacheRoot = path.join(fs.realpathSync(rawClaudeDir), 'plugins', 'cache', 'ruvnet-brain', 'ruvnet-brain');
    } catch { /* fall back to rawCacheRoot */ }
    const realInstall = fs.realpathSync(row.installPath);
    if (realInstall !== cacheRoot && !realInstall.startsWith(`${cacheRoot}${path.sep}`)) {
      return { managed: true, installed: false, version: null, error: 'user plugin installPath escapes the managed cache' };
    }
    const manifestPath = path.join(realInstall, '.claude-plugin', 'plugin.json');
    const commandPath = path.join(realInstall, 'commands', 'rvbc.md');
    if (!fs.lstatSync(manifestPath).isFile() || fs.lstatSync(manifestPath).isSymbolicLink()
      || !fs.lstatSync(commandPath).isFile() || fs.lstatSync(commandPath).isSymbolicLink()) {
      return { managed: true, installed: false, version: null, error: 'managed payload files are not regular files' };
    }
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    return {
      managed: true,
      installed: true,
      version: manifest?.version || row.version || null,
      installPath: realInstall,
    };
  } catch {
    return { managed: sawUserRecord, installed: false, version: null };
  }
}

// #420 item 4: Claude Code also records per-project installs (scope "local"/"project", keyed by projectPath), and --update
