// A prior native locked full audit permits withdrawal only while its exact
// state/HMAC/key/log bytes and owner identities remain. No policy handler,
// repair, conversion or guessed reversal runs from composition preflight.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { createAnchorLayoutIO } from './layout-io.mjs';
import { ANCHOR_TARGET, assertAnchorRemoval } from './layout-adoption-schema.mjs';
export function verifyAnchorRemoval(formats) {
  assertAnchorRemoval(formats);
  const latest = new Map();
  for (const record of formats?.[ANCHOR_TARGET]?.adoptions ?? []) latest.set(record.root, record);
  const observed = [];
    for (const record of latest.values()) {
      for (const [root, expected] of [[record.root, record.rootIdentity], [record.trustRoot, record.trustIdentity]]) {
        const s = fs.lstatSync(root, { bigint: true });
        if (!s.isDirectory() || s.isSymbolicLink() || fs.realpathSync(root) !== root
            || [s.dev, s.ino, s.mode, s.uid, s.gid].map(String).join(':') !== expected)
          throw Error('anchor-removal-owner-changed');
      }
      const project = createAnchorLayoutIO(fs, path, crypto, path.join(record.root, '.claude-flow/policy'));
      const trust = createAnchorLayoutIO(fs, path, crypto, path.join(record.trustRoot, crypto.createHash('sha256').update(record.root).digest('hex')));
      for (const [io, name, expected] of [[project, 'state.json', record.proof.stateDigest],
        [project, 'ledger-anchors.json', record.proof.logDigest], [trust, 'state.anchor.json', record.proof.anchorDigest],
        [trust, 'anchor.key', record.proof.keyDigest]]) {
        const h = io.open(name);
        try {
          if (io.scan(h).digest !== expected) throw Error('anchor-removal-needs-fresh-native-confirmation');
          observed.push([io, name, io.identity(h.before)]);
        } finally { io.close(h); }
      }
    }
  for (const [io, name, identity] of observed) {
    const h = io.open(name);
    try { if (io.identity(h.before) !== identity) throw Error('anchor-removal-input-changed'); }
    finally { io.close(h); }
  }
  return { ok: true };
}
