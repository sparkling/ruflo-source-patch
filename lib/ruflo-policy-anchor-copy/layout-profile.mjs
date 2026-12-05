import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
export const sourceHash = bytes => createHash('sha256').update(bytes).digest('hex');
export function readAnchorSource(file) {
  const before = fs.lstatSync(file, { bigint: true });
  const identity = s => [s.dev, s.ino, s.mode, s.uid, s.gid, s.nlink, s.size, s.mtimeNs, s.ctimeNs].map(String).join(':');
  if (!before.isFile() || before.isSymbolicLink() || before.nlink !== 1n || before.size > 16n * 1024n * 1024n
      || (before.mode & 0o022n) || ![0n, BigInt(process.getuid())].includes(before.uid)
      || fs.realpathSync(file) !== file) throw Error('unsafe-anchor-source:' + file);
  const fd = fs.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0) | (fs.constants.O_NONBLOCK ?? 0));
  try {
    if (identity(fs.fstatSync(fd, { bigint: true })) !== identity(before)) throw Error('replaced-anchor-source:' + file);
    const bytes = fs.readFileSync(fd);
    if (identity(fs.fstatSync(fd, { bigint: true })) !== identity(before)
        || identity(fs.lstatSync(file, { bigint: true })) !== identity(before) || fs.realpathSync(file) !== file)
      throw Error('changed-anchor-source:' + file);
    return { path: file, sha256: sourceHash(bytes), identity: identity(before),
      source: new TextDecoder('utf-8', { fatal: true }).decode(bytes) };
  } finally { fs.closeSync(fd); }
}
export function anchorPackageRoot(file) { return path.resolve(path.dirname(file), '../../..'); }
export function qualifyAnchorPackage(root, { nativeSource, installedSource } = {}) {
  if (path.resolve(root) !== root || fs.realpathSync(root) !== root) throw Error('noncanonical-anchor-package');
  const rows = [], read = file => { const row = readAnchorSource(file); rows.push(row); return row.source; };
  const pkg = JSON.parse(read(path.join(root, 'package.json')));
  if (pkg.name !== '@claude-flow/cli' || pkg.type !== 'module') throw Error('native-policy-package');
  for (const member of ANCHOR_MEMBERS) {
    const source = read(path.join(root, 'dist/src', member));
    if (sourceHash(nativeSource(member, source)) !== NATIVE_ANCHOR_HASHES[member]
        || (installedSource && !installedSource(member, source))) throw Error('unqualified-anchor-member:' + member);
  }
  const runtime = path.join(root, 'dist/src/services/policy-runtime.js');
  const index = createRequire(runtime).resolve('@claude-flow/security/policy/index');
  const security = path.dirname(path.dirname(path.dirname(index)));
  const securityPkg = JSON.parse(read(path.join(security, 'package.json')));
  if (securityPkg.name !== '@claude-flow/security' || securityPkg.version !== '3.0.8' || securityPkg.type !== 'module')
    throw Error('native-policy-security-package');
  for (const [name, expected] of Object.entries(COMPANIONS)) {
    const file = name.startsWith('cli/') ? path.join(root, name.slice(4)) : path.join(security, name.slice(9));
    if (sourceHash(read(file)) !== expected) throw Error('unqualified-anchor-companion:' + name);
  }
  for (const row of rows) {
    const now = readAnchorSource(row.path);
    if (now.identity !== row.identity || now.sha256 !== row.sha256) throw Error('anchor-bundle-race');
  }
  return rows.map(({ source, ...row }) => row);
}
// Exact published3.82.1 / security3.0.8 source qualified against3.80.12.
export const ANCHOR_MEMBERS = [
  "services/policy-anchor-log.js",
  "services/policy-ledger-anchor.js",
  "services/policy-runtime.js",
  "commands/policy.js"
];
export const NATIVE_ANCHOR_HASHES = {
  "services/policy-anchor-log.js": "fbe294531b993ac464380b691419e3950af8a25fb68c09ebaa9216b657a033e8",
  "services/policy-ledger-anchor.js": "ef0d4664548c1c088582b044627aea70cabfe926b4e52496d36e996f5b3f8efa",
  "services/policy-runtime.js": "b330cc29c4832ea24a7ad68fe6097edf50355e74d75e7735350eb783c0cdf470",
  "commands/policy.js": "baba0aa8531a422fcd2001c7b5ae7ee607f174b1c77bc82f1419ab351f7352c3"
};
const COMPANIONS = {
  "security/dist/policy/index.js": "ebfeddbdaded910b338918052ca0a3ecc88603806d41faefa2db82fdd01faecf",
  "security/dist/policy/product-plane.js": "c31f945d647c14d0aaf43aee1d5e6768715dea642c88d59f283a6a8c58ae2ed5",
  "security/dist/policy/engine.js": "5f11ef7f0a6a60225a6a5a4a659af6ceaedc27f8ac7099dae9d290c8474145a8",
  "security/dist/policy/types.js": "21c2e29ddcd270620e4f362838491c2e89977da23ba56f0788cb44511b1c0f72",
  "security/dist/policy/evaluator.js": "7be80d0bfbf617c6881eb320e32b67c2735a7a2c8b340bd4d3ee1bd3d091f95c",
  "security/dist/policy/envelope.js": "91d7642d92643b1a0fb5e42d95afbc3bf84c122ed1ff9673d1d5a17b4239e29f",
  "security/dist/policy/canonical.js": "3cecc28e40acb04cae370164983ff82fcaaf1bbb95ebf6b6480487bbdf20237d",
  "cli/dist/src/services/policy-archive-scan.js": "9850b587e2e392bae479933373fe659f8aa35cbd922dd8a339c13f6ce3063954",
  "cli/dist/src/services/policy-ledger-record.js": "e67097531dc0dcf6e6f63063dc8981bf926727cd1b9094edebdb53154ad40ddd",
  "cli/dist/src/services/policy-ledger-audit.js": "2516b6a6d062d2ebc36150901d10b427732c4027f2be7861ad6c50ee24968f59",
  "cli/dist/src/mods/policy-projection.js": "02ce06e7e79e814837ef7859baa21dc96bd456932b56d87339e221c017b9a011",
  "security/dist/mcp-caller-identity.js": "78e0af9882dfbce45bad888d9a1e48c858d77948a8a6e99db05edb5f0185ded0"
};
