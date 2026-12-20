// Atomic installed-source patch for stuinfla/ruvnet-brain#102 and #103.
// Native activation remains authoritative: discover active.json first, then patch only executable
// bytes in that selected generation, matching host copies, and the native persistent MCP shell.

import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { discover as discoverBrain, surfaceFiles } from './discovery.mjs';
import { NAME as decisionName, PATCH_MARKER as decisionMarker } from '../brain-decision-mcp/patcher.mjs';
import { PATCH_MARKER, isPatched, patchShim, reverseShim } from './transforms.mjs';
import { composeServer, hasServerOwner, serverTargets, knownServerComposition, preflightServerDependencies } from './shared-server.mjs';
import { withDiscoveryObservation } from '../composition-proof.mjs';
import { assertSourceMutations } from '../protected-source-maintenance.mjs';

export { PATCH_MARKER } from './transforms.mjs';
export const discover = (options = {}) => discoverBrain({ ...options, includeRegisteredMcp: true, includePublishers: true,
  companionMarker: serverTargets().includes(decisionName) ? decisionMarker : null });

const here = path.dirname(fileURLToPath(import.meta.url));
const runtimeRoot = path.join(here, 'runtime');
const ADDITIVES = Object.freeze({
  'scripts/managed-memory-policy.mjs': { source: 'managed-memory-policy.mjs', mode: 0o644 },
  'scripts/managed-memory-gate.mjs': { source: 'managed-memory-gate.mjs', mode: 0o755 },
  'mcp/managed-memory-diagnostic.mjs': { source: 'managed-memory-diagnostic.mjs', mode: 0o644 },
});

function bodyFor(relative) {
  const spec = ADDITIVES[relative];
  if (!spec) throw new Error(`unknown additive artifact ${relative}`);
  const body = fs.readFileSync(path.join(runtimeRoot, spec.source), 'utf8');
  if (!body.includes(PATCH_MARKER)) throw new Error(`packaged ${spec.source} has no ownership marker`);
  return { body, mode: spec.mode };
}

function safePath(root, file, { allowMissing = false } = {}) {
  const rootStat = fs.lstatSync(root);
  if (!rootStat.isDirectory() || rootStat.isSymbolicLink()) {
    throw new Error(`Brain surface root is not a regular directory: ${root}`);
  }
  const relative = path.relative(root, file);
  if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) {
    throw new Error(`target escapes Brain surface: ${file}`);
  }
  let cursor = root;
  for (const part of relative.split(path.sep)) {
    cursor = path.join(cursor, part);
    if (!fs.existsSync(cursor)) {
      if (allowMissing) return;
      throw new Error(`required file is missing: ${cursor}`);
    }
    const stat = fs.lstatSync(cursor);
    if (stat.isSymbolicLink()) throw new Error(`refusing symlinked Brain path: ${cursor}`);
    if (cursor !== file && !stat.isDirectory()) throw new Error(`Brain path parent is not a directory: ${cursor}`);
  }
}

function readRegular(root, file) {
  safePath(root, file);
  const stat = fs.lstatSync(file);
  if (!stat.isFile() || stat.size === 0) throw new Error(`required file is empty or not regular: ${file}`);
  return { body: fs.readFileSync(file, 'utf8'), mode: stat.mode & 0o7777 };
}

const isShared = spec => ['mcp', 'shim', 'hijack'].includes(spec.id);

function transformed(spec, pristine, file) {
  if (isShared(spec)) {
    const composed = composeServer(pristine, file);
    if (!isPatched(spec.id, composed)) throw new Error(`${file}: composed native boundary anchors incomplete`);
    return composed;
  }
  const result = spec.patch(pristine);
  const editCounts = Array.isArray(spec.edits) ? spec.edits : [spec.edits];
  if (result.missing.length || !editCounts.includes(result.applied.length)) {
    throw new Error(`${file}: exact patch anchors incomplete (${result.missing.join(', ') || `${result.applied.length}/${editCounts.join('|')}`})`);
  }
  if (!isPatched(spec.id, result.next)) throw new Error(`${file}: transformed bytes failed the patch recognizer`);
  return result.next;
}

function operation(file, expected, desired, mode, label, component = true) {
  return { file, expected, desired, mode, label, component };
}

