#!/usr/bin/env node
// Gemini host ABI only. Native installed Ruflo/Brain hooks own all behavior.
// https://github.com/stuinfla/ruvnet-brain/issues/554
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

export const EVENTS = { SessionStart: 'SessionStart', BeforeAgent: 'UserPromptSubmit',
  BeforeTool: 'PreToolUse', AfterTool: 'PostToolUse', AfterAgent: 'Stop',
  PreCompress: 'PreCompact', SessionEnd: 'SessionEnd' };
const TOOLS = { run_shell_command: 'Bash', write_file: 'Write', replace: 'Edit',
  read_file: 'Read', read_many_files: 'Read', glob: 'Glob', grep_search: 'Grep',
  web_fetch: 'WebFetch', google_web_search: 'WebSearch' };
const read = (file, fallback) => {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch (e) { if (e.code === 'ENOENT' && fallback !== undefined) return fallback; throw e; }
};

export function normalize(input) {
  if (!EVENTS[input.hook_event_name] || !path.isAbsolute(input.cwd || '')
      || typeof input.session_id !== 'string' || !input.session_id)
    throw new Error('Missing native Gemini event, absolute project cwd or session identity');
  const event = { ...input, hook_event_name: EVENTS[input.hook_event_name] };
  // Keep native JSONL intact. Brain's #554 reader understands Gemini's actual record shape.
  if (input.prompt_response !== undefined) event.last_assistant_message = input.prompt_response;
  if (input.hook_event_name === 'PreCompress') event.trigger = input.trigger || 'auto';
  if (input.tool_name) {
    event.tool_name = TOOLS[input.tool_name] || input.tool_name;
    const m = input.mcp_context;
    if (m?.server_name && m?.tool_name) event.tool_name = `mcp__${m.server_name}__${m.tool_name}`;
    event.tool_input = { ...input.tool_input };
    if (!event.tool_input.file_path && event.tool_input.path) event.tool_input.file_path = event.tool_input.path;
    if (input.tool_response?.error) event.tool_response = { ...input.tool_response, isError: true, is_error: true };
    else if (input.tool_response) {
      const body = input.tool_response.llmContent;
      const content = typeof body === 'string' ? [{ type: 'text', text: body }]
        : Array.isArray(body) ? body.filter(p => typeof p?.text === 'string').map(p => ({ type: 'text', text: p.text })) : [];
      event.tool_response = { ...input.tool_response, content, stdout: content.map(p => p.text).join('\n') };
    }
  }
  return event;
}

export function definitions(home, cwd) {
  const user = read(path.join(home, '.claude/settings.json'), {});
  const project = read(path.join(cwd, '.claude/settings.json'), {});
  const local = read(path.join(cwd, '.claude/settings.local.json'), {});
  const enabled = { ...user.enabledPlugins, ...project.enabledPlugins, ...local.enabledPlugins };
  const registry = read(path.join(home, '.claude/plugins/installed_plugins.json'));
  const result = [];
  for (const [id, rows] of Object.entries(registry.plugins || {})) {
    if (!/^(ruflo[^@]*@ruflo|ruvnet-brain@ruvnet-brain)$/.test(id) || enabled[id] !== true) continue;
    const selected = rows.find(r => r.scope === 'project' && r.projectPath === cwd)
      || rows.find(r => r.scope === 'user');
    if (!selected) throw new Error(`Enabled plugin ${id} has no applicable installation`);
    let root = selected.installPath;
    if (id === 'ruvnet-brain@ruvnet-brain') {
      const base = path.join(home, '.cache/ruvnet-brain');
      const active = read(path.join(base, 'active.json'), null);
      if (active) {
        const candidate = fs.realpathSync(path.resolve(base, active.codeRoot));
        const relative = path.relative(fs.realpathSync(path.join(base, 'versions')), candidate);
        if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) throw new Error('Invalid active Brain generation');
        root = candidate;
      }
    }
    const manifest = read(path.join(root, 'hooks/hooks.json'), { hooks: {} });
    result.push({ id, root, hooks: manifest.hooks || {} });
  }
  if (!result.some(x => x.id === 'ruflo-core@ruflo') || !result.some(x => x.id === 'ruvnet-brain@ruvnet-brain'))
    throw new Error('Enabled native Ruflo core and Brain plugins are required');
  // Reuse the project's installed Ruflo helpers, not arbitrary unrelated host hooks.
  const hooks = {};
  for (const [event, groups] of Object.entries(project.hooks || {})) {
    hooks[event] = groups.map(g => ({ ...g, hooks: (g.hooks || []).filter(h =>
      /\.claude\/helpers\/(?:hook-handler\.cjs|auto-memory-hook\.mjs)/.test(h.command || '')) }))
      .filter(g => g.hooks.length);
  }
  result.push({ id: 'project-ruflo-helpers', root: cwd, hooks });
  return result;
}

