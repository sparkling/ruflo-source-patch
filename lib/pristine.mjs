// Pristine-backup handling, shared by the plugin patchers.
//
// THE BUG THIS EXISTS TO PREVENT. The naive rule — "if a .rsp-backup exists, it IS the
// pristine file" — is wrong the moment upstream replaces the target in place. We then
// rebuild from a STALE pristine and write it over the new file, silently reverting the
// update. And because the monitor re-applies on a timer, it would do so every few minutes:
// a watchdog turned into a downgrade machine.
//
// It is not hypothetical. The plugin CACHE path is versioned
// (cache/ruflo/ruflo-adr/<version>/…), so an update lands in a fresh directory with no
// backup and re-baselines naturally. But the MARKETPLACE path is not:
//
//   ~/.claude/plugins/marketplaces/ruflo/plugins/ruflo-adr/scripts/import.mjs
//
// A `/plugin update` rewrites that file in place. Reproduced: injected an upstream change,
// ran one monitor tick, and the change was gone.
//
// THE RULE. A file on disk can only be in one of three states, and each has one answer:
//
//   1. current === patch(backup)   -> already ours, up to date. Nothing to do.
//   2. current === backup          -> pristine on disk. Apply.
//   3. neither                     -> UPSTREAM CHANGED IT. The backup is stale; re-baseline
//                                     from what is on disk now, then apply to that.
//
// Case 3 is the whole point. We never assume our backup outranks reality — reality wins,
// and our patches are re-derived on top of it. If the new upstream file no longer matches
// our anchors, the patcher reports INCOMPLETE rather than pretending, which is exactly the
// signal you want: upstream moved, come look.

import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { guardBundleWrite } from './cwd/codex-bundle-guard.mjs';

export const backupOf = (file) => `${file}.rsp-backup`;

/**
 * Restore a file from its backup — but only when the caller can prove the live bytes are one of
 * our known patch compositions of that backup.
 *
 * The UNINSTALL path bypasses every guard in resolvePristine(), because it doesn't need a pristine:
 * it used to copy the backup back unconditionally. That made TWO destructive cases possible:
 *
 *   1. an empty backup truncated the live file to zero bytes; and
 *   2. an in-place upstream update left a stale, non-empty backup beside NEW fixed bytes, and
 *      uninstall/retirement copied the OLD vendor file over the replacement.
 *
 * `isKnownPatched(pristine, current)` is the proof boundary. If it says false and the current file
 * does not carry this removed target's patch (`hasPatch(current)`), reality outranks the snapshot:
 * preserve current and discard the stale backup. If the current file DOES still carry the patch
 * but cannot be reproduced from the backup, preserve both and report `unresolved`; guessing either
 * way would lose bytes.
 */
export function restoreFromBackup(file, { isKnownPatched, hasPatch } = {}) {
  const backup = backupOf(file);
  const backupExists = fs.existsSync(backup);
  let current, source;
  try {
    source = fs.lstatSync(file, { bigint: true });
    current = fs.readFileSync(file, 'utf8');
  } catch (err) {
    if (err?.code !== 'ENOENT') throw err;
    // Missing can mean an upstream deletion, but it is also a normal instant during an in-place
    // plugin extraction. Preserve any recovery bytes and keep desired state until a later tick can
    // classify the completed installation; absence is not proof that cleanup succeeded.
    return {
      restored: false,
      preserved: true,
      missingCurrent: true,
      unresolved: true,
      reason: `live file is missing${backupExists ? '; kept its pristine backup' : ' and no pristine backup exists'}`,
    };
  }
  const patched = typeof hasPatch === 'function' && hasPatch(current);

  if (!backupExists) {
    if (current.length === 0) {
      return {
        restored: false,
        unresolved: true,
        reason: 'live file is empty and no pristine backup exists',
      };
    }
    return patched
      ? { restored: false, unresolved: true, reason: 'patched bytes remain but the pristine backup is missing' }
      : { restored: false, alreadyClean: true };
  }

  guardBundleWrite(backup);
  if (fs.statSync(backup).size === 0) {
    fs.rmSync(backup, { force: true });
    return current.length === 0 || patched
      ? { restored: false, poisoned: true, unresolved: true, reason: 'live bytes or their pristine backup are empty; restoration cannot be proven' }
      : { restored: false, poisoned: true, preserved: true };
  }

  const baseline = fs.lstatSync(backup, { bigint: true });
  const savedBytes = fs.readFileSync(backup);
  const saved = savedBytes.toString('utf8');
  if (current.length === 0) {
    return {
      restored: false,
      preserved: true,
      unresolved: true,
      reason: 'live file is empty; kept the valid pristine backup and refused to overwrite a possible in-progress update',
    };
  }
  if (current === saved || (typeof isKnownPatched === 'function' && isKnownPatched(saved, current))) {
    try {
      restoreVerifiedText(file, { current, source, saved: savedBytes, baseline, removeBackup: true });
    } catch (err) {
      if (err?.code !== 'RSP_CONCURRENT_CHANGE') throw err;
      return {
        restored: false,
        preserved: true,
        unresolved: true,
        reason: 'live source, stage or backup changed after provenance proof',
      };
    }
    return current === saved ? { restored: true, alreadyClean: true } : { restored: true };
  }

  if (patched) {
    return {
      restored: false,
      preserved: true,
      unresolved: true,
      reason: 'live bytes carry the patch but are not a known composition of the pristine backup',
    };
  }

  // Neither pristine nor one of our derivations: an external writer replaced the file in place.
  // Preserve those bytes and remove the stale snapshot so a later uninstall cannot resurrect it.
  fs.rmSync(backup, { force: true });
  return { restored: false, preserved: true, staleBackupRemoved: true };
}

