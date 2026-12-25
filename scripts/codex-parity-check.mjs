#!/usr/bin/env node

// Focused delivery check for the existing Codex/Ruflo integration.
// It exercises the real packaging and hook consumers with isolated fixtures.
// The full source-patch regression suite remains a separate release gate.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const scratchRoot = path.resolve(
  process.env.RSP_PARITY_SCRATCH
    || path.join(os.homedir(), 'Library', 'Caches', 'project-scratch', 'codex-parity-check'),
);

function usage() {
  console.log('Usage: node scripts/codex-parity-check.mjs [--phase consumer|lifecycle|live-consumer|all] [--project-root <path>] [--receipt-root <path>]');
}

function option(name, fallback = null) {
  const index = process.argv.indexOf(name);
  return index === -1 ? fallback : process.argv[index + 1] || '';
}

function canonicalDirectory(value) {
  const candidate = path.resolve(value);
  try {
    return fs.statSync(candidate).isDirectory() ? fs.realpathSync(candidate) : null;
  } catch {
    return null;
  }
}

function existing(relative, root) {
  const candidate = path.join(root, relative);
  try {
    return fs.existsSync(candidate) ? candidate : null;
  } catch {
    return null;
  }
}

// RuPro installations differ. Discover the surfaces that are actually present,
// then report them without requiring any particular Mission, Workflow, Team,
// Kanban, Run or other project object.
export function discoverProjectSurface(projectRoot, { codexHome = process.env.CODEX_HOME || path.join(os.homedir(), '.codex') } = {}) {
  const root = canonicalDirectory(projectRoot);
  if (!root) throw new Error(`project root is not a directory: ${projectRoot}`);
  const projectCandidates = [
    '.codex/hooks.json', '.codex/config.toml', '.claude/settings.json',
    '.claude-flow', '.ruflo', '.agents', '.swarm',
  ];
  const projectSurfaces = projectCandidates
    .map((relative) => ({ relative, path: existing(relative, root) }))
    .filter((entry) => entry.path)
    .map(({ relative }) => relative);
  const globalCandidates = ['hooks.json', 'config.toml'];
  const globalSurfaces = globalCandidates
    .map((relative) => ({ relative, path: existing(relative, codexHome) }))
    .filter((entry) => entry.path)
    .map(({ relative }) => relative);
  const config = existing('config.toml', codexHome);
  let rufloPlugins = [];
  if (config) {
    try {
      rufloPlugins = fs.readFileSync(config, 'utf8').split(/\r?\n/)
        .map((line) => line.match(/^\[plugins\."([^\"]+)"\]$/)?.[1])
        .filter((name) => name && (name.startsWith('ruflo-') || name.startsWith('ruvnet-')));
    } catch { /* discovery remains valid when the optional config is unreadable */ }
  }
  let hookEvents = [];
  const hookFile = existing('hooks.json', codexHome);
  if (hookFile) {
    try {
      const parsed = JSON.parse(fs.readFileSync(hookFile, 'utf8'));
      hookEvents = Object.keys(parsed?.hooks || {}).sort();
    } catch { /* malformed native hooks are reported as an empty observed set */ }
  }
  let gitRoot = null;
  const git = spawnSync('git', ['rev-parse', '--show-toplevel'], {
    cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'],
  });
  if (!git.error && git.status === 0 && git.stdout.trim()) gitRoot = path.resolve(git.stdout.trim());
  return {
    projectRoot: root,
    gitRoot,
    projectSurfaces,
    globalSurfaces,
    rufloPlugins,
    codexHookEvents: hookEvents,
  };
}

export function parseEvents(jsonl) {
  return String(jsonl || '').split(/\r?\n/).map((line) => {
    try { return JSON.parse(line); } catch { return null; }
  }).filter(Boolean);
}

export function consumerAccepted(events, exitCode) {
  const types = new Set(events.map((event) => event?.type));
  const failedTool = events.some((event) => event?.type === 'item.completed' && isFailedItem(event.item));
  return exitCode === 0 && types.has('thread.started') && types.has('turn.started')
    && types.has('turn.completed') && !failedTool;
}

function isFailedItem(item) {
  if (!item) return false;
  if (item.status === 'failed') return true;
  if (item.error) return true;
  return item.type === 'error' && item.severity !== 'warning' && item.severity !== 'info';
}

function failedToolCalls(events) {
  return events.filter((event) => event?.type === 'item.completed' && isFailedItem(event.item)).map((event) => ({
    type: event.item?.type || 'error',
    server: event.item?.server || null,
    tool: event.item?.tool || null,
    status: event.item?.status || null,
    error: event.item?.error?.message || null,
  }));
}

