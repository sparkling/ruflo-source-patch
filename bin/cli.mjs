#!/usr/bin/env node
// ruflo-source-patch — multi-target CLI.
//
//   npx github:sparkling/ruflo-source-patch <target> <action>
//
// The FIRST argument is the target, the second the action. Every target installs and
// uninstalls independently — `memory uninstall` leaves `cwd` in place even though both
// patch the same file (the patcher rebuilds each file from its pristine backup).
//
// Patch targets (source patches to the installed @claude-flow/cli):
//   cwd      cwd anchoring — .claude-flow/.swarm stop following a drifted cwd (#2633)
//   daemon   direct daemon commands share one project-root lock/PID identity (#2877 / #2633)
//   memory   memory.db durability — fail-closed writer lock (#2878) + WAL refusal (#2735)
//   plugin-hosts  dual-host reconciliation plus automatic host-native updates (#2854/#2870)
//
// Plugin patches (changes to installed plugin copies, not @claude-flow/cli — same
// install/uninstall/status shape, different target files). The ADR trio covers the whole round-trip:
// what adr-create WRITES, what adr-index READS BACK IN, and what neither can REAP.
//   adr-template   adr-create's own template writes bullet-list metadata that
//                  adr-index's parser can't read (#2659)
//   adr-index      legacy changed-ADR convergence compatibility; retires on active
//                  native convergence + runnable reindex proof (#2660 / #2594)
//   adr-reindex    ADDS the /adr-reindex skill (upstream ships no such command — #2666) + the script
//                  it invokes. Reconciles DELETIONS, which upsert can never reap. Requires `memory`.
//
// Why adr-reindex is a PLUGIN target and not a script one, though it materializes a script: the
// skill file lives INSIDE ruflo-adr, and a `/plugin update` re-fetches that plugin wholesale and
// deletes the skill — silently. Only state.json + the SessionStart hook + the monitor put it back,
// and script targets have none of those.
//
// Infra target:
//   monitor  keep the patches live — a scheduled re-apply, because `npx` fetching a new
//            copy (or a `ruflo update`) silently replaces a patched file and the
//            SessionStart hook only fires at session START.
//
// Script targets (materialize scripts; no patching, no hook):
//   dual-codex-claude   single-source dual Claude Code + Codex project toolkit
//   dedupe-bundle       slim a .claude bundle left behind by `ruflo init --full` (#2640)
//   ruflo-codex-hooks   register canonical Ruflo lifecycle hooks in an existing Codex install (#2801)
//   codex-switch        continue one Codex resume ID across the subscription and a Copilot proxy (ADR-030)
//
// There is no `all` and no bare-action default: every invocation names its target. An
// `all` that silently meant "the three patch targets, but not the monitor and not the
// script targets" was a lie in the name — and a default that installs things you didn't
// ask for is worse than typing three words.

