// The plugin patch targets, in one place.
//
// `cwd`/`daemon`/`memory` patch @claude-flow/cli and are driven by patch-library.mjs.
// These patch installed PLUGINS instead. Vendor-file targets compose through the shared engine
// (plugin-compose.mjs, ADR-020), so a file two of them touch is rebuilt from ONE pristine instead of
// each fighting over the backup. Additive/disjoint skill targets keep their own exact ownership.
//
// Both the SessionStart hook and the monitor re-apply this set, exactly as they do for the CLI targets.
// WHY they must: an explicit `/plugin update` fetches a fresh copy of the plugin and silently drops the
// patch — and a reverted patch does not announce itself. adr-index goes back to reporting
// `Records stored: N/N` while writing nothing; mcp-prefix's bundled allowed-tools silently grant nothing
// again under plugin loading. The same silent-staleness the patches exist to fix.

import { applyComposed, statusComposed, COMPOSE_TARGETS } from './plugin-compose.mjs';
import * as adrReindex from './adr-reindex/patcher.mjs';
import * as codexHooks from './codex-hooks/patcher.mjs';
import * as codexModExports from './ruflo-codex-mod-exports/patcher.mjs';
import * as codexSkills from './codex-skills/patcher.mjs';
import * as brainManagedMemoryBoundary from './brain-managed-memory-boundary/patcher.mjs';

export const PLUGIN_TARGETS = ['ruflo-codex-mod-exports', 'ruflo-swarm-lifetime', 'brain-antigravity-hook-contract', 'brain-gemini-generations', 'brain-plugin-lease-identity', 'brain-plugin-path', 'gemini-session-retention', 'gemini-mcp-diagnostics', 'gemini-precompress', 'ruflo-gemini-outcomes', 'brain-gemini-transcript', 'brain-forge-jsonl', 'ruflo-worktree-memory', 'ruflo-memory-entries-only', 'ruflo-memory-owner', 'ruflo-http-sessions', 'ruflo-memory-list-pagination', 'ruflo-policy-anchor-copy', 'hook-failure-log', 'ruflo-wrapper-guard', 'ruflo-pattern-receipt', 'ruflo-learning-persistence', 'ruflo-pattern-search-result', 'ruflo-aidefence-config', 'ruflo-aidefence-schema', 'ruflo-hook-id-schema', 'ruflo-tier-value-schema', 'ruflo-mcp-subscriptions', 'ruflo-mcp-notifications', 'ruflo-workflow-status', 'ruflo-atomic-write', 'ruflo-pii-policy', 'ruflo-tier-consolidation', 'ruflo-selective-learning', 'ruflo-pattern-withdrawal', 'ruflo-controller-inventory', 'ruflo-policy-serialization', 'ruflo-policy-ledger', 'ruflo-flywheel-evidence', 'ruflo-champion-authority', 'adr-template', 'adr-index', 'adr-io-safety', 'adr-reindex', 'verify-interface', 'ruflo-hooks-schema', 'ruflo-swarm-codex-hooks', 'mcp-prefix', 'design-wall', 'flywheel-daily', 'codex-hooks', 'ruflo-codex-skills', 'brain-codex-skills', 'brain-console-lifecycle', 'brain-host-recovery', 'brain-wrapper-ownership', 'brain-codex-input', 'brain-console-provider-keys', 'brain-release-lockstep', 'brain-memory-doctor-roots', 'brain-managed-memory-boundary', 'brain-search-safety', 'brain-dual-host-receipt', 'brain-dual-host-stdin', 'brain-codex-completion', 'brain-grounding-evidence', 'brain-grounding-code', 'brain-grounding-multifile', 'brain-grounding-identifiers', 'brain-transition-notice', 'brain-transition-validation', 'brain-managed-cli-capture', 'brain-managed-cli-diagnostics', 'brain-user-learning-root', 'brain-learning-receipts', 'brain-learning-native-owner', 'brain-capture-budget', 'brain-hook-timeouts', 'brain-capture-diagnostics', 'brain-restore-diagnostics', 'brain-lesson-read-diagnostics', 'brain-lesson-producer-diagnostics', 'brain-lesson-input', 'brain-capture-launch', 'brain-capture-idempotency', 'brain-turn-status', 'brain-adr-envelope', 'brain-adr-diagnostics', 'brain-policy-input', 'brain-recall-runtime', 'brain-recall-owner-reuse', 'brain-decision-mcp', 'brain-scratch-preservation', 'brain-outbox-streaming', 'brain-continuity-summary', 'brain-progression-suspension', 'brain-managed-cli-generation', 'brain-progression-collision', 'brain-router-imports', 'metaharness-codex-hooks', 'ruflo-instruction-contract', 'ruflo-context-guidance'];

