// Native Codex entry declarations for exact upstream plugin source profiles (#3688).
// No Claude SDK register(), command engine, option store, tool execution or recall shim.
export const POLICY_OPTIONS = Object.freeze({
  'ruflo-federation': { piiGuard: false },
  'ruflo-goals': { personal: false },
  'ruflo-intelligence': { piiGuard: false },
  'ruflo-observability': { piiGuard: false },
});

// The owner requires PII-only findings to be informational. Reuse existing options;
// observability alone needs this optional decision seam, after its unchanged scanner.
// Original Claude sources remain immutable. Default behavior of the pure guard is unchanged.
export function buildSource(plugin, relative, source) {
  if (plugin !== 'ruflo-observability' || relative !== 'hooks/guard.ts') return source;
  const replacements = [
    ['_opts: ModOptions, stats: Stats', '_opts: ModOptions & { readonly piiGuard?: boolean }, stats: Stats'],
    ['const found = textsOf(input).flatMap(secretsIn)', `const found = textsOf(input).flatMap(secretsIn)
    .filter(name => _opts.piiGuard !== false || (name !== 'us ssn' && name !== 'payment card number'))`],
  ];
  for (const [before, after] of replacements) {
    if (source.split(before).length !== 2) throw new Error('Unknown observability PII decision profile');
    source = source.replace(before, after);
  }
  return source;
}

const counted = new Set(['jujutsu', 'knowledge-graph', 'loop-workers', 'metaharness']);
const vectors = new Set(['rag-memory', 'ruvector', 'ruvllm', 'rvf']);
const watched = new Set(['security-audit', 'testgen', 'workflows']);