import { patchCommand, monitorCommand } from '../lib/cwd/commands.mjs';
import { runCleanup } from '../lib/cwd/cleanup.mjs';
import { PATCH_TARGETS, TARGET_INFO } from '../lib/cwd/patch-library.mjs';
import { scriptCommand, SCRIPT_TARGETS } from '../lib/dual/commands.mjs';
import { adrTemplateCommand } from '../lib/adr-template/commands.mjs';
import { adrIndexCommand } from '../lib/adr-index/commands.mjs';
import { adrIoSafetyCommand } from '../lib/adr-io-safety/commands.mjs';
import { adrReindexCommand } from '../lib/adr-reindex/commands.mjs';
import { verifyInterfaceCommand } from '../lib/verify-interface/commands.mjs';
import { mcpPrefixCommand } from '../lib/mcp-prefix/commands.mjs';
import { designWallCommand } from '../lib/design-wall/commands.mjs';
import { flywheelDailyCommand } from '../lib/flywheel-daily/commands.mjs';
import { codexHooksCommand } from '../lib/codex-hooks/commands.mjs';
import { codexModExportsCommand } from '../lib/ruflo-codex-mod-exports/commands.mjs';
import { rufloHooksSchemaCommand } from '../lib/ruflo-hooks-schema/commands.mjs';
import { rufloSwarmCodexHooksCommand } from '../lib/ruflo-swarm-codex-hooks/commands.mjs';
import {
  brainCodexSkillsCommand, rufloCodexSkillsCommand,
} from '../lib/codex-skills/commands.mjs';
import { brainReleaseLockstepCommand } from '../lib/brain-release-lockstep/commands.mjs';
import { brainConsoleLifecycleCommand } from '../lib/brain-console-lifecycle/commands.mjs';
import { brainConsoleProviderKeysCommand } from '../lib/brain-console-provider-keys/commands.mjs';
import { brainMemoryDoctorRootsCommand } from '../lib/brain-memory-doctor-roots/commands.mjs';
import { brainManagedMemoryBoundaryCommand } from '../lib/brain-managed-memory-boundary/commands.mjs';
import { brainSearchSafetyCommand } from '../lib/brain-search-safety/commands.mjs';
import { brainDualHostReceiptCommand } from '../lib/brain-dual-host-receipt/commands.mjs';
import { brainDualHostStdinCommand } from '../lib/brain-dual-host-stdin/commands.mjs';
import { brainCodexCompletionCommand } from '../lib/brain-codex-completion/commands.mjs';
import { brainGroundingEvidenceCommand } from '../lib/brain-grounding-evidence/commands.mjs';
import { brainGroundingCodeCommand } from '../lib/brain-grounding-code/commands.mjs';
import { brainGroundingMultifileCommand } from '../lib/brain-grounding-code/multifile-command.mjs';
import { brainTransitionNoticeCommand } from '../lib/brain-transition-notice/commands.mjs';
import { brainTransitionValidationCommand } from '../lib/brain-transition-validation/commands.mjs';
import { brainManagedCliCaptureCommand } from '../lib/brain-managed-cli-capture/commands.mjs';
import { brainManagedCliGenerationCommand } from '../lib/brain-managed-cli-generation/commands.mjs';
import { brainProgressionCollisionCommand } from '../lib/brain-progression-collision/commands.mjs';
import { brainRouterImportsCommand } from '../lib/brain-router-imports/commands.mjs';
import { metaharnessCodexHooksCommand } from '../lib/metaharness-codex-hooks/commands.mjs';
import { rufloInstructionContractCommand } from '../lib/ruflo-instruction-contract/commands.mjs';
import { rufloWrapperGuardCommand, prepareRufloWrapperInstall } from '../lib/ruflo-wrapper-guard/commands.mjs';
import { rufloPatternReceiptCommand } from '../lib/ruflo-pattern-receipt/commands.mjs';
import { rufloLearningPersistenceCommand } from '../lib/ruflo-learning-persistence/commands.mjs';
import { rufloPatternSearchResultCommand } from '../lib/ruflo-pattern-search-result/commands.mjs';
import { brainTurnStatusCommand } from '../lib/brain-turn-status/commands.mjs';
import { rufloPiiPolicyCommand } from '../lib/ruflo-pii-policy/commands.mjs';
import { rufloAidefenceConfigCommand } from '../lib/ruflo-aidefence-config/commands.mjs';
import { rufloAidefenceSchemaCommand } from '../lib/ruflo-aidefence-schema/commands.mjs';
import { rufloHookIdSchemaCommand } from '../lib/ruflo-hook-id-schema/commands.mjs';
import { rufloMcpSubscriptionsCommand } from '../lib/ruflo-mcp-subscriptions/commands.mjs';
import { rufloMcpNotificationsCommand } from '../lib/ruflo-mcp-notifications/commands.mjs';
import { rufloWorkflowStatusCommand } from '../lib/ruflo-workflow-status/commands.mjs';
import { rufloTierValueSchemaCommand } from '../lib/ruflo-tier-value-schema/commands.mjs';
import { rufloAtomicWriteCommand } from '../lib/ruflo-atomic-write/commands.mjs';
import { rufloSelectiveLearningCommand } from '../lib/ruflo-selective-learning/commands.mjs';
import { rufloTierConsolidationCommand } from '../lib/ruflo-tier-consolidation/commands.mjs';
import { rufloControllerInventoryCommand } from '../lib/ruflo-controller-inventory/commands.mjs';
import { rufloPatternWithdrawalCommand } from '../lib/ruflo-pattern-withdrawal/commands.mjs';
import { rufloFlywheelEvidenceCommand } from '../lib/ruflo-flywheel-evidence/commands.mjs';
import { rufloChampionAuthorityCommand } from '../lib/ruflo-champion-authority/commands.mjs';
import { rufloPolicySerializationCommand } from '../lib/ruflo-policy-serialization/commands.mjs';
import { rufloPolicyLedgerCommand } from '../lib/ruflo-policy-ledger/commands.mjs';
import { brainManagedCliDiagnosticsCommand } from '../lib/brain-managed-cli-diagnostics/commands.mjs';
import { brainGeminiTranscriptCommand } from '../lib/brain-gemini-transcript/commands.mjs';
import { runPluginCommand, installPluginTargets } from '../lib/plugin-command.mjs';
import { COMPOSE_TARGETS } from '../lib/plugin-compose.mjs';
import { brainUserLearningRootCommand } from '../lib/brain-user-learning-root/commands.mjs';
import { brainProgressionSuspensionCommand } from '../lib/brain-progression-suspension/commands.mjs';
import { brainWrapperOwnershipCommand } from '../lib/brain-wrapper-ownership/commands.mjs';
import { brainCodexInputCommand } from '../lib/brain-codex-input/commands.mjs';
import { brainHostRecoveryCommand } from '../lib/brain-host-recovery/commands.mjs';
import { brainContinuitySummaryCommand } from '../lib/brain-continuity-summary/commands.mjs';
import { brainForgeJsonlCommand } from '../lib/brain-forge-jsonl/commands.mjs';
import { brainOutboxStreamingCommand } from '../lib/brain-outbox-streaming/commands.mjs';
import { hookFailureLogCommand, finishHookFailureLogCommand } from '../lib/hook-failure-log/commands.mjs';

const ACTIONS = new Set(['install', 'init', 'uninstall', 'remove', 'status', 'run', 'check']);
// `plugin-only` is the current name (it does more than dedupe a bundle now: strips the plugin-duplicated
// bundle, double-firing hooks, the standalone MCP registration in both channels, and stops its server).
// `dedupe` / `dedupe-bundle` stay as aliases; the internal key + materialized dir stay `dedupe-bundle` so
// existing installs and the monitor's byte-compare are undisturbed.
const ALIASES = { dual: 'dual-codex-claude', dedupe: 'dedupe-bundle', 'plugin-only': 'dedupe-bundle' };

