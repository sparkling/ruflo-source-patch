// Exact additive native export ownership. No client configuration or trust mutation.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { existingPathRelative } from '../path-containment.mjs';
import { patchSource as wrap, reverseSource as unwrap } from '../hook-failure-log/patcher.mjs';
export const NAME = 'ruflo-codex-mod-exports';
export const MARKER = 'ruflo-source-patch native Codex exports (ruvnet/ruflo#3688)';
const here = path.dirname(fileURLToPath(import.meta.url));
export const profiles = JSON.parse(fs.readFileSync(path.join(here, 'profiles.json')));
const builds = JSON.parse(fs.readFileSync(path.join(here, 'build-receipt.json'))).bundles;
export const hash = source => crypto.createHash('sha256').update(source).digest('hex');
// Exact immutable .223 generated bundles; never accept a marker or unknown edit.
export const releasedBundle = (plugin, source) => hash(source) === profiles[plugin]?.bundle223Sha256;
export function regular(root, relative) {
  const file = path.join(root, relative);
  if (existingPathRelative(root, file) !== relative) throw new Error(`Unsafe native export member: ${relative}`);
  const stat = fs.lstatSync(file);
  if (!stat.isFile() || stat.isSymbolicLink() || !stat.size) throw new Error(`Unsafe or empty native export member: ${relative}`);
  return fs.readFileSync(file, 'utf8');
}
export function unlogged(source) {
  const plain = unwrap(source);
  if (plain === source) return source;
  const replay = wrap(plain);
  return !replay.missing.length && replay.next === source ? plain : source;
}
export function desired(root, plugin) {
  const profile = profiles[plugin], proof = builds[plugin];
  if (!profile || !proof) throw new Error(`No qualified native guard export: ${plugin}`);
  const raw = regular(root, '.claude-plugin/plugin.json');
  if (hash(raw) !== profile.sourceHashes['.claude-plugin/plugin.json']) throw new Error(`Unknown plugin identity: ${plugin}`);
  const original = JSON.parse(raw), manifest = {};
  for (const key of ['name', 'description', 'version', 'author', 'homepage', 'license']) if (original[key] !== undefined) manifest[key] = original[key];
  manifest.description += ` ${MARKER}; PII-only informational policy, guard/status scope only.`;
  manifest.hooks = './hooks/codex-hooks.json';
  const hook = event => ({ hooks: [{ type: 'command', command: `node "${'${PLUGIN_ROOT}'}/hooks/codex-hook.cjs" ${event}`, timeout: 5 }] });
  // Preserve the published classic commands, including MetaHarness's existing secret bridge.
  // No credential, option or client setting is read/migrated by this installer.
  const classic = profile.classicSessionStart || [];
  const hooks = { SessionStart: [...classic, hook('SessionStart')], PreToolUse: [hook('PreToolUse')] };
  const bundle = fs.readFileSync(path.join(here, 'bundles', `${plugin}.cjs`), 'utf8');
  if (hash(bundle) !== proof.bundleSha256) throw new Error(`Bundled source drift: ${plugin}`);
  return [
    { relative: 'hooks/codex-hook.cjs', body: bundle },
    { relative: 'hooks/codex-hooks.json', body: JSON.stringify({ description: `${MARKER}: native guard/status; SDK lifecycle not exported.`, hooks }, null, 2) + '\n' },
    { relative: '.codex-plugin/plugin.json', body: JSON.stringify(manifest, null, 2) + '\n' },
  ];
}
// Exact helper for the existing #3688 projection owner. Foreign selected hooks remain a refusal.
export function ownsNativeSelection(root, plugin, version) {
  try {
    if (version && profiles[plugin]?.version !== version) return false;
    return desired(root, plugin).every(({ relative, body }) => {
      const current = regular(root, relative);
      return (relative === 'hooks/codex-hooks.json' ? unlogged(current) : current) === body
        || (relative === 'hooks/codex-hook.cjs' && releasedBundle(plugin, current));
    });
  } catch { return false; }
}
