import path from 'node:path';
export const ANCHOR_TARGET = 'ruflo-policy-anchor-copy';
export const ANCHOR_CAPABILITY = 'rsp-authenticated-anchor-layout-v1';
const fail = () => { throw Error('invalid-anchor-data-format-requirements'); };
const object = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const digest = v => typeof v === 'string' && /^[a-f0-9]{64}$/.test(v);
const uuid = v => typeof v === 'string' && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(v);
const absolute = v => typeof v === 'string' && !v.includes('\0') && path.isAbsolute(v) && path.normalize(v) === v;
function action(value, kind, epoch, root) {
  if (!object(value) || value.action !== kind || value.epoch !== epoch || !uuid(value.publication)
      || !object(value.inputs) || value.inputs.root !== root) fail();
  const fields = kind === 'convert' ? ['root', 'trustRoot', 'stateDigest', 'anchorDigest', 'keyDigest', 'logDigest', 'logBytes', 'logIdentity']
    : ['root', 'epoch', 'logDigest', 'targetDigest', 'targetBytes'];
  if (Object.keys(value.inputs).sort().join() !== fields.sort().join()) fail();
  for (const [key, v] of Object.entries(value.inputs)) {
    if (key.endsWith('Digest') && !digest(v)) fail();
    if (key.endsWith('Bytes') && (!Number.isSafeInteger(v) || v <= 0)) fail();
  }
  if (kind === 'convert' && (!absolute(value.inputs.trustRoot) || typeof value.inputs.logIdentity !== 'string')) fail();
  if (kind === 'reverse' && value.inputs.epoch !== epoch) fail();
}
export function validateDataFormatRequirements(value) {
  if (value === undefined) return;
  if (!object(value)) fail();
  const item = value[ANCHOR_TARGET];
  if (item === undefined) return value;
  if (!object(item) || item.version !== 1 || item.capability !== ANCHOR_CAPABILITY || !Array.isArray(item.adoptions)) fail();
  const ids = new Set();
  for (const record of item.adoptions) {
    if (!object(record) || !uuid(record.epoch) || ids.has(record.epoch) || !absolute(record.root) || !absolute(record.trustRoot)
        || typeof record.rootIdentity !== 'string' || typeof record.trustIdentity !== 'string'
        || !['prepared', 'active', 'reverse-ready', 'reversed', 'unknown-owner'].includes(record.status)
        || !Array.isArray(record.source) || record.source.length < 4) fail();
    ids.add(record.epoch); const members = new Set();
    for (const member of record.source) {
      if (!object(member) || !absolute(member.path) || !digest(member.sha256) || typeof member.identity !== 'string'
          || members.has(member.path)) fail(); members.add(member.path);
    }
    action(record.convert, 'convert', record.epoch, record.root);
    if (record.convert.inputs.trustRoot !== record.trustRoot) fail();
    if (record.reverse !== undefined) action(record.reverse, 'reverse', record.epoch, record.root);
    if (['reverse-ready', 'reversed'].includes(record.status) && !record.reverse) fail();
    if (record.proof !== undefined && (!object(record.proof) || !digest(record.proof.stateDigest) || !digest(record.proof.logDigest))) fail();
    if (record.status === 'reversed' && (!record.proof || record.proof.format !== 'native-v1'
        || !digest(record.proof.anchorDigest) || !digest(record.proof.keyDigest))) fail();
  }
  return value;
}
export function requireAnchorCapability(value) {
  validateDataFormatRequirements(value);
  return value?.[ANCHOR_TARGET]?.adoptions.some(record => record.status !== 'reversed') === true;
}
export function assertAnchorRemoval(value) {
  if (requireAnchorCapability(value)) throw Error('anchor-data-format-still-requires-source-capability');
}
export function validateAdoptionTransition(before, after) {
  validateDataFormatRequirements(before); validateDataFormatRequirements(after);
  const old = before?.[ANCHOR_TARGET]?.adoptions ?? [], next = after?.[ANCHOR_TARGET]?.adoptions ?? [];
  for (const record of old) {
    const updated = next.find(row => row.epoch === record.epoch);
    if (!updated) fail();
    for (const key of ['root', 'trustRoot', 'rootIdentity', 'trustIdentity', 'epoch', 'source', 'convert'])
      if (JSON.stringify(record[key]) !== JSON.stringify(updated[key])) fail();
    if (record.reverse && JSON.stringify(record.reverse) !== JSON.stringify(updated.reverse)) fail();
    const allowed = { prepared: ['prepared', 'active', 'unknown-owner'], active: ['active', 'reverse-ready', 'unknown-owner'],
      'reverse-ready': ['reverse-ready', 'reversed', 'unknown-owner'], reversed: ['reversed'], 'unknown-owner': ['unknown-owner'] };
    if (!allowed[record.status].includes(updated.status)) fail();
  }
  // This target never rewrites another target's format requirements.
  for (const key of new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {})]))
    if (key !== ANCHOR_TARGET && JSON.stringify(before?.[key]) !== JSON.stringify(after?.[key])) fail();
}
