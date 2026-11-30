#!/usr/bin/env node
// Reuse ruvnet/ruflo's build-codex-mod-hooks.mjs options and exact source closures.
// Development only: ESBUILD_MODULE points to esbuild 0.25.0 (upstream CI pin).
// Installed patches need only the generated standalone bundles, never a compiler/network fetch.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { buildSource, entrySource } from '../lib/ruflo-codex-mod-exports/entries.mjs';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const target = path.join(root, 'lib/ruflo-codex-mod-exports');
const source = JSON.parse(fs.readFileSync(path.join(root, 'test/fixtures/ruflo-codex-mod-exports/source-profiles.json')));
const profiles = JSON.parse(fs.readFileSync(path.join(target, 'profiles.json')));
const runtime = fs.readFileSync(path.join(target, 'native-runtime.mjs'));
const hash = value => crypto.createHash('sha256').update(value).digest('hex');
const esbuild = createRequire(import.meta.url)(process.env.ESBUILD_MODULE || 'esbuild');
if (esbuild.version !== '0.25.0') throw new Error('Use reviewed upstream CI esbuild 0.25.0');
const temp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ruflo-native-exports-')));
const receipts = {};
try {
  for (const [plugin, data] of Object.entries(source)) {
    const dir = path.join(temp, plugin);
    const sourceChanges = [];
    for (const [relative, bytes] of Object.entries(data.files)) {
      if (hash(bytes) !== profiles[plugin].sourceHashes[relative]) throw new Error(`Source drift: ${plugin}/${relative}`);
      const next = buildSource(plugin, relative, bytes);
      if (next !== bytes) sourceChanges.push({ relative, originalSha256: hash(bytes), compiledSha256: hash(next) });
      const file = path.join(dir, relative); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, next);
    }
    fs.writeFileSync(path.join(dir, 'runtime.mjs'), runtime);
    const entry = entrySource(plugin, data.files); fs.writeFileSync(path.join(dir, 'codex.ts'), entry);
    const built = esbuild.buildSync({ entryPoints: [path.join(dir, 'codex.ts')], bundle: true,
      platform: 'node', target: 'node20', format: 'cjs', minifyWhitespace: true,
      outfile: path.join(dir, 'codex-hook.cjs'), write: false, logLevel: 'silent', metafile: true });
    const inputs = Object.keys(built.metafile.inputs).map(f => path.relative(dir, path.resolve(f)));
    if (inputs.some(f => f.startsWith('..') || f.includes('register.ts'))) throw new Error(`Foreign source or SDK registration: ${plugin}`);
    const body = `// Generated from exact ruvnet/ruflo sources (MIT), native Codex export #3688.\n${built.outputFiles[0].text}`;
    const output = path.join(target, 'bundles', `${plugin}.cjs`);
    if (process.argv.includes('--check')) {
      if (fs.readFileSync(output, 'utf8') !== body) throw new Error(`Native bundle drift: ${plugin}`);
    } else fs.writeFileSync(output, body);
    receipts[plugin] = { bundleSha256: hash(body), entrySha256: hash(entry), runtimeSha256: hash(runtime), inputs,
      ...(sourceChanges.length ? { sourceChanges } : {}) };
  }
  const receipt = `${JSON.stringify({ upstreamCommit: 'c2f4d419ca9e55b8087421c31e74e928ecf1ebe7', esbuild: esbuild.version, bundles: receipts }, null, 2)}\n`;
  const file = path.join(target, 'build-receipt.json');
  if (process.argv.includes('--check')) { if (fs.readFileSync(file, 'utf8') !== receipt) throw new Error('Build receipt drift'); }
  else fs.writeFileSync(file, receipt);
  console.log(`native Codex exports: ${Object.keys(receipts).length} qualified bundles; explicit PII-only decision policy`);
} finally { fs.rmSync(temp, { recursive: true, force: true }); }
