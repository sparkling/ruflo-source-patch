// Offline fixture only. Compose the exact reviewed Core and CLI transformations.
// No installer, package discovery, process launch or owner registration here.
import { isAbsolute, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { lstatSync, readFileSync, realpathSync } from 'node:fs';
import { freezeCheck } from './index.mjs';
import { projectGit } from './snapshot.mjs';
import { patchSource, reverse } from '../ruflo-core-codex-edit/source.mjs';
import { patchGroup, qualifyInputs, reverseGroup } from '../ruflo-post-edit-status/group.mjs';
import { requireProof, sha } from './private.mjs';

const consumer = new URL('./index.mjs', import.meta.url);
const clientDigest = '34eda788df31f1ce3ccb4f6dd90ff8544a1b632bc990995d36dbc32bfbeeea6b';
const sharedCore = '45eaf19d4c248fecd4b8901e6b4ecc31f05b6c12a1b8a53343757fa56f7796a6';
const linuxCore = '51c455697e699c30e5aa9af21965712ef673a4765188b2d2b69ca6deea23d347';

function change(source, before, after) {
  requireProof(source.split(before).length === 2);
  return source.replace(before, () => after);
}

// Retain the parsed hunk. Never reconstruct a move from the summary's M line.
// Direct failures lack an approved per-file summary. The existing file/path
// PostToolUseFailure branch still forwards false and receives no direct ticket.
function coreSource(source, binding, cli, ownerConfig) {
  let text = change(source, 'groups.A.push(file);', "groups.A.push({ operation: 'add', filePath: file });");
  text = change(text, 'groups.D.push(file);', "groups.D.push({ operation: 'delete', filePath: file });");
  text = change(text, 'groups.M.push(file);', `groups.M.push(file === hunk[2]
        ? { operation: 'update', filePath: file }
        : { operation: 'move', filePath: file, from: hunk[2] });`);
  text = change(text, `for (const file of groups[letter]) {
      files.push(file);`, `for (const effect of groups[letter]) {
      const file = effect.filePath;
      files.push({ ...effect, outcome: 'succeeded' });`);

  // The fixture post-edit path must never resolve a global CLI or fall through to npx.
  const post = "  if (subcommand === 'post-edit') {\n    if (event?.tool_name === 'apply_patch'";
  text = change(text, post, `  if (subcommand === 'post-edit') {
    const binding = ${JSON.stringify(binding)};
    const entry = ${JSON.stringify(cli + '/bin/cli.js')};
    if (process.cwd() !== binding.root || (projectCwd() && projectCwd() !== binding.root)
        || process.env.RUFLO_MEMORY_OWNER_CONFIG !== ${JSON.stringify(ownerConfig)}
        || process.env.CLAUDE_FLOW_DB_PATH !== undefined
        || process.env.RUFLO_HOOK_CLI_OVERRIDE !== '"' + process.execPath + '" "' + entry + '"'
        || !backgroundEnabled() || process.env.RSP_EDIT_TICKET_STDIN !== undefined) done();
    if (event?.tool_name === 'apply_patch'`);
  text = change(text, "for (const target of effects) invokeCli('post-edit', ['-f', target, '-s', 'true'], '');",
    `for (const effect of effects) {
        const flag = effect.outcome === 'succeeded' ? 'true' : effect.outcome === 'failed' ? 'false' : null;
        if (flag === null) continue;
        const { beginEdit } = require(${JSON.stringify(fileURLToPath(consumer))});
        const ticket = beginEdit(binding, event, effect, effects.length);
        // A missing ticket may be a duplicate after a native claim failure.
        if (ticket) invokeCli('post-edit', ['-f', effect.filePath, '-s', flag], ticket);
      }`);

  // Reuse the detached child's private stdin. The environment flag is not the
  // ticket. Unlink the file before spawn, leaving only the inherited descriptor.
  const fd = '    input = stdinFd(stdinData, env);';
  text = change(text, 'try { fs.unlinkSync(input.file); }', 'try { if (input.file) fs.unlinkSync(input.file); }');
  return change(text, fd, `${fd}
    if (hookSubcommand === 'post-edit' && /^[0-9a-f]{64}\\.[0-9a-f]{64}$/.test(stdinData)) {
      fs.unlinkSync(input.file);
      input.file = null;
      env = { ...env, RSP_EDIT_TICKET_STDIN: '1' };
    }`);
}

function commandSource(command, binding, cli, ownerConfig) {
  const call = `            const result = await callMCPTool('hooks_post-edit', {
                filePath,
                success,
                outcome: ctx.flags.outcome,
                metrics,
                timestamp: Date.now(),
            });`;
  const request = call.slice(call.indexOf('{'), -2);
  // An owner check is a read. Never fall back to an in-process writer.
  // No retry or second call on decline, exception or uncertain dispatch.
  return change(command, call, `            const binding = ${JSON.stringify(binding)};
            const client = ${JSON.stringify(cli + '/dist/src/mcp-client.js')};
            const { fstatSync, realpathSync } = await import('node:fs');
            const { createHash } = await import('node:crypto');
            const { fileURLToPath } = await import('node:url');
            if (process.cwd() !== binding.root || process.env.CLAUDE_FLOW_DB_PATH !== undefined
                || process.env.RUFLO_MEMORY_OWNER_CONFIG !== ${JSON.stringify(ownerConfig)}
                || fileURLToPath(new URL('../mcp-client.js', import.meta.url)) !== client
                || realpathSync(client) !== client
                || createHash('sha256').update(readFileSync(client)).digest('hex') !== '${clientDigest}'
                || (await import('../mcp-client.js')).rspMemoryOwner?.configured() !== true)
                throw Error('Unverified isolated edit client');
            const owner = await callMCPTool('memory_owner_identity', {});
            if (owner?.protocol !== 1 || owner.cwd !== binding.root || owner.pin !== null
                || ['error', 'refused', 'cancelled', 'isError'].some(k => k in owner))
                throw Error('Unverified isolated edit owner');
            let ticket;
            if (process.env.RSP_EDIT_TICKET_STDIN !== undefined) {
                const stat = fstatSync(0);
                if (process.env.RSP_EDIT_TICKET_STDIN !== '1' || !stat.isFile() || stat.nlink !== 0
                    || stat.uid !== process.getuid() || (stat.mode & 0o7777) !== 0o600 || stat.size !== 129)
                    throw Error('Unverified edit descriptor');
                ticket = readFileSync(0, 'utf8');
                if (!/^[0-9a-f]{64}\\.[0-9a-f]{64}$/.test(ticket)) throw Error('Invalid edit ticket');
            }
            const request = ${request};
            const result = ticket
                ? await (await import(${JSON.stringify(consumer.href)})).recordEdit(binding, ticket, request, callMCPTool)
                : await callMCPTool('hooks_post-edit', request);`);
}

// Input byte strings come from the untouched local copies. Only a whole group
// equal to the input or the complete projection can be reversed or reapplied.
export { editProjection as macEditProjection };
export function editProjection({ core, backup, current }, { root, state, cli, ownerConfig }) {
  for (const path of [root, state, cli, ownerConfig]) {
    requireProof(typeof path === 'string' && isAbsolute(path) && path === resolve(path)
      && path !== '/' && !/["\0\r\n]/.test(path));
  }
  for (const path of [state, cli, ownerConfig, fileURLToPath(consumer)]) {
    requireProof(path !== root && !path.startsWith(root + '/') && !root.startsWith(path + '/'));
  }
  const binding = { root, state, git: projectGit() };
  const identity = sha(core);
  requireProof(identity === sharedCore || (process.platform === 'linux' && identity === linuxCore));
  qualifyInputs(backup, current);
  const approved = patchSource(core);
  const group = patchGroup(current);
  requireProof(approved.missing.length === 0 && reverse(approved.next) === core);
  const restored = reverseGroup(group);
  qualifyInputs(backup, restored);
  const original = Object.freeze({ core, ...restored });
  const candidate = Object.freeze({
    ...group, core: coreSource(approved.next, binding, cli, ownerConfig),
    command: commandSource(group.command, binding, cli, ownerConfig),
  });
  function select(input, result) {
    const fields = Object.getOwnPropertyDescriptors(input);
    requireProof(Reflect.ownKeys(fields).length === 4 && [original, candidate].some(row =>
      Object.keys(row).every(key => fields[key]?.value === row[key])));
    return result;
  }
  const client = cli + '/dist/src/mcp-client.js';
  const promptArgs = [fileURLToPath(new URL('./hook.mjs', consumer)), root, state, binding.git, client, clientDigest];
  const quote = arg => "'" + arg.replaceAll("'", "'\\''") + "'";
  const promptCommand = [process.execPath, ...promptArgs].map(quote).join(' ');
  // Owner-only assembly inputs. Retain the complete original registration bytes.
  // A second owner or a second prompt handler for this consumer is not supported.
  async function nativeCall(name, args) {
    requireProof(process.cwd() === root && process.env.RUFLO_MEMORY_OWNER_CONFIG === ownerConfig &&
      process.env.CLAUDE_FLOW_DB_PATH === undefined && realpathSync(client) === client &&
      lstatSync(client).isFile() && sha(readFileSync(client)) === clientDigest);
    const native = await import(pathToFileURL(client).href);
    requireProof(native.rspMemoryOwner?.configured() === true && typeof native.callMCPTool === 'function');
    return native.callMCPTool(name, args);
  }
  return {
    apply: input => select(input, candidate),
    reverse: input => select(input, original),
    promptArgs,
    promptGroup: { hooks: [{ type: 'command', command: promptCommand }] },
    hookEnv: { RUFLO_MEMORY_OWNER_CONFIG: ownerConfig,
      RUFLO_HOOK_CLI_OVERRIDE: '"' + process.execPath + '" "' + cli + '/bin/cli.js"' },
    freezeCheck: approved => freezeCheck(binding, approved, nativeCall),
  };
}