export const pluginNotApplicable = (status) => status.files === 0
  && status.applicability?.state === 'not-applicable';
export const pluginStatusHealthy = (status) => status.applicability?.state !== 'error'
  && (pluginNotApplicable(status) || (status.files > 0 && status.patched === status.files));
export function pluginStatusDetail(status) {
  if (pluginNotApplicable(status)) return `not applicable — ${status.applicability.reason}`;
  const counts = `${status.patched}/${status.files} file(s) ${status.restorationOnly ? 'native restoration verified' : 'patched'}`;
  return status.applicability?.state === 'error' ? `${counts} — ${status.applicability.reason}` : counts;
}

export const PLUGIN_INFO = {
  'ruflo-codex-mod-exports': 'add exact native Codex guard/status exports; preserve Claude modules and PII-only informational policy (#3688)',
  'brain-antigravity-hook-contract': 'native AGY input/gate, public Stop capture and checkpoint, consent-gated observations; distillation/native qualification remain separate (Brain#563)',
  'brain-gemini-generations': 'WITHDRAWN: exact restoration only; preserve vendor client behavior (Brain#554/#153)',
  'brain-plugin-lease-identity': 'match native Linux lease start ticks without changing normal cleanup or vendor clients (Brain#153)',
  'brain-plugin-path': 'qualify canonical same-owner Claude/Codex namespaces; preserve payload and wrapper provenance guards (Brain#570/#420)',
  'gemini-session-retention': 'WITHDRAWN: exact restoration only; preserve vendor client behavior (gemini-cli#27270/#28643)',
  'gemini-mcp-diagnostics': 'WITHDRAWN: exact restoration only; preserve vendor client behavior (gemini-cli#30517)',
  'brain-gemini-transcript': 'native Gemini headless turn evidence; retain session identity, tool failures and rewinds (#554)',
  'ruflo-gemini-outcomes': 'classify Gemini AfterTool failures before native Ruflo outcome recording (#4127)',
  'gemini-precompress': 'WITHDRAWN: exact restoration only; preserve vendor client behavior (gemini-cli#18083)',
  'brain-forge-jsonl': 'preserve Unicode string content in LF-delimited guard input; native validation retained (#528)',
  'ruflo-worktree-memory': 'prepare native external memory binding before signed AutoMemory hooks; preserve helper trust and data roots (#4851)',
  'brain-restore-diagnostics': 'preserve native restore context and bounded private cause/timing evidence without changing deadlines (#522)',
  'brain-lesson-read-diagnostics': 'expose same-read completeness in native lesson JSON without changing hook decisions or lesson data (Brain#572)',
  'brain-lesson-producer-diagnostics': 'retain private native lesson-producer failures without changing warnings or budgets (Brain#573)',
  'brain-lesson-input': 'preserve complete bounded lesson input through session and command transport (Brain#577)',
  'brain-turn-status': 'separate active pending from unconfirmed turn capture; preserve scoped project history (#524)',
  'ruflo-pii-policy': 'withdrawn PII source policy; exact native restoration only (#4861)',
  'ruflo-aidefence-config': 'pass validated server pack selection to native AIDefence; preserve omitted defaults and built-ins (#4785)',
  'ruflo-aidefence-schema': 'advertise the native scan UTF-16 input bound; preserve validator and detector (#4886)',
  'ruflo-hook-id-schema': 'advertise native post-task identifier restrictions without rewriting IDs (#4887)',
  'ruflo-mcp-subscriptions': 'truthful modern MCP discovery; preserve legacy notifications (#5145)',
  'ruflo-swarm-lifetime': 'PID-less lifetime; modern guarded recovery, legacy prevention only (#5194)',
  'ruflo-mcp-notifications': 'ignore unhandled id-less notifications; preserve request errors (#954)',
  'ruflo-workflow-status': 'separate saved execution errors from workflow status lookup failures (#5303)',
  'ruflo-tier-value-schema': 'advertise the native tier value bound without changing storage (#4892)',
  'ruflo-atomic-write': 'complete native atomic writes before publication; preserve guards and cleanup (#4888)',
  'ruflo-pattern-search-result': 'distinguish healthy native no-match from read failure; preserve legacy pattern lookup (#4714)',
  'ruflo-context-guidance': 'route ordinary research to exact source evidence; reserve context synthesis for validated task outcomes (#4691)',
  'ruflo-policy-anchor-copy': 'reuse fully authenticated anchor bytes within one transaction; recheck exact digest before atomic publication (#3164)',
  'brain-hook-timeouts': 'owner-authorized temporary 10s restore / 20s recall / 30s capture budgets; native verification and SessionEnd host limits retained (#429/#513/#523)',
  'ruflo-http-sessions': 'native per-principal HTTP sessions; expired IDs fail before dispatch and require initialization (#3294)',
  'ruflo-memory-owner': 'explicit authenticated native MCP owner routing; preserve path, immutable writes and exact results (#4654)',
  'ruflo-memory-list-pagination': 'page native row identities before large values; preserve exact fields and legacy-schema fallback (#4686)',
  'ruflo-memory-entries-only': 'withdrawn adapter; native retrieve failure propagation only (#4666)',
  'brain-recall-runtime': 'withdrawn recall adapter; restore native recall process (#514)',
  'brain-recall-owner-reuse': 'reuse the native recall reader for semantic search with confirmed child retirement (#429)',
  'brain-decision-mcp': 'recognize paired native MCP ADR consult/record proof; read-only native planning, guards and owner binding retained (Brain#569)',
  'brain-adr-envelope': 'retain complete bounded decision envelopes for ADR inspection (#515)',
  'brain-adr-diagnostics': 'distinguish unavailable ADR inspection phases without changing policy decisions (#515)',
  'brain-policy-input': 'bound shell reads before native inspection truncation; preserve policy decisions (#526)',
  'brain-capture-budget': 'align native Stop/PreCompact budgets without changing SessionEnd (#513)',
  'brain-capture-diagnostics': 'retain hashed project/store/session/key attribution and redacted terminal stderr without changing capture admission (#518)',
  'brain-capture-launch': 'serialize capture admission, reclaim only dead owners and release matching tokens; preserve native two-slot shedding and exact writes (#519/#521)',
  'brain-capture-idempotency': 'bounded native turn store/read, fresh lifecycle handoff and exact read-only reconciliation (#520/#513)',
  'brain-learning-native-owner': 'withdrawn capture/checkpoint adapter selection (#4666)',
  'brain-scratch-preservation': 'retains every nonempty or unclassified Ruflo scratch path before/after calls and during footprint cleanup (#335)',
  'brain-learning-receipts': 'marks captured observations only after exact readback, never on detached submission (#377)',
  'hook-failure-log': 'private bounded Node hook failure receipts, preserving native execution and excluding payloads (sparkling/ruflo-source-patch#5)',
  'brain-wrapper-ownership': 'accepts exact published historical Codex wrappers after native ownership checks; native updater retains replacement authority (#420)',
  'brain-host-recovery': 'retired on native path-specific boot recovery and causal attribution; older exact compatibility only (#391)',
  'brain-progression-suspension': 'operator-authorized suspension of automatic full-snapshot capture/replay/restore; retains all memory and native updates (#390)',
  'brain-continuity-summary': 'bounds optional observations and conflicting-field summaries while preserving exact goal/action and canonical records (#389)',
  'brain-outbox-streaming': 'reads complete append-only journals incrementally beyond the whole-string limit (#387)',
  'ruflo-flywheel-evidence': 'encodes nested evidence fractions before receipt identity and signing; retains strict verification (#3229)',
  'ruflo-champion-authority': 'preserves modern promotion ownership under the native transaction lock; retains unowned framework adoption (ADR-322A; #2579 context)',
  'ruflo-policy-ledger': 'durable immutable receipt segments with explicit initial migration and complete native audit (#3164)',
  'ruflo-policy-serialization': 'serializes one immutable verified policy state while preserving all receipts and authorization (#3164)',
  'brain-managed-cli-diagnostics': 'preserves terminal error and signal evidence beside command output (#386)',
  'brain-user-learning-root': 'keeps the adopted user learner independent of parent Git roots while rejecting links (#377)',
  'ruflo-controller-inventory': 'native pattern/skill and persisted tier inventories, exact reads and tier statistics (#4707/#4712)',
  'ruflo-pattern-withdrawal': 'selective hash-guarded native ReasoningBank MCP get/delete; related gaps #3450/#829, not full issue repair',
  'ruflo-pattern-receipt': 'refuses native pattern persistence warnings and requires exact fallback readback (#3691)',
  'ruflo-learning-persistence': 'exposes native pattern flush failures and process-scoped pending state; preserves storage and dirty learning (#4880)',
  'ruflo-selective-learning': 'refuses unsupported native trajectory selection before learning; legacy retention withdrawn',
  'ruflo-tier-consolidation': 'withdrawn custom consolidation; restore native unsupported controller, preserve all retained data (#2977)',
  'brain-transition-validation': 'reuses one native verified restore per transition without weakening ancestry, redaction or exact readback (#385)',
  'brain-managed-cli-generation': 'dispatches through the native active generation with generation-scoped successful help authorization (#384)',
  'brain-managed-cli-capture': 'reuses native redacted action projection before progression no-op comparison (#382)',
  'brain-progression-collision': 'preserves conflicting frozen captures using independently verified content-bound sibling identities (#383)',
  'brain-transition-notice': 'deduplicates truthful pending-transition notices through Brain\'s native session ledger while retaining durable capture and failure notices (#380)',
  'ruflo-swarm-codex-hooks': 'projects Claude-only Swarm module metadata into a valid Codex manifest while preserving its module source (#3688)',
  'brain-router-imports': 'resolves omitted router imports through their existing native Console owner (#341)',
  'ruflo-wrapper-guard': 'restores ruflo with the newest installed stable CLI and truthful runtime version (#3306)',
  'adr-template': "adr-create's template writes metadata adr-index can't parse (#2659)",
  'adr-index': 'legacy convergence compatibility; retires on active native behavior proof (#2660)',
  'adr-io-safety': 'fails closed on incomplete ADR reads/writes and refuses unsafe purge-first reindex (#3147/#3097)',
  // On older ruflo-adr copies this ADDS /adr-reindex. It belongs here rather than with the script
  // targets because it lives INSIDE the plugin; the native replacement retires it only after the
  // skill, purge command, and ordinary-writer lock all pass locally.
  'adr-reindex': 'legacy /adr-reindex for CLIs without a runnable, shared-lock native replacement (#2666)',
  // A DIFFERENT plugin (ruvnet-brain, not ruflo-adr) — but the same shape and the same reason to be a
  // target: a /plugin update reverts the fix silently, and an unpatched gate does not announce itself.
  'verify-interface': "ruvnet-brain's PreToolUse gate blocks any ruflo-* binary, and plain prose (#12)",
  // Ruflo's canonical hook manifest has Codex-invalid metadata, and its shared PreToolUse shim
  // emits a Cursor-only response. The target changes only Codex's marketplace/cache copies.
  'ruflo-hooks-schema': "legacy Codex manifest/PreToolUse repair; retires on native strict-schema behavior (#2816)",
  // Spans EVERY ruflo plugin, not one file: their bundled skills/agents name tools mcp__claude-flow__*,
  // which never resolve under plugin loading (Claude Code exposes them as mcp__plugin_ruflo-core_ruflo__*).
  'mcp-prefix': "legacy #2685 namespace rewrite; self-retires on current Ruflo HEAD plus exact local proof",
  // A THIRD plugin (ruvnet-brain again, different script this time): its design-grade commit gate
  // never checks which repo it is actually running in, so an unrelated repo's plain README.md
  // commit trips the same visual-design ritual meant for ruvnet-brain's own explainer/console pages.
  'design-wall': "legacy ruvnet-brain repo-scope fix; self-retires when upstream's issue #17 identity gate is verified",
  // UserPromptSubmit runs once per prompt in both hosts. An instruction saying "once per session"
  // cannot rate-limit the hook itself, so the hook atomically claims one advisory per day/project.
  'flywheel-daily': "rate-limits Brain's repeated flywheel opt-in advisory per project/day (#53)",
  // Additive Codex plugin packaging plus the minimum host adapter. The existing standalone Brain MCP
  // registration stays authoritative, so this target cannot create a duplicate search_ruvnet server.
  'codex-hooks': "legacy Brain lifecycle packaging; retires on native hooks or their explicit withdrawal (#52)",
  'ruflo-codex-skills': 'legacy Ruflo status skill; retires on a native read-only Codex workflow (#2821)',
  'brain-codex-skills': 'legacy Brain whats-new repair; retires on its executable immutable installed workflow (#76)',
  'brain-console-lifecycle': 'adds the live doctor comparison missing from Brain\'s native Console lifecycle (#79)',
  'brain-console-provider-keys': 'legacy catalog fallback; retires on staged catalog plus honest degraded-state behavior (#86)',
  'brain-release-lockstep': 'makes Brain version drift fail closed without altering its native updater (stuinfla/ruvnet-brain#77)',
  'brain-memory-doctor-roots': 'legacy fleet-root repair; retires on shared common/configured-root behavior (#81)',
  'brain-managed-memory-boundary': 'structurally refuses raw SQLite access to managed AgentDB stores and exposes one audited diagnostic (#102/#103)',
  'brain-search-safety': 'guards source symbol lookup and refuses unproved automatic Brain repair (#224/#225)',
  'brain-dual-host-receipt': 'keeps dual-host receipt persistence on the caller\'s structured MCP boundary (#272)',
  'brain-dual-host-stdin': 'streams large dual-host prompts over stdin instead of one E2BIG-prone argv element (#273)',
  'brain-codex-completion': 'operator-disabled completion-claim feature; removes prior workarounds and preserves other Stop gates (#425)',
  'brain-codex-input': 'preserves split native Codex hook payloads with one readable consumer (#525)',
  'brain-grounding-evidence': 'records successful Brain searches independently of product-specific write stamps (#316)',
  'brain-grounding-multifile': 'attributes native grounding to each added file in mixed patches (#373)',
  'brain-grounding-identifiers': 'distinguish RVF product identifiers from unrelated substrings; preserve grounding controls (Brain#574)',
  'brain-grounding-code': 'excludes JS/Python comments and standalone Python docstrings from code grounding (#46)',
  'metaharness-codex-hooks': 'renders declared MetaHarness hooks as native project Codex hooks (ruvnet/metaharness#168)',
  'ruflo-instruction-contract': 'makes generated Claude/Codex roots and packaged skills use live structured Ruflo interfaces first (#3153)',
};

