import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { readState, updateAnchorDataRequirements } from '../cwd/state.mjs';
import { ANCHOR_TARGET, ANCHOR_CAPABILITY } from './layout-adoption-schema.mjs';
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const fail = reason => { throw Error('anchor-adoption-' + reason); };
function directory(root) {
  if (path.resolve(root) !== root || fs.realpathSync(root) !== root) fail('noncanonical-owner');
  const stat = fs.lstatSync(root, { bigint: true });
  if (!stat.isDirectory() || stat.isSymbolicLink() || stat.uid !== BigInt(process.getuid())) fail('owner-directory');
  return [stat.dev, stat.ino, stat.mode, stat.uid, stat.gid].map(String).join(':');
}
// The caller already holds the framework mutation lock, then native policy
// lock. Each durable mutation independently verifies the framework lock owner.
export function createAnchorAdoption({ root, trustRoot, source, verifySources, expectedStatus, beforePrepare = () => {} }) {
  const rootIdentity = directory(root), trustIdentity = directory(trustRoot), leases = new WeakMap();
  if (typeof verifySources !== 'function') fail('source-proof');
  source = structuredClone(source); expectedStatus = structuredClone(expectedStatus);
  function guard() {
    if (directory(root) !== rootIdentity || directory(trustRoot) !== trustIdentity) fail('moved-owner');
    verifySources();
    const state = readState();
    if (!state.pluginTargets.includes(ANCHOR_TARGET) || state.retired[ANCHOR_TARGET]) fail('target-not-selected');
  }
  function current() { guard(); return readState().dataFormatRequirements?.[ANCHOR_TARGET]?.adoptions ?? []; }
  function mutate(update) {
    guard(); return updateAnchorDataRequirements(prior => {
      const section = prior?.[ANCHOR_TARGET] ?? { version: 1, capability: ANCHOR_CAPABILITY, adoptions: [] };
      return { ...prior, [ANCHOR_TARGET]: { ...section, adoptions: update(section.adoptions) } };
    });
  }
  function lease(row, kind) {
    if (row.root !== root || row.trustRoot !== trustRoot || row.rootIdentity !== rootIdentity || row.trustIdentity !== trustIdentity)
      fail('owner-binding');
    const value = structuredClone(row[kind]); leases.set(value, { epoch: row.epoch, kind }); return value;
  }
  function selected(receipt) {
    const id = leases.get(receipt); if (!id) fail('unowned-receipt');
    const row = current().find(item => item.epoch === id.epoch);
    if (!row || !same(row[id.kind], receipt)) fail('receipt-changed');
    return { row, ...id };
  }
  function prepare(kind, inputs) {
    guard(); if (inputs.root !== root || !['convert', 'reverse'].includes(kind)) fail('route');
    beforePrepare(kind, inputs);
    if (kind === 'convert') {
      if (inputs.trustRoot !== trustRoot) fail('trust-route');
      let row = current().find(item => item.root === root && item.status !== 'reversed');
      if (row) {
        if (row.status !== 'prepared' || !same(row.convert.inputs, inputs)) fail('prepared-inputs-changed');
      } else {
        const epoch = randomUUID(); row = { root, trustRoot, rootIdentity, trustIdentity, epoch, status: 'prepared', source,
          convert: { action: kind, inputs, epoch, publication: randomUUID() } };
        mutate(rows => [...rows, row]);
      }
      return lease(row, 'convert');
    }
    let row = current().find(item => item.epoch === inputs.epoch && item.root === root);
    if (!row || !['active', 'reverse-ready'].includes(row.status)) fail('reverse-owner');
    if (row.reverse) { if (!same(row.reverse.inputs, inputs)) fail('reverse-inputs-changed'); }
    else {
      row = { ...row, status: 'reverse-ready', reverse: { action: kind, inputs, epoch: row.epoch, publication: randomUUID() } };
      mutate(rows => rows.map(item => item.epoch === row.epoch ? row : item));
    }
    return lease(row, 'reverse');
  }
  function resume(kind, fields) {
    const rows = current().filter(row => row.root === root && row[kind] && (fields.epoch === undefined || row.epoch === fields.epoch)
      && Object.entries(fields).every(([key, value]) => (key === 'epoch' ? row.epoch : row[kind].inputs[key]) === value));
    if (rows.length !== 1 || !['prepared', 'active', 'reverse-ready'].includes(rows[0].status)) fail('resume-unbound');
    return lease(rows[0], kind);
  }
  function nativeProof(proof) {
    if (proof.format !== 'native-v1' || !['stateDigest', 'logDigest', 'anchorDigest', 'keyDigest'].every(key =>
      typeof proof[key] === 'string' && /^[a-f0-9]{64}$/.test(proof[key]))) fail('native-reversal-proof');
    return { format: proof.format, stateDigest: proof.stateDigest, logDigest: proof.logDigest,
      anchorDigest: proof.anchorDigest, keyDigest: proof.keyDigest };
  }
  return { prepare, resume,
    verifyBefore(status) { guard(); if (!expectedStatus || !same(status, expectedStatus)) fail('native-status-changed'); },
    assert(receipt, inputs) { const { row } = selected(receipt); if (!same(receipt.inputs, inputs)) fail('inputs-changed'); lease(row, receipt.action); },
    complete(receipt, status, proof) {
      const { row, kind } = selected(receipt);
      if (status !== (kind === 'convert' ? 'active' : 'reversed') || !proof?.stateDigest || !proof.logDigest
          || (kind === 'reverse' && proof.logDigest !== row.reverse.inputs.targetDigest)) fail('completion-proof');
      mutate(rows => rows.map(item => item.epoch === row.epoch ? { ...item, status,
        proof: kind === 'reverse' ? nativeProof(proof) : { stateDigest: proof.stateDigest, logDigest: proof.logDigest } } : item));
    },
    confirmNative(proof) {
      const row = current().filter(item => item.root === root).at(-1);
      if (!row || row.status !== 'reversed') fail('reversal-not-complete');
      lease(row, 'reverse');
      mutate(rows => rows.map(item => item.epoch === row.epoch ? { ...item, proof: nativeProof(proof) } : item));
    },
  };
}
