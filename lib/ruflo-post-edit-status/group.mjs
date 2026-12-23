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
      '2c4c6d4d8cd780cd41d20a4141e1fd05340d6165b026ba2935cef7fc5b370cbd',
      'f7e6fbccd6e2311daf124c2d62d998dd371b1e51f02c0c997656e71de879f037',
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
      '8fcd8f173f18c9eaaf69d47a7f9901dbafd147b8df9ea259cc8d6906cc4fb1f0',
      'fd7e94825a0499a259249b61e6a8cf3d812efec9f9354486bbb6a5f45ed33dbf',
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