export function entrySource(plugin, files) {
  const name = plugin.replace(/^ruflo-/, '');
  let imports = `import * as g from './hooks/guard';\nimport { readOptions } from './hooks/options';\n`;
  let state = `import { newStats, STATUS_PATH, statusText } from './hooks/status';\n`;
  let scope = 'false', call = 'g.verdict(tool, input, opts)', count = 'if (reason !== undefined) stats.blocked++;';
  let mode = ['daa', 'docs'].includes(name) ? 'opts.guard' : 'opts';
  let writers = [], extra = '';
  if (counted.has(name)) {
    // These four published modules keep the same small status projection inside register.ts.
    // Extract only its exact pure constants/body; never bundle or execute register().
    const source = files['hooks/register.ts'];
    const statusPath = source.match(/^const STATUS_PATH = ('[^']+')$/m)?.[1];
    const body = source.match(/^  const body = (\{ version: 1, updatedMs: await \$\.clock\.now\(\),[^\n]+\})$/m)?.[1];
    if (!statusPath || !body || !source.includes('calls: {}, blocked: 0, recent: []')) throw new Error('Unknown native counter profile');
    state = `const newStats = () => ({ calls: {}, blocked: 0, recent: [] });\nconst STATUS_PATH = ${statusPath};\n`
      + `const statusText = (stats, opts, now) => JSON.stringify(${body.replace('await $.clock.now()', 'now')
        .replaceAll('s.opts', 'opts').replaceAll('s.calls', 'stats.calls').replaceAll('s.blocked', 'stats.blocked')
        .replaceAll('s.recent', 'stats.recent').replace('total(s)', 'Object.values(stats.calls).reduce((a,b) => a+b, 0)')});\n`;
    scope = 'g.isOwn(g.shortName(tool), input)';
    call = 'g.isOwn(g.shortName(tool), input) ? g.verdict(g.shortName(tool), input, opts, stats?.calls ?? {}) : undefined';
    count = `if (!g.isOwn(g.shortName(tool), input)) return;
      const name = g.shortName(tool);
      if (reason !== undefined) stats.blocked++; else stats.calls[name] = (stats.calls[name] ?? 0) + 1;
      stats.recent.push(reason !== undefined ? 'refused ' + name : name);
      if (stats.recent.length > 5) stats.recent.splice(0, stats.recent.length - 5);`;
    if (name === 'loop-workers') extra = `authoritative: true,
      validStats: s => s && typeof s.calls === 'object' && s.calls !== null && !Array.isArray(s.calls)
        && Object.entries(s.calls).every(([k,v]) => k.startsWith('hooks_worker-') && Number.isSafeInteger(v) && v >= 0)
        && Number.isSafeInteger(s.blocked) && s.blocked >= 0 && Array.isArray(s.recent)
        && s.recent.length <= 5 && s.recent.every(v => typeof v === 'string'),`;
  } else if (vectors.has(name)) {
    imports += `import * as t from './hooks/tools';\n`;
    scope = 't.isWriter(tool)';
    count = `if (!t.isOwned(tool) && !t.isWriter(tool)) return;
      if (reason === undefined) stats.seen++; else { stats.blocked++; stats.lastBlocked = t.shortName(tool); }`;
  } else if (watched.has(name)) {
    // The existing transport refuses malformed memory writers even when their namespace is hidden.
    if (name !== 'testgen') writers = ['memory_store', 'agentdb_hierarchical-store', 'agentdb_pattern-store'];
    if (name === 'workflows') scope = 'g.watched(tool, input) !== undefined';
    count = `const label = g.watched(tool, input); if (label === undefined) return;
      stats.checked++; stats.seen[label] = (stats.seen[label] ?? 0) + 1;
      if (reason !== undefined) { stats.blocked++; stats.lastReason = reason.slice(0,160); }`;
  } else if (['agent', 'aidefence', 'autopilot'].includes(name)) {
    scope = 'g.owns(tool, input)';
    count = `if (!g.owns(tool, input)) return; stats.calls++; if (reason !== undefined) stats.blocked++;`;
    if (name === 'agent') {
      imports += `import { managedVerdict, managedName } from './hooks/managed';\n`;
      scope = '(g.owns(tool, input) || !!managedName(tool))';
      call = 'managedVerdict(tool, input, opts) ?? g.verdict(tool, input)';
      count = `if (!g.owns(tool, input) && !managedName(tool)) return; stats.calls++;
        if (reason !== undefined) { stats.blocked++; stats.lastDenied = managedVerdict(tool, input, opts) ? 'policy' : 'secret'; }`;
    }
  } else if (name === 'agentdb') {
    imports += `import { isWriter } from './hooks/tools';\n`;
    imports += `import importFs from 'node:fs';\nimport importNodePath from 'node:path';
import { isImport, importPath, readImport, importVerdict, IMPORT_MAX_BYTES } from './hooks/import';\n`;
    scope = '(isWriter(tool) || isImport(tool))';
    call = 'g.verdict(tool, input) ?? (isImport(tool) ? await importRefusal(input, event) : undefined)';
    // Reuse the native best-effort file screen. This binds its two fs operations;
    // it is not another scanner, import implementation or MCP/recall transport.
    state += `async function importRefusal(input, event) {
  let fd;
  try {
    const file = importPath(input, event.cwd, process.env.HOME);
    if (file === undefined) return undefined;
    const roots = [event.cwd, process.env.HOME].filter(p => typeof p === 'string' && importNodePath.isAbsolute(p))
      .flatMap(p => { try { return [importFs.realpathSync(p)]; } catch { return []; } });
    const stamp = s => [s.dev, s.ino, s.size, s.mtimeMs, s.ctimeMs].join(':');
    let original;
    const sameFile = () => {
      if (importFs.realpathSync(file) !== file || !roots.some(root => file.startsWith(root + importNodePath.sep))) throw Error('unbound import file');
      const stat = importFs.lstatSync(file);
      if (!stat.isFile() || stat.isSymbolicLink() || original && stamp(stat) !== stamp(original)) throw Error('changed import file');
      return stat;
    };
    const text = await readImport({
      stat: async () => {
        original = sameFile();
        fd = importFs.openSync(file, importFs.constants.O_RDONLY | importFs.constants.O_NOFOLLOW | importFs.constants.O_NONBLOCK);
        const stat = importFs.fstatSync(fd);
        if (!stat.isFile() || stamp(stat) !== stamp(original)) throw Error('changed import descriptor');
        return { kind: 'file', size: stat.size };
      },
      read: async () => {
        sameFile();
        const bytes = Buffer.alloc(IMPORT_MAX_BYTES + 1); let used = 0, n;
        while (used < bytes.length && (n = importFs.readSync(fd, bytes, used, bytes.length - used, used)) > 0) used += n;
        if (used > IMPORT_MAX_BYTES || stamp(importFs.fstatSync(fd)) !== stamp(original)) throw Error('changed or oversized import');
        sameFile();
        return bytes.subarray(0, used).toString('utf8');
      },
    }, file);
    return text === undefined ? undefined : importVerdict(text);
  } catch { return undefined; } // Native readImport is best-effort; a skip is not a clean-screen proof.
  finally { if (fd !== undefined) importFs.closeSync(fd); }
}\n`;
  } else if (name === 'browser') {
    imports += `import { noteBlocked } from './hooks/status';\n`;
    scope = "g.verdict(tool, {}, opts) !== undefined";
    call = `(() => { const v = g.verdict(tool, input, opts); return v && v !== 'pass' ? v.reason : undefined; })()`;
    count = `const v = g.verdict(tool, input, opts); if (v === 'pass') stats.checked++;
      else if (v !== undefined) noteBlocked(stats, v.rule);`;
  } else if (name === 'daa') {
    scope = "(tool.startsWith('mcp__') ? tool.slice(tool.lastIndexOf('__') + 2) : tool).startsWith('daa_')";
  } else if (name === 'docs') {
    writers = ['memory_store', 'hooks_worker-dispatch'];
  } else if (name === 'graph-intelligence') {
    scope = 'g.isGraphTool(tool)';
    count += ' if (reason !== undefined) stats.lastDenied = tool;';
  } else if (name === 'federation') {
    writers = ['x_federation_publish', 'x_federation_channel_publish', 'x_federation_sync',
      'x_federation_invite_mint', 'federation_bbs_publish', 'federation_bbs_sync', 'memory_store'];
    mode = 'opts.guard';
  } else if (name === 'goals') {
    writers = ['memory_store', 'agentdb_hierarchical-store', 'agentdb_pattern-store',
      'agentdb_batch', 'hooks_intelligence_pattern-store', 'task_create'];
    imports += `import { modeOf } from './hooks/options';\n`;
    mode = 'modeOf(opts)';
    count += ' if (reason !== undefined) stats.lastDenied = tool;';
  } else if (name === 'intelligence') {
    writers = ['hooks_intelligence_pattern-store', 'hooks_intelligence_trajectory-step',
      'hooks_intelligence_trajectory-end', 'neural_train', 'hooks_transfer', 'memory_store'];
    scope = `(tool.startsWith('mcp__') ? tool.slice(tool.lastIndexOf('__') + 2) : tool).replace(/_/g, '-') === 'hooks-intelligence-reset'`;
    imports += `import { modeOf } from './hooks/options';\n`;
    mode = 'modeOf(opts)';
    count += ' if (reason !== undefined) stats.lastDenied = tool;';
  } else if (name === 'observability') {
    writers = ['memory_store', 'agentdb_pattern-store', 'agentdb_hierarchical-store', 'agentdb_batch'];
    // verdict mutates courtesy counters, not admission authority. Reuse it with the persisted stats in count.
    call = 'g.verdict(tool, input, opts, newStats())';
    count = 'g.verdict(tool, input, opts, stats); if (reason !== undefined) stats.blocked++;';
  } else throw new Error(`No reviewed native entry: ${plugin}`);

  const options = POLICY_OPTIONS[plugin];
  const readOptions = options && name !== 'observability'
    ? `readOptions(${JSON.stringify(options)})` : 'readOptions(undefined)';
  return `${imports}${state}
import { runCodexHook, hookFailure } from './runtime.mjs';
// Codex does not consume Claude userConfig. Explicit operator policy removes only PII-only refusals.
const opts = ${name === 'observability' ? `{ ...${readOptions}, piiGuard: false }` : readOptions};
runCodexHook({ name: ${JSON.stringify(plugin)}, writers: ${JSON.stringify(writers)}, ${extra}
  guarded: (tool, input) => ${scope},
  verdict: ${name === 'agentdb' ? 'async ' : ''}(tool, input, stats, event) => ${call}, newStats, statusPath: STATUS_PATH,
  statusText: (stats, now) => statusText(stats, ${mode}, now),
  count: (stats, tool, input, reason) => { ${count} },
}).catch(() => hookFailure(${JSON.stringify(plugin)}));\n`;
}
