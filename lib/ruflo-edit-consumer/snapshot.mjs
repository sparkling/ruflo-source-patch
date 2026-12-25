import { execFileSync } from 'node:child_process';
import { constants, closeSync, fstatSync, lstatSync, openSync, readFileSync, realpathSync } from 'node:fs';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { digest, requireProof, sha } from './private.mjs';

// The edit and lesson commands must use the same reviewed executable.
// Never discover it from the project, PATH or the incoming hook event.
export function projectGit(platform = process.platform) {
  if (platform === 'darwin') return '/opt/homebrew/bin/git';
  if (platform === 'linux') return '/usr/bin/git';
  throw Error('unsupported Codex project platform');
}

function directory(path) {
  const stat = lstatSync(path, { bigint: true });
  requireProof(stat.isDirectory() && realpathSync(path) === path);
  return [path, String(stat.dev), String(stat.ino)];
}
export function project({ root, git }) {
  requireProof(isAbsolute(git) && realpathSync(root) === root);
  const { TMPDIR, TEMP, TMP } = process.env;
  const result = execFileSync(git, ['--no-optional-locks', 'rev-parse', '--path-format=absolute',
    '--show-toplevel', '--absolute-git-dir', '--git-common-dir', '--verify', 'HEAD^{commit}'], {
    cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'],
    env: { TMPDIR, TEMP, TMP, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', GIT_NO_LAZY_FETCH: '1' },
  });
  const [top, local, common, revision, end, ...extra] = result.split('\n');
  requireProof(top === root && end === '' && !extra.length && /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(revision));
  return digest([directory(root), directory(local), directory(common), revision]);
}

// Limit observation to a single local regular file or an absent final component.
// Replacements with identical bytes also invalidate earlier edit evidence.
export function localName(root, name) {
  requireProof(typeof name === 'string' && name.length <= 4096 && /^[\w./ @+-]+$/.test(name));
  const path = isAbsolute(name) ? relative(root, name) : name;
  requireProof(!path.startsWith('-') && (!isAbsolute(name) || resolve(root, path) === name));
  for (const part of path.split('/')) requireProof(part && part === part.trim() && !part.endsWith('.') &&
    !/^(?:\.git|\.swarm|\.env(?:\..*)?|\.ssh|\.aws|\.gnupg|\.codex)$/i.test(part));
  return path;
}
function file(root, name) {
  const parts = localName(root, name).split('/');
  const last = parts.pop();
  let parent = root;
  for (const part of parts) directory(parent = join(parent, part));
  const path = join(parent, last);
  const stat = lstatSync(path, { bigint: true, throwIfNoEntry: false });
  if (stat === undefined) return null;
  requireProof(stat.isFile() && stat.nlink === 1n && stat.size <= 8n * 1024n * 1024n && realpathSync(path) === path);
  const fd = openSync(path, constants.O_NOFOLLOW | constants.O_RDONLY | constants.O_NONBLOCK);
  try {
    const bytes = readFileSync(fd);
    const signature = s => [s.dev, s.ino, s.size, s.ctimeNs, s.mtimeNs, s.mode, s.nlink].join('-');
    requireProof(BigInt(bytes.length) === stat.size && signature(stat) === signature(fstatSync(fd, { bigint: true })) &&
      signature(stat) === signature(lstatSync(path, { bigint: true })) && realpathSync(path) === path);
    return digest([signature(stat), sha(bytes)]);
  } finally { closeSync(fd); }
}
export function snapshot({ root }, { operation, outcome, filePath, from }) {
  requireProof(['add','update','move','delete'].includes(operation) && (operation === 'move') === (from !== undefined));
  const target = file(root, filePath);
  const source = from === undefined ? null : file(root, from);
  if (from !== undefined) requireProof(localName(root, from).toLowerCase() !== localName(root, filePath).toLowerCase());
  if (outcome === 'succeeded') requireProof((operation === 'delete') === (target === null) && source === null);
  else requireProof(outcome === 'failed');
  return digest([target, source]);
}