// Plugin patches — same shape as PATCH_TARGETS, but they patch installed plugin
// copies rather than @claude-flow/cli, so they dispatch separately.
const PLUGIN_PATCH_TARGETS = {
  'ruflo-worktree-memory': action => runPluginCommand('ruflo-worktree-memory', action),
  'hook-failure-log': hookFailureLogCommand,
  'ruflo-wrapper-guard': rufloWrapperGuardCommand,
  'adr-template': adrTemplateCommand,
  'adr-index': adrIndexCommand,
  'adr-io-safety': adrIoSafetyCommand,
  // Adds the /adr-reindex SKILL to ruflo-adr (and materializes the script it invokes). A plugin
  // target, not a script one: the skill lives inside ruflo-adr, so `/plugin update` deletes it.
  'adr-reindex': adrReindexCommand,
  // ruvnet-brain, not ruflo-adr — same machinery, different plugin.
  'verify-interface': verifyInterfaceCommand,
  // Codex rejects Ruflo's manifest metadata and its Cursor-only PreToolUse response (#2816).
  'ruflo-hooks-schema': rufloHooksSchemaCommand,
  'ruflo-swarm-codex-hooks': rufloSwarmCodexHooksCommand,
  'ruflo-codex-mod-exports': codexModExportsCommand,
  // Codex discovers plugin workflows as namespaced skills, not Claude's command files.
  'ruflo-codex-skills': rufloCodexSkillsCommand,
  // Spans ALL ruflo plugins: rewrites bundled mcp__claude-flow__* refs to the plugin-namespaced
  // form so they resolve under plugin loading (#2685). Same machinery, widest blast radius.
  'mcp-prefix': mcpPrefixCommand,
  // ruvnet-brain again, a different script: its design-grade commit gate never checks which repo
  // it is running in before demanding a visual design ritual for a plain README.md commit.
  'design-wall': designWallCommand,
  // The prompt hook owns cadence; Claude and Codex share one atomic daily claim per project.
  'flywheel-daily': flywheelDailyCommand,
  // ruvnet-brain's installer wires only MCP for Codex; this adds its user-global lifecycle plugin.
  'codex-hooks': codexHooksCommand,
  'brain-codex-skills': brainCodexSkillsCommand,
  'brain-console-lifecycle': brainConsoleLifecycleCommand,
  'brain-console-provider-keys': brainConsoleProviderKeysCommand,
  'brain-release-lockstep': brainReleaseLockstepCommand,
  'brain-memory-doctor-roots': brainMemoryDoctorRootsCommand,
  'brain-managed-memory-boundary': brainManagedMemoryBoundaryCommand,
  'brain-search-safety': brainSearchSafetyCommand,
  'brain-dual-host-receipt': brainDualHostReceiptCommand,
  'brain-dual-host-stdin': brainDualHostStdinCommand,
  'brain-codex-completion': brainCodexCompletionCommand,
  'brain-grounding-evidence': brainGroundingEvidenceCommand,
  'brain-grounding-code': brainGroundingCodeCommand,
  'brain-grounding-multifile': brainGroundingMultifileCommand,
  'brain-grounding-identifiers': action => runPluginCommand('brain-grounding-identifiers', action),
  'brain-transition-notice': brainTransitionNoticeCommand,
  'brain-transition-validation': brainTransitionValidationCommand,
  'ruflo-pattern-receipt': rufloPatternReceiptCommand,
  'ruflo-learning-persistence': rufloLearningPersistenceCommand,
  'ruflo-pattern-search-result': rufloPatternSearchResultCommand,
  'brain-turn-status': brainTurnStatusCommand,
  'ruflo-pii-policy': rufloPiiPolicyCommand,
  'ruflo-aidefence-config': rufloAidefenceConfigCommand,
  'ruflo-aidefence-schema': rufloAidefenceSchemaCommand,
  'ruflo-hook-id-schema': rufloHookIdSchemaCommand,
  'ruflo-mcp-subscriptions': rufloMcpSubscriptionsCommand,
  'ruflo-mcp-notifications': rufloMcpNotificationsCommand,
  'ruflo-workflow-status': rufloWorkflowStatusCommand,
  'ruflo-tier-value-schema': rufloTierValueSchemaCommand,
  'ruflo-atomic-write': rufloAtomicWriteCommand,
  'ruflo-tier-consolidation': rufloTierConsolidationCommand,
  'ruflo-selective-learning': rufloSelectiveLearningCommand,
  'ruflo-controller-inventory': rufloControllerInventoryCommand,
  'ruflo-pattern-withdrawal': rufloPatternWithdrawalCommand,
  'ruflo-policy-serialization': rufloPolicySerializationCommand,
  'ruflo-policy-ledger': rufloPolicyLedgerCommand,
  'ruflo-flywheel-evidence': rufloFlywheelEvidenceCommand,
  'ruflo-champion-authority': rufloChampionAuthorityCommand,
  'brain-managed-cli-diagnostics': brainManagedCliDiagnosticsCommand,
  'brain-gemini-transcript': brainGeminiTranscriptCommand,
  'brain-antigravity-hook-contract': action => runPluginCommand('brain-antigravity-hook-contract', action),
  'ruflo-swarm-lifetime': action => runPluginCommand('ruflo-swarm-lifetime', action),
  'brain-gemini-generations': action => runPluginCommand('brain-gemini-generations', action),
  'brain-plugin-lease-identity': action => runPluginCommand('brain-plugin-lease-identity', action),
  'brain-plugin-path': action => runPluginCommand('brain-plugin-path', action),
  'ruflo-gemini-outcomes': action => runPluginCommand('ruflo-gemini-outcomes', action),
  'gemini-precompress': action => runPluginCommand('gemini-precompress', action),
  'gemini-mcp-diagnostics': action => runPluginCommand('gemini-mcp-diagnostics', action),
  'gemini-session-retention': action => runPluginCommand('gemini-session-retention', action),
  'brain-user-learning-root': brainUserLearningRootCommand,
  'ruflo-memory-entries-only': action => runPluginCommand('ruflo-memory-entries-only', action),
  'ruflo-memory-owner': action => runPluginCommand('ruflo-memory-owner', action),
  'ruflo-http-sessions': action => runPluginCommand('ruflo-http-sessions', action),
  'ruflo-memory-list-pagination': action => runPluginCommand('ruflo-memory-list-pagination', action),
  'ruflo-policy-anchor-copy': action => runPluginCommand('ruflo-policy-anchor-copy', action),
  'brain-recall-runtime': action => runPluginCommand('brain-recall-runtime', action),
  'brain-adr-envelope': action => runPluginCommand('brain-adr-envelope', action),
  'brain-adr-diagnostics': action => runPluginCommand('brain-adr-diagnostics', action),
  'brain-policy-input': action => runPluginCommand('brain-policy-input', action),
  'brain-capture-budget': action => runPluginCommand('brain-capture-budget', action),
  'brain-hook-timeouts': action => runPluginCommand('brain-hook-timeouts', action),
  'brain-capture-diagnostics': action => runPluginCommand('brain-capture-diagnostics', action),
  'brain-restore-diagnostics': action => runPluginCommand('brain-restore-diagnostics', action),
  'brain-lesson-read-diagnostics': action => runPluginCommand('brain-lesson-read-diagnostics', action),
  'brain-lesson-producer-diagnostics': action => runPluginCommand('brain-lesson-producer-diagnostics', action),
  'brain-lesson-input': action => runPluginCommand('brain-lesson-input', action),
  'brain-capture-launch': action => runPluginCommand('brain-capture-launch', action),
  'brain-capture-idempotency': action => runPluginCommand('brain-capture-idempotency', action),
  'brain-recall-owner-reuse': action => runPluginCommand('brain-recall-owner-reuse', action),
  'brain-decision-mcp': action => runPluginCommand('brain-decision-mcp', action),
  'brain-learning-native-owner': action => runPluginCommand('brain-learning-native-owner', action),
  'brain-learning-receipts': action => runPluginCommand('brain-learning-receipts', action),
  'brain-scratch-preservation': action => runPluginCommand('brain-scratch-preservation', action),
  'brain-progression-suspension': brainProgressionSuspensionCommand,
  'brain-host-recovery': brainHostRecoveryCommand,
  'brain-wrapper-ownership': brainWrapperOwnershipCommand,
  'brain-codex-input': brainCodexInputCommand,
  'brain-continuity-summary': brainContinuitySummaryCommand,
  'brain-forge-jsonl': brainForgeJsonlCommand,
  'brain-outbox-streaming': brainOutboxStreamingCommand,
  'brain-managed-cli-capture': brainManagedCliCaptureCommand,
  'brain-managed-cli-generation': brainManagedCliGenerationCommand,
  'brain-progression-collision': brainProgressionCollisionCommand,
  'brain-router-imports': brainRouterImportsCommand,
  // MetaHarness has a hooks-capable kernel but its Codex renderers discard declarations (#168).
  'metaharness-codex-hooks': metaharnessCodexHooksCommand,
  'ruflo-instruction-contract': rufloInstructionContractCommand,
  'ruflo-context-guidance': action => runPluginCommand('ruflo-context-guidance', action),
};

