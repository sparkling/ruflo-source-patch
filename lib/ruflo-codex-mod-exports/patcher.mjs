// Add qualified native Codex exports of reviewed upstream pure functions (#3688).
// Original Claude sources are immutable inputs, not files to rewrite or execute.
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { HOME_BASE } from '../cwd/paths.mjs';
import { guardBundleWrite } from '../cwd/codex-bundle-guard.mjs';
import { existingPathRelative } from '../path-containment.mjs';
import { writeIfChanged } from '../pristine.mjs';
import { assertSourceMutations } from '../protected-source-maintenance.mjs';
import { reverseSource as reverseProjection } from '../ruflo-swarm-codex-hooks/patcher.mjs';
import { NAME, MARKER, profiles, profileFor, desired, regular, unlogged, hash, releasedBundle } from './artifacts.mjs';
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
function qualify(surface) {
  const { root, owner, plugin, version } = surface;
  if (existingPathRelative(owner, root) === null || fs.lstatSync(root).isSymbolicLink()) throw new Error(`Unverified Codex root: ${root}`);
  const profile = profileFor(root, plugin, version);
  for (const [relative, expected] of Object.entries(profile.sourceHashes)) {
    if (hash(original(relative, regular(root, relative))) !== expected) throw new Error(`Unqualified upstream source: ${root}/${relative}`);
  }
  return profile;
}
export function prepare(surface) {
  qualify(surface);
  const { root, plugin } = surface;
  // Use the exact host declaration, independent of the legacy projection/logger.
  const artifacts = desired(root, plugin).map(item => ({ ...item, file: path.join(root, item.relative) }));
  for (const item of artifacts) {
    safeParent(root, item.relative);
    try {
      const current = regular(root, item.relative);
      const plain = item.relative === 'hooks/codex-hooks.json' ? unlogged(current) : current;
      if (plain !== item.body) {
        if (plain !== item.pristine && (item.relative !== 'hooks/codex-hook.cjs' || !releasedBundle(plugin, current))) throw new Error(`Foreign native export collision: ${item.file}`);
        item.upgrade = true;
      }
      item.current = current;
    } catch (error) {
      // regular() contains a containment check, so inspect absence separately; links/bad files never become absence.
      try { fs.lstatSync(item.file); } catch (missing) { if (missing.code === 'ENOENT' && !item.pristine) { item.absent = true; continue; } }
      throw error;
    }
    if (item.pristine) {
      try {
        if (regular(root, `${item.relative}.rsp-backup`) !== item.pristine) throw new Error(`Unproved native export backup: ${item.file}`);
      } catch (error) {
        try { fs.lstatSync(`${item.file}.rsp-backup`); } catch (missing) { if (missing.code === 'ENOENT') { item.needsBackup = true; continue; } }
        throw error;
      }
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
  const out = { patched: 0, unchanged: 0, backups: 0, skipped: 0, incomplete: 0, errors: 0, log: [] };
  for (const surface of surfaces) {
    let plan;
    try { plan = prepare(surface); } catch (error) { out.incomplete++; out.log.push(error.message); continue; }
    try {
      if (plan.artifacts.some(item => item.needsBackup || item.absent || item.upgrade)) {
        try { guardBundleWrite(plan.root); }
        catch (error) {
          if (error.code !== 'RSP_CODEX_BUSY') throw error;
          (out.busyCodex ??= []).push(plan.root);
          out.errors++; out.log.push(`${surface.root}: ${error.message}`);
          continue;
        }
      }
      assertSourceMutations(plan.artifacts.flatMap(item => [
        ...(item.needsBackup ? [`${item.file}.rsp-backup`] : []),
        ...(item.absent || item.upgrade ? [item.file] : []),
      ]));
      // Manifest last: native selection is published only after both executable and hook declaration.
      for (const item of plan.artifacts) {
        if (item.needsBackup) {
          if (regular(plan.root, item.relative) !== item.current) throw new Error(`Concurrent native export change: ${item.file}`);
          writeAbsent(`${item.file}.rsp-backup`, item.pristine); out.backups++;
        }
        if (item.pristine && regular(plan.root, `${item.relative}.rsp-backup`) !== item.pristine) throw new Error(`Concurrent native backup change: ${item.file}`);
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
      if (!prepare(surface).artifacts.every(a => !a.absent && !a.upgrade && !a.needsBackup)) throw new Error(`Native export readback incomplete: ${surface.root}`);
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
      guardBundleWrite(plan.root);
      assertSourceMutations(plan.artifacts.flatMap(item => [item.file,
        ...(!item.needsBackup && item.pristine ? [`${item.file}.rsp-backup`] : [])]));
      if (plan.artifacts.some(a => a.pristine && a.needsBackup && a.current !== a.pristine)) throw new Error(`Native pristine backup missing: ${surface.root}`);
      const hook = plan.artifacts.find(a => a.relative === 'hooks/codex-hooks.json');
      const backup = `${hook.file}.rsp-backup`;
      if (!hook.pristine && fs.existsSync(backup) && regular(plan.root, `${hook.relative}.rsp-backup`) !== hook.body) throw new Error(`Unproved native hook backup: ${backup}`);
      // Unselect first; native declarations are restored, only our additive bundle is removed.
      for (const item of [...plan.artifacts].reverse()) if (!item.absent) {
        if (regular(plan.root, item.relative) !== item.current) throw new Error(`Concurrent native export change: ${item.file}`);
        if (item.pristine) {
          if (!item.needsBackup && regular(plan.root, `${item.relative}.rsp-backup`) !== item.pristine) throw new Error(`Concurrent native backup change: ${item.file}`);
          if (item.current !== item.pristine) {
            if (item.needsBackup) throw new Error(`Native pristine backup missing: ${item.file}`);
            writeIfChanged(item.file, item.pristine, { expectedCurrent: item.current }); out.restored++;
          }
          if (!item.needsBackup) fs.unlinkSync(`${item.file}.rsp-backup`);
        } else { fs.unlinkSync(item.file); out.restored++; }
      }
      if (!hook.pristine && fs.existsSync(backup)) fs.unlinkSync(backup);
      const dir = path.join(plan.root, '.codex-plugin');
      if (fs.existsSync(dir) && !fs.readdirSync(dir).length) fs.rmdirSync(dir);
    } catch (error) { out.incomplete++; out.log.push(error.message); }
  }
  return out;
}
export function status(surfaces = discover()) {
  const out = { files: surfaces.length * 3, patched: 0, log: [] };
  for (const s of surfaces) {
    try {
      const { artifacts } = prepare(s);
      const ready = artifacts.filter(a => !a.absent && !a.upgrade && !a.needsBackup).length;
      out.patched += ready;
      if (ready !== artifacts.length) out.installable = true;
    }
    catch (error) { out.log.push(error.message); }
  }
  if (!surfaces.length) out.applicability = { state: 'not-applicable', reason: 'No matching native Codex plugin source profiles installed' };
  return out;
}

// The composition engine shares true native pristine bytes with the existing logger.
// Additive bundles and old absent-manifest profiles retain the custom lifecycle above.
function nativeMember(file) {
  const memberPath = (s, r) => {
    const candidate = path.join(s.root, r);
    try { return fs.realpathSync(candidate) === file; } catch { return candidate === file; }
  };
  const surface = discover().find(s => ['hooks/codex-hooks.json', '.codex-plugin/plugin.json'].some(r => memberPath(s, r)));
  if (!surface) throw new Error('Unqualified native declaration path');
  qualify(surface);
  const item = desired(surface.root, surface.plugin).find(a => a.pristine && memberPath(surface, a.relative));
  if (!item) throw new Error('No qualified native declaration profile');
  return item;
}
export function surfacesForFiles(files) {
  if (!files) return discover();
  const physical = file => { try { return fs.realpathSync.native(file); } catch { return path.resolve(file); } };
  const members = [...files].map(physical);
  return discover().filter(surface => members.some(file => file.startsWith(physical(surface.root) + path.sep)));
}
function composerPreflight(files) {
  const proof = preflight(surfacesForFiles(files)), errors = [...proof.errors];
  const blockedFiles = [];
  for (const plan of proof.plans) {
    const bundle = plan.artifacts.find(a => a.relative === 'hooks/codex-hook.cjs');
    if (bundle.absent || bundle.upgrade) {
      errors.push(`Native export bundle requires the additive installer: ${bundle.file}`);
      blockedFiles.push(...plan.artifacts.filter(a => a.pristine).map(a => a.file));
    }
  }
  // Only verified native packages have a complete two-declaration scope.
  // Unknown, partial or legacy ownership still blocks the full transaction.
  const scoped = proof.ok && errors.length && blockedFiles.length === 2 * errors.length;
  return { ...proof, ok: !errors.length, errors, ...(scoped && { blockedFiles }) };
}
export const descriptor = {
  name: NAME, atomic: true, missingIsIncomplete: true, transactionOwner: true, fileContext: true,
  discover: () => discover().flatMap(s => {
    try { return profileFor(s.root, s.plugin, s.version).nativeArtifacts
      ? ['hooks/codex-hooks.json', '.codex-plugin/plugin.json'].map(r => path.join(s.root, r)) : []; }
    catch { return []; } // The complete preflight below retains unqualified profiles as refusals.
  }),
  hasPatch: source => source.includes(MARKER),
  isPatched(source, file) { try { return unlogged(source) === nativeMember(file).body; } catch { return false; } },
  reverse(source, file) { try { const item = nativeMember(file); return unlogged(source) === item.body ? item.pristine : source; } catch { return source; } },
  patchSource(source, file) {
    try {
      const item = nativeMember(file), plain = unlogged(source);
      if (plain === item.body) return { next: source, applied: [], missing: [] };
      if (source === item.pristine) return { next: item.body, applied: [NAME], missing: [] };
    } catch { /* unknown source/path stays an explicit refusal */ }
    return { next: source, applied: [], missing: ['exact-native-codex-declaration'] };
  },
  preflight: composerPreflight,
  applicability: () => descriptor.discover().length ? { state: 'applicable' }
    : { state: 'not-applicable', reason: 'No native-existing declarations; legacy additive exports have their own status' },
};