function supportsCodexFlag(flag) {
  const help = spawnSync('codex', ['exec', '--help'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  return !help.error && `${help.stdout || ''}`.includes(flag);
}

function runLiveConsumer(projectRoot, receiptRoot, prompt) {
  const root = canonicalDirectory(projectRoot);
  if (!root) throw new Error(`project root is not a directory: ${projectRoot}`);
  fs.mkdirSync(receiptRoot, { recursive: true, mode: 0o700 });
  const surface = discoverProjectSurface(root);
  const outputPath = path.join(receiptRoot, 'last-message.md');
  const argv = ['exec', '--cd', root, '--model', process.env.RSP_CODEX_MODEL || 'gpt-6.3-astra',
    '--effort', process.env.RSP_CODEX_EFFORT || 'low', '--sandbox', 'read-only', '--json',
    '-o', outputPath, '-'];
  if (supportsCodexFlag('--no-subagents')) argv.splice(argv.length - 3, 0, '--no-subagents');
  const started = Date.now();
  const result = spawnSync('codex', argv, {
    cwd: root,
    input: prompt,
    encoding: 'utf8',
    env: {
      ...process.env,
      TMPDIR: receiptRoot,
      TMP: receiptRoot,
      TEMP: receiptRoot,
    },
  });
  const eventsPath = path.join(receiptRoot, 'events.jsonl');
  const stderrPath = path.join(receiptRoot, 'stderr.log');
  fs.writeFileSync(eventsPath, result.stdout || '', { mode: 0o600 });
  fs.writeFileSync(stderrPath, result.stderr || '', { mode: 0o600 });
  const events = parseEvents(result.stdout);
  const receipt = {
    kind: 'codex-ruflo-harness-consumer',
    projectRoot: root,
    surface,
    operation: 'read-only consumer check',
    model: process.env.RSP_CODEX_MODEL || 'gpt-6.3-astra',
    effort: process.env.RSP_CODEX_EFFORT || 'low',
    exitCode: result.status,
    signal: result.signal || null,
    error: result.error?.message || null,
    accepted: consumerAccepted(events, result.status),
    eventTypes: [...new Set(events.map((event) => event.type))],
    failedToolCalls: failedToolCalls(events),
    evidencePath: receiptRoot,
    elapsedMs: Date.now() - started,
    pendingEffects: false,
    unsupported: [
      'native Codex token hard stop and in-flight cancellation',
      'native Claude panes and function-hook callbacks',
    ],
  };
  fs.writeFileSync(path.join(receiptRoot, 'receipt.json'), `${JSON.stringify(receipt, null, 2)}\n`, { mode: 0o600 });
  return receipt;
}

function runFixture(label, file) {
  fs.mkdirSync(scratchRoot, { recursive: true, mode: 0o700 });
  const runDir = fs.mkdtempSync(path.join(scratchRoot, `${label}-`));
  const started = Date.now();
  const result = spawnSync(process.execPath, [path.join(repo, 'test', file), runDir], {
    cwd: repo,
    env: {
      ...process.env,
      TMPDIR: runDir,
      TMP: runDir,
      TEMP: runDir,
      RSP_NO_LAUNCHCTL: '1',
    },
    encoding: 'utf8',
    timeout: 120_000,
  });
  const receipt = {
    label,
    file,
    status: result.status,
    signal: result.signal || null,
    error: result.error?.message || null,
    elapsedMs: Date.now() - started,
    evidencePath: runDir,
  };
  fs.writeFileSync(path.join(runDir, 'receipt.json'), `${JSON.stringify(receipt, null, 2)}\n`, { mode: 0o600 });
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  return { ...receipt, ok: result.status === 0 && !result.error };
}

function main() {
  const phase = option('--phase', 'all');
  const projectRoot = option('--project-root', null);
  const receiptRoot = option('--receipt-root', scratchRoot);
  if (phase === '--help' || process.argv.includes('-h')) {
    usage();
    return 0;
  }
  if (!['consumer', 'lifecycle', 'live-consumer', 'all'].includes(phase)) {
    usage();
    return 2;
  }

  if (phase === 'live-consumer') {
    const root = projectRoot || process.cwd();
    const receipt = runLiveConsumer(root, receiptRoot, process.env.RSP_CONSUMER_PROMPT ||
      'Run only these read-only checks in the current project: pwd; git rev-parse --show-toplevel. Do not modify files, install packages, start services, or use subagents. Return the two command outputs exactly.');
    console.log(JSON.stringify(receipt, null, 2));
    return receipt.accepted ? 0 : 1;
  }

  const checks = [];
  if (phase === 'consumer' || phase === 'all') {
    checks.push(runFixture('consumer', 'ruflo-codex-hooks.mjs'));
  }
  if (phase === 'lifecycle' || phase === 'all') {
    checks.push(runFixture('lifecycle', 'codex-hooks.mjs'));
  }

  const result = {
    phase,
    ok: checks.every((check) => check.ok),
    checks,
    fullRegression: 'Run npm test separately at the release gate. It is intentionally not repeated by this focused check.',
  };
  console.log(JSON.stringify(result, null, 2));
  return result.ok ? 0 : 1;
}

if (path.resolve(process.argv[1] || '') === fileURLToPath(import.meta.url)) {
  process.exitCode = main();
}
