// Pure representation of the accepted bounded layout. Entry authentication is
// supplied by the unchanged native validEntry; this is not a receipt algorithm.
export function createAnchorLayoutCodec(crypto) {
  const FORMAT = 'ruflo-source-patch/anchor-layout/1';
  const STATE = 'ruflo-source-patch/anchor-state/1';
  const WINDOW = 1024 * 1024, ENTRY_LIMIT = 16 * 1024 * 1024;
  const LIMIT = WINDOW + ENTRY_LIMIT + 64 * 1024;
  const HASH = /^[a-f0-9]{64}$/, UUID = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
  const fail = reason => { throw new Error('policy-anchor-layout-' + reason); };
  const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
  const encode = value => Buffer.from(JSON.stringify(value) + '\n');
  const equalKeys = (value, names) => value && !Array.isArray(value) && typeof value === 'object'
    && Object.keys(value).sort().join(',') === names.split(',').sort().join(',');
  const keys = (value, names) => { if (!equalKeys(value, names)) fail('fields'); };
  const integer = n => { if (!Number.isSafeInteger(n) || n < 0) fail('integer'); return n; };
  const isHash = value => typeof value === 'string' && HASH.test(value);
  const isUuid = value => typeof value === 'string' && UUID.test(value);
  const digest = (v, nullable = false) => { if (!(nullable && v === null) && !isHash(v)) fail('digest'); };
  function parse(bytes, limit = LIMIT) {
    if (!Buffer.isBuffer(bytes) || bytes.length > limit) fail('record-too-large');
    let value;
    try { value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)); }
    catch { fail('encoding'); }
    if (!encode(value).equals(bytes)) fail('noncanonical');
    return value;
  }
  function owner(value) {
    if (value.version !== FORMAT || !isHash(value.owner) || !isHash(value.trust)
        || !isUuid(value.epoch)) fail('owner');
  }
  function header(type, value, key) {
    if (!Buffer.isBuffer(key) || key.length !== 32) fail('trust-key');
    const unsigned = { ...value }; delete unsigned.authentication;
    return crypto.createHmac('sha256', key).update(FORMAT + ':' + type + '\0').update(encode(unsigned)).digest('hex');
  }
  function sign(type, value, key) {
    if (Object.hasOwn(value, 'authentication')) fail('reserved-authentication');
    return { ...value, authentication: header(type, value, key) };
  }
  function authenticate(type, value, key) {
    digest(value.authentication);
    const actual = Buffer.from(value.authentication, 'hex'), expected = Buffer.from(header(type, value, key), 'hex');
    if (!crypto.timingSafeEqual(actual, expected)) fail('authentication');
  }
  function binding(value, expected) {
    owner(value);
    for (const field of ['owner', 'trust', 'epoch']) if (value[field] !== expected[field]) fail('owner-binding');
  }
  function manifest(value) {
    keys(value, 'version,owner,trust,epoch,generation,base,sealed,tail,count,head'); owner(value);
    integer(value.generation); integer(value.count); digest(value.head);
    keys(value.base, 'digest,bytes,count,head');
    digest(value.base.digest); integer(value.base.bytes); integer(value.base.count); digest(value.base.head);
    if (!value.base.count || !value.base.bytes) fail('empty-base');
    keys(value.sealed, 'count,digest'); integer(value.sealed.count); digest(value.sealed.digest);
    keys(value.tail, 'slot,digest,bytes,start,count,head');
    if (![0, 1].includes(value.tail.slot)) fail('slot');
    digest(value.tail.digest); integer(value.tail.bytes); integer(value.tail.start); integer(value.tail.count); digest(value.tail.head);
    if (value.tail.bytes > LIMIT || value.tail.start < value.base.count
        || value.count !== value.tail.start + value.tail.count || value.head !== value.tail.head
        || (!value.sealed.count && (value.sealed.digest !== value.base.digest || value.tail.start !== value.base.count)))
      fail('manifest-boundary');
    if (encode(value).length > 8192) fail('manifest-too-large');
    return value;
  }
  function entries(value, validate) {
    integer(value.start); integer(value.count); digest(value.prefixHead, value.start === 0); digest(value.head);
    if (!Array.isArray(value.entries) || value.entries.length !== value.count) fail('entry-count');
    let seq = value.start, previous = value.prefixHead;
    for (const entry of value.entries) {
      const rendered = JSON.stringify(entry);
      if (Buffer.byteLength(rendered) > ENTRY_LIMIT) fail('entry-too-large');
      if (!validate(entry, seq++, previous)) fail('native-entry');
      previous = entry.hash;
    }
    if (!Number.isSafeInteger(seq) || previous !== value.head) fail('entry-head');
  }
  function tail(value, expected, key, validate) {
    keys(value, 'version,owner,trust,epoch,parentDigest,oldStateDigest,stateDigest,start,count,prefixHead,head,entries,authentication');
    binding(value, expected); digest(value.parentDigest, true); digest(value.oldStateDigest); digest(value.stateDigest);
    authenticate('tail', value, key); entries(value, validate); return value;
  }
  function chunk(value, expected, key, validate) {
    keys(value, 'version,owner,trust,epoch,ordinal,previousDigest,sourceTailDigest,publication,start,count,prefixHead,head,entries,authentication');
    binding(value, expected); integer(value.ordinal); digest(value.previousDigest); digest(value.sourceTailDigest);
    if (!isUuid(value.publication)) fail('publication');
    authenticate('chunk', value, key); entries(value, validate);
    if (!value.count) fail('empty-chunk'); return value;
  }
  function nativeState(value) {
    if (!value || Array.isArray(value) || typeof value !== 'object'
        || ![1, 2].includes(value.version) || !Array.isArray(value.rules) || !Array.isArray(value.receipts)
        || Object.hasOwn(value, 'rspAnchorNativeVersion') || Object.hasOwn(value, 'rspAnchorPublication')) fail('native-state');
    return value;
  }
  function envelope(state, publication) {
    nativeState(state);
    return { ...state, version: STATE, rspAnchorNativeVersion: state.version, rspAnchorPublication: publication };
  }
  function unwrap(value) {
    if (!value || value.version !== STATE) fail('state-format');
    const publication = value.rspAnchorPublication;
    keys(publication, 'owner,trust,epoch,parentDigest,targetText,targetDigest,tailDigest,tailBytes');
    digest(publication.owner); digest(publication.trust); digest(publication.parentDigest, true);
    digest(publication.targetDigest); digest(publication.tailDigest); integer(publication.tailBytes);
    if (!isUuid(publication.epoch) || typeof publication.targetText !== 'string') fail('state-publication');
    const text = Buffer.from(publication.targetText);
    if (text.length > 8192 || hash(text) !== publication.targetDigest) fail('state-manifest');
    const target = manifest(parse(text, 8192)); binding(target, { version: FORMAT, ...publication });
    if (target.tail.digest !== publication.tailDigest || target.tail.bytes !== publication.tailBytes) fail('state-tail');
    const state = { ...value, version: value.rspAnchorNativeVersion };
    delete state.rspAnchorNativeVersion; delete state.rspAnchorPublication; nativeState(state);
    return { state, publication, target };
  }
  return { FORMAT, STATE, WINDOW, ENTRY_LIMIT, LIMIT, hash, encode, parse, keys, integer,
    digest, owner, binding, sign, authenticate, manifest, tail, chunk, nativeState, envelope, unwrap, fail };
}
