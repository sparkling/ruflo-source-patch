// Same additive target lifecycle as native Codex skills/hooks; no registration or trust edits.
import { apply, restore, status, NAME } from './patcher.mjs';
import { addPluginTargets, removePluginTargets, readState, isEmpty, withPatchMutationLock } from '../cwd/state.mjs';
import { installHook, removeHook } from '../cwd/hooks.mjs';
import { syncStableCopy } from '../cwd/commands.mjs';
import { applyComposed, COMPOSE_TARGETS } from '../plugin-compose.mjs';
function run(action) {
  const log = text => console.log(`[${NAME}] ${text}`);
  if (action === 'status') {
    const s = status(); for (const line of s.log) log(line);
    log(`${s.patched}/${s.files} native export artifacts ready; native hook trust and execution are separate`);
    if (readState().pluginTargets.includes(NAME) && s.patched !== s.files) process.exitCode = 1;
    return true;
  }
  if (!['install', 'init', 'uninstall', 'remove'].includes(action)) return false;
  const install = action === 'install' || action === 'init';
  if (install) { syncStableCopy(); addPluginTargets([NAME]); installHook(); }
  const result = install ? apply() : restore();
  for (const line of result.log) log(line);
  log(install ? `patched: ${result.patched}, unchanged: ${result.unchanged}` : `restored: ${result.restored}`);
  if (result.errors || result.incomplete) {
    log(`INCOMPLETE: ${result.incomplete || 0}; errors: ${result.errors || 0}. Unqualified source/ownership remains explicit; no parity claim.`);
    process.exitCode = 1;
  }
  if (!install && (result.errors || result.incomplete)) return true;
  // Selection changed: reconcile the existing module-projection/logger owners immediately.
  const composed = applyComposed(readState().pluginTargets.filter(n => COMPOSE_TARGETS.includes(n) && (install || n !== NAME)));
  for (const line of composed.log) log(line);
  if (composed.errors || composed.incomplete) { process.exitCode = 1; return true; }
  if (!install) {
    const state = removePluginTargets([NAME]); if (isEmpty(state)) removeHook();
  } else log('Review changed native definitions through Codex /hooks before use; original owner controls any new operation.');
  return true;
}
export const codexModExportsCommand = action => ['install', 'init', 'uninstall', 'remove'].includes(action)
  ? withPatchMutationLock(() => run(action)) : run(action);