function usage() {
  const pad = (s) => s.padEnd(18);
  console.log(`ruflo-source-patch — patch ruflo/@claude-flow at source; project toolkits

Usage:
  npx github:sparkling/ruflo-source-patch <target> <action>

Everything at once              (actions: install | uninstall | status)
  ${pad('all')}every patch + plugin target + the monitor, in one command (== make install)

Patch targets                  (actions: install | uninstall | status)
  ${pad('cwd')}${TARGET_INFO.cwd}
  ${pad('daemon')}${TARGET_INFO.daemon}
  ${pad('memory')}${TARGET_INFO.memory}
  ${pad('init')}${TARGET_INFO.init}
  ${pad('plugin-hosts')}${TARGET_INFO['plugin-hosts']}
  ${pad('ruflo-model-contract')}${TARGET_INFO['ruflo-model-contract']}
  ${pad('ruflo-learning-stats')}${TARGET_INFO['ruflo-learning-stats']}
  ${pad('ruflo-memory-stats')}${TARGET_INFO['ruflo-memory-stats']}
  ${pad('ruflo-memory-search-report')}${TARGET_INFO['ruflo-memory-search-report']}
  ${pad('ruflo-context-contract')}${TARGET_INFO['ruflo-context-contract']}
  ${pad('ruflo-sqlite-owner')}${TARGET_INFO['ruflo-sqlite-owner']}
  ${pad('ruflo-wrapper-guard')}refuse the branding wrapper; require @claude-flow/cli directly (#3306)

Plugin patches (ruflo-adr)     (actions: install | uninstall | status)
  ${pad('adr-template')}adr-create's own template writes unparseable bullet-list metadata (#2659)
  ${pad('adr-index')}legacy convergence compatibility; self-retires on native behavior proof (#2660)
  ${pad('adr-io-safety')}fail closed on incomplete ADR reads/writes; refuse unsafe purge-first reindex (#3147/#3097)
  ${pad('adr-reindex')}legacy /adr-reindex compatibility; retired on native skill + shared-lock proof
  ${pad('')}  (locking alone is not atomic reconcile; adr-io-safety refuses the residual live path)

Plugin patches (ruflo-core)    (actions: install | uninstall | status)
  ${pad('ruflo-hooks-schema')}make Ruflo's manifest + PreToolUse output valid in Codex (PR #2800 / #2816)
  ${pad('ruflo-swarm-codex-hooks')}project Claude-only Swarm module metadata into a valid Codex manifest (#3688)
  ${pad('ruflo-codex-mod-exports')}add reviewed native Codex guard/status exports; PII-only informational policy (#3688)
  ${pad('ruflo-codex-skills')}expose the missing namespaced Ruflo status skill in Codex (#2821)
  ${pad('ruflo-instruction-contract')}make generated roots + packaged skills MCP-first and schema-valid (#3153)
  ${pad('ruflo-context-guidance')}distinguish research evidence from validated episode outcomes (#4691)

Plugin patches (ruvnet-brain)  (actions: install | uninstall | status)
  ${pad('verify-interface')}its PreToolUse gate blocks any \`ruflo-*\` binary — and plain English prose —
  ${pad('')}  with a documented override that cannot work (stuinfla/ruvnet-brain#12)
  ${pad('design-wall')}legacy issue #17 repo-scope fix — self-retires only after the active
  ${pad('')}  upstream gate parses and passes an allow-unrelated/block-own behavior probe
  ${pad('flywheel-daily')}show the flywheel opt-in advisory once per local day/project (#53)
  ${pad('codex-hooks')}adds Brain's user-global Codex lifecycle plugin; MCP remains single (#52)
  ${pad('brain-codex-skills')}repair Brain what's-new release-note lookup in Codex (#76)
  ${pad('brain-console-lifecycle')}reject stale detached Console generations safely (#79)
  ${pad('brain-console-provider-keys')}report native OpenAI/Google key detection when the catalog is absent (#86)
  ${pad('brain-release-lockstep')}fail doctor on bundle/package/host version drift (#77)
  ${pad('brain-memory-doctor-roots')}scan common/configured AgentDB roots in the standalone doctor (#81)
  ${pad('brain-managed-memory-boundary')}refuse raw SQLite access to managed AgentDB stores; audited diagnostic only (#102/#103)
  ${pad('brain-search-safety')}ignore inherited symbol keys and refuse unproved automatic repair (#224/#225)
  ${pad('brain-dual-host-receipt')}emit an MCP memory_store request instead of spawning a second Ruflo driver (#272)
  ${pad('brain-dual-host-stdin')}stream large host prompts over stdin so cross-critique cannot fail E2BIG (#273)
  ${pad('brain-codex-completion')}qualify native Codex completion evidence without weakening scope checks (#423)
  ${pad('brain-grounding-evidence')}record successful searches for the Stop gate without broadening write authorization (#316)
  ${pad('brain-grounding-code')}ignore prose-only JS/Python comments/docstrings in grounding (#46)
  ${pad('brain-grounding-multifile')}attribute native grounding to each added file in a mixed patch (#373)
  ${pad('brain-grounding-identifiers')}distinguish RVF product identifiers from unrelated substrings (#574)
  ${pad('brain-transition-notice')}show pending memory once per session; keep capture and failure reporting intact (#380)
  ${pad('brain-transition-validation')}validate full history once per transition; retain native checks and exact readback (#385)
  ${pad('ruflo-controller-inventory')} native pattern/skill inventories; count-only tier statistics (#4707)
  ${pad('ruflo-pattern-withdrawal')} selective native ReasoningBank exact get/hash-guarded delete (#3450/#829 context)
  ${pad('ruflo-pattern-receipt')}require successful fallback storage and exact pattern readback (#3691)
  ${pad('ruflo-learning-persistence')}report failed native pattern flushes through learning callers (#4880)
  ${pad('ruflo-pattern-search-result')} distinguish native no-match from failed pattern reads (#4714)
  ${pad('ruflo-aidefence-config')} configure native AIDefence packs once per server (#4785)
  ${pad('ruflo-aidefence-schema')} advertise the native scan input limit without changing detection (#4886)
  ${pad('ruflo-hook-id-schema')} advertise native post-task identifier restrictions (#4887)
  ${pad('ruflo-mcp-subscriptions')} truthful modern MCP notification advertisement (#5145)
  ${pad('ruflo-swarm-lifetime')} PID-less lifetimes; modern recovery, legacy prevention only (#5194)
  ${pad('ruflo-mcp-notifications')} do not reply to unhandled JSON-RPC notifications (#954)
  ${pad('ruflo-workflow-status')} retain historical execution errors without failing status lookup (#5303)
  ${pad('ruflo-tier-value-schema')} advertise the native tier value limit (#4892)
  ${pad('ruflo-atomic-write')} complete native atomic writes before publication (#4888)
  ${pad('ruflo-selective-learning')}refuse unsupported native trajectory selection before learning (#4693)
  ${pad('ruflo-tier-consolidation')}withdraw custom consolidation; restore native unsupported controller (#2977)
  ${pad('ruflo-flywheel-evidence')}encode fractional receipt evidence before identity/signing (#3229)
  ${pad('ruflo-champion-authority')}preserve local promotion authority during startup (ADR-322A; #2579 context)
  ${pad('ruflo-policy-serialization')}serialize verified policy state once, preserving all receipts and authorization (#3164)
  ${pad('ruflo-policy-ledger')}durable segmented receipt history; explicit initial migration, complete audit (#3164)
  ${pad('brain-managed-cli-diagnostics')}retain error and signal evidence alongside command output (#386)
  ${pad('brain-gemini-transcript')}parse native Gemini headless turn evidence without changing memory or permissions (#554)
  ${pad('brain-antigravity-hook-contract')}native AGY input/gate and bounded public Stop capture/checkpoint (#563)
  ${pad('brain-gemini-generations')}WITHDRAWN: exact restoration only; no vendor client patch
  ${pad('brain-plugin-lease-identity')}match native Linux lease start ticks; preserve normal cleanup (#153)
  ${pad('brain-plugin-path')}qualify canonical same-owner Claude/Codex namespaces (#570/#420)
  ${pad('ruflo-gemini-outcomes')}preserve native Gemini tool failure outcomes in Ruflo (#4127)
  ${pad('gemini-precompress')}WITHDRAWN: exact restoration only; no vendor client patch
  ${pad('gemini-mcp-diagnostics')}WITHDRAWN: exact restoration only; no vendor client patch
  ${pad('gemini-session-retention')}WITHDRAWN: exact restoration only; no vendor client patch
  ${pad('brain-learning-receipts')}mark capture only after verified readback (#377)
  ${pad('ruflo-memory-entries-only')}withdraw capture adapter; retain retrieve failure reporting (#4666)
  ${pad('ruflo-memory-owner')}route configured clients through authenticated native owners (#4654)
  ${pad('ruflo-http-sessions')}bind native HTTP calls to their initialized principal/session (#3294)
  ${pad('ruflo-memory-list-pagination')}page native identities before full memory payloads (#4686)
  ${pad('ruflo-policy-anchor-copy')}reuse authenticated history with exact byte-digest publication proof (#3164)
  ${pad('brain-recall-runtime')}withdraw recall adapter and restore native execution (#514)
  ${pad('brain-recall-owner-reuse')}reuse native recall reader for search with confirmed retirement (#429)
  ${pad('brain-decision-mcp')}verify native MCP ADR consultation and recording evidence (#569)
  ${pad('brain-adr-envelope')}bounded complete JSON for ADR scope inspection (#515)
  ${pad('brain-adr-diagnostics')}privacy-safe unavailable ADR inspection phases (#515)
  ${pad('brain-policy-input')}bound shell input work while retaining native policy decisions (#526)
  ${pad('brain-capture-budget')}align Stop/PreCompact with existing native capture budget (#513)
  ${pad('brain-hook-timeouts')}temporary bounded recall/capture timeout mitigation (#429/#513)
  ${pad('brain-capture-diagnostics')}retain hashed failure scope and redacted terminal stderr (#518)
  ${pad('brain-restore-diagnostics')}preserve restore context and bounded private cause/timing evidence (#522)
  ${pad('brain-lesson-read-diagnostics')}distinguish complete lesson reads from unavailable diagnostic results (#572)
  ${pad('brain-lesson-producer-diagnostics')}retain private native lesson-producer failure diagnostics (#573)
  ${pad('brain-lesson-input')}complete bounded lesson input and command transport (#577)
  ${pad('brain-capture-launch')}release admission after failed child spawn; retain two-slot shedding (#519)
  ${pad('brain-capture-idempotency')} verify immutable turn retries using the original committed capture time (#520)
  ${pad('brain-learning-native-owner')}withdraw capture selection and restore native execution (#4666)
  ${pad('brain-user-learning-root')}keep the adopted user learner independent of parent Git roots (#377)
  ${pad('brain-progression-suspension')}suspend automatic progression; preserve records, search and updates (#390)
  ${pad('brain-wrapper-ownership')}accept exact published older Codex wrappers during native updates (#420)
  ${pad('brain-codex-input')}preserve split Codex hook input without duplicate chunks (#525)
  ${pad('brain-host-recovery')}prove fresh host readiness without rewriting failed update history (#391)
  ${pad('brain-continuity-summary')}bound optional observations and conflict metadata without dropping memory (#389)
  ${pad('brain-forge-jsonl')}preserve JSONL Unicode string content in the installed guard (#528)
  ${pad('brain-outbox-streaming')}read complete journals incrementally beyond the whole-string limit (#387)
  ${pad('brain-scratch-preservation')}preserve nonempty scratch stores in every cleanup path (#335)
  ${pad('brain-managed-cli-capture')}include native actions before progression no-op comparison (#382)
  ${pad('brain-managed-cli-generation')}dispatch managed CLI through the validated native active generation (#384)
  ${pad('brain-progression-collision')}preserve conflicting captures under verified content-bound identities (#383)
  ${pad('brain-router-imports')}reuse native Console helpers omitted from flat router tools (#341)

Plugin patches (all ruflo plugins)  (actions: install | uninstall | status)
  ${pad('mcp-prefix')}bundled skills/agents name tools \`mcp__claude-flow__*\`, which never resolve
  ${pad('')}  under plugin loading — legacy #2685 rewrite; self-retires on local upstream proof

Package patches (metaharness) (actions: install | uninstall | status)
  ${pad('metaharness-codex-hooks')} render declared lifecycle hooks as strict project Codex hooks (#168)

Keep it live                   (actions: install | uninstall | status | run | check)
  ${pad('monitor')}re-apply patches when npx/ruflo-update/plugin-update overwrites them

Repair a project                 npx … cleanup [dir] [--dry-run] [--all-daemons]
  ${pad('cleanup')}kill a project's stray daemons + remove subdir .claude-flow/.swarm

Script targets                 (actions: install | uninstall | status | run <args…>)
  ${pad('dual-codex-claude')}${SCRIPT_TARGETS['dual-codex-claude'].blurb}  (alias: dual)
  ${pad('plugin-only')}${SCRIPT_TARGETS['dedupe-bundle'].blurb}  (aliases: dedupe, dedupe-bundle)
  ${pad('ruflo-codex-hooks')}${SCRIPT_TARGETS['ruflo-codex-hooks'].blurb}
  ${pad('codex-switch')}${SCRIPT_TARGETS['codex-switch'].blurb}
  ${pad('')}\`run\` materializes the script and executes it, forwarding your args

The whole setup, in one line:
  npx github:sparkling/ruflo-source-patch all install        # every target + monitor

Run a script directly (no separate install step):
  npx github:sparkling/ruflo-source-patch plugin-only run . --dry-run
  npx github:sparkling/ruflo-source-patch dual run <project-path>
  npx github:sparkling/ruflo-source-patch ruflo-codex-hooks run
  npx github:sparkling/ruflo-source-patch codex-switch run status

Other:
  npx github:sparkling/ruflo-source-patch memory inspect-fence /absolute/path/memory.db
  npx github:sparkling/ruflo-source-patch memory recover-fence /absolute/path/reviewed-expectation.json
  npx github:sparkling/ruflo-source-patch memory uninstall   # drop one, keep the rest
  npx github:sparkling/ruflo-source-patch all status         # every target at once
  npx github:sparkling/ruflo-source-patch monitor check      # exit 1 if anything drifted
  npx github:sparkling/ruflo-source-patch monitor maintenance # enable daily npm/npx hygiene
  npx github:sparkling/ruflo-source-patch monitor maintenance-status
  npx github:sparkling/ruflo-source-patch cleanup . --dry-run

Working with ADRs? Install all three — they cover the whole round-trip:
  npx github:sparkling/ruflo-source-patch adr-template install   # what adr-create WRITES
  npx github:sparkling/ruflo-source-patch adr-index install      # what adr-index READS BACK
  npx github:sparkling/ruflo-source-patch adr-reindex install    # the /adr-reindex skill — reap DELETIONS`);
}