function planDecisionCompanions(dependencies) {
  const unique = new Map(), operations = [];
  for (const row of dependencies) {
    if (unique.has(row.file) && JSON.stringify(unique.get(row.file)) !== JSON.stringify(row))
      throw new Error(`${row.file}: inconsistent selected decision companion`);
    unique.set(row.file, row);
  }
  for (const row of unique.values()) {
    const root = path.dirname(path.dirname(row.file));
    const current = readRegular(root, row.file), backup = row.file + '.rsp-backup';
    if (current.body !== row.current) throw new Error(`${row.file}: companion changed during preflight`);
    safePath(root, backup, { allowMissing: true });
    if (fs.existsSync(backup)) {
      if (readRegular(root, backup).body !== row.pristine)
        throw new Error(`${backup}: decision companion pristine does not match its exact projection`);
    } else if (row.next !== row.current) {
      operations.push(operation(backup, null, row.pristine, current.mode, 'decision companion pristine', false));
    }
    if (current.body !== row.next)
      operations.push(operation(row.file, current.body, row.next, current.mode, 'selected decision companion'));
  }
  return { operations, components: unique.size };
}

function planApplySurface(surface) {
  const operations = [];
  const logs = [];
  let components = 0;
  const { vendor, additive } = surfaceFiles(surface);

  for (const spec of vendor) {
    components++;
    const file = path.join(surface.root, spec.relative);
    const current = readRegular(surface.root, file);
    const backup = `${file}.rsp-backup`;
    safePath(surface.root, backup, { allowMissing: true });
    if (fs.existsSync(backup)) {
      const saved = readRegular(surface.root, backup);
      // v4.46.88's missing shim claimant could rebaseline the boundary-only bytes.
      // Repair only that exact reversible composition, retaining the old backup.
      if (spec.id === 'shim' && saved.body.includes(PATCH_MARKER)) {
        const pristine = reverseShim(saved.body);
        if (pristine.includes('ruflo-source-patch') || patchShim(pristine).next !== saved.body
          || !knownServerComposition(pristine, current.body, file)) {
          throw new Error(`${backup}: cannot prove the legacy shim backup composition`);
        }
        const archive = `${backup}.boundary-legacy`;
        safePath(surface.root, archive, { allowMissing: true });
        if (fs.existsSync(archive)) {
          if (readRegular(surface.root, archive).body !== saved.body) throw new Error(`${archive}: preservation collision`);
        } else operations.push(operation(archive, null, saved.body, saved.mode, 'preserve legacy shim backup', false));
        operations.push(operation(backup, saved.body, pristine, saved.mode, 'restore proven shim pristine', false));
        saved.body = pristine;
        logs.push(`recovered exact shim pristine; retained ${archive}`);
      }
      if (saved.body.includes(isShared(spec) ? 'ruflo-source-patch' : PATCH_MARKER)) throw new Error(`${backup}: pristine backup contains the patch marker`);
      const expected = transformed(spec, saved.body, file);
      if (current.body === expected) continue;
      if (current.body === saved.body || (isShared(spec) && knownServerComposition(saved.body, current.body, file))) {
        operations.push(operation(file, current.body, expected, current.mode, `${surface.label}: ${spec.relative}`));
        continue;
      }
      if (current.body.includes(isShared(spec) ? 'ruflo-source-patch' : PATCH_MARKER) || isPatched(spec.id, current.body) || (isShared(spec) && hasServerOwner(current.body))) {
        throw new Error(`${file}: patched-looking live bytes do not derive from their pristine backup`);
      }
      const rebased = transformed(spec, current.body, file);
      operations.push(operation(backup, saved.body, current.body, current.mode,
        `${surface.label}: re-baseline ${spec.relative}`, false));
      operations.push(operation(file, current.body, rebased, current.mode, `${surface.label}: ${spec.relative}`));
      logs.push(`re-baselined ${file} from a completed native/external replacement`);
      continue;
    }
    if (current.body.includes(isShared(spec) ? 'ruflo-source-patch' : PATCH_MARKER) || isPatched(spec.id, current.body) || (isShared(spec) && hasServerOwner(current.body))) {
      throw new Error(`${file}: patch marker exists without a pristine backup`);
    }
    const desired = transformed(spec, current.body, file);
    operations.push(operation(backup, null, current.body, current.mode,
      `${surface.label}: pristine ${spec.relative}`, false));
    operations.push(operation(file, current.body, desired, current.mode, `${surface.label}: ${spec.relative}`));
  }

  for (const relative of additive) {
    components++;
    const file = path.join(surface.root, relative);
    safePath(surface.root, file, { allowMissing: true });
    const desired = bodyFor(relative);
    if (!fs.existsSync(file)) {
      operations.push(operation(file, null, desired.body, desired.mode, `${surface.label}: ${relative}`));
      continue;
    }
    const current = readRegular(surface.root, file);
    if (current.body === desired.body && current.mode === desired.mode) continue;
    if (!current.body.includes(PATCH_MARKER)) {
      throw new Error(`${file}: additive path is already owned by non-patch bytes`);
    }
    operations.push(operation(file, current.body, desired.body, desired.mode, `${surface.label}: ${relative}`));
  }
  return { operations, logs, components };
}

