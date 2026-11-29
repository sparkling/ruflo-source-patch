// Published shared-sqlite.js replacement (#3693). Execute its actual resolver
// against inert dependency identities; never load a native addon or a database.
import vm from 'node:vm';
import path from 'node:path';
import { nativeFunction, nativeHash, nativeScript } from '../cwd/native-root-contract.mjs';
import { MARKER } from './patcher.mjs';

const SHARED_HASH = '74d09726eaec30be1b0f1052714d4c4c874c1f5a0d7578a122bbe8400858130d';
const once = (source, needle) => source.split(needle).length === 2;

export function exerciseSharedSqliteSources({ shared, bridge, graph, initializer }) {
  try {
    if ([shared, bridge, graph, initializer].some(s => typeof s !== 'string' || s.includes(MARKER)))
      throw Error('native source missing or local SQLite-owner patch remains');
    if (nativeHash(shared) !== SHARED_HASH) throw Error('unreviewed native shared SQLite resolver');
    const graphBody = nativeFunction(graph, 'getBridgeDb');
    const recovery = nativeFunction(initializer, 'recoverMemoryDatabase');
    const repair = nativeFunction(initializer, 'repairVectorIndexes');
    for (const source of [graph, initializer])
      if (!once(source, "import { loadBetterSqlite3 } from './shared-sqlite.js';"))
        throw Error('native shared loader import changed');
    if (!once(graphBody, 'BetterSqlite3 = await loadBetterSqlite3();')
      || !once(recovery, 'Database = await loadBetterSqlite3();')
      || !once(repair, 'Database = await loadBetterSqlite3();')
      || !once(bridge, "import { resolveAgentdbBetterSqlite3 } from './shared-sqlite.js';")
      || !once(bridge, "const Database = (resolveAgentdbBetterSqlite3() ?? cjsRequire('better-sqlite3'));"))
      throw Error('native consumer constructor wiring changed');
    for (const mode of ['memory-driver', 'legacy-agentdb', 'unavailable']) {
      const Memory = function Memory() {}, Agent = function Agent() {};
      const memoryEntry = '/proof/memory/index.js', agentEntry = '/proof/agentdb/index.js';
      const context = vm.createContext({
        dirname: path.dirname, join: path.join,
        existsSync: file => mode === 'memory-driver' && file === '/proof/memory/agentdb-native-driver.js',
        createRequire: from => {
          const require = name => {
            if (name !== 'better-sqlite3' || mode === 'unavailable') throw Error('dependency unavailable');
            if (from === memoryEntry) return Memory;
            if (from === agentEntry) return Agent;
            throw Error('foreign SQLite binding selected');
          };
          require.resolve = name => {
            if (mode === 'unavailable') throw Error('owner unavailable');
            if (name === '@claude-flow/memory') return memoryEntry;
            if (name === 'agentdb') return agentEntry;
            throw Error('unexpected dependency');
          };
          return require;
        },
      }, { microtaskMode: 'afterEvaluate' });
      const run = code => vm.runInContext(code, context, { timeout: 1000 });
      run(nativeScript(shared).replaceAll('import.meta.url', "'file:///proof/cli/shared-sqlite.js'"));
      const expected = mode === 'memory-driver' ? Memory : mode === 'legacy-agentdb' ? Agent : null;
      if (run('resolveAgentdbBetterSqlite3()') !== expected) throw Error(mode + ': wrong native owner');
      if (mode !== 'unavailable') {
        run('globalThis.selected = undefined; loadBetterSqlite3().then(value => { globalThis.selected = value; });');
        if (context.selected !== expected) throw Error(mode + ': async consumer changed owner');
      }
      // Native optional-dependency fallback remains native. We neither execute
      // its import here nor impose the former local refusal policy on it.
    }
    return { ok: true };
  } catch (error) { return { ok: false, evidence: error.message }; }
}