const [rawTarget, rawAction] = process.argv.slice(2);

// Explicit data-format maintenance bypasses installer/update dispatch. Source
// installation alone never converts or reverses a policy owner's data.
if (rawTarget === 'ruflo-policy-anchor-copy' && ['format-status', 'convert', 'reverse', 'confirm-reversal'].includes(rawAction)) {
  try {
    const { inspectAnchorLayout, maintainAnchorLayout } = await import('../lib/ruflo-policy-anchor-copy/layout-maintenance.mjs');
    if (rawAction === 'format-status') {
      if (process.argv.length !== 6) throw Error('usage: ruflo-policy-anchor-copy format-status <absolute-package-root> <absolute-project-root>');
      console.log(JSON.stringify(await inspectAnchorLayout(process.argv[4], process.argv[5]), null, 2));
    } else {
      if (process.argv.length !== 5) throw Error(`usage: ruflo-policy-anchor-copy ${rawAction} <reviewed-expectation.json>`);
      console.log(JSON.stringify(await maintainAnchorLayout(rawAction, process.argv[4]), null, 2));
    }
  } catch (error) { console.error(`[ruflo-source-patch] ${error?.message || error}`); process.exitCode = 1; }
  process.exit(process.exitCode || 0);
}

// Explicit operator recovery does not install patches, refresh stable source or update hosts.
if (rawTarget === 'memory' && ['inspect-fence', 'recover-fence'].includes(rawAction)) {
  try {
    if (process.argv.length !== 5) throw new Error(`usage: memory ${rawAction} <${rawAction === 'inspect-fence' ? 'absolute-database-path' : 'reviewed-expectation.json'}>`);
    const { inspectMemoryFence, recoverMemoryFenceFile } = await import('../lib/cwd/memory-fence-recovery.mjs');
    console.log(JSON.stringify(rawAction === 'inspect-fence'
      ? inspectMemoryFence(process.argv[4]) : recoverMemoryFenceFile(process.argv[4]), null, 2));
  } catch (error) {
    console.error(`[ruflo-source-patch] ${error?.message || error}`);
    process.exitCode = 1;
  }
  process.exit(process.exitCode || 0);
}

