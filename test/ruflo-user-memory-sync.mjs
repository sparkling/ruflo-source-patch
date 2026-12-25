import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { call } from '../scripts/ruflo-user-memory-sync.mjs';

const requestTimes = [];
const client = {
  async callTool() {
    requestTimes.push(performance.now());
    return { structuredContent: { success: true } };
  },
};
const previousInterval = process.env.RUFLO_USER_MEMORY_SYNC_MIN_REQUEST_INTERVAL_MS;
process.env.RUFLO_USER_MEMORY_SYNC_MIN_REQUEST_INTERVAL_MS = '25';
try {
  assert.deepEqual(await call(client, 'memory_list', { namespace: 'user-patterns' }), { success: true });
  assert.deepEqual(await call(client, 'memory_list', { namespace: 'user-patterns' }), { success: true });
} finally {
  if (previousInterval === undefined) delete process.env.RUFLO_USER_MEMORY_SYNC_MIN_REQUEST_INTERVAL_MS;
  else process.env.RUFLO_USER_MEMORY_SYNC_MIN_REQUEST_INTERVAL_MS = previousInterval;
}

assert.equal(requestTimes.length, 2);
assert(requestTimes[1] - requestTimes[0] >= 20,
  `native owner calls were not paced: ${requestTimes[1] - requestTimes[0]}ms`);
console.log('ruflo user-memory sync pacing regression passed');
