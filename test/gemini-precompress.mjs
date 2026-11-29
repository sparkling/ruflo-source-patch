import assert from 'node:assert/strict';
import { EARLY, READY, historicalPatchSource as patchSource, reverse } from '../lib/gemini-precompress/patcher.mjs';
// Native compression's pre-summarization control flow, with external work stubbed.
const source = `var ChatCompressionService = class {
  async compress(chat, force, config2, hasFailedCompressionAttempt) {
    const curatedHistory = chat.getHistory(true);
    if (curatedHistory.length === 0) return 'empty';
${EARLY}
    const originalTokenCount = lastPromptTokenCount;
    if (!force) {
      const threshold = await config2.getCompressionThreshold();
      if (originalTokenCount < threshold * 1000) return 'below-threshold';
    }
    const truncatedHistory = curatedHistory;
    if (hasFailedCompressionAttempt && !force) return 'failed-earlier';
    const splitPoint = Math.floor(truncatedHistory.length / 2);
    const historyToCompressTruncated = truncatedHistory.slice(0, splitPoint);
    if (historyToCompressTruncated.length === 0) return 'nothing-to-summarize';
${READY}
    return 'summarize';
  }
};`;
const make = body => new Function('PreCompressTrigger', body + '; return new ChatCompressionService();')({ Manual: 'manual', Auto: 'auto' });
let fired = [];
const config = { getCompressionThreshold: () => 0.5,
  getHookSystem: () => ({ firePreCompressEvent: trigger => fired.push(trigger) }) };
const chat = (tokens, length = 4) => ({ getHistory: () => Array(length).fill({}), getLastPromptTokenCount: () => tokens });
assert.equal(await make(source).compress(chat(100), false, config, false), 'below-threshold');
assert.deepEqual(fired, ['auto'], 'unpatched source reproduces the unwanted event');
const patched = patchSource(source);
assert.deepEqual(patched.missing, []);
assert.equal(reverse(patched.next), source);
assert.equal(patchSource(patched.next).next, patched.next);
assert.ok(patchSource(source + EARLY).missing.length);
const inlined = source.replace('PreCompressTrigger.Manual : PreCompressTrigger.Auto',
  '"manual" /* Manual */ : "auto" /* Auto */');
assert.deepEqual(patchSource(inlined).missing, []);
assert.equal(reverse(patchSource(inlined).next), inlined);
const fixed = make(patched.next);
for (const [tokens, length, force, failed, expected, events] of [
  [100, 4, false, false, 'below-threshold', []], [900, 0, false, false, 'empty', []],
  [900, 1, false, false, 'nothing-to-summarize', []], [900, 4, false, true, 'failed-earlier', []],
  [900, 4, false, false, 'summarize', ['auto']], [100, 4, true, true, 'summarize', ['manual']],
]) {
  fired = []; assert.equal(await fixed.compress(chat(tokens, length), force, config, failed), expected);
  assert.deepEqual(fired, events);
}
console.log('gemini-precompress: NOOP, automatic and manual event boundaries passed');
