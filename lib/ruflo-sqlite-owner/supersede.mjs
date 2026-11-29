import { ISSUE } from './patcher.mjs';
import { probeSqliteOwnerReplacement } from './probe.mjs';

export const rufloSqliteOwnerSupersession = {
  issue: ISSUE,
  replacement: 'one actual ControllerRegistry/AgentDB native SQLite dependency identity for graph, repair and recovery handles',
  check: probeSqliteOwnerReplacement,
  // Both native proofs refuse our marker. No file restoration is necessary;
  // preserve unrelated compositions and historical backups byte-for-byte.
  retire: () => ({ errors: 0, log: ['Native SQLite sources and historical backups preserved.'] }),
};
