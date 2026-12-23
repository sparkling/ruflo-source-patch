// Called by the owner of an isolated edit after reviewing the changed source.
// The test and digest come from the owner, never from a hook or model response.
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { lstatSync, readFileSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { requireProof, sha } from '../lib/ruflo-edit-consumer/private.mjs';

export async function runEditCheck(projection, edit, { testFile, sha256 }) {
  const { cwd, session_id, turn_id, agent_id, tool_use_id } = edit;
  requireProof(edit.hook_event_name === 'PostToolUse' && edit.tool_name === 'apply_patch' &&
    edit.tool_target_is_remote === false && cwd === process.cwd() &&
    typeof testFile === 'string' && /^test\/[a-zA-Z0-9_-]+\.test\.mjs$/.test(testFile));
  const file = join(cwd, testFile);
  const approved = () => realpathSync(file) === file && lstatSync(file).isFile() &&
    sha(readFileSync(file)) === sha256;
  requireProof(approved());
  const argv = [process.execPath, '--test', testFile];
  const check = { cwd, session_id, turn_id, agent_id, checkId: randomUUID(), argv };
  const handle = await projection.freezeCheck({ ...check, editToolUseId: tool_use_id });
  const terminal = { ...check, bindingId: handle.bindingId };
  try {
    if (approved()) {
      const { TMPDIR, TMP, TEMP } = process.env;
      const result = spawnSync(argv[0], argv.slice(1), {
        cwd, shell: false, stdio: ['ignore', 'inherit', 'inherit'], env: { TMPDIR, TMP, TEMP },
      });
      if (!result.error && approved()) {
        return handle.settle({ ...terminal, status: 'exited', exitCode: result.status, signal: result.signal });
      }
    }
  } catch { /* The frozen check must also be spent when the observation fails. */ }
  return handle.settle({ ...terminal, status: 'unknown', exitCode: null, signal: null });
}
