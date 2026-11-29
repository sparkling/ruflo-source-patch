import assert from 'node:assert/strict';
import { UNCLASSIFIED, SWEEP, historicalPatchSource as patchSource, reverse } from '../lib/gemini-session-retention/patcher.mjs';
// Preserve native age/count/current-session selection; only unknowns and broad suffix expansion differ.
const source = `async function identifySessionsToDelete(allFiles, retentionConfig) {
  const sessionsToDelete = [];
${UNCLASSIFIED}
  const validSessions = allFiles.filter(entry => entry.sessionInfo !== null);
  const sorted = validSessions.sort((a, b) => b.sessionInfo.lastUpdated - a.sessionInfo.lastUpdated);
  const hasActive = sorted.some(entry => entry.sessionInfo.isCurrentSession);
  const max = retentionConfig.maxCount === undefined ? undefined : Math.max(0, retentionConfig.maxCount - (hasActive ? 1 : 0));
  let i = 0;
  for (const entry of sorted.filter(entry => !entry.sessionInfo.isCurrentSession)) {
    if (entry.sessionInfo.lastUpdated < (retentionConfig.cutoff ?? -Infinity) || (max !== undefined && i >= max)) sessionsToDelete.push(entry);
    i++;
  }
  return sessionsToDelete;
}
async function cleanupExpiredSessions(config, settings) {
  const allFiles = config.files;
  const sessionsToDelete = await identifySessionsToDelete(allFiles, settings);
  const removed = new Set();
  for (const selected of sessionsToDelete) {
${SWEEP}
      f => f.endsWith(selected.fileName.slice(-14))
    );
    for (const file of matchingFiles) {
      const candidate = allFiles.find(entry => entry.fileName === file);
      if (candidate.id !== config.currentId) removed.add(file);
    }
  }
  return [...removed].sort();
}`;
const load = body => new Function(body + '; return cleanupExpiredSessions;')();
const entry = (fileName, id, lastUpdated, current = false) => ({ fileName, id,
  sessionInfo: lastUpdated === null ? null : { lastUpdated, isCurrentSession: current } });
const files = [
  entry('old-deadbeef.jsonl', 'old', 0), entry('recent-deadbeef.jsonl', 'recent', 100),
  entry('unknown-12345678.jsonl', 'unknown', null), entry('current-abcdef00.jsonl', 'current', 0, true)
];
assert.deepEqual(await load(source)({ files, currentId: 'current' }, { cutoff: 10 }),
  ['old-deadbeef.jsonl', 'recent-deadbeef.jsonl', 'unknown-12345678.jsonl']);
const fixed = patchSource(source);
assert.deepEqual(fixed.missing, []);
assert.equal(reverse(fixed.next), source);
assert.equal(patchSource(fixed.next).next, fixed.next);
assert.ok(patchSource(source + UNCLASSIFIED).missing.length);
assert.ok(patchSource(source.replace(SWEEP, 'const unknown = [];')).missing.length);
assert.ok(patchSource(fixed.next.replace('const matchingFiles', 'const changedFiles')).missing.length);
const run = load(fixed.next);
assert.deepEqual(await run({ files, currentId: 'current' }, { cutoff: 10 }), ['old-deadbeef.jsonl']);
assert.deepEqual(await run({ files, currentId: 'current' }, { maxCount: 2 }), ['old-deadbeef.jsonl']);
assert.deepEqual(await run({ files: [files[2]], currentId: 'current' }, { cutoff: Infinity }), []);
assert.deepEqual(await run({ files, currentId: 'current' }, { cutoff: -1 }), []);
console.log('gemini-session-retention: unknown preservation, selected files, age/count/current protection and reversal passed');