function planRestoreSurface(surface) {
  const operations = [];
  const logs = [];
  let components = 0;
  const { vendor, additive } = surfaceFiles(surface);
  for (const spec of vendor) {
    components++;
    const file = path.join(surface.root, spec.relative);
    const current = readRegular(surface.root, file);
    const backup = `${file}.rsp-backup`;
    safePath(surface.root, backup, { allowMissing: true });
    if (!fs.existsSync(backup)) {
      if (current.body.includes(PATCH_MARKER) || isPatched(spec.id, current.body)) {
        throw new Error(`${file}: patched bytes remain but the pristine backup is missing`);
      }
      continue;
    }
    const saved = readRegular(surface.root, backup);
    if (saved.body.includes(isShared(spec) ? 'ruflo-source-patch' : PATCH_MARKER)) throw new Error(`${backup}: pristine backup contains the patch marker`);
    const expected = transformed(spec, saved.body, file);
    const desired = isShared(spec) ? composeServer(saved.body, file, false) : saved.body;
    const keepBackup = isShared(spec) && serverTargets(false).length > 0 && desired !== saved.body;
    if (current.body === desired && keepBackup) {
      logs.push(`preserved remaining shared owner ${file}`);
      continue;
    }
    if (current.body === expected || (isShared(spec) && knownServerComposition(saved.body, current.body, file))) {
      operations.push(operation(file, current.body, desired, saved.mode, `${surface.label}: restore ${spec.relative}`));
      if (!keepBackup) operations.push(operation(backup, saved.body, null, null, `${surface.label}: remove backup`, false));
    } else if (current.body === saved.body) {
      operations.push(operation(backup, saved.body, null, null, `${surface.label}: remove stale backup`, false));
    } else if (current.body.includes(isShared(spec) ? 'ruflo-source-patch' : PATCH_MARKER) || isPatched(spec.id, current.body) || (isShared(spec) && hasServerOwner(current.body))) {
      throw new Error(`${file}: patched-looking live bytes are not the exact owned transform`);
    } else {
      operations.push(operation(backup, saved.body, null, null, `${surface.label}: discard stale backup`, false));
      logs.push(`preserved external replacement ${file}; removed only its stale patch backup`);
    }
  }

  for (const relative of additive) {
    components++;
    const file = path.join(surface.root, relative);
    safePath(surface.root, file, { allowMissing: true });
    if (!fs.existsSync(file)) continue;
    const current = readRegular(surface.root, file);
    if (!current.body.includes(PATCH_MARKER)) {
      logs.push(`preserved non-patch additive path ${file}`);
      continue;
    }
    operations.push(operation(file, current.body, null, null, `${surface.label}: remove ${relative}`));
  }
  return { operations, logs, components };
}

function currentBody(file) {
  try { return fs.readFileSync(file, 'utf8'); }
  catch (error) { if (error?.code === 'ENOENT') return null; throw error; }
}

function atomicWrite(file, body, mode) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = path.join(path.dirname(file), `.${path.basename(file)}.rsp-tmp-${process.pid}-${randomUUID()}`);
  let fd;
  try {
    fd = fs.openSync(tmp, 'wx', mode ?? 0o644);
    fs.writeFileSync(fd, body);
    if (mode !== null && mode !== undefined) fs.fchmodSync(fd, mode);
    fs.fsyncSync(fd);
    fs.closeSync(fd); fd = undefined;
    fs.renameSync(tmp, file);
  } finally {
    if (fd !== undefined) { try { fs.closeSync(fd); } catch {} }
    try { fs.rmSync(tmp, { force: true }); } catch {}
  }
}

function execute(operations) {
  assertSourceMutations(operations.map(op => op.file));
  for (const op of operations) {
    if (currentBody(op.file) !== op.expected) {
      throw new Error(`concurrent native/update change detected before write: ${op.file}`);
    }
  }
  const snapshots = new Map();
  try {
    for (const op of operations) {
      if (!snapshots.has(op.file)) {
        snapshots.set(op.file, fs.existsSync(op.file)
          ? { body: fs.readFileSync(op.file, 'utf8'), mode: fs.statSync(op.file).mode & 0o7777 }
          : null);
      }
      if (op.desired === null) fs.rmSync(op.file, { force: true });
      else atomicWrite(op.file, op.desired, op.mode);
    }
    for (const op of operations) {
      if (currentBody(op.file) !== op.desired) throw new Error(`post-write verification failed: ${op.file}`);
    }
  } catch (error) {
    const rollbackErrors = [];
    for (const [file, before] of [...snapshots].reverse()) {
      try {
        if (before === null) fs.rmSync(file, { force: true });
        else atomicWrite(file, before.body, before.mode);
      } catch (rollback) { rollbackErrors.push(`${file}: ${rollback.message}`); }
    }
    if (rollbackErrors.length) {
      throw new Error(`${error.message}; ROLLBACK INCOMPLETE: ${rollbackErrors.join('; ')}`);
    }
    throw error;
  }
}

