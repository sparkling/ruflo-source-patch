// Brain 5.4.1 already carries native correlation and terminal stderr. Preserve it;
// add the existing hashed-key compatibility and observer without replacing capture.
export function nativeSpecs(legacy) {
  const find = (relative, id) => legacy.find(s => s.relative === `scripts/${relative}`).edits.find(e => e.id === id);
  const edit = (id, from, to) => ({ id, from, to });
  const scope = relative => find(relative, 'scope-import');
  const checkpoint = legacy.find(s => s.relative === 'scripts/ruflo-memory-hooks.mjs').edits
    .filter(e => e.id.startsWith('checkpoint-diagnostic-')).map(e => {
      if (e.id === 'checkpoint-diagnostic-failed') return {
        ...e, from: e.from.replace('key, skipped:', 'key, db: store.db, project: store.root, skipped:'),
        to: e.to.replace('key, skipped:', 'key, db: store.db, project: store.root, skipped:'),
      };
      if (e.id === 'checkpoint-diagnostic-readback') return {
        ...e, from: e.from.replace('namespace: store.namespace, verified:', 'namespace: store.namespace, db: store.db, project: store.root, verified:'),
        to: e.to.replace('namespace: store.namespace, verified:', 'namespace: store.namespace, db: store.db, project: store.root, verified:'),
      };
      if (e.id === 'checkpoint-diagnostic-helper') return { ...e,
        to: '// ruflo-source-patch (stuinfla/ruvnet-brain#518 capture-diagnostics): native checkpoint observer.\n' + e.to };
      return e;
    });
  return [
    { relative: 'scripts/hook-failures.mjs', identity: 'const CORRELATION_FIELDS = ', edits: [
      find('hook-failures.mjs', 'scope-helper'),
      edit('native-key-correlation', "const CORRELATION_FIELDS = ['store', 'project', 'session', 'key'];",
        "const CORRELATION_FIELDS = ['store', 'project', 'session', 'key', 'expectedKey'];"),
    ] },
    { relative: 'scripts/ruflo-memory-hooks.mjs', identity: 'export function rufloMemory(args,',
      guard: source => source.includes('captureFailureReason({ stderr: cleanErr, stdout: cleanOut }, error.code ?? error.signal'), edits: checkpoint },
    { relative: 'scripts/session-snapshot-hook.mjs', identity: 'const correlationFields = ', edits: [
      scope('session-snapshot-hook.mjs'),
      edit('native-checkpoint-key', "  ...(key ? { key: String(key).slice(0, 80) } : {}),",
        "  ...(key ? { key: String(key).slice(0, 80), ...failureScope({ expectedKey: String(key) }) } : {}),"),
    ] },
    { relative: 'scripts/learn-capture.mjs', identity: 'export function captureLearning(',
      guard: source => source.includes('let tool; let action; let corr = {};'), edits: [
        scope('learn-capture.mjs'),
        edit('native-shed-key', '    error: SHED_ERROR,', '    error: SHED_ERROR,\n    ...validFailureScope(corr),'),
        edit('native-parent-key', '    corr = {\n      ...(store ? { store } : {}),',
          '    corr = {\n      ...failureScope({ expectedKey: key, project: context.projectDir || input.cwd }),\n      ...(store ? { store } : {}),'),
        edit('native-parent-resolved-store', 'observation, { env, deadline: Date.now() + 6000 }',
          'observation, { env, deadline: Date.now() + 6000, diagnostics: corr }'),
        edit('native-detached-envelope', '        ...(observation ? { RUVNET_LEARN_OBSERVATION:',
          '        RUVNET_LEARN_FAILURE_SCOPE: JSON.stringify(validFailureScope(correlation)),\n        ...(observation ? { RUVNET_LEARN_OBSERVATION:'),
        edit('native-child-scope', '  let obsKey;\n  let corr = {};',
          "  let obsKey;\n  let corr = {};\n  try { corr = validFailureScope(JSON.parse(process.env.RUVNET_LEARN_FAILURE_SCOPE || '{}')); } catch { /* no unverified attribution */ }"),
        edit('native-child-key', '    obsKey = observationKey(observation);',
          '    obsKey = observationKey(observation);\n    Object.assign(corr, failureScope({ expectedKey: obsKey }));'),
        edit('native-distill-store', 'distillObservations(binary, context, { env: process.env })',
          'distillObservations(binary, context, { env: process.env, diagnostics: corr })'),
        edit('native-child-resolved-store', 'observation, { env: process.env, deadline: Date.now() + 14_000, allowed:',
          'observation, { env: process.env, deadline: Date.now() + 14_000, diagnostics: corr, allowed:'),
      ] },
    { relative: 'scripts/turn-outcome-capture.mjs', identity: 'export function runSteps(',
      guard: source => source.includes('const judgeReadback = '), edits: [
        scope('turn-outcome-capture.mjs'),
        find('turn-outcome-capture.mjs', 'binding-scope'),
        edit('native-readback-terminal', "return result.status === 0 ? String(result.stdout || '').replace(/\\r?\\n$/, '') : null;",
          "return result.status === 0 && !result.error && !result.signal ? String(result.stdout || '') : null;"),
        edit('native-child-key', '        ...(key ? { key } : {}),',
          '        ...validFailureScope(queued.failureScope),\n        ...(key ? { key, ...failureScope({ expectedKey: key }) } : {}),'),
      ] },
  ];
}
