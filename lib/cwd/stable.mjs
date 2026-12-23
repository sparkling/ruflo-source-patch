// Complete immutable graphs, fixed external selectors, retained legacy dependencies.
// The native lock serializes writers, not imports. OLD publishers still require
// owner admission/settlement before the first transition to this implementation.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual as equal } from 'node:util';
import { STABLE_DIR, STABLE_LIB } from './paths.mjs';
import { withPatchMutationLock } from './state.mjs';
import { publishSource, writeIfChanged } from '../pristine.mjs';

const SOURCE_MANIFEST = path.join(STABLE_DIR, 'lib-source.json');
const GENERATIONS = path.join(STABLE_DIR, 'generations');
const SCHEMA = 'rsp-stable-generation/v1';
export const STABLE_ENTRYPOINTS = Object.freeze(['cwd/monitor-run.mjs', 'cwd/session-start.mjs',
  'cwd/notify.mjs', 'cwd/memory-fence-recovery.mjs']);
// These roots depend only on builtins. Only the reviewed, self-contained CJS
// preload has a qualified predecessor. Preserve the --require path and mode.
const PRELOAD = 'hook-failure-log/runtime.cjs';
const PRIOR_PRELOAD = '6809076aa47f06951fca98fd991e65a0d3ac2ac59a2c12270eabff7737bb81b8';
const RETAINED_EXTERNAL = {
  [PRELOAD]: '8193faa4ab992eeebc5a508daf41c76cd25cf37a088fe26a9dc175358e042196',
  'codex-hooks/codex-hook-adapter.mjs': '826d2d7113089396c8d27a01deeca3cf40eefb26570bfbed249a7a0501667e7f',
};
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const identity = st => Object.fromEntries(['dev', 'ino', 'uid', 'gid', 'mode', 'size', 'nlink', 'mtimeNs', 'ctimeNs']
  .map(key => [key, String(st[key])]));