/** Atomic write, and only when the bytes actually differ. */
export function writeIfChanged(file, next, { expectedCurrent } = {}) {
  let current;
  let currentMode = null;
  try { current = fs.readFileSync(file, 'utf8'); } catch { current = null; }
  try { currentMode = fs.statSync(file).mode & 0o7777; } catch { /* new file */ }
  if (expectedCurrent !== undefined && current !== expectedCurrent) throw concurrentChange(file);
  if (current === next) return false;
  return publishSource(file, next, { mode: currentMode ?? undefined, beforePublish() {
    if (expectedCurrent === undefined) return;
    let latest;
    try { latest = fs.readFileSync(file, 'utf8'); }
    catch (error) { if (error.code !== 'ENOENT') throw error; latest = null; }
    if (latest !== expectedCurrent) throw concurrentChange(file);
  } });
}

function concurrentChange(file) {
  return Object.assign(Error(`concurrent change detected for ${file}`), { code: 'RSP_CONCURRENT_CHANGE' });
}

// Match the entries read for the caller's proof, then keep the published inode
// open through the last comparison. Only plugin restoration consumes its backup.
export function restoreVerifiedText(file, { current, source, saved, baseline, removeBackup = false }) {
  const backup = backupOf(file);
  const mode = Number(source.mode & 0o7777n);
  function verify(name, expected, bytes, published = false) {
    const entry = fs.lstatSync(name, { bigint: true, throwIfNoEntry: false });
    if (!entry?.isFile() || entry.nlink !== 1n || entry.dev !== expected.dev || entry.ino !== expected.ino
      || (published ? Number(entry.mode & 0o7777n) !== mode : entry.ctimeNs !== expected.ctimeNs)
      || !fs.readFileSync(name).equals(bytes)) throw concurrentChange(name);
    const last = fs.lstatSync(name, { bigint: true, throwIfNoEntry: false });
    if (!last || last.dev !== entry.dev || last.ino !== entry.ino || last.ctimeNs !== entry.ctimeNs)
      throw concurrentChange(name);
  }
  function finish(published) {
    if (removeBackup) guardBundleWrite(backup);
    verify(file, published || source, saved, Boolean(published));
    verify(backup, baseline, saved);
    if (removeBackup) fs.rmSync(backup);
  }
  const original = Buffer.from(current);
  if (original.equals(saved)) return finish();
  publishSource(file, saved, { mode, beforePublish() {
    verify(backup, baseline, saved);
    verify(file, source, original);
  }, afterPublish: finish });
}

// Read by position on the held descriptor. Limit the comparison buffer even
// when a caller is restoring a large binary backup or the file has grown.
function matchesBytes(fd, expected) {
  const block = Buffer.allocUnsafe(Math.min(expected.length, 65536));
  for (let offset = 0; offset < expected.length;) {
    const n = fs.readSync(fd, block, 0, Math.min(block.length, expected.length - offset), offset);
    if (!n || !block.subarray(0, n).equals(expected.subarray(offset, offset + n))) return false;
    offset += n;
  }
  return true;
}

