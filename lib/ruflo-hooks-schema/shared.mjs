// A previous #2816 retirement could discard the two remaining owners' shared
// marketplace backup. Restore only a provable, same-version native input.
import fs from 'node:fs';
import path from 'node:path';
import { isKnownComposition } from '../composition-proof.mjs';
import { descriptor as logger } from '../hook-failure-log/patcher.mjs';
import { descriptor as gemini } from '../ruflo-gemini-outcomes/patcher.mjs';
import { descriptor as wrapper } from '../ruflo-wrapper-guard/patcher.mjs';

export const hasSibling = source => logger.hasPatch(source) || gemini.hasPatch(source) || wrapper.hasPatch(source);

function member(root, name) {
  const file = path.join(root, name);
  const st = fs.lstatSync(file);
  if (!st.isFile() || st.nlink !== 1 || !st.size || fs.realpathSync(file) !== file)
    throw new Error('Expected a physical Ruflo hook member');
  const bytes = fs.readFileSync(file);
  const source = bytes.toString('utf8');
  if (!bytes.equals(Buffer.from(source))) throw new Error('Invalid Ruflo hook encoding');
  return source;
}

const manifest = '.claude-plugin/plugin.json', shim = 'scripts/ruflo-hook.cjs';
const validVersion = version => typeof version === 'string' && /^\d+\.\d+\.\d+$/.test(version);
function coreIdentity(core) {
  const identity = member(core, manifest);
  const { name, version } = JSON.parse(identity);
  if (name !== 'ruflo-core' || !validVersion(version)) throw Error('unverified marketplace identity');
  return { identity, version };
}

// A new discovery list can forget an entire directory. Keep the last
// observed pair until both declarations and both sets of members agree.
// A prior record can only restrict repair, never introduce a write target.
export function observeCorePair({ core, cache }, files, prior) {
  const expected = prior?.core === core && prior.cache === cache && validVersion(prior.version) ? prior : null;
  const missing = () => expected ? { ok: false, pair: expected,
    errors: [`previously paired Codex Core ${expected.version} is incomplete`] } : { ok: true };
  if (!files.has(path.join(core, shim)) || files.size < 2) return missing();
  try {
    const { identity, version } = coreIdentity(core);
    const peer = path.join(cache, version);
    if (!files.has(path.join(peer, shim))) return missing();
    if (member(peer, manifest) !== identity) throw Error('different same-version declarations');
    for (const dir of [core, peer]) {
      member(dir, shim);
      member(dir, 'hooks/hooks.json');
    }
    return { ok: true, pair: { core, cache, version } };
  } catch (error) {
    return { ok: false, pair: expected, errors: [error instanceof SyntaxError ? 'invalid marketplace declaration' : error.message] };
  }
}

// A cold reapply can see different subsets of the selected owners after an
// interrupted withdrawal. Check the original shared input before either copy
// is changed, even when only one of them was selected by incremental health.
export function checkSharedShims(core, cache, schema, selected, removed, wanted) {
  const source = path.join(core, shim);
  const owners = [gemini, schema, wrapper];
  const involved = file => (!wanted || wanted.has(file)) && [...(selected.get(file) || []), ...(removed.get(file) || [])]
    .some(d => d === gemini || d === wrapper);
  const relevant = new Set([...selected.keys(), ...removed.keys()].filter(file =>
    (file === source || file.startsWith(cache + path.sep) && file.endsWith(path.sep + shim)) && involved(file)));
  if (!relevant.size) return;
  const present = file => fs.lstatSync(file, { throwIfNoEntry: false });
  try {
    // An installation can have only one copy. When the caller selected
    // both, losing a directory during discovery must not narrow that scope.
    if (!present(core)) {
      if (wanted?.has(source)) throw Error('requested marketplace directory missing');
      return;
    }
    if (!present(cache) && ![...(wanted || [])].some(file =>
      file.startsWith(cache + path.sep) && file.endsWith(path.sep + shim))) return;
    const { identity, version } = coreIdentity(core);
    const peer = path.join(cache, version), other = path.join(peer, shim);
    if (!(relevant.has(source) || relevant.has(other))) return;
    for (const file of relevant) if (file !== source && file !== other) relevant.delete(file);
    if (!present(peer)) {
      if (wanted?.has(other)) throw Error('requested cache directory missing');
      return;
    }
    if (member(peer, manifest) !== identity) throw Error('different same-version declarations');
    const pair = [core, peer].map(root => {
      member(root, 'hooks/hooks.json');
      const live = member(root, shim);
      const saved = present(path.join(root, shim + '.rsp-backup')) ? member(root, shim + '.rsp-backup') : null;
      const marked = owners.some(d => (d.hasPatch || d.isPatched)(live));
      return { live, saved, original: marked ? saved : live, marked, file: path.join(root, shim) };
    });
    const original = pair[0].original ?? pair[1].original;
    if (!original || owners.some(d => (d.hasPatch || d.isPatched)(original)))
      throw Error('no clean shared original');
    // A restored hook can still have a backup while withdrawal is in flight.
    // Rebaselining it from the live file would erase an independent edit.
    const mixed = pair[0].marked !== pair[1].marked;
    for (const copy of pair) {
      if (mixed && !copy.marked && copy.saved !== null && copy.saved !== copy.live)
        throw Error('restored hook and saved original disagree');
      if (copy.original !== null && copy.original !== original)
        throw Error('different shared originals');
      if (copy.marked && !isKnownComposition(original, copy.live, owners, copy.file))
        throw Error('unverified changes to a patched hook');
    }
  } catch (error) {
    return { files: relevant, reason: error instanceof SyntaxError ? 'invalid marketplace declaration' : error.message };
  }
}

function forward(pristine) {
  const first = gemini.patchSource(pristine);
  if (first.missing.length || !first.applied.length) return null;
  const second = wrapper.patchSource(first.next);
  return second.missing.length || !second.applied.length ? null : second.next;
}

export function sharedOriginal(core, cache, current) {
  if (!gemini.isPatched(current) || !wrapper.isPatched(current)) return null;
  try {
    const { identity, version } = coreIdentity(core);
    const peer = path.join(cache, version);
    const candidate = gemini.reverse(wrapper.reverse(current));
    if (!candidate || candidate.includes('ruflo-source-patch') || forward(candidate) !== current) return null;
    function matches() {
      return member(core, manifest) === identity && member(peer, manifest) === identity
        && member(core, shim) === current && member(peer, shim) === current
        && member(peer, shim + '.rsp-backup') === candidate;
    }
    return matches() ? { candidate, verify: source => source === candidate && matches() ? forward(source) : null } : null;
  } catch { return null; }
}