export function matches(matcher, event) {
  if (!matcher || matcher === '*') return true;
  const value = event.tool_name || event.trigger || event.source || '';
  return new RegExp(matcher).test(value);
}

export function translate(stdout, status, stderr = '', event) {
  const text = String(stdout || '').trim();
  let value;
  try { value = JSON.parse(text); } catch { value = {}; }
  const specific = value.hookSpecificOutput || {};
  const denied = status === 2 || value.decision === 'block' || value.decision === 'deny'
    || specific.permissionDecision === 'deny' || value.permission === 'deny';
  const out = {};
  if (denied) { out.decision = 'deny'; out.reason = value.reason || specific.permissionDecisionReason || stderr || text || 'Native hook refused'; }
  if (value.continue === false) { out.continue = false; out.stopReason = value.stopReason || out.reason || 'Native hook stopped execution'; }
  const context = specific.additionalContext || (!text.startsWith('{') ? text : '');
  if (context) out.hookSpecificOutput = { additionalContext: context };
  if (event === 'Stop' && specific.hookEventName === 'Stop' && context && !denied) {
    out.decision = 'deny'; out.reason = context; // Native Gemini AfterAgent retry contract.
  }
  if (specific.updatedInput) out.hookSpecificOutput = { ...out.hookSpecificOutput, tool_input: specific.updatedInput };
  if (value.systemMessage) out.systemMessage = value.systemMessage;
  return out;
}

export function dispatch(input, { home = os.homedir(), env = process.env, run = spawnSync } = {}) {
  const payload = normalize(input);
  const output = {};
  const contexts = [];
  const seen = new Set();
  for (const plugin of definitions(home, payload.cwd)) {
    for (const group of plugin.hooks[payload.hook_event_name] || []) {
      if (!matches(group.matcher, payload)) continue;
      for (const hook of group.hooks || []) {
        if (hook.type !== 'command' || typeof hook.command !== 'string') throw new Error(`Unsupported native hook in ${plugin.id}`);
        const key = plugin.root + '\0' + hook.command;
        if (seen.has(key)) continue;
        seen.add(key);
        const result = run(hook.command, { shell: true, cwd: payload.cwd, encoding: 'utf8',
          input: JSON.stringify(payload), maxBuffer: 4 * 1024 * 1024,
          timeout: 60000,
          env: { ...env, CLAUDE_PLUGIN_ROOT: plugin.root, CLAUDE_PROJECT_DIR: payload.cwd,
            CLAUDE_SESSION_ID: payload.session_id, RUVNET_HOOK_HOST: 'gemini' } });
        if (result.stderr) process.stderr.write(result.stderr);
        if (result.error || result.signal || (result.status !== 0 && result.status !== 2))
          throw new Error(`${plugin.id} ${payload.hook_event_name} failed: ${result.error?.message || result.signal || result.status}`);
        const translated = translate(result.stdout, result.status, result.stderr, payload.hook_event_name);
        if (translated.hookSpecificOutput?.additionalContext) contexts.push(translated.hookSpecificOutput.additionalContext);
        if (translated.hookSpecificOutput?.tool_input) output.hookSpecificOutput = {
          ...output.hookSpecificOutput, tool_input: translated.hookSpecificOutput.tool_input };
        if (translated.systemMessage) output.systemMessage = [output.systemMessage, translated.systemMessage].filter(Boolean).join('\n');
        if (translated.decision === 'deny' || translated.continue === false) {
          return { ...output, ...translated };
        }
      }
    }
  }
  if (contexts.length) output.hookSpecificOutput = { ...output.hookSpecificOutput, additionalContext: contexts.join('\n\n') };
  return output;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try { process.stdout.write(JSON.stringify(dispatch(JSON.parse(fs.readFileSync(0, 'utf8')))) + '\n'); }
  catch (error) {
    console.error(`[ruflo-gemini] ${error.message}`);
    // Lifecycle events cannot all be blocked. Return an explicit stop where the native host honors it.
    process.stdout.write(JSON.stringify({ continue: false, stopReason: `Ruflo integration failed: ${error.message}` }) + '\n');
    process.exitCode = 2;
  }
}