// Both CLI and plugin writers own only the file they created. A previous
// process may have left a stage behind, and a pathname can be reused.
export function publishSource(file, next, { mode, bindStage, beforePublish, afterPublish, stageDir = path.dirname(file) }) {
  guardBundleWrite(file);
  const tmp = path.join(stageDir, `.${path.basename(file)}.rsp-tmp-${process.pid}-${randomUUID()}`);
  if (stageDir !== path.dirname(file)) guardBundleWrite(tmp);
  const bytes = Buffer.from(next);
  const fd = fs.openSync(tmp, fs.constants.O_CREAT | fs.constants.O_EXCL | fs.constants.O_RDWR, mode ?? 0o666);
  let created, published = false;
  function ownsStage() {
    if (!created) return false;
    const current = fs.fstatSync(fd, { bigint: true });
    if (current.size !== BigInt(bytes.length) || current.nlink !== 1n
      || (current.mode & 0o7777n) !== (mode === undefined ? created.mode & 0o7777n : BigInt(mode))
      || !matchesBytes(fd, bytes)) return false;
    const entry = fs.lstatSync(tmp, { bigint: true, throwIfNoEntry: false });
    return entry?.isFile() && entry.nlink === 1n
      && entry.dev === created.dev && entry.ino === created.ino
      && entry.size === current.size && entry.mode === current.mode
      && entry.ctimeNs === current.ctimeNs && entry.mtimeNs === current.mtimeNs;
  }
  try {
    created = fs.fstatSync(fd, { bigint: true });
    fs.writeFileSync(fd, bytes);
    if (mode !== undefined) fs.fchmodSync(fd, mode);
    fs.fsyncSync(fd);
    if (bindStage) {
      if (!ownsStage()) throw concurrentChange(tmp);
      bindStage(fs.fstatSync(fd, { bigint: true }));
    }
    // A new client may have appeared while writing the stage. This final
    // observation still cannot reserve a maintenance window across files.
    guardBundleWrite(file);
    beforePublish?.();
    if (!ownsStage()) throw concurrentChange(tmp);
    fs.renameSync(tmp, file);
    published = true;
    afterPublish?.(created);
  } finally {
    // Keep the descriptor open through the check so the inode cannot be reused.
    if (!published) {
      try { if (ownsStage()) fs.rmSync(tmp); } catch { /* preserve the original failure */ }
    }
    fs.closeSync(fd);
  }
  return true;
}

/**
 * Resolve the pristine source for `file`, re-baselining if upstream replaced it.
 *
 * @param file    target path
 * @param patchFn (src) => patchedSrc — must be pure and deterministic, since we use it to
 *                recognise our own output. Same input, same bytes, every time.
 * @returns { pristine, rebaselined }
 */