function runPlan(kind) {
  const result = {
    patched: 0, unchanged: 0, restored: 0, incomplete: 0, errors: 0, log: [],
  };
  let surfaces;
  try { surfaces = discover({ includeOwned: true }); }
  catch (error) {
    result.incomplete++;
    result.log.push(`INCOMPLETE ${error.message}`);
    return result;
  }
  const plans = [];
  try {
    withDiscoveryObservation(() => {
    const dependencies = [];
    for (const surface of surfaces) {
      const plan = kind === 'apply' ? planApplySurface(surface) : planRestoreSurface(surface);
      if (kind === 'apply') {
        const server = path.join(surface.root, 'mcp/server.mjs');
        const planned = plan.operations.find(op => op.file === server)?.desired;
        dependencies.push(...preflightServerDependencies(surface, planned ?? readRegular(surface.root, server).body));
      }
      plans.push(plan);
      result.log.push(...plan.logs);
    }
    if (kind === 'apply') plans.unshift(planDecisionCompanions(dependencies));
    });
  } catch (error) {
    result.incomplete++;
    result.log.push(`INCOMPLETE — NOTHING WRITTEN: ${error.message}`);
    return result;
  }
  // Install companions before publishing servers; withdraw servers before
  // deleting helpers. Reverse rollback preserves the same dependency boundary.
  const operations = plans.flatMap((plan) => plan.operations)
    .sort((a, b) => (kind === 'apply' ? 1 : -1)
      * (Number(a.file.endsWith('/mcp/server.mjs')) - Number(b.file.endsWith('/mcp/server.mjs'))));
  try { execute(operations); }
  catch (error) {
    result.errors++;
    result.log.push(`error — transaction rolled back: ${error.message}`);
    return result;
  }
  const changedComponents = operations.filter((op) => op.component).length;
  const components = plans.reduce((sum, plan) => sum + plan.components, 0);
  if (kind === 'apply') result.patched = changedComponents;
  else result.restored = changedComponents;
  result.unchanged = Math.max(0, components - changedComponents);
  for (const op of operations.filter((item) => item.component)) result.log.push(`${kind === 'apply' ? 'patched' : 'restored'} ${op.file}`);
  return result;
}

export const apply = () => runPlan('apply');
export const restore = () => runPlan('restore');

// The composer may update the shared server only after the full boundary
// transaction's other members are complete. This preflight never writes.
export function composerPreflight() {
  try {
    return withDiscoveryObservation(() => {
    const dependencies = [];
    const plans = discover({ includeOwned: true }).map(surface => {
      const plan = planApplySurface(surface), server = path.join(surface.root, 'mcp/server.mjs');
      const planned = plan.operations.find(op => op.file === server)?.desired;
      dependencies.push(...preflightServerDependencies(surface, planned ?? readRegular(surface.root, server).body));
      return plan;
    });
    plans.push(planDecisionCompanions(dependencies));
    const pending = plans.flatMap(plan => plan.operations).filter(op => !['/mcp/server.mjs', '/mcp/server.mjs.rsp-backup', '/scripts/hook-shim.mjs', '/scripts/hook-shim.mjs.rsp-backup', '/scripts/hijack-ruvnet.sh', '/scripts/hijack-ruvnet.sh.rsp-backup'].some(suffix => op.file.endsWith(suffix)));
    return { ok: pending.length === 0, errors: pending.map(op => `${op.file}: complete the native boundary transaction before composing the shared server`) };
    });
  } catch (error) { return { ok: false, errors: [error.message] }; }
}

export function status() {
  const out = { files: 0, patched: 0, log: [] };
  let surfaces;
  try { surfaces = discover({ includeOwned: true }); }
  catch (error) { out.files = 6; out.log.push(`not-patched ${error.message}`); return out; }
  for (const surface of surfaces) {
    const { vendor, additive } = surfaceFiles(surface);
    for (const spec of vendor) {
      out.files++;
      const file = path.join(surface.root, spec.relative);
      try {
        const saved = readRegular(surface.root, `${file}.rsp-backup`).body;
        const current = readRegular(surface.root, file).body;
        if (transformed(spec, saved, file) === current) out.patched++;
        else out.log.push(`not-patched ${file}`);
      } catch { out.log.push(`not-patched ${file}`); }
    }
    for (const relative of additive) {
      out.files++;
      const file = path.join(surface.root, relative);
      try {
        const desired = bodyFor(relative);
        const current = readRegular(surface.root, file);
        if (current.body === desired.body && current.mode === desired.mode) out.patched++;
        else out.log.push(`not-patched ${file}`);
      } catch { out.log.push(`not-patched ${file}`); }
    }
  }
  return out;
}
