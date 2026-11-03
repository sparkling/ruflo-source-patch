import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { discover } from './patcher.mjs';
import { composeSource } from '../plugin-compose.mjs';
import { readState } from '../cwd/state.mjs';

// Execute only the native handler with synthetic bridge/import boundaries.
export async function exercisePatternSearchEmpty(source) {
  const start = source.indexOf('export const agentdbPatternSearch = {');
  const end = source.indexOf('\n};', start) + 3;
  const validationStart = source.indexOf('const MAX_STRING_LENGTH');
  const validationEnd = source.indexOf('// Lazy-cached bridge module');
  assert(start >= 0 && end > start && validationStart >= 0 && validationEnd > validationStart,
    'native pattern search handler boundaries unavailable');
  const body = source.slice(start, end).replace('export const ', 'const ')
    .replaceAll("await import('../memory/memory-initializer.js')", 'await fixtureImport()');
  const make = new Function('getBridge', 'fixtureImport', 'validateText',
    source.slice(validationStart, validationEnd) + '\n' + body + '\nreturn agentdbPatternSearch.handler;');
  const input = { query: 'synthetic native search fixture', topK: 30, minConfidence: 0 };
  async function run(native, throws = false) {
    let imports = 0, bridgeCalls = 0;
    const handler = make(async () => ({ bridgeSearchPatterns: async args => {
      bridgeCalls++; assert.deepEqual(args, input);
      if (throws) throw new Error('fixture native refusal');
      return native;
    } }), async () => {
      imports++;
      return { searchEntries: async () => ({ success: true, results: [] }),
        listEntries: async () => ({ entries: [] }), getEntry: async () => ({ found: false }) };
    }, () => ({ valid: true }));
    return { result: await handler(input), imports, bridgeCalls };
  }
  for (const results of [[], [{ id: 'fixture', content: 'synthetic learning', score: 1 }]]) {
    const native = { controller: 'reasoningBank', results };
    const checked = await run(native);
    assert.strictEqual(checked.result, native, 'healthy native search must preserve its result, including zero hits');
    assert.equal(checked.imports, 0, 'healthy native search must not enter fallback');
    assert.equal(checked.bridgeCalls, 1);
  }
  for (const native of [null, { controller: 'unavailable', results: [] },
    { controller: 'reasoningBank', results: [], degraded: true },
    { controller: 'reasoningBank', results: [], success: false },
    { controller: 'reasoningBank', results: [], error: 'fixture refusal' },
    { controller: 'reasoningBank', results: null }]) {
    const checked = await run(native);
    assert.equal(checked.result.degraded, true, 'unavailable/failed native paths cannot become healthy');
    assert.notEqual(checked.result.controller, 'reasoningBank');
    assert.equal(checked.imports, 1);
  }
  const fallback = await run({ controller: 'bridge-fallback', results: [{ id: 'fallback' }] });
  assert.equal(fallback.result.degraded, true);
  assert.equal(fallback.result.controller, 'bridge-fallback');
  assert.equal(fallback.imports, 0);
  const refused = await run(null, true);
  assert.equal(refused.result.error, 'fixture native refusal');
  assert.equal(refused.imports, 0);
  return { cases: 10, nativeCalls: 0, qualification: 'Synthetic handler boundaries; no native store or controller access.' };
}

export function probePatternSearchEmptyReplacement({ files = discover(), installed = readState().pluginTargets } = {}) {
  let temporary;
  try {
    if (!files.length) return { state: 'unknown', evidence: 'no installed native pattern search source' };
    temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'rsp-pattern-search-empty-'));
    for (const [index, file] of files.entries()) {
      const read = candidate => {
        const stat = fs.lstatSync(candidate);
        if (!stat.isFile() || stat.isSymbolicLink() || !stat.size) throw new Error('unsafe native pattern search source');
        return fs.readFileSync(candidate, 'utf8');
      };
      let source = read(file);
      if (source.includes('ruflo-source-patch')) {
        const pristine = read(file + '.rsp-backup');
        if (pristine.includes('ruflo-source-patch') || composeSource(pristine, installed, { file }) !== source)
          throw new Error('unproved pristine composition');
        source = pristine;
      }
      const fixture = path.join(temporary, `${index}.js`); fs.writeFileSync(fixture, source);
      const child = spawnSync(process.execPath, ['--input-type=module', '-e',
        `import fs from 'node:fs'; import { exercisePatternSearchEmpty } from ${JSON.stringify(import.meta.url)};
        await exercisePatternSearchEmpty(fs.readFileSync(process.argv[1], 'utf8'));`, fixture],
      { encoding: 'utf8', timeout: 6000, maxBuffer: 1024 * 1024, env: { HOME: temporary, PATH: process.env.PATH || '' } });
      if (child.error || child.status !== 0) throw new Error(child.error?.message || child.stderr || 'native pattern search proof failed');
    }
    return { state: 'superseded', evidence: `${files.length} pristine native handlers preserve healthy zero-hit searches and retain degraded/error outcomes` };
  } catch (error) { return { state: 'live', evidence: `native pattern search proof failed: ${error.message}` }; }
  finally { if (temporary) fs.rmSync(temporary, { recursive: true, force: true }); }
}
