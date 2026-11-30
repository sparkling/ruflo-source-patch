// Add only missing native Codex exports of reviewed upstream pure functions (#3688).
// Original Claude sources are immutable inputs, not files to rewrite or execute.
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { HOME_BASE } from '../cwd/paths.mjs';
import { existingPathRelative } from '../path-containment.mjs';
import { writeIfChanged } from '../pristine.mjs';
import { reverseSource as reverseProjection } from '../ruflo-swarm-codex-hooks/patcher.mjs';
import { NAME, MARKER, profiles, desired, regular, unlogged, hash, releasedBundle } from './artifacts.mjs';
export { NAME, MARKER };
const VERSION = /^\d+\.\d+\.\d+(?:[-+][\w.-]+)?$/;
const codexHome = process.env.RSP_CODEX_HOME || (process.env.RUFLO_SOURCE_PATCH_HOME
  ? path.join(HOME_BASE, '.codex') : process.env.CODEX_HOME || path.join(HOME_BASE, '.codex'));
const marketplace = process.env.RSP_RUFLO_CODEX_MARKETPLACE || path.join(codexHome, '.tmp/marketplaces/ruflo');
export function discover() {
  const out = [];
  for (const plugin of Object.keys(profiles)) {
    const market = path.join(marketplace, 'plugins', plugin);
    if (fs.existsSync(path.join(market, '.claude-plugin/plugin.json'))) out.push({ root: market, owner: marketplace, plugin });
    const cache = path.join(codexHome, 'plugins/cache/ruflo', plugin);
    try { for (const version of fs.readdirSync(cache)) if (VERSION.test(version)) {
      const root = path.join(cache, version);
      if (fs.existsSync(path.join(root, '.claude-plugin/plugin.json'))) out.push({ root, owner: cache, plugin, version });
    } } catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
  return out;
}
function original(relative, source) {
  return relative === 'hooks/hooks.json' ? unlogged(reverseProjection(source)) : source;
}
function safeParent(root, relative) {
  const dir = path.dirname(path.join(root, relative));
  if (fs.existsSync(dir)) {
    if (existingPathRelative(root, dir) !== path.dirname(relative) || fs.lstatSync(dir).isSymbolicLink()) throw new Error(`Unsafe native export directory: ${dir}`);
  } else if (path.dirname(dir) !== root) throw new Error(`Unexpected native export directory: ${dir}`);
}
export function prepare(surface) {
  const { root, owner, plugin, version } = surface;
  if (existingPathRelative(owner, root) === null || fs.lstatSync(root).isSymbolicLink()) throw new Error(`Unverified Codex root: ${root}`);
  const profile = profiles[plugin];
  if (!profile || (version && profile.version !== version)) throw new Error(`Unknown native plugin version: ${root}`);
  for (const [relative, expected] of Object.entries(profile.sourceHashes)) {
    if (hash(original(relative, regular(root, relative))) !== expected) throw new Error(`Unqualified upstream source: ${root}/${relative}`);
  }
  // Use the original declared classic commands, independent of the legacy projection/logger.
  const artifacts = desired(root, plugin).map(item => ({ ...item, file: path.join(root, item.relative) }));
  for (const item of artifacts) {
    safeParent(root, item.relative);
    try {
      const current = regular(root, item.relative);
      if ((item.relative === 'hooks/codex-hooks.json' ? unlogged(current) : current) !== item.body) {
        if (item.relative !== 'hooks/codex-hook.cjs' || !releasedBundle(plugin, current)) throw new Error(`Foreign native export collision: ${item.file}`);
        item.upgrade = true;
      }
      item.current = current;
    } catch (error) {
      // regular() contains a containment check, so inspect absence separately; links/bad files never become absence.
      try { fs.lstatSync(item.file); } catch (missing) { if (missing.code === 'ENOENT') { item.absent = true; continue; } }
      throw error;
    }
  }
  return { ...surface, artifacts };
}
export function preflight(surfaces = discover()) {
  const plans = [], errors = [];
  for (const s of surfaces) {
    try { plans.push(prepare(s)); } catch (error) { errors.push(error.message); }
  }
  return { ok: errors.length === 0, plans, errors };
}
function writeAbsent(file, body) {
  const temp = `${file}.${randomUUID()}.tmp`;
  try {
    fs.writeFileSync(temp, body, { flag: 'wx', mode: 0o644 });
    // Link creates the destination atomically only if still absent; no foreign file is replaced.
    fs.linkSync(temp, file);
  } finally { if (fs.existsSync(temp)) fs.unlinkSync(temp); }
}
export function apply(surfaces = discover()) {
  const out = { patched: 0, unchanged: 0, skipped: 0, incomplete: 0, errors: 0, log: [] };
  for (const surface of surfaces) {
    let plan;
    try { plan = prepare(surface); } catch (error) { out.incomplete++; out.log.push(error.message); continue; }
    try {
      // Manifest last: native selection is published only after both executable and hook declaration.
      for (const item of plan.artifacts) {
        if (!item.absent && !item.upgrade) { out.unchanged++; continue; }
        if (item.relative === '.codex-plugin/plugin.json') prepare(surface);
        safeParent(plan.root, item.relative);
        fs.mkdirSync(path.dirname(item.file), { recursive: true });
        if (item.upgrade) {
          if (regular(plan.root, item.relative) !== item.current) throw new Error(`Concurrent native export change: ${item.file}`);
          writeIfChanged(item.file, item.body, { expectedCurrent: item.current });
        } else writeAbsent(item.file, item.body);
        out.patched++;
      }
      if (!prepare(surface).artifacts.every(a => !a.absent && !a.upgrade)) throw new Error(`Native export readback incomplete: ${surface.root}`);
      out.log.push(`${surface.plugin}: exact native guard/status exports; changed hooks still require native trust review`);
    } catch (error) { out.errors++; out.log.push(`${surface.root}: ${error.message}; partial additive files retained for exact reconciliation`); }
  }
  return out;
}
export function restore(surfaces = discover()) {
  const out = { restored: 0, incomplete: 0, errors: 0, log: [] };
  for (const surface of surfaces) {
    try {
      const plan = prepare(surface);
      const hook = plan.artifacts.find(a => a.relative === 'hooks/codex-hooks.json');
      const backup = `${hook.file}.rsp-backup`;
      if (fs.existsSync(backup) && regular(plan.root, `${hook.relative}.rsp-backup`) !== hook.body) throw new Error(`Unproved native hook backup: ${backup}`);
      // Unselect first; never remove a native/foreign replacement or a nonempty directory.
      for (const item of [...plan.artifacts].reverse()) if (!item.absent) { fs.unlinkSync(item.file); out.restored++; }
      if (fs.existsSync(backup)) fs.unlinkSync(backup);
      const dir = path.join(plan.root, '.codex-plugin');
      if (fs.existsSync(dir) && !fs.readdirSync(dir).length) fs.rmdirSync(dir);
    } catch (error) { out.incomplete++; out.log.push(error.message); }
  }
  return out;
}
export function status(surfaces = discover()) {
  const out = { files: surfaces.length * 3, patched: 0, log: [] };
  for (const s of surfaces) {
    try { const plan = prepare(s); out.patched += plan.artifacts.filter(a => !a.absent && !a.upgrade).length; }
    catch (error) { out.log.push(error.message); }
  }
  if (!surfaces.length) out.applicability = { state: 'not-applicable', reason: 'No matching native Codex plugin source profiles installed' };
  return out;
}
