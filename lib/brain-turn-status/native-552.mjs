// Brain #524: native 5.5.2 owns key priority, repeat-since settlement, history
// bounds and unknown visibility. Only retained downstream alias compatibility remains.
import { reviewedBoundary } from '../brain-native/reviewed-source.mjs';
export const ALIAS_FROM = "      if (r.key) {\n        const resolvedAt = verifiedAtByKey.get(r.key);";
export const ALIAS_TO = "      // ruflo-source-patch (stuinfla/ruvnet-brain#524 turn-status): read our retained legacy alias only when native key is absent.\n      const failureKey = r.key || (typeof r.expectedKey === 'string'\n        && /^[0-9a-f]{16}$/.test(r.expectedKey) ? r.expectedKey : null);\n      if (failureKey) {\n        const resolvedAt = verifiedAtByKey.get(failureKey);";
const START = 'export function turnRecordingStatus(';
const END = '\nasync function runDetachedTurn(';
export const native552 = source => reviewedBoundary(source, START, END, "66875c2744259ec1f742b72ada03009f6eabd86f76238fba2591313e38a74ed6");
export const patched552 = source => reviewedBoundary(source, START, END, "b5aa84db6b80b2653f8e2a50957b11c3955b887f1f9dc2d6023ee834fc24571c");
