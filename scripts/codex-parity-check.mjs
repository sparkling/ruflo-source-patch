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
  console.log('Usage: node scripts/codex-parity-check.mjs [--phase consumer|lifecycle|all]');
}

function phaseArg() {
  const index = process.argv.indexOf('--phase');
  if (index === -1) return 'all';
  return process.argv[index + 1] || '';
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

const phase = phaseArg();
if (phase === '--help' || process.argv.includes('-h')) {
  usage();
  process.exit(0);
}
if (!['consumer', 'lifecycle', 'all'].includes(phase)) {
  usage();
  process.exit(2);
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
process.exitCode = result.ok ? 0 : 1;