/** Re-apply the given plugin targets. Shape mirrors patch-library's apply(). */
export function applyPlugins(targets = [], { files, owners, removed = [] } = {}) {
  const out = {
    patched: 0, unchanged: 0, skipped: 0, incomplete: 0, errors: 0, log: [],
  };

  // The full boundary transaction owns its policy/additives and must complete
  // before the shared protocol-shell composer is allowed to touch that file.
  const affected = name => !owners || owners.has(name);
  if (targets.includes('brain-managed-memory-boundary') && affected('brain-managed-memory-boundary')) {
    try {
      const r = brainManagedMemoryBoundary.apply();
      out.patched += r.patched || 0;
      out.unchanged += r.unchanged || 0;
      out.incomplete += r.incomplete || 0;
      out.errors += r.errors || 0;
      for (const l of r.log) out.log.push(`brain-managed-memory-boundary: ${l}`);
    } catch (err) {
      out.errors++;
      out.log.push(`brain-managed-memory-boundary: error ${err.message}`);
    }
  }

  // The vendor-file patchers compose from one pristine per file. Pass the FULL installed compose
  // set — the engine restores files no longer claimed by any of them.
  if (targets.includes('ruflo-codex-mod-exports') && affected('ruflo-codex-mod-exports')) {
    try {
      const surfaces = files ? codexModExports.surfacesForFiles(files) : undefined;
      const r = codexModExports.apply(surfaces);
      if (r.busyCodex) out.busyCodex = r.busyCodex;
      for (const key of ['patched', 'unchanged', 'skipped', 'incomplete', 'errors']) out[key] += r[key] || 0;
      for (const line of r.log) out.log.push(`ruflo-codex-mod-exports: ${line}`);
    } catch (error) { out.errors++; out.log.push(`ruflo-codex-mod-exports: ${error.message}`); }
  }
  const composeSet = targets.filter((t) => COMPOSE_TARGETS.includes(t));
  try {
    const r = applyComposed(composeSet, { files, removed });
    if (r.busyFiles) out.busyFiles = r.busyFiles;
    out.patched += r.patched || 0;
    out.unchanged += r.unchanged || 0;
    out.skipped += r.skipped || 0;
    out.incomplete += r.incomplete || 0;
    out.errors += r.errors || 0;
    for (const l of r.log) out.log.push(l);
  } catch (err) {
    // Same reason patch-library wraps its per-file work: a throw here used to propagate into
    // monitor-run.mjs's empty catch, leaving a FRESH heartbeat (a monitor reported healthy) while the
    // problems found earlier in the tick were discarded. One unreadable plugin file blinded the watchdog.
    out.errors++;
    out.log.push(`compose: error ${err.message}`);
  }

  // adr-reindex is not a vendor-file patch — it ADDS a skill; keep it on its own patcher.
  if (targets.includes('adr-reindex') && affected('adr-reindex')) {
    try {
      const r = adrReindex.apply();
      out.patched += r.patched || 0;
      out.unchanged += r.unchanged || 0;
      out.skipped += r.skipped || 0;
      out.incomplete += r.incomplete || 0;
      for (const l of r.log) out.log.push(`adr-reindex: ${l}`);
    } catch (err) {
      out.errors++;
      out.log.push(`adr-reindex: error ${err.message}`);
    }
  }

  // Also additive, but in a different plugin: legacy Codex lifecycle packaging. Current Brain ships
  // it natively and the target retires on proof; old active generations still use this path.
  if (targets.includes('codex-hooks') && affected('codex-hooks')) {
    try {
      const r = codexHooks.apply();
      out.patched += r.patched || 0;
      out.unchanged += r.unchanged || 0;
      out.skipped += r.skipped || 0;
      out.incomplete += r.incomplete || 0;
      out.errors += r.errors || 0;
      for (const l of r.log) out.log.push(`codex-hooks: ${l}`);
    } catch (err) {
      out.errors++;
      out.log.push(`codex-hooks: error ${err.message}`);
    }
  }

  for (const target of ['ruflo-codex-skills', 'brain-codex-skills']) {
    if (!targets.includes(target) || !affected(target)) continue;
    try {
      const r = codexSkills.apply(target);
      out.patched += r.patched || 0;
      out.unchanged += r.unchanged || 0;
      out.skipped += r.skipped || 0;
      out.incomplete += r.incomplete || 0;
      out.errors += r.errors || 0;
      for (const l of r.log) out.log.push(`${target}: ${l}`);
    } catch (err) {
      out.errors++;
      out.log.push(`${target}: error ${err.message}`);
    }
  }



  return out;
}

