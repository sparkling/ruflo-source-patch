// A previous #2816 retirement could discard the two remaining owners' shared
// marketplace backup. Restore only a provable, same-version native input.
import fs from 'node:fs';
import path from 'node:path';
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

function forward(pristine) {
  const first = gemini.patchSource(pristine);
  if (first.missing.length || !first.applied.length) return null;
  const second = wrapper.patchSource(first.next);
  return second.missing.length || !second.applied.length ? null : second.next;
}

export function sharedOriginal(core, cache, current) {
  if (!gemini.isPatched(current) || !wrapper.isPatched(current)) return null;
  const manifest = '.claude-plugin/plugin.json', shim = 'scripts/ruflo-hook.cjs';
  try {
    const identity = member(core, manifest);
    const { name, version } = JSON.parse(identity);
    if (name !== 'ruflo-core' || typeof version !== 'string' || !/^\d+\.\d+\.\d+$/.test(version)) return null;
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