function fail(message) { const error = Error(`Stable publication refused: ${message}`); error.code = 'RSP_STABLE_PUBLICATION'; throw error; }
function regular(file, retained = false) {
  const st = fs.lstatSync(file, { bigint: true });
  if (!st.isFile() || st.uid !== BigInt(process.getuid()) || st.nlink !== 1n || (!retained && (st.mode & 0o022n))
    || fs.realpathSync(file) !== file) fail(`unsafe file ${file}`);
  return st;
}
function directory(dir, create = false, retained = false) {
  if (create && !fs.existsSync(dir)) { directory(path.dirname(dir)); fs.mkdirSync(dir, { mode: 0o755 }); syncDir(path.dirname(dir)); }
  const st = fs.lstatSync(dir, { bigint: true });
  if (!st.isDirectory() || st.uid !== BigInt(process.getuid()) || (!retained && (st.mode & 0o022n))
    || fs.realpathSync(dir) !== dir) fail(`unsafe directory ${dir}`);
  return Object.fromEntries(['dev', 'ino', 'uid', 'gid', 'mode'].map(key => [key, String(st[key])]));
}
// Only these four selectors and the pinned preload may retain a 0775 chain inside the
// canonical private control root. This is not a general directory-write grant.
// Same-UID writer custody is still required; pathname checks do not exclude races.
function selectorParent(file, expected) {
  if (![...STABLE_ENTRYPOINTS, PRELOAD].some(name => file === path.join(STABLE_LIB, name))) fail(`unqualified selector ${file}`);
  const chain = [...new Set([STABLE_DIR, STABLE_LIB, path.dirname(file)])]
    .map(dir => ({ path: dir, identity: directory(dir, false, true) }));
  const mode = row => Number(BigInt(row.identity.mode) & 0o7777n);
  if (chain.some(row => mode(row) & 0o022)) {
    if (mode(chain[0]) !== 0o700) fail(`selector chain needs private 0700 control ${file}`);
    for (const row of chain) {
      if (((mode(row) & 0o022) && mode(row) !== 0o775) || row.identity.gid !== chain[0].identity.gid)
        fail(`unsafe selector parent chain ${row.path}`);
    }
  }
  if (expected && !equal(chain, expected)) fail(`selector parent changed ${file}`);
  if (chain[0].identity.dev !== chain.at(-1).identity.dev) fail(`selector stage crosses devices ${file}`);
  return chain;
}
function syncDir(dir) { const fd = fs.openSync(dir, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW); try { fs.fsyncSync(fd); } finally { fs.closeSync(fd); } }
function read(file, optional = false, retained = false) {
  let before;
  try { before = regular(file, retained); } catch (error) { if (optional && error.code === 'ENOENT') return null; throw error; }
  const fd = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
  try {
    if (!equal(identity(before), identity(fs.fstatSync(fd, { bigint: true }))) || fs.realpathSync(file) !== file) fail(`opened file changed ${file}`);
    const size = Number(before.size); if (!Number.isSafeInteger(size)) fail(`invalid file size ${file}`);
    const bytes = Buffer.alloc(size); let at = 0;
    while (at < size) { const n = fs.readSync(fd, bytes, at, Math.min(65536, size - at), at); if (!n) fail(`short read ${file}`); at += n; }
    if (!equal(identity(before), identity(fs.fstatSync(fd, { bigint: true })))
      || !equal(identity(before), identity(regular(file, retained)))) fail(`file changed ${file}`);
    return { bytes, identity: identity(before), sha256: hash(bytes), size, mode: Number(before.mode & 0o777n) };
  } finally { fs.closeSync(fd); }
}
// Observation may follow an existing parent-directory alias. This confers no
// publication grant: writers still require a canonical, private owned root.
function observeFile(file, optional = false, retained = false) {
  let before; try { before = fs.lstatSync(file, { bigint: true }); }
  catch (error) { if (optional && error.code === 'ENOENT') return null; throw error; }
  if (!before.isFile()) fail(`unsafe observation ${file}`);
  const physical = fs.realpathSync(file), result = read(physical, false, retained);
  if (!equal(identity(before), result.identity) || fs.realpathSync(file) !== physical
    || !equal(identity(fs.lstatSync(file, { bigint: true })), result.identity)) fail(`observation changed ${file}`);
  return result;
}
function tree(root, retained = false) {
  root = path.resolve(root); const rows = [], dirs = [];
  function walk(dir, relative) {
    const before = directory(dir, false, retained); dirs.push({ path: dir, identity: before });
    const names = fs.readdirSync(dir).sort();
    for (const name of names) {
      const file = path.join(dir, name), rel = relative ? `${relative}/${name}` : name;
      if (fs.lstatSync(file).isDirectory()) walk(file, rel); else rows.push({ name: rel, ...read(file, false, retained) });
    }
    if (!equal(directory(dir, false, retained), before) || !equal(fs.readdirSync(dir).sort(), names)) fail(`directory changed ${dir}`);
  }
  walk(root, ''); return { root, rows, dirs };
}
const content = rows => rows.map(({ name, sha256, size, mode }) => ({ name, sha256, size, mode }));
const directories = snapshot => snapshot.dirs.map(d => ({ name: path.relative(snapshot.root, d.path), mode: Number(BigInt(d.identity.mode) & 0o777n) }));
const custody = rows => rows.map(({ name, identity: id, sha256 }) => ({ name, identity: id, sha256 }));
function unchanged(snapshot) {
  const current = tree(snapshot.root);
  if (!equal(custody(current.rows), custody(snapshot.rows)) || !equal(current.dirs, snapshot.dirs)) fail(`source changed ${snapshot.root}`);
}
function record() {
  const file = observeFile(SOURCE_MANIFEST, true); if (!file) return null;
  let value; try { value = JSON.parse(file.bytes); } catch { fail('invalid provenance JSON'); }
  if (!value || typeof value.root !== 'string' || !path.isAbsolute(value.root)) fail('invalid provenance source');
  if (value.schema !== undefined && value.schema !== SCHEMA) fail('unknown provenance schema');
  if (value.schema === SCHEMA) {
    const digest = x => typeof x === 'string' && /^[a-f0-9]{64}$/.test(x);
    const name = x => typeof x === 'string' && x.length > 0 && !path.isAbsolute(x)
      && !x.split('/').some(part => !part || part === '.' || part === '..') && !x.includes('\0');
    const mode = x => Number.isInteger(x) && x >= 0 && x <= 0o777 && !(x & 0o022);
    if (!['prepared', 'complete'].includes(value.phase) || !digest(value.digest)
      || !(value.version === null || (typeof value.version === 'string' && /^\d+\.\d+\.\d+$/.test(value.version)))
      || !Number.isSafeInteger(value.memberChanges) || value.memberChanges < 0
      || value.generation !== path.join(GENERATIONS, value.digest) || !Array.isArray(value.members)
      || !value.members.length || !value.members.every(m => m && name(m.name) && digest(m.sha256) && mode(m.mode) && Number.isSafeInteger(m.size) && m.size >= 0)
      || new Set(value.members.map(m => m.name)).size !== value.members.length
      || !Array.isArray(value.directories) || value.directories[0]?.name !== ''
      || !value.directories.every(d => d && (d.name === '' || name(d.name)) && mode(d.mode))
      || new Set(value.directories.map(d => d.name)).size !== value.directories.length
      || !Array.isArray(value.selectors) || !Array.isArray(value.legacy) || !Array.isArray(value.legacyDirectories)
      || !equal(value.selectors.map(s => s?.name), STABLE_ENTRYPOINTS.filter(n => value.members.some(m => m.name === n)))
      || !(value.packageSha256 === null ? value.packageMode === null : digest(value.packageSha256) && mode(value.packageMode))
      || hash(JSON.stringify({ members: value.members, directories: value.directories,
        packageSha256: value.packageSha256, packageMode: value.packageMode })) !== value.digest) fail('invalid generation provenance');
  }
  return { value, file };
}
function atomic(file, bytes, expected, selectorBinding = null) {
  const parent = selectorBinding ? selectorParent(file, selectorBinding) : directory(path.dirname(file)), current = read(file, true);
  if (!equal(current?.identity ?? null, expected?.identity ?? null)
    || (current?.sha256 ?? null) !== (expected?.sha256 ?? null)) fail(`destination changed ${file}`);
  // Reuse native temp/fsync/rename and exact byte-preimage checks. Never truncate
  // the admitted destination. Qualified writer custody remains necessary.
  if (selectorBinding) {
    const check = () => {
      selectorParent(file, parent);
      if (!equal(read(file, true), current)) fail(`selector preimage changed ${file}`);
    };
    check();
    publishSource(file, bytes, {
      stageDir: STABLE_DIR, mode: current ? Number(BigInt(current.identity.mode) & 0o7777n) : undefined,
      beforePublish: check,
    });
    selectorParent(file, parent);
    syncDir(STABLE_DIR);
  } else {
    writeIfChanged(file, String(bytes), { expectedCurrent: current ? current.bytes.toString() : null });
    if (!equal(directory(path.dirname(file)), parent)) fail(`destination parent changed ${file}`);
  }
  syncDir(path.dirname(file));
  const after = read(file); if (!after.bytes.equals(Buffer.from(bytes))) fail(`publication readback ${file}`);
  return after;
}
function copyTree(snapshot, target) {
  for (const d of directories(snapshot)) {
    const dir = path.join(target, d.name); directory(dir, true); fs.chmodSync(dir, d.mode);
  }
  for (const row of snapshot.rows) {
    const file = path.join(target, row.name), parts = row.name.split('/'); parts.pop();
    let parent = target; for (const part of parts) { parent = path.join(parent, part); directory(parent, true); }
    const fd = fs.openSync(file, fs.constants.O_CREAT | fs.constants.O_EXCL | fs.constants.O_WRONLY | fs.constants.O_NOFOLLOW, row.mode);
    try { fs.writeFileSync(fd, row.bytes); fs.fchmodSync(fd, row.mode); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  }
  const copied = tree(target);
  if (!equal(content(copied.rows), content(snapshot.rows)) || !equal(directories(copied), directories(snapshot))) fail('staged library differs');
  for (const d of [...copied.dirs].reverse()) syncDir(d.path);
}
function selector(generation, name) { return `// ruflo-source-patch: immutable runtime generation\nexport * from ${JSON.stringify(pathToFileURL(path.join(generation, 'lib', name)).href)};\n`; }
function qualifyCut(snapshot, pkg) {
  const names = new Set(snapshot.rows.map(row => row.name));
  const selected = STABLE_ENTRYPOINTS.filter(name => names.has(name));
  if ((selected.length && selected.length !== STABLE_ENTRYPOINTS.length)
    || (pkg?.name === '@sparkleideas/ruflo-source-patch' && selected.length !== STABLE_ENTRYPOINTS.length)) fail('incomplete runtime entrypoint set');
  // Bounded compatibility check on a reviewed native package. This does not
  // prove arbitrary computed JavaScript imports safe; release review owns that.
  for (const row of snapshot.rows.filter(row => /\.[cm]?js$/.test(row.name))) {
    for (const m of row.bytes.toString().matchAll(/(?:from\s*|import\s*(?:\(\s*)?|require\s*\(\s*)(['"])(\.[^'"\n]+)\1/g)) {
      const target = path.posix.normalize(path.posix.join(path.posix.dirname(row.name), m[2]));
      if (selected.includes(target) || target === PRELOAD) fail(`internal selector dependency ${row.name} -> ${target}`);
    }
  }
  return selected;
}
function qualifyExternal(input, previous, published) {
  for (const [name, sha256] of Object.entries(RETAINED_EXTERNAL)) {
    const next = input.rows.find(row => row.name === name), old = previous?.rows.find(row => row.name === name);
    if (name === PRELOAD && next?.sha256 === sha256 && old?.sha256 === PRIOR_PRELOAD) {
      const prior = published?.members?.find(row => row.name === name);
      if (!published?.members || (prior?.mode === next.mode && prior.sha256 ===
          (published.phase === 'prepared' ? sha256 : PRIOR_PRELOAD))) continue;
    }
    if ((next && next.sha256 !== sha256) || (old && old.sha256 !== sha256)
      || (previous && Boolean(next) !== Boolean(old))
      || (published?.members && !equal(content(next ? [next] : []), published.members.filter(row => row.name === name)))) fail(`unselected external entry requires qualification ${name}`);
  }
}
function migratingPreload(value) {
  if (value?.phase !== 'prepared' || !value.members.some(m => m.name === PRELOAD && m.sha256 === RETAINED_EXTERNAL[PRELOAD])) return;
  return value.legacy.find(m => m.name === PRELOAD && m.sha256 === PRIOR_PRELOAD);
}
// A rename can advance ctime. Bind everything else to the durable prepared
// record while the publisher still holds the staged file open.
function preloadStage(stat) {
  const { ctimeNs, ...fixed } = identity(stat);
  return { ...fixed, birthtimeNs: String(stat.birthtimeNs) };
}
function preloadCustody(value, before, after) {
  if (after.sha256 !== RETAINED_EXTERNAL[PRELOAD] || after.identity.mode !== before.identity.mode)
    fail('preload body or mode changed');
  const file = path.join(STABLE_LIB, PRELOAD), stat = regular(file);
  if (!equal(identity(stat), after.identity) || !equal(value.preloadStage, preloadStage(stat)))
    fail('preload custody differs from prepared stage');
  syncDir(STABLE_DIR);
  syncDir(path.dirname(file));
  return value.legacy.map(row => row === before ? { name: PRELOAD, identity: after.identity, sha256: after.sha256 } : row);
}
function publishPreload(value, parents, recordStage) {
  const before = migratingPreload(value);
  if (!before) return value.legacy;
  if (!parents) fail('missing preload parent binding');
  const body = read(path.join(value.generation, 'lib', PRELOAD));
  if (body.sha256 !== RETAINED_EXTERNAL[PRELOAD]) fail('unqualified preload body');
  const file = path.join(STABLE_LIB, PRELOAD);
  function checkPreimage() {
    selectorParent(file, parents);
    const current = read(file);
    if (!equal(current.identity, before.identity) || current.sha256 !== before.sha256) fail('preload preimage changed');
    verifySelectors(value);
  }
  checkPreimage();
  publishSource(file, body.bytes, {
    // Like the selectors, keep unfinished stages outside the retained graph.
    // A hard exit skips cleanup. Every unexpected member must still fail verification.
    stageDir: STABLE_DIR,
    mode: Number(BigInt(before.identity.mode) & 0o7777n),
    bindStage(stat) { value.preloadStage = preloadStage(stat); recordStage(); },
    beforePublish: checkPreimage,
  });
  selectorParent(file, parents);
  return preloadCustody(value, before, read(file));
}
function verifyGeneration(value) {
  const snapshot = tree(path.join(value.generation, 'lib'));
  if (!equal(content(snapshot.rows), value.members) || !equal(directories(snapshot), value.directories)) fail('generation content changed');
  const pkg = read(path.join(value.generation, 'package.json'), true);
  if ((pkg?.sha256 ?? null) !== value.packageSha256 || (pkg?.mode ?? null) !== value.packageMode) fail('generation package metadata changed');
}
function verifyLegacy(value) {
  const snapshot = tree(STABLE_LIB, true), selected = value.selectors.map(s => s.name);
  const files = custody(snapshot.rows.filter(row => !selected.includes(row.name)));
  if (equal(files, value.legacy) && equal(snapshot.dirs, value.legacyDirectories)) return;
  // Darwin can renumber a volume on remount. Compare the complete old graph
  // with only that single device number translated. Never translate live checks.
  if (process.platform === 'darwin' && value.phase === 'complete') {
    const old = value.legacyDirectories[0]?.identity?.dev, current = directory(STABLE_DIR).dev;
    const translate = rows => rows.map(row => ({ ...row, identity: { ...row.identity, dev: current } }));
    if (typeof old === 'string' && /^[1-9]\d*$/.test(old) && old !== current
      && [...value.legacy, ...value.legacyDirectories].every(row => row.identity?.dev === old)
      && equal(files, translate(value.legacy)) && equal(snapshot.dirs, translate(value.legacyDirectories))) return;
  }
  fail('retained legacy graph changed');
}
function verifySelectors(value, allowPrevious = false) {
  for (const s of value.selectors) {
    if (!STABLE_ENTRYPOINTS.includes(s.name) || s.bytes !== selector(value.generation, s.name)) fail('invalid selector record');
    const current = read(path.join(STABLE_LIB, s.name), true);
    if (current?.bytes.toString() === s.bytes) continue;
    if (allowPrevious && (current?.sha256 ?? null) === s.beforeSha256 && equal(current?.identity ?? null, s.beforeIdentity)) continue;
    fail(`selector changed ${s.name}`);
  }
}

/** Original distributor root; loaded code uses its own immutable relative graph. */
export function syncedFrom() { const r = record()?.value; return r && fs.existsSync(r.root) ? r.root : null; }
export function syncedVersion() {
  const r = record()?.value;
  if (r?.schema && r.phase !== 'complete') fail('publication is incomplete; completed release identity is unavailable');
  return typeof r?.version === 'string' && /^\d+\.\d+\.\d+$/.test(r.version) ? r.version : null;
}
/** Complete published graph, distinct from entrypoints and retained dependencies. */
export function publishedLibRoot() {
  const r = record()?.value;
  if (!r?.schema) return STABLE_LIB;
  if (r.phase !== 'complete') fail('publication is incomplete');
  verifyGeneration(r); verifyLegacy(r); verifySelectors(r); return path.join(r.generation, 'lib');
}
export function sourceIsMutableCheckout(src = syncedFrom()) {
  if (!src) return false;
  let dir = path.resolve(src);
  while (dir !== path.parse(dir).root) { if (fs.existsSync(path.join(dir, '.git'))) return true; dir = path.dirname(dir); }
  return false;
}
export function stableLibSourceKind() {
  const r = record()?.value; if (r?.schema && r.phase !== 'complete') return 'incomplete';
  const src = syncedFrom(); return !src ? 'missing' : sourceIsMutableCheckout(src) ? 'mutable-checkout' : 'immutable';
}

export function syncLibFrom(src) {
  src = path.resolve(src);
  if (src === STABLE_LIB || src.startsWith(STABLE_LIB + path.sep)) fail('legacy graph is not a publication source');
  const input = tree(src);
  if (!input.rows.length) fail('empty source library');
  const packageInput = read(path.join(src, '..', 'package.json'), true);
  let pkg = null; if (packageInput) { try { pkg = JSON.parse(packageInput.bytes); } catch { fail('invalid source package JSON'); } }
  const selected = qualifyCut(input, pkg), members = content(input.rows), dirs = directories(input),
    packageSha256 = packageInput?.sha256 ?? null, packageMode = packageInput?.mode ?? null;
  const digest = hash(JSON.stringify({ members, directories: dirs, packageSha256, packageMode }));
  return withPatchMutationLock(() => {
    directory(STABLE_DIR);
    const selectorParents = new Map(), selectorFiles = new Map();
    if (fs.existsSync(STABLE_LIB)) for (const name of selected) {
      const file = path.join(STABLE_LIB, name);
      selectorParents.set(name, selectorParent(file)); selectorFiles.set(name, read(file, true));
    }
    // Known selector-parent/file refusals precede generation or provenance writes.
    unchanged(input);
    const previous = record();
    // Preserved legacy metadata is evidence, never a writable-source grant.
    const oldTree = fs.existsSync(STABLE_LIB) ? tree(STABLE_LIB, true) : null;
    if (oldTree) qualifyCut(oldTree);
    qualifyExternal(input, oldTree, previous?.value);
    const logger = oldTree?.rows.find(row => row.name === PRELOAD), interrupted = migratingPreload(previous?.value);
    let preloadParents;
    if (logger?.sha256 === PRIOR_PRELOAD || interrupted) {
      const file = path.join(STABLE_LIB, PRELOAD);
      preloadParents = selectorParent(file);
      if (!equal(read(file).identity, logger?.identity)) fail('preload preimage changed');
      // A legitimate rename can land only after every selector and the exact
      // staged identity were published. Bytes and mode alone prove neither.
      if (interrupted && logger.sha256 === RETAINED_EXTERNAL[PRELOAD]) {
        verifySelectors(previous.value);
        previous.value.legacy = preloadCustody(previous.value, interrupted, logger);
      }
    }
    if (previous?.value.schema) {
      verifyLegacy(previous.value); verifyGeneration(previous.value); verifySelectors(previous.value, previous.value.phase === 'prepared');
      if (src === path.join(previous.value.generation, 'lib')) {
        if (previous.value.phase !== 'complete') fail('loaded graph cannot complete a pending publication');
        return 0; // Preserve original distributor provenance.
      }
      if (src.startsWith(GENERATIONS + path.sep)) fail('retained generation is not the current distributor');
      if (previous.value.phase === 'complete' && previous.value.digest === digest && previous.value.root === src) return 0;
      if (previous.value.phase === 'prepared' && (previous.value.digest !== digest || previous.value.root !== src)) fail('another publication remains incomplete');
    }
    if (src.startsWith(GENERATIONS + path.sep)) fail('retained generation is not a publication source');
    directory(GENERATIONS, true);
    const generation = path.join(GENERATIONS, digest);
    const version = typeof pkg?.version === 'string' && /^\d+\.\d+\.\d+$/.test(pkg.version) ? pkg.version : null;
    if (!fs.existsSync(generation)) {
      const stage = fs.mkdtempSync(path.join(GENERATIONS, '.stage-'));
      try {
        copyTree(input, path.join(stage, 'lib'));
        if (packageInput) {
          const fd = fs.openSync(path.join(stage, 'package.json'), 'wx', packageInput.mode);
          try { fs.writeFileSync(fd, packageInput.bytes); fs.fchmodSync(fd, packageInput.mode); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
        }
        unchanged(input);
        if (!equal(read(path.join(src, '..', 'package.json'), true), packageInput)) fail('source package changed');
        syncDir(stage); fs.renameSync(stage, generation); syncDir(GENERATIONS);
      } finally { if (fs.existsSync(stage)) fs.rmSync(stage, { recursive: true }); }
    }
    verifyGeneration({ generation, members, directories: dirs, packageSha256, packageMode });
    const hadLegacy = fs.existsSync(STABLE_LIB);
    if (!hadLegacy) {
      const initial = fs.mkdtempSync(path.join(STABLE_DIR, '.initial-'));
      try { copyTree(input, path.join(initial, 'lib')); fs.renameSync(path.join(initial, 'lib'), STABLE_LIB); syncDir(STABLE_DIR); }
      finally { fs.rmSync(initial, { recursive: true }); }
    }
    directory(STABLE_LIB, false, true);
    const retained = tree(STABLE_LIB, true);
    if (preloadParents) {
      selectorParent(path.join(STABLE_LIB, PRELOAD), preloadParents);
      if (!equal(retained.rows.find(row => row.name === PRELOAD), logger)) fail('preload changed during staging');
    }
    const priorMembers = previous?.value.members ?? (hadLegacy ? content(retained.rows) : []);
    const changed = [...new Set([...members, ...priorMembers].map(row => row.name))]
      .filter(name => !equal(members.find(row => row.name === name), priorMembers.find(row => row.name === name))).length;
    const selectors = selected.map(name => {
      const file = path.join(STABLE_LIB, name);
      selectorParents.set(name, selectorParent(file, selectorParents.get(name)));
      const current = read(file, true);
      if (selectorFiles.has(name) && !equal(current, selectorFiles.get(name))) fail(`selector preimage changed before publication ${name}`);
      return { name, bytes: selector(generation, name), beforeSha256: current?.sha256 ?? null, beforeIdentity: current?.identity ?? null };
    });
    const next = previous?.value.schema && previous.value.phase === 'prepared' ? previous.value : {
      schema: SCHEMA, phase: 'prepared', root: src, version, at: new Date().toISOString(), generation, digest,
      members, directories: dirs, packageSha256, packageMode, selectors,
      legacy: custody(retained.rows.filter(row => !selected.includes(row.name))), legacyDirectories: retained.dirs, memberChanges: changed,
      previousSha256: previous?.file.sha256 ?? null,
    };
    let provenance = previous?.file ?? null;
    if (previous && previous.value.phase !== 'prepared') {
      const archive = path.join(GENERATIONS, `provenance-${previous.file.sha256}.json`), existing = read(archive, true);
      if (existing && !existing.bytes.equals(previous.file.bytes)) fail('provenance archive differs');
      if (!existing) atomic(archive, previous.file.bytes, null);
    }
    if (!previous?.value.schema || previous.value.phase !== 'prepared') provenance = atomic(SOURCE_MANIFEST, JSON.stringify(next) + '\n', provenance);
    verifyLegacy(next); verifyGeneration(next); verifySelectors(next, true);
    for (const s of next.selectors) {
      verifyGeneration(next); verifyLegacy(next);
      const file = path.join(STABLE_LIB, s.name), current = read(file, true);
      if (current?.bytes.toString() === s.bytes) continue;
      if ((current?.sha256 ?? null) !== s.beforeSha256 || !equal(current?.identity ?? null, s.beforeIdentity)) fail(`selector preimage changed ${s.name}`);
      const parents = selectorParents.get(s.name); if (!parents) fail(`unqualified selector ${file}`);
      atomic(file, s.bytes, current, parents);
    }
    unchanged(input);
    if (!equal(read(path.join(src, '..', 'package.json'), true), packageInput)) fail('source package changed');
    verifyGeneration(next); verifyLegacy(next); verifySelectors(next);
    const legacy = publishPreload(next, preloadParents, () => {
      provenance = atomic(SOURCE_MANIFEST, JSON.stringify(next) + '\n', provenance);
    });
    const complete = { ...next, legacy, phase: 'complete', completedAt: new Date().toISOString() };
    delete complete.preloadStage;
    verifyLegacy(complete); verifySelectors(complete);
    atomic(SOURCE_MANIFEST, JSON.stringify(complete) + '\n', provenance);
    return next.memberChanges;
  });
}

export function stableLibDrift() {
  const r = record()?.value, src = syncedFrom();
  if (r?.schema) {
    if (r.phase !== 'complete') return ['publication:incomplete'];
    try { verifyGeneration(r); verifyLegacy(r); verifySelectors(r); } catch (error) { return [error.message]; }
    if (!src || sourceIsMutableCheckout(src)) return null;
    try {
      const snapshot = tree(src), actual = content(snapshot.rows);
      const differences = [...new Set([...actual, ...r.members].map(x => x.name))]
        .filter(name => !equal(actual.find(x => x.name === name), r.members.find(x => x.name === name)));
      if (!equal(directories(snapshot), r.directories)) differences.push('publication:directories');
      const pkg = read(path.join(src, '..', 'package.json'), true);
      if ((pkg?.sha256 ?? null) !== r.packageSha256 || (pkg?.mode ?? null) !== r.packageMode) differences.push('publication:package');
      return differences;
    } catch (error) { return [error.message]; }
  }
  if (!src || sourceIsMutableCheckout(src) || !fs.existsSync(STABLE_LIB)) return null;
  const stale = [];
  for (const row of tree(src).rows) { try { if (observeFile(path.join(STABLE_LIB, row.name), false, true).sha256 !== row.sha256) stale.push(row.name); } catch { stale.push(row.name); } }
  return stale;
}

// No native reader-retirement proof exists. Never infer safe graph GC from a
// newer package's membership. Validate active publication; retain legacy bytes.
export function pruneStaleModules() { publishedLibRoot(); return []; }
export function healStableLib() {
  const r = record()?.value;
  if (r?.schema && r.phase !== 'complete') fail('incomplete publication needs explicit exact-source reconciliation');
  const src = syncedFrom(); if (!src) return { healed: 0 };
  if (sourceIsMutableCheckout(src)) return { healed: 0, skipped: 'mutable-checkout' };
  return { healed: syncLibFrom(src) };
}
