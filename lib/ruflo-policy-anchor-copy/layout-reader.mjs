// Exact native-parser reuse. Tokens cannot be constructed by JSON or a path;
// the layout history owner keeps and checks the supplied descriptor itself.
export const pinnedReaderEdits = [
  ["const CHUNK_BYTES = 64 * 1024;", `const CHUNK_BYTES = 64 * 1024;
const rspPinnedAnchorDescriptors = new WeakMap();
export function* rspPinnedAnchorEntries(fd) {
    if (!Number.isInteger(fd) || fd < 0) throw new Error('policy-anchor-layout-descriptor');
    const token = {};
    rspPinnedAnchorDescriptors.set(token, fd);
    try { yield* anchorEntries(token); }
    finally { rspPinnedAnchorDescriptors.delete(token); }
}`],
  ['    constructor(file) {\n        this.fd = openSync(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));',
    `    rspOwnsDescriptor;
    constructor(file) {
        this.rspOwnsDescriptor = !rspPinnedAnchorDescriptors.has(file);
        this.fd = this.rspOwnsDescriptor
            ? openSync(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0))
            : rspPinnedAnchorDescriptors.get(file);`],
  ['            closeSync(this.fd);\n            throw error;', '            if (this.rspOwnsDescriptor) closeSync(this.fd);\n            throw error;'],
  ['    close() { closeSync(this.fd); }', '    close() { if (this.rspOwnsDescriptor) closeSync(this.fd); }'],
];

export function applyLayoutEdits(source, edits, inverse = false) {
  let next = source;
  for (const pair of inverse ? [...edits].reverse() : edits) {
    const [from, to] = inverse ? [pair[1], pair[0]] : pair;
    if (next.split(from).length !== 2) throw new Error('unproved-anchor-layout-literal');
    next = next.replace(from, () => to);
  }
  return next;
}
