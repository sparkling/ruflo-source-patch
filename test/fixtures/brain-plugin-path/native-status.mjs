// Exact native status function, unchanged in public Brain 4.7.14, 5.0.0, 5.4.1 and 5.5.2.
// https://github.com/stuinfla/ruvnet-brain/blob/v5.0.0/bin/install.mjs#L1369
// Boundary SHA-256: 9ca814bd730fe376318ba681e51c7ac3ff159bdd04063b53e38d94c320592254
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
    const cacheRoot = path.join(realHome, '.claude', 'plugins', 'cache', 'ruvnet-brain', 'ruvnet-brain');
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
