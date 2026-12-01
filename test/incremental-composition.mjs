import assert from 'node:assert/strict';
import { discoverObserved, withDiscoveryObservation } from '../lib/composition-proof.mjs';

let calls = 0;
const descriptor = { name: 'fixture', discover: () => { calls++; return ['/one', '/two']; } };
withDiscoveryObservation(() => {
  for (let i = 0; i < 200; i++) assert.deepEqual(discoverObserved(descriptor), ['/one', '/two']);
  withDiscoveryObservation(() => assert.deepEqual(discoverObserved(descriptor), ['/one', '/two']));
});
assert.equal(calls, 2, 'one initial discovery and one fresh final membership check');
discoverObserved(descriptor);
assert.equal(calls, 3, 'no process-wide discovery cache');
let files = ['/old'];
const moving = { name: 'moving', discover: () => files };
assert.throws(() => withDiscoveryObservation(() => {
  discoverObserved(moving); files = ['/new'];
}), /discovery changed/);
assert.deepEqual(discoverObserved(moving), ['/new'], 'failed observations release their context');
assert.throws(() => withDiscoveryObservation(() => {
  discoverObserved(descriptor); throw Error('original refusal');
}), /original refusal/);
assert.throws(() => withDiscoveryObservation(() => Promise.resolve()), /must be synchronous/);
const foreign = { name: 'foreign', discover: () => { throw Error('foreign root'); } };
assert.throws(() => withDiscoveryObservation(() => discoverObserved(foreign)), /foreign root/);
console.log('✓ bounded discovery: shared observation, final membership, nested reuse, refusal cleanup');
