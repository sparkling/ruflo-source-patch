// Frozen CLI contract checks for #5470 and #5474. The runner combines pinned
// inputs.json excerpts with the command block in patcher.mjs and feedback.mjs
// from lib/ruflo-post-edit-status. All effects are simulated.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { runInNewContext } from 'node:vm';

const evaluate = (text, names, context = {}) =>
  runInNewContext(text.replace(/^export /gm, '') + '\n({' + names + '})', context);
const hash = text => createHash('sha256').update(text).digest('hex');
const stamp = 1700000000000;
const clock = class extends Date { static now() { return stamp; } };

export async function cliContract(source, requests) {
  const { parser, validator, patcher, feedback, command, edit, task, bridge } = source;
  const { validatePath } = evaluate(validator, 'validatePath');
  const { CommandParser } = evaluate(parser, 'CommandParser');
  const action = evaluate(patcher, 'patchSource, reverse, isPatched', { createHash });
  const pair = evaluate(feedback, 'patchFeedback, reverseFeedback');
  const base = { command, bridge, hooks: edit + '\n' + task };
  // The store flag must reach BOTH projections before the command can require it.
  // No writes or transport. Return only a complete, verified projection.
  function projectAnchors(input) {
    const result = pair.patchFeedback(input);
    const c = action.patchSource(input.command);
    assert.deepEqual(Array.from(c.missing), []);
    assert.ok(action.isPatched(c.next));
    return { ...result, command: c.next };
  }
  const reverse = x => ({ ...pair.reverseFeedback(x), command: action.reverse(x.command) });
  const fixed = projectAnchors(base);
  const matches = (x, y) => ['bridge','hooks','command'].every(k => x[k] === y[k]);
  // Anchor checks alone deliberately permit unrelated sibling changes. For
  // this frozen group, refuse a partial revision or any unqualified bytes.
  function project(input) {
    if (!matches(input, base) && !matches(input, fixed)) throw new Error('unexpected CLI group');
    const result = projectAnchors(input);
    assert.deepEqual(result, fixed);
    return result;
  }
  const earlier = { ...fixed, bridge: fixed.bridge.replace('updated > 0 &&', 'true &&') };
  assert.notEqual(earlier.bridge, fixed.bridge);
  assert.deepEqual(projectAnchors(earlier), earlier);
  assert.throws(() => project(earlier), /unexpected CLI group/);
  // All six partial revisions must fail before any component can change.
  for (const mask of [1, 2, 3, 4, 5, 6]) {
    const mixed = {
      command: (mask & 1 ? fixed : base).command,
      bridge: (mask & 2 ? fixed : base).bridge,
      hooks: (mask & 4 ? fixed : base).hooks,
    };
    const before = { ...mixed };
    assert.throws(() => project(mixed), /unexpected CLI group/);
    assert.deepEqual(mixed, before);
  }
  assert.deepEqual(project(fixed), fixed);
  assert.deepEqual(reverse(fixed), base);
  assert.deepEqual(project(reverse(fixed)), fixed);
  assert.equal(fixed.hooks.split('stored: feedbackResult.stored').length, 3);
  for (const bad of [
    { ...base, bridge: fixed.bridge }, { ...base, hooks: fixed.hooks },
    { ...base, bridge: base.bridge + base.bridge }, { ...base, hooks: base.hooks + task },
    { ...base, command: command + command },
    { ...base, command: command.replace('mcpFailed', 'changed') },
    { ...fixed, command: fixed.command.replace('feedback.stored === true', 'true') },
    { ...fixed, hooks: fixed.hooks.replace('stored: feedbackResult.stored', 'stored: false') },
    { ...fixed, bridge: fixed.bridge.replace('success: updated > 0', 'success: true') },
  ]) {
    const before = { ...bad };
    assert.throws(() => projectAnchors(bad));
    assert.throws(() => project(bad), /unexpected CLI group/);
    assert.deepEqual(before, bad);
  }

  let trials = 0;
  async function invoke(parts, argv, format, { store = { success: true }, trajectory = false,
    alter = result => result, unavailable = false } = {}) {
    trials++;
    const effects = [], output = [], mcp = [], hookResults = [];
    const intelligence = {
      recordTrajectory: async () => trajectory,
      getIntelligenceStats: () => ({ trajectoriesRecorded: 0 }),
    };
    // Substitute only the exact import sites in memory. No actual registry,
    // owner, store, learning or module import is reachable from these blocks.
    const bridgeScope = {
      operationContext: { getStore: () => ({ active: true }) },
      validateFeedbackPatterns: () => [], getRegistry: async () => unavailable ? null : new Map(),
      inertIntelligence: intelligence, Date: clock,
      bridgeStoreEntry: async input => {
        effects.push(input);
        if (store instanceof Error) throw store;
        return store;
      },
    };
    const code = parts.bridge.replace("await import('./intelligence.js')", 'inertIntelligence');
    assert.doesNotMatch(code, /import\(/);
    const inertBridge = evaluate(code, 'bridgeRecordFeedback', bridgeScope);
    const editCode = parts.hooks.split('\nexport const hooksPostTask = {')[0]
      .replace("await import('../memory/memory-bridge.js')", 'inertBridge')
      .replace("await import('../memory/intelligence.js')", 'inertIntelligence');
    assert.doesNotMatch(editCode, /import\(/);
    const { hooksPostEdit } = evaluate(editCode, 'hooksPostEdit', {
      validatePath, inertBridge, inertIntelligence: intelligence, Date: clock,
      rspRecordedTrajectory: async () => undefined,
    });
    const { postEditCommand } = evaluate(parts.command, 'postEditCommand', {
      MCPClientError: Error, Date: clock,
      output: {
        printInfo() {}, highlight: x => x, writeln() {},
        printSuccess: text => output.push({ text }), printError: error => output.push({ error }),
        printJson: json => output.push({ json }),
      },
      callMCPTool: async (name, params) => {
        mcp.push({ name, params });
        const result = await hooksPostEdit.handler(params);
        hookResults.push(result);
        return alter(result);
      },
    });
    const local = new CommandParser({ allowUnknownFlags: true });
    local.registerCommand({ name: 'hooks', subcommands: [postEditCommand] });
    const parsed = local.parse(argv);
    assert.deepEqual(Array.from(parsed.command), ['hooks', 'post-edit']);
    assert.deepEqual(Array.from(parsed.positional), []);
    assert.equal(parsed.flags.file, argv[3]);
    assert.equal(parsed.flags.success, argv[5] === 'true');
    const result = await postEditCommand.action({ flags: { ...parsed.flags, format }, args: [] });
    assert.equal(mcp.length, 1);
    assert.equal(mcp[0].name, 'hooks_post-edit');
    assert.equal(mcp[0].params.filePath, argv[3]);
    assert.equal(mcp[0].params.success, argv[5] === 'true');
    assert.equal(hookResults.length, 1);
    assert.equal(output.length, 1);
    if (effects.length) {
      assert.equal(effects.length, 1);
      const value = JSON.parse(effects[0].value);
      assert.equal(value.taskId, 'edit-' + argv[3] + '-' + stamp);
      assert.equal(value.success, argv[5] === 'true');
      assert.equal(value.quality, value.success ? 0.85 : 0.3);
      assert.equal(effects[0].key, 'feedback-' + value.taskId);
      assert.equal(effects[0].namespace, 'feedback');
    }
    return { result, output: output[0], hook: hookResults[0], effects };
  }

  const positive = requests.find(c => c.argv[5] === 'true').argv;
  const negative = requests.find(c => c.argv[5] === 'false').argv;
  const invalid = requests.find(c => c.argv[3] === '../outside').argv;
  for (const format of ['json', 'text']) {
    // Negative edit with successful synthetic store, and the converse.
    const original = await invoke(base, negative, format);
    assert.equal(original.result.exitCode, 1);
    assert.equal(original.hook.success, false);
    const refused = { store: { success: false }, trajectory: true };
    assert.equal((await invoke(base, positive, format, refused)).result.success, true);
    assert.equal((await invoke({ ...fixed, command }, positive, format, refused)).result.success, true);
    assert.equal((await invoke({ ...base, command: fixed.command }, positive, format)).result.exitCode, 1);
    const rejected = await invoke(fixed, invalid, format);
    assert.equal(rejected.effects.length, 0);
    assert.equal(rejected.result.exitCode, 1);
    assert.match(rejected.hook.error, /path traversal/);
    for (const { argv } of requests.filter(call => call.argv !== invalid)) {
      const good = await invoke(fixed, argv, format);
      assert.equal(good.effects.length, 1);
      assert.equal(good.hook.feedback.stored, true);
      assert.equal(good.hook.success, argv[5] === 'true');
      assert.equal(good.result.success, true);
      if (format === 'json') {
        assert.equal(good.result.exitCode, 0);
        assert.equal(good.output.json.success, good.hook.success);
      } else assert.equal(good.output.text, 'Outcome recorded for ' + argv[3]);
    }
    for (const argv of [positive, negative]) {
      for (const trajectory of [true, false]) {
        for (const store of [null, {}, { success: false }, { success: 1 }, new Error('refused'),
          { success: true, error: 'refused' }, { success: true, persistWarning: 'uncertain' }, { success: true }]) {
          const ok = store?.success === true && !store.persistWarning && !store.error;
          const out = await invoke(fixed, argv, format, { trajectory, store });
          const flag = out.hook.feedback;
          assert.equal(out.effects.length, 1);
          assert.equal(out.result.success, ok);
          assert.equal(flag.stored, store instanceof Error ? undefined : ok);
          assert.equal(flag.updates, store instanceof Error ? 0 : +trajectory + +ok);
          assert.equal(flag.controller.endsWith('bridge-store'), ok);
          if (!ok) {
            assert.equal(out.result.exitCode, 1);
            assert.ok(out.output.error || out.output.json?.error);
          }
        }
      }
      for (const alter of [
        r => ({ ...r, success: !r.success }), r => ({ ...r, filePath: 'different' }),
        r => ({ ...r, recorded: false }), r => ({ ...r, feedback: null }),
        r => ({ ...r, error: 'denied' }), () => null, () => { throw new Error('refused'); },
        ...[{ updates: 0 }, { updates: 1.5 }, { controller: 'intelligence' }, { recorded: false },
          { stored: undefined }, { stored: 1 }, { stored: 'true' }, { stored: false }].map(change =>
          r => ({ ...r, feedback: { ...r.feedback, ...change } })),
      ]) {
        const out = await invoke(fixed, argv, format, { alter });
        assert.equal(out.result.exitCode, 1);
        assert.equal(out.result.success, false);
      }
      assert.equal((await invoke(fixed, argv, format, { unavailable: true })).result.exitCode, 1);
    }
  }
  return { trials, command: hash(command), projected: hash(fixed.command),
    invocation: 'VM parser + action + hooksPostEdit + bridgeRecordFeedback, inert receipts only' };
}