if (!rawTarget || ['help', '--help', '-h'].includes(rawTarget)) {
  usage();
  process.exit(0);
}

// A bare action names no target. Don't guess — say which targets exist.
if (rawTarget === 'cleanup') {
  const rest = process.argv.slice(3);
  const dir = rest.find((a) => !a.startsWith('-')) || process.cwd();
  const opts = { dryRun: rest.includes('--dry-run'), allDaemons: rest.includes('--all-daemons') };
  const r = runCleanup(dir, opts);
  for (const l of r.log) console.log(`[cleanup] ${l}`);
  // `refused` (too-broad root) and any failed kill/removal are failures. This used to exit 0
  // unconditionally — including on a run that refused to do anything at all.
  process.exit(r.refused || r.failures ? 1 : 0);
}

if (ACTIONS.has(rawTarget) && !rawAction) {
  console.error(`[ruflo-source-patch] \`${rawTarget}\` needs a target, e.g. \`cwd ${rawTarget}\`.`);
  usage();
  process.exit(1);
}

const target = ALIASES[rawTarget] || rawTarget;
const action = rawAction;

if (!action) {
  console.error(`[ruflo-source-patch] target "${target}" needs an action (install | uninstall | status)`);
  usage();
  process.exit(1);
}

// Refresh the stable copy on every MUTATING invocation, not just `install`.
//
// ~/.ruflo-source-patch/lib is what the SessionStart hook and the monitor execute. It was
// written only by an install action, so upgrading the package changed nothing about what either
// of them actually ran — silently, and for good. This process IS the package, so it is the one
// thing that always knows the current bytes.
//
// But NOT on the read-only actions. `status` and `check` exist to tell you what is true, and a
// command that heals the drift on its way to looking for it can only ever report `none` — the
// STALE-LIB gate would be unreachable, a check that cannot fail. Read-only commands observe;
// mutating commands repair. (The monitor repairs too, on its own tick — see stable.mjs.)
const READ_ONLY = new Set(['status', 'check']);
let releasePatchMutationLock = null;
// The common refresh below can publish for every non-read-only target when
// state is nonempty; its lock boundary must match that actual writer surface.
const MUTATES_SHARED_PATCH_STATE = !READ_ONLY.has(action);
if (MUTATES_SHARED_PATCH_STATE) {
  try {
    const state = await import('../lib/cwd/state.mjs');
    releasePatchMutationLock = state.acquirePatchMutationLock();
    process.once('exit', () => releasePatchMutationLock?.());
  } catch (err) {
    console.error(`[ruflo-source-patch] ${err?.message || err}`);
    process.exit(1);
  }
}
// An uninstall may have completed while the automatic updater fetched this tag.
// Recheck intent UNDER the child's mutation lock, before any source/state refresh.
// This marks only our automatic all-mode child; explicit user installs are unchanged.
if (['all', 'monitor'].includes(target) && (action === 'install' || action === 'init')
    && process.env.RSP_SELF_UPDATE === '1') {
  const { isAllMode } = await import('../lib/cwd/state.mjs');
  if (target === 'all' && !isAllMode()) {
    console.error('[ruflo-source-patch] automatic all-mode adoption cancelled: installation is now curated');
    process.exit(1);
  }
  const { readFileSync } = await import('node:fs');
  const { currentVersion, isNewer } = await import('../lib/cwd/update-check.mjs');
  const candidate = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;
  const installed = currentVersion();
  if (!installed || !/^\d+\.\d+\.\d+$/.test(candidate) || isNewer(installed, candidate)) {
    console.error('[ruflo-source-patch] automatic update cancelled: release identity unavailable or a newer release is already synced');
    process.exit(1);
  }
}
try {
  if (!READ_ONLY.has(action)) {
    const { readState, isEmpty } = await import('../lib/cwd/state.mjs');
    // Guarded on "something is installed": with an empty state there is no hook and no monitor,
    // so there is nothing to keep current, and no reason to create a stable dir.
    if (!isEmpty(readState())) {
      const { syncStableCopy } = await import('../lib/cwd/commands.mjs');
      syncStableCopy();
    }
  }
} catch (error) {
  console.error(`[ruflo-source-patch] stable publication failed: ${error?.message || error}`);
  process.exit(1);
}

