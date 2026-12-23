// Ruflo #5470 and #5474. Offline projection only. No installer registration.
// Each row pins the three complete CLI 3.88.0 files before and after the
// correction, in bridge, hooks, command order. Never mix rows or directions.
import { createHash } from 'node:crypto';
import { patchSource, reverse } from './patcher.mjs';
import { patchFeedback, reverseFeedback } from './feedback.mjs';

const revisions = [
  { // Published
    slot: 'backup',
    base: [
      'caaf99c06483471ec4f4d56a3128b6fc0e50bfa11d20a67fa2d8c9aea03e8eda',
      'e7aa4ec08faee99eedf715ba8c235e05881e5db930626ae586daadc1bf4343a0',
      '9f95354323253767eb92137804ed8e8c1802f4f52c9c7f55240e7f199ead20ca',
    ],
    fixed: [
      'f419f8067a9fa7b9e70a95bd5d72f6ef3f7f3f07df50aafd203371ef9d5825d4',
      'cc81733b375a42497f23611d35918f9766c8c3ced25527187c832c34c7b18008',
      '4c12008fcb5c163746bc420e483344c8232626cf5382dce9cec14e17ce05e613',
    ],
  },
  { // Reviewed local composition
    slot: 'current',
    base: [
      '5a2058b9cac1740494ed8597756fc11c1dc984e06b53338caf5e9e025874ab27',
      '2e313cea18d8a18d8e9f75422b1128a6fcb5c1b99945f26207a3a475a87165f3',
      'c3eb6b6c83d53daadaefaa219214ea40faa47298e2f47916e06a6f8e1ebb5e86',
    ],
    fixed: [
      '57695a3a80e98c63c155c340f6e8d594be756d40d2cd06ea12fe7ae5d0012826',
      '5cbfbcf076a27e09f08d9faf6f826f99c10bb37e6c5591baaad4c93685c79247',
      'c77f52a46672068366ee598b5aa66778e9549fbe76fc79306c474f73394b0e94',
    ],
  },
];

const names = ['bridge', 'hooks', 'command'];
const digest = group => names.map(name => createHash('sha256').update(group[name]).digest('hex'));
const matches = (a, b) => a.every((hash, i) => hash === b[i]);
function refuse() { throw new Error('unqualified Ruflo post-edit group (#5470, #5474)'); }

function readGroup(input) {
  if (!input || typeof input !== 'object') refuse();
  const fields = Object.getOwnPropertyDescriptors(input);
  if (Reflect.ownKeys(fields).length !== names.length) refuse();
  const source = {};
  for (const name of names) {
    if (!Object.hasOwn(fields, name) || !Object.hasOwn(fields[name], 'value')
        || typeof fields[name].value !== 'string') refuse();
    source[name] = fields[name].value;
  }
  return source;
}

// Reversibility alone cannot distinguish a pristine backup from a local copy.
export function qualifyInputs(backup, current) {
  const slots = { backup, current };
  return Object.fromEntries(revisions.map(({ slot, base }) => {
    const observed = digest(readGroup(slots[slot]));
    if (!matches(observed, base)) refuse();
    return [slot, Object.fromEntries(names.map((name, i) => [name, observed[i]]))];
  }));
}

function project(input, apply) {
  const source = readGroup(input);
  const before = digest(source);
  const row = revisions.find(({ base, fixed }) => matches(before, base) || matches(before, fixed));
  if (!row) refuse();

  const result = apply
    ? { ...patchFeedback(source), command: patchSource(source.command).next }
    : { ...reverseFeedback(source), command: reverse(source.command) };
  if (!matches(digest(result), apply ? row.fixed : row.base)) refuse();
  return result;
}

export const patchGroup = input => project(input, true);
export const reverseGroup = input => project(input, false);
