// Ruflo #5474. An isolated candidate only. Keep both projections and the bridge together.
const marker = 'ruflo-source-patch (#5474)';
const entry = `        const storeResult = await bridgeStoreEntry({
            key: \`feedback-\${options.taskId}\`,
            value: JSON.stringify(options),
            namespace: 'feedback',
            tags: [options.success ? 'success' : 'failure', options.agent || 'unknown'],
            dbPath: options.dbPath,
        });`;
const count = `            controller = controller === 'none' ? 'bridge-store' : \`\${controller}+bridge-store\`;
            updated++;
        }`;
const original = `${entry}
        if (storeResult?.success) {
${count}
        return { success: true, controller, updated };`;
const store = entry.replace('const storeResult = await bridgeStoreEntry({', 'const feedbackEntry = {')
  .replace('});', '};\n        const storeResult = await bridgeStoreEntry(feedbackEntry);');
const replacement = `${store}
        // ${marker} — trajectory and skill updates cannot acknowledge this store.
        const stored = storeResult?.success === true && !('persistWarning' in storeResult) && !('error' in storeResult);
        if (stored) {
${count}
        // Bind the reference to the exact write. Acknowledgement is not proof of retrieval.
        const reference = stored && typeof storeResult.id === 'string'
            && /^entry_[0-9]+_[0-9a-f]{16}$/.test(storeResult.id) && feedbackEntry.key.startsWith('feedback-edit-')
            ? { namespace: feedbackEntry.namespace, key: feedbackEntry.key, id: storeResult.id,
                contentSha256: crypto.createHash('sha256').update(feedbackEntry.value, 'utf8').digest('hex') }
            : undefined;
        return { success: updated > 0, controller, updated, stored, ...(reference ? { reference } : {}) };`;
const projection = `            feedback: feedbackResult ? {
                recorded: feedbackResult.success,
                controller: feedbackResult.controller,
                updates: feedbackResult.updated,
            } : { recorded: false, controller: 'unavailable', updates: 0 },`;
const receipt = projection.replace('controller: feedbackResult.controller,',
  `stored: feedbackResult.stored, // ${marker}
                controller: feedbackResult.controller,`);
const editReceipt = receipt.replace('controller: feedbackResult.controller,',
  `...(feedbackResult.stored === true && feedbackResult.reference ? { reference: feedbackResult.reference } : {}),
                controller: feedbackResult.controller,`);

function verify(condition) {
  if (!condition) throw new Error('unqualified Ruflo feedback source (#5474)');
}

function within(source, start, end, anchor) {
  const first = source.indexOf(start);
  const last = source.indexOf(end, first);
  verify(first >= 0 && first === source.lastIndexOf(start) && last > first);
  verify(source.slice(first, last).split(anchor).length === 2);
  return source.indexOf(anchor, first);
}

function transform({ bridge, hooks }, apply) {
  verify(typeof bridge === 'string' && typeof hooks === 'string');
  const patched = bridge.includes(marker);
  const from = patched ? replacement : original;
  const edit = patched ? editReceipt : projection;
  const task = patched ? receipt : projection;
  verify(bridge.split(marker).length === (patched ? 2 : 1));
  verify(hooks.split(marker).length === (patched ? 3 : 1));
  verify(bridge.split(from).length === 2 && hooks.split(task).length === (patched ? 2 : 3));
  if (patched) verify(hooks.split(edit).length === 2);
  within(bridge, 'export async function bridgeRecordFeedback(options) {', '\n}', from);
  const changes = [
    [within(hooks, 'export const hooksPostEdit = {', '\n};', edit), edit, apply ? editReceipt : projection],
    [within(hooks, 'export const hooksPostTask = {', '\n};', task), task, apply ? receipt : projection],
  ];
  for (const [at, old, next] of changes.sort((a, b) => b[0] - a[0])) {
    hooks = hooks.slice(0, at) + next + hooks.slice(at + old.length);
  }
  return {
    bridge: bridge.replace(from, () => apply ? replacement : original),
    hooks,
  };
}

export const patchFeedback = sources => transform(sources, true);
export const reverseFeedback = sources => transform(sources, false);