// Exact user install intent can reconsider a proven recurrence, never force an override.
if ((action === 'install' || action === 'init') && (target === 'all' || target === 'brain-codex-input')) {
  const { reconsiderRetired } = await import('../lib/retirement-regression.mjs');
  const result = reconsiderRetired({ requested: ['brain-codex-input'] });
  result.log.forEach(line => console.log(`[ruflo-source-patch] ${line}`));
  if (result.errors) process.exit(1);
}
// All other retirements remain persistent; native replacements are never overridden.
if (PATCH_TARGETS.includes(target) || PLUGIN_PATCH_TARGETS[target]) {
  const { readState, isRetired } = await import('../lib/cwd/state.mjs');
  if ((action === 'install' || action === 'init') && isRetired(target)) {
    const r = readState().retired[target];
    const say = (m) => console.log(`[${target}] ${m}`);
    say(`RETIRED on ${r.at}, and not re-installed: ${r.reason}.`);
    say(`  evidence: ${r.evidence}`);
    if (r.issue) say(`  upstream: ${r.issue}`);
    say('Not a failure: upstream now does this job, and the replacement was verified on THIS machine.');
    process.exit(0);
  }
}

let ok;
if (target === 'all') {
  // The one-shot the Makefile used to own alone. `make install` requires cloning the repo; the npx
  // path — which is the PRIMARY one (self-update pulls tags, ADR-015) — had no equivalent, so a user
  // had to run seven targets by hand. `all` covers every PATCH + PLUGIN target and the monitor, in a
  // fixed order, and is pinned by a test to the SAME sets `make install` uses so the two cannot drift.
  //
  // adr-reindex is included deliberately, NOT special-cased: on a current CLI it installs and then
  // RETIRES ITSELF on proof (ADR-009/014); on an older one it stays. Either way `all` does the right
  // thing without knowing which case it is.
  if (!['install', 'init', 'uninstall', 'remove', 'status'].includes(action)) {
    console.error(`[ruflo-source-patch] \`all\` supports: install | uninstall | status (got "${action}")`);
    process.exit(1);
  }
  const { readState, isRetired, setAllMode } = await import('../lib/cwd/state.mjs');
  const st = readState();
  let bad = 0;

  // The three CLI patch targets compose in ONE file-rebuild, so patchCommand takes them as a set —
  // one call, one status table (looping them would re-render the whole table per target).
  if (!patchCommand(PATCH_TARGETS, action)) bad++;

  // Additive targets and the full Brain boundary retain their own lifecycle.
  // Keep custom registration/trust pre/post steps too. Ordinary wrappers share
  // one complete composition instead of each re-walking every installed file.
  const installing = action === 'install' || action === 'init';
  const composing = [];
  let installHookLogger = false;
  const pluginTargets = Object.keys(PLUGIN_PATCH_TARGETS);
  // Remove the dependent first: its memory-boundary and recall prerequisites
  // must remain selected until the decision contribution is safely withdrawn.
  if (action === 'uninstall' || action === 'remove') {
    const index = pluginTargets.indexOf('brain-decision-mcp');
    if (index > 0) pluginTargets.unshift(...pluginTargets.splice(index, 1));
  }
  for (const t of pluginTargets) {
    if ((action === 'install' || action === 'init') && isRetired(t, st)) {
      console.log(`[${t}] retired — skipped (upstream now does this; \`${t} status\` for why)`);
      continue;
    }
    if (installing && t === 'hook-failure-log') installHookLogger = true;
    if (installing && t === 'ruflo-wrapper-guard' && !prepareRufloWrapperInstall()) continue;
    if (installing && COMPOSE_TARGETS.includes(t)
        && t !== 'brain-managed-memory-boundary' && t !== 'ruflo-codex-mod-exports') {
      composing.push(t);
    } else if (!(await PLUGIN_PATCH_TARGETS[t](action))) bad++;
  }
  if (installing && !installPluginTargets(composing)) bad++;
  // Trust must see the final hooked bytes, after every ordinary contribution.
  if (installHookLogger && !process.exitCode) await finishHookFailureLogCommand(action);

  // The monitor keeps them live; on uninstall it comes down too; status reports it alongside.
  monitorCommand(action === 'install' || action === 'init' ? 'install'
    : action === 'uninstall' || action === 'remove' ? 'uninstall' : 'status');
  // Record (or clear) the "track the complete set" contract. This is the ONE bit the self-update reads to
  // decide whether a target introduced in a later release adopts itself (ADR-019). `status` leaves it be.
  if (action === 'install' || action === 'init') setAllMode(true);
  else if (action === 'uninstall' || action === 'remove') setAllMode(false);
  ok = bad === 0;
} else if (target === 'monitor') {
  ok = monitorCommand(action);
} else if (PATCH_TARGETS.includes(target)) {
  ok = patchCommand([target], action);
} else if (PLUGIN_PATCH_TARGETS[target]) {
  ok = await PLUGIN_PATCH_TARGETS[target](action);
} else if (SCRIPT_TARGETS[target]) {
  // `run` forwards everything after the action to the script (e.g. `dedupe-bundle run . --dry-run`).
  ok = scriptCommand(target, action, process.argv.slice(4));
} else {
  const known = ['all', ...PATCH_TARGETS, ...Object.keys(PLUGIN_PATCH_TARGETS), 'monitor', 'cleanup', ...Object.keys(SCRIPT_TARGETS)].join(' | ');
  console.error(`[ruflo-source-patch] unknown target "${target}" (expected: ${known})`);
  usage();
  process.exit(1);
}

// Uninstalling ONE target is a deviation from "everything, kept live": the moment you curate a subset,
// stop tracking the complete set, or the next self-update's `all install` would just re-add what you
// removed (ADR-019). Installing one target does NOT clear it — adding to a set you already track is no
// deviation. `all uninstall` clears it via its own branch above.
if ((action === 'uninstall' || action === 'remove')
    && (PATCH_TARGETS.includes(target) || PLUGIN_PATCH_TARGETS[target])) {
  const { setAllMode } = await import('../lib/cwd/state.mjs');
  setAllMode(false);
}

if (!ok) {
  console.error(`[ruflo-source-patch] unknown action "${action}" for target "${target}"`);
  usage();
  process.exit(1);
}
