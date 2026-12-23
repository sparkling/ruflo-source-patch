// Keep one deterministic command stream for serial and parallel runs. Only
// slice after generation so each fresh sandbox receives its original steps.
export const TARGETS = ['cwd', 'daemon', 'memory'];
const ACTIONS = ['install', 'uninstall', 'status'];

export function sequencePlan(group = '1/1') {
  if (!/^[1-4]\/[1-4]$/.test(group)) throw new Error('Invalid fuzz group');
  const [part, count] = group.split('/').map(Number);
  if (part > count) throw new Error('Invalid fuzz group');
  let rng = 12345;
  const rand = (n) => { rng = (rng * 1103515245 + 12345) & 0x7fffffff; return rng % n; };
  const runs = Array.from({ length: 60 }, () => Array.from({ length: 8 }, () =>
    [TARGETS[rand(TARGETS.length)], ACTIONS[rand(ACTIONS.length)]]));
  const size = runs.length / count;
  return { runs: runs.slice((part - 1) * size, part * size), regressions: part === 1 };
}

// spawnSync captures the grandchild's streams. The outer suite scanner
// cannot see those diagnostics unless this boundary propagates them.
export function checkedCommand(args, result, expected = 0) {
  const label = args.join(' ');
  if ([result.stdout, result.stderr].some(data => data?.includes('RSP_TEST_PROTECTED_RUNTIME'))) {
    throw new Error(`RSP_TEST_PROTECTED_RUNTIME in ${label}`);
  }
  if (result.error) throw result.error;
  if (result.signal || result.status !== expected) {
    throw new Error(`${label} expected exit ${expected}, received ${result.signal || result.status}`);
  }
  return result;
}
