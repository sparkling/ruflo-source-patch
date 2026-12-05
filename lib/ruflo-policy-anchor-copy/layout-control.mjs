// The external native state HMAC authenticates this explicit reversal control.
// Normal publication fields retain the already-qualified codec unchanged.
export function createAnchorLayoutControl(c) {
  function decode(envelope) {
    const publication = envelope?.rspAnchorPublication;
    if (!publication || !Object.hasOwn(publication, 'reversal')) return c.unwrap(envelope);
    const { reversal, ...ordinary } = publication;
    c.keys(reversal, 'mode,manifestDigest,digest,bytes,count,head');
    if (reversal.mode !== 'reverse-ready') c.fail('reversal-mode');
    c.digest(reversal.manifestDigest); c.digest(reversal.digest); c.digest(reversal.head);
    c.integer(reversal.bytes); c.integer(reversal.count);
    const decoded = c.unwrap({ ...envelope, rspAnchorPublication: ordinary });
    if (reversal.manifestDigest !== decoded.publication.targetDigest
        || reversal.count !== decoded.target.count || reversal.head !== decoded.target.head
        || !reversal.bytes) c.fail('reversal-boundary');
    return { ...decoded, reversal };
  }
  function ready(envelope, proof) {
    const decoded = decode(envelope);
    if (decoded.reversal) c.fail('reversal-already-selected');
    const result = { ...envelope, rspAnchorPublication: { ...decoded.publication,
      reversal: { mode: 'reverse-ready', manifestDigest: decoded.publication.targetDigest,
        digest: proof.digest, bytes: proof.bytes, count: decoded.target.count, head: decoded.target.head } } };
    decode(result); return result;
  }
  return { decode, ready };
}
