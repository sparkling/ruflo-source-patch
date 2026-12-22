import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

// The injected directory replacement takes a logical step even if the
// process is descheduled mid-rename. Recovery loops still reach the deadline.
export function replacementClock() {
  let tick = Date.now();
  return class extends Date { static now() { return tick += 2; } };
}

// Order only the capacity fixtures' synchronous metadata operations. The
// native gate still runs and actual writers occupy their slots concurrently.
export function scheduleMetadata(home, nativeGate) {
  const schedule = path.join(home, 'fixture-metadata.lock');
  let gateTime = null;
  const Clock = class extends Date { static now() { return gateTime ?? Date.now(); } };
  function run(...args) {
    if (gateTime !== null) return nativeGate(...args);
    const end = Date.now() + 6000;
    for (;;) {
      try { fs.mkdirSync(schedule, { mode: 0o700 }); break; }
      catch (error) {
        if (error.code !== 'EEXIST') throw error;
        assert(Date.now() < end, 'fixture metadata scheduler did not settle');
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 2);
      }
    }
    gateTime = Date.now();
    try { return nativeGate(...args); }
    finally { gateTime = null; fs.rmdirSync(schedule); }
  }
  return { run, Clock };
}