/** Per-target {files, patched}, same shape patch-library's inspect() returns. */
export function inspectPlugins(targets = PLUGIN_TARGETS) {
  const wanted = new Set(targets);
  const out = {};
  if (wanted.has('ruflo-codex-mod-exports')) {
    try { out['ruflo-codex-mod-exports'] = codexModExports.status(); }
    catch { out['ruflo-codex-mod-exports'] = { files: 1, patched: 0 }; }
  }
  let s = {};
  if (COMPOSE_TARGETS.some((target) => wanted.has(target))) {
    try {
      s = statusComposed([...wanted]);
    } catch {
      // A target we cannot inspect must never read as healthy — report 0 of 0 for each.
      s = {};
    }
  }
  for (const t of COMPOSE_TARGETS) {
    if (!wanted.has(t) || t === 'ruflo-codex-mod-exports') continue;
    out[t] = s[t] ? { ...s[t] } : { files: 1, patched: 0 };
  }
  if (wanted.has('adr-reindex')) {
    try {
      const rs = adrReindex.status();
      out['adr-reindex'] = { files: rs.files, patched: rs.patched };
    } catch {
      out['adr-reindex'] = { files: 1, patched: 0 };
    }
  }
  if (wanted.has('codex-hooks')) {
    try {
      const cs = codexHooks.status();
      out['codex-hooks'] = { files: cs.files, patched: cs.patched };
    } catch {
      out['codex-hooks'] = { files: 6, patched: 0 };
    }
  }
  for (const target of ['ruflo-codex-skills', 'brain-codex-skills']) {
    if (!wanted.has(target)) continue;
    try {
      const cs = codexSkills.status(target);
      out[target] = { files: cs.files, patched: cs.patched };
    } catch {
      out[target] = { files: codexSkills.expectedFiles(target), patched: 0 };
    }
  }
  if (wanted.has('brain-managed-memory-boundary')) {
    try {
      const bs = brainManagedMemoryBoundary.status();
      out['brain-managed-memory-boundary'] = { files: bs.files, patched: bs.patched };
    } catch {
      out['brain-managed-memory-boundary'] = { files: 6, patched: 0 };
    }
  }
  return out;
}