// `opts.isOurs(src)` — OPTIONAL. When several targets can patch one file (the plugin composition
// engine, ADR-020), "is this our output" is no longer a single equality: a file may carry the edits of a
// target that has since been UNINSTALLED, and the reduced active transform will not reproduce it. If we
// re-baselined on that, we would adopt the still-patched file as the new pristine and lose the vendor
// bytes — exactly the corruption composition exists to fix. So the caller supplies an `isOurs` that
// recognises the file as ours if ANY of our targets' edits are present (mirroring patch-library's
// `isOurs`), and re-baseline fires only when the file is neither the backup nor recognisably ours.
//
// `opts.recoverPoisoned(current)` — OPTIONAL, `(src) => { candidate, verify } | null`. A poisoned backup
// (missing or empty) used to be a dead end: the file is ours, but we have no way to know what it looked
// like before we touched it, so we refused rather than guess (see below). When a target's edit is a
// pure, invertible transform (mcp-prefix's literal substitution), the caller can supply a best-effort
// reconstruction here — but it is NEVER trusted on its own. We call `verify(candidate)` and require the
// result to reproduce `current` BYTE FOR BYTE before accepting `candidate` as pristine. That round-trip
// is the actual proof; `recoverPoisoned` only ever offers a candidate plus how to check it.
//
// `verify` is supplied BY THE CALLER, deliberately not simply `patchFn` — `patchFn` is the FULL transform
// of every currently-ACTIVE claimant, which can be broader than whatever actually produced `current`. A
// sibling target installed alongside an already-patched one has never touched this file yet, so `current`
// predates its edit; proving a reconstruction against the full composed transform would compare a
// not-yet-applied edit's output against a `current` that cannot possibly contain it, and even a perfectly
// correct candidate would fail to verify. The caller knows which transform(s) actually produced `current`
// (see plugin-compose.mjs) and scopes `verify` to exactly that.
export function resolvePristine(file, patchFn, { isOurs, recoverPoisoned } = {}) {
  const backup = backupOf(file);
  const current = fs.readFileSync(file, 'utf8');
  const recognised = (src) => (isOurs ? isOurs(src) : src === patchFn(fs.existsSync(backup) ? fs.readFileSync(backup, 'utf8') : src));

  // Try to reconstruct a pristine for an already-poisoned file, and PROVE it before trusting it:
  // verify(candidate) must reproduce `current` exactly. Anything else — no candidate offered, no
  // verify function, the round-trip fails — falls straight through to the ordinary poisoned refusal.
  const tryRecover = () => {
    if (!recoverPoisoned) return null;
    let result;
    try { result = recoverPoisoned(current); } catch { return null; }
    if (!result || typeof result.candidate !== 'string' || !result.candidate.length || typeof result.verify !== 'function') return null;
    let reproduced;
    try { reproduced = result.verify(result.candidate); } catch { return null; }
    return reproduced === current ? result.candidate : null;
  };

  // An empty target is never something to patch, and never a valid pristine. `npx` and
  // plugin installs create files before writing them, so a hook or monitor tick landing
  // mid-extraction can read '' — and adopting that as pristine leads to writing '' back
  // over the real file. That truncation happened for real (see patch-library.rebuild).
  // If we cannot tell what the file should contain, we leave it alone.
  if (current.length === 0) return { pristine: null, rebaselined: false, empty: true };

  if (!fs.existsSync(backup)) {
    // No backup. If the file already looks like OUR output there is no vendor pristine to recover, and
    // inventing one would bake the patch into the baseline. Refuse rather than guess — unless a PROVEN
    // reconstruction is available.
    if (isOurs && isOurs(current)) {
      const recovered = tryRecover();
      if (recovered !== null) { writeIfChanged(backup, recovered); return { pristine: recovered, rebaselined: false, recovered: true }; }
      return { pristine: null, rebaselined: false, poisoned: true };
    }
    writeIfChanged(backup, current);
    return { pristine: current, rebaselined: false };
  }

  const saved = fs.readFileSync(backup, 'utf8');

  // An EMPTY backup is not a pristine file — it is a poisoned one, and it is lethal.
  // Guarding only `current` (above) misses this: with an empty `saved`, a healthy file
  // yields pristine='', no anchor matches, and the caller writes that empty pristine back
  // over the real file. Measured on the CLI patcher: 3954 bytes -> 0 in one monitor tick.
  if (saved.length === 0) {
    guardBundleWrite(backup);
    fs.rmSync(backup, { force: true });
    if (isOurs ? isOurs(current) : patchFn(current) === current) {
      // The file is already ours and we have no usable pristine — no honest way to recover
      // the vendor original, unless a PROVEN reconstruction is available.
      const recovered = tryRecover();
      if (recovered !== null) { writeIfChanged(backup, recovered); return { pristine: recovered, rebaselined: false, recovered: true }; }
      return { pristine: null, rebaselined: false, poisoned: true };
    }
    writeIfChanged(backup, current); // current is clean vendor code — adopt it
    return { pristine: current, rebaselined: true };
  }

  // A non-empty backup can still be poisoned: an earlier composition bug may have adopted one of
  // our own outputs as the "vendor" baseline. Treat that exactly like a missing/empty pristine.
  // If live bytes are now clean upstream bytes, reality wins and becomes the new baseline. If both
  // carry our edits, accept only a caller-supplied reconstruction whose forward transform reproduces
  // the live file byte-for-byte.
  if (isOurs && isOurs(saved)) {
    if (!isOurs(current)) {
      writeIfChanged(backup, current, { expectedCurrent: saved });
      return { pristine: current, rebaselined: true };
    }
    const recovered = tryRecover();
    if (recovered !== null) {
      writeIfChanged(backup, recovered, { expectedCurrent: saved });
      return { pristine: recovered, rebaselined: false, recovered: true };
    }
    return { pristine: null, rebaselined: false, poisoned: true };
  }

  if (current === saved) return { pristine: saved, rebaselined: false };      // case 2
  if (recognised(current)) return { pristine: saved, rebaselined: false };    // case 1: our output, any combination

  // Case 3: on disk is neither the backup nor our output — upstream (or a human) rewrote
  // it. Their bytes are the new truth. Adopt them as pristine and re-derive the patch.
  writeIfChanged(backup, current);
  return { pristine: current, rebaselined: true };
}
