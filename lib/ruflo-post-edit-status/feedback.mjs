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
const replacement = `${entry}
        // ${marker} — trajectory and skill updates cannot acknowledge this store.
        const stored = storeResult?.success === true && !('persistWarning' in storeResult) && !('error' in storeResult);
        if (stored) {
${count}
        return { success: updated > 0, controller, updated, stored };`;
const projection = `            feedback: feedbackResult ? {
                recorded: feedbackResult.success,
                controller: feedbackResult.controller,
                updates: feedbackResult.updated,
            } : { recorded: false, controller: 'unavailable', updates: 0 },`;
const receipt = projection.replace('controller: feedbackResult.controller,',
  `stored: feedbackResult.stored, // ${marker}
                controller: feedbackResult.controller,`);

function verify(condition) {
  if (!condition) throw new Error('unqualified Ruflo feedback source (#5474)');
}

function within(source, start, end, anchor) {
  const first = source.indexOf(start);
  const last = source.indexOf(end, first);
  verify(first >= 0 && first === source.lastIndexOf(start) && last > first);
  verify(source.slice(first, last).split(anchor).length === 2);
}

function transform({ bridge, hooks }, apply) {
  verify(typeof bridge === 'string' && typeof hooks === 'string');
  const patched = bridge.includes(marker);
  const from = patched ? replacement : original;
  const response = patched ? receipt : projection;
  verify(bridge.split(marker).length === (patched ? 2 : 1));
  verify(hooks.split(marker).length === (patched ? 3 : 1));
  verify(bridge.split(from).length === 2 && hooks.split(response).length === 3);
  within(bridge, 'export async function bridgeRecordFeedback(options) {', '\n}', from);
  for (const name of ['Edit', 'Task']) {
    within(hooks, `export const hooksPost${name} = {`, '\n};', response);
  }
  return {
    bridge: bridge.replace(from, () => apply ? replacement : original),
    hooks: hooks.replaceAll(response, () => apply ? receipt : projection),
  };
}

export const patchFeedback = sources => transform(sources, true);
export const reverseFeedback = sources => transform(sources, false);
