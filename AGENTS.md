# ruflo-source-patch

> A zero-dependency Node CLI that source-patches the installed `ruflo` / `@claude-flow/cli` (and its
> `ruflo-adr` / `ruvnet-brain` plugins, plus MetaHarness host packages) by exact literal anchors, and keeps the patches applied across
> npx re-fetches via a SessionStart hook plus a launchd/cron monitor. The governing thesis: **a failure
> must never look like success.** Architecture and rationale live in [`docs/adr/`](docs/adr/).
>
> **This file (`AGENTS.md`) is the single CANONICAL, shared instruction source for
> BOTH OpenAI Codex and Claude Code.** Codex reads it directly; Claude Code imports
> it via `@AGENTS.md` at the top of `CLAUDE.md`. Edit SHARED instructions HERE.
> Claude-Code-only guidance lives in `CLAUDE.md` (below its `@AGENTS.md` line).

## Mandatory sender handback (owner correction, 2 December 2026)

ALWAYS report back to the sender. An incident, repair, investigation, review or
deployment is NOT complete until its originating owner receives a direct material
handback and the parent retains verified delivery evidence. File transfer,
internal agent messages, commits and upstream updates do not close this loop.

Send findings, actual validation, remaining limits, evidence, next action and its
owner as soon as available. For blocked or running work, report the exact blocker
or inspectable operation instead of leaving the sender waiting. Verify the live
recipient and transport result; distinguish submission from observed consumption.
If delivery fails, tell the user immediately and recover it without duplicates.

The parent is responsible after every worker return. Before ending a turn or a
long wait, audit outstanding results and deliver missing handbacks. "No routine
acknowledgment" and "no patch requested" never excuse withholding a material
disposition, including recovered/local-caller and no-patch outcomes. Only an
explicit instruction forbidding that specific delivery overrides this rule.

## Commands

All via `npx github:sparkling/ruflo-source-patch <target> <action>` (a global install exposes the same as
`ruflo-source-patch <target> <action>`). Actions are `install | uninstall | status` unless noted.

### Everything at once

```bash
npx github:sparkling/ruflo-source-patch all install      # every patch + plugin target + the monitor
npx github:sparkling/ruflo-source-patch all uninstall    # revert them all + bring the monitor down
npx github:sparkling/ruflo-source-patch all status       # the full readout in one call
```

`make install` / `make uninstall` (clone path) just delegate to `all`, so both paths run identical code.

### Patch targets (`@claude-flow/cli`)

```bash
npx github:sparkling/ruflo-source-patch cwd install       # anchor .claude-flow/.swarm + durable state to the project root (#2633)
npx github:sparkling/ruflo-source-patch daemon install    # legacy #2877 compatibility; auto-retires on executable native project-root proof (umbrella #2633)
npx github:sparkling/ruflo-source-patch memory install    # canonical path-keyed bridge identity (#3143) + stronger fail-closed memory.db writer boundary above native #2878 + raw WAL refusal (#2735) + integrity/stale-writer guards; stale MCP clients are reported, never killed (ADR-006/ADR-023; RSP_NO_STALE_WRITER_KILL disables daemon restarts)
npx github:sparkling/ruflo-source-patch init install      # keep init plugin-native; legacy #2777 guard retires on bounded upstream bytes (#2640/#2685)
npx github:sparkling/ruflo-source-patch ruflo-worktree-memory install # native package preparation before signed AutoMemory hooks; managed launch preflight (#4851)
npx github:sparkling/ruflo-source-patch plugin-hosts install # dual-host install/uninstall/sync + automatic host-native updates (#2854/#2870)
npx github:sparkling/ruflo-source-patch ruflo-model-contract install # exact native model IDs; routing tier stays caller/harness allocated (#3215)
npx github:sparkling/ruflo-source-patch ruflo-context-contract install # retired on qualified native context outcomes; restore upstream behavior (#3314)
npx github:sparkling/ruflo-source-patch ruflo-sqlite-owner install # graph, registry and repair use the same native SQLite library (#3693)
npx github:sparkling/ruflo-source-patch ruflo-tier-value-schema install # advertise the native hierarchical value limit without changing storage (#4892)
npx github:sparkling/ruflo-source-patch ruflo-mcp-notifications install # no reply to unhandled no-ID notifications; preserve unsupported request errors (#954)
npx github:sparkling/ruflo-source-patch ruflo-controller-inventory install # native pattern/skill and persisted tier inventories, exact reads and tier statistics (#4707/#4712)
npx github:sparkling/ruflo-source-patch ruflo-pattern-receipt install # reject failed pattern fallback writes; exact namespace/key/value readback (#3691)
npx github:sparkling/ruflo-source-patch ruflo-tier-consolidation install # withdrawn custom tier-copy algorithm; restore native unsupported behavior, preserve all data (#2977)
npx github:sparkling/ruflo-source-patch ruflo-policy-serialization install # serialize verified policy state once, preserving every receipt and authorization (#3164)
npx github:sparkling/ruflo-source-patch ruflo-policy-ledger install # bounded working ledger plus immutable receipt segments; initial migration is explicit, never an install side effect (#3164)
npx github:sparkling/ruflo-source-patch ruflo-flywheel-evidence install # canonical nested receipt evidence before identity/signing (#3229)
npx github:sparkling/ruflo-source-patch ruflo-champion-authority install # preserve modern promotion ownership during startup (ADR-322A; #2579 source context)
```

### Plugin/package patches (`ruflo-adr`, `ruvnet-brain`, MetaHarness)

```bash
npx github:sparkling/ruflo-source-patch adr-template install      # legacy creator/parser compatibility; auto-retires on four-copy behavior proof (#2659)
npx github:sparkling/ruflo-source-patch adr-index install         # retired after active native convergence + reindex-route proof (#2660)
npx github:sparkling/ruflo-source-patch adr-io-safety install     # exact installed-Ruflo driver + fail-closed ADR reads/proven writes; refuse purge-first reindex (#3147/#3097)
npx github:sparkling/ruflo-source-patch adr-reindex install       # legacy /adr-reindex; retires only when native skill + purge share one proven lock with every writer (#2666/#2878)
npx github:sparkling/ruflo-source-patch ruflo-hooks-schema install # retired on proven Ruflo 3.32.39 strict manifest + Codex-valid handlers (#2816/PR #2857)
npx github:sparkling/ruflo-source-patch ruflo-swarm-codex-hooks install # project verified Claude-only plugin module metadata into a strict Codex manifest; preserve module source (#3688)
npx github:sparkling/ruflo-source-patch ruflo-codex-skills install # retired on Ruflo's native read-only status skill (#2821)
npx github:sparkling/ruflo-source-patch ruflo-instruction-contract install # generated roots + packaged skills follow live structured interfaces (#3153)
npx github:sparkling/ruflo-source-patch verify-interface install  # reopen ruvnet-brain's unopenable PreToolUse gate (#12). RETIRED as of ruvnet-brain 3.2.9 (auto-retires; see ADR-010)
npx github:sparkling/ruflo-source-patch mcp-prefix install         # legacy #2685 rewrite; auto-retires after proving current Ruflo HEAD + local compositions are native
npx github:sparkling/ruflo-source-patch design-wall install        # legacy #17 fix; auto-retires after verifying upstream's stronger repo-identity gate
npx github:sparkling/ruflo-source-patch flywheel-daily install     # legacy #53 cadence fix; auto-retires on Brain's behavioral replacement
npx github:sparkling/ruflo-source-patch codex-hooks install        # retired; Brain 4.0.2 publishes the native six-event Codex lifecycle (#52)
npx github:sparkling/ruflo-source-patch brain-codex-skills install # retired on Brain 4.0.12+'s executable immutable installed workflow (#76)
npx github:sparkling/ruflo-source-patch brain-host-recovery install # read-only fresh-host recovery proof and causal refresh failure attribution (#391)
npx github:sparkling/ruflo-source-patch brain-console-lifecycle install # native launcher is accepted; repair the still-incomplete live doctor comparison (#79)
npx github:sparkling/ruflo-source-patch brain-console-provider-keys install # retired on staged catalog + explicit degraded-state behavior in Brain 4.0.12+ (#86)
npx github:sparkling/ruflo-source-patch brain-release-lockstep install # fail doctor on bundle/package/Spine/host version drift without touching Brain's updater (#77)
npx github:sparkling/ruflo-source-patch brain-memory-doctor-roots install # retired on shared common/configured-root behavior in Brain 4.0.12+ (#81)
npx github:sparkling/ruflo-source-patch brain-managed-memory-boundary install # preserve Brain 4.0.36's detector; add default raw-SQL refusal + audited exact diagnostic (#102/#103)
npx github:sparkling/ruflo-source-patch brain-scratch-preservation install # retain nonempty/unclassified Ruflo scratch before/after calls and during footprint cleanup (#335)
npx github:sparkling/ruflo-source-patch brain-search-safety install # ignore inherited symbol keys and refuse unproved automatic repair (#224/#225)
npx github:sparkling/ruflo-source-patch brain-dual-host-receipt install # emit MCP persistence request; never start a second Ruflo memory driver (#272)
npx github:sparkling/ruflo-source-patch brain-dual-host-stdin install # stream large host prompts over stdin; prevent cross-critique E2BIG (#273)
npx github:sparkling/ruflo-source-patch brain-grounding-evidence install # record successful searches for Stop without granting unrelated product writes (#316)
npx github:sparkling/ruflo-source-patch brain-transition-notice install # show pending once per session through the native ledger; preserve capture and failures (#380)
npx github:sparkling/ruflo-source-patch brain-transition-validation install # reuse one verified native restore per transition; preserve every validation and exact readback (#385)
npx github:sparkling/ruflo-source-patch brain-managed-cli-capture install # reuse redacted native action before no-op comparison; require exact capture (#382)
npx github:sparkling/ruflo-source-patch brain-managed-cli-diagnostics install # preserve terminal errors/signals beside command output (#386)
npx github:sparkling/ruflo-source-patch brain-user-learning-root install # retire on proven native 4.7.21 adopted-user ownership/capture; preserve older compatibility (#377)
npx github:sparkling/ruflo-source-patch brain-progression-suspension install # operator-authorized automatic progression suspension; records/search/grounding/updater retained (#390)
npx github:sparkling/ruflo-source-patch brain-continuity-summary install # bounded optional observations/conflicts; exact goal/action and complete canonical memory (#389)
npx github:sparkling/ruflo-source-patch brain-outbox-streaming install # incremental full-journal and final-record reads beyond Node's string limit (#387)
npx github:sparkling/ruflo-source-patch brain-forge-jsonl install # LF-delimited installed guard reader; preserve validation and corpus bytes (#528)
npx github:sparkling/ruflo-source-patch brain-managed-cli-generation install # native active-generation CLI dispatch; fresh successful help after promotion (#384)
npx github:sparkling/ruflo-source-patch brain-progression-collision install # preserve conflicting frozen captures under verified immutable identities (#383)
npx github:sparkling/ruflo-source-patch brain-router-imports install # reuse existing native Console helpers omitted from flat router tools (#341)
npx github:sparkling/ruflo-source-patch metaharness-codex-hooks install # render declared MetaHarness hooks as native project Codex hooks (#168)
npx github:sparkling/ruflo-source-patch hook-failure-log install # private bounded hook failure receipts in ~/.ruflo-source-patch/hook-failures (source-patch#5)
```

### Keep it live (actions add `run | check`)

```bash
npx github:sparkling/ruflo-source-patch monitor install   # schedule the launchd/cron re-apply
npx github:sparkling/ruflo-source-patch monitor check     # exit 1 if anything has drifted
```

### Script targets (project scaffolding; action adds `run <args…>`)

```bash
npx github:sparkling/ruflo-source-patch dual run <project>          # single-source dual Claude Code + Codex (alias: dual)
npx github:sparkling/ruflo-source-patch plugin-only run . --dry-run  # strip the ~260 duplicated files + hooks + MCP registration (aliases: dedupe, dedupe-bundle)
npx github:sparkling/ruflo-source-patch ruflo-codex-hooks run        # repair an existing Codex install without touching its global Ruflo MCP (#2801)
npx github:sparkling/ruflo-source-patch codex-switch run copilot      # continue one Codex resume ID on a Copilot proxy instead of the subscription; `openai` switches back, `status` reports (ADR-030)
```

`run` materializes the current script and executes it, forwarding your args, with no separate `install` step.

### Repair a sprawled project

```bash
npx github:sparkling/ruflo-source-patch cleanup . --dry-run   # kill stray daemons + remove subdir .claude-flow/.swarm
```

## Rules

- Owner correction, 29 November 2026: use official Gemini, Antigravity, Claude
  and Codex clients through their supported interfaces. Do not rewrite or patch
  their vendor-owned toolsets, model selection, compression, retries, permissions,
  session handling or lifecycle machinery, and do not build custom adapters that
  replace those responsibilities. Fix model routing in 9router using verified,
  explicit provider mappings; never conceal a model substitution behind an alias.
  An upgrade or repair request does not authorize client-source modifications.
  Inventory and disclose existing client patches and adapters; never describe a
  modified client as stock. This restriction overrides broader patch authorization
  for these clients. Ruflo/Brain plugin repairs remain a separate scope and must
  use the clients' supported integration points.
- Do what has been asked; nothing more, nothing less
- Owner instruction, 29 November 2026: delegate every incoming error report from
  another project to the same dedicated native `gpt-6-astra` subagent at `max`
  effort. Its ongoing responsibility covers all incoming errors, not just its
  initial Oxigraph incident. Reuse its history for new reports and material
  updates; keep each incident's evidence separate and avoid duplicate investigations.
  First establish whether a shared implementation/interface defect requires a
  patch or whether caller, configuration, launch or permission mistakes need local
  correction. Send concrete correction instructions to the originating owner for
  local faults; preserve correct guards and do not invent a shared patch. Own
  necessary shared repair, verification and notification to the sender when fixed.
  Coordinate live-call custody, project holds and one repair owner per affected
  file/service; retain recovery evidence and notification receipts. The vendor-client
  restrictions above remain in force.
- Report every actual MCP, memory and hook error, including recovered incidents,
  under the owner's reporting rule. Reporting requires triage; it does not assign
  a shared patch. Classify each report as evidence-only local recovery, suspected
  shared defect, or established shared defect. Preserve uncertainty and original
  failures; a successful retry does not prove cause removal.
- Caller arguments, keys, payload limits, model output/schema errors, project
  paths, launch context, allowlists, orchestration and application faults remain
  with the originating agent/root. Correct guard enforcement is not a backend
  defect. When a repair request belongs locally, give the sender the evidence,
  responsible owner and concrete safe recovery steps. Evidence-only local reports
  need no empty acknowledgment or duplicate status relay; the parent must deliver
  the dedicated agent's material disposition and verify delivery under the rule
  above, including recovered and no-patch outcomes. Preserve frozen trials and
  live-call custody; never bypass guards or replay uncertain writes.
- Shared patches require evidence of a shared implementation or published
  interface defect. One project can establish that defect; repeated caller
  mistakes across projects do not. A missing schema constraint or lost diagnostic
  may justify a narrow shared fix while the caller correction stays local.
  For established shared defects, fix, test, deploy, verify actual live behavior,
  then notify the sender subject to explicit communication restrictions. If the
  cause belongs elsewhere or deployment is blocked, state the exact evidence and
  limitation without claiming recovery or restarting the sender's authors.
- Owner correction, 20 December 2026. Fix defects in `ruflo-source-patch` directly.
  Reproduce the defect, add a regression test, fix it and verify the result.
  Record the change and verification in the relevant ADR. Do not open, update
  or comment on issues in this repository for our own defects.
  The upstream reporting rules below apply only to proven defects in another project.
- Owner correction, 20 December 2026. Always patch the Mac laptop, Gene (HZ)
  and Beast. Deploy the same reviewed release to all three. Verify installed
  bytes, the running monitor, affected entry points and actual behaviour on
  each machine. Preserve each host's scope, permissions and live work. Any
  missing, blocked or unverified host leaves the rollout incomplete.
- For patches addressing upstream defects, search existing upstream issues first;
  update the relevant issue or file a new one. Record reproduction, scope, fix, validation,
  release and retirement condition. Update README in the same verified slice,
  including issue links, behavior, limits and actual activation status.
- Owner correction, 30 November 2026: keep upstream issues and README synchronized
  with every material patch correction, regression, retirement and activation
  change, including reviewed candidates waiting for deployment. Correct the
  existing issue/comment in place for the same defect; create a new issue only
  for a distinct evidenced upstream defect. Identify mistakes in our own patches
  as downstream mistakes, not new upstream bugs. State candidate, published,
  installed and native-verified status separately. Verify upstream edits by
  readback; an activation hold does not defer an issue correction or local README
  update, and documentation work must not bypass that hold.
- Upstream reports must be self-contained. Never refer maintainers to code,
  commits, issues or evidence in our private repositories. Include the relevant
  sanitized code or diff, affected upstream version/file, minimal reproduction,
  expected and actual behavior, validation and remaining limits directly in the
  upstream issue or comment. Link only to accessible upstream sources. Correct
  earlier inaccessible references in place, preserve their original evidence
  privately, and verify the published replacement after editing.
- Use the model transport selected by the caller or harness. OpenRouter is
  permitted when configured; never silently switch transports or persist
  provider credentials in this repository.
- Do not apply the Brain's `release-proof` skill to this repository (user instruction, 2026-09-13). Follow this repository's main-only, immutable-semver-tag release process; retain scoped regression tests, disclose existing failures, and verify installation separately from live MCP activation.
- Before replacing a live Ruflo package, qualify the published bytes against every
  physical patch claimant, including the CLI selected by Brain's native resolver.
  Complete each owner package's upgrade, required native dependency checks,
  immediate patch reapplication and installed composition proof, then refresh and
  verify its actual clients before moving to the next owner. Never batch-replace
  live packages and leave their owner forwarding absent while later qualification
  runs. If qualification reveals a gap, resolve it before replacing more packages.
- Owner correction, 11 December 2026: every Ruflo patch upgrade includes updating
  and activating its affected daemon/native owner services. The upgrade is not
  complete until those running services use the intended patched generation and
  actual connected-client operations have been verified. Replacing files or
  upgrading only a forwarding client is partial completion. Use the supported
  graceful service lifecycle and affected-client reconnect when needed; preserve
  in-flight effects and unrelated sessions. A blocked daemon update remains an
  unfinished upgrade, not an optional follow-up.
- Owner clarification, 30 November 2026: this repository owns repairs to Ruflo
  and Brain, including necessary supported project configuration corrections.
  Carry accepted repairs through verification, deployment and notification;
  an upstream report alone does not complete the repair. Coordinate shared-file
  ownership and native-call custody with the originating project, which retains
  its author launches and application release decisions.
- Apply source patches to installed npm/npx package or plugin bytes through a
  named, issue-backed target. Use supported configuration interfaces for necessary
  project configuration corrections; preserve unrelated settings and permissions.
- Brain executable source, including hooks and MCP handlers in the active installed generation, may be patched by that framework with exact anchors, pristine restoration, monitor re-application, behavioural proof, and an upstream retirement condition.
- Shared defects in Brain's native KB and release-update implementation may be repaired through the named, issue-backed patch framework. Preserve validation, update ownership, corpus data and honest release identity; do not bypass checks or present patched bytes as a different upstream release.
- NEVER add Brain environment guards or local runtime substitutes. This includes `RUVNET_BRAIN_IMPORT_ONLY`, dev overrides, manual mirrors/caches, replacement update jobs, or frozen version-specific entrypoints. Never delete or move Brain update/cache assets unless the user explicitly requests that exact upstream-supported operation.
- NEVER download, seed, promote, or otherwise upgrade RuvNet Brain manually. If a newer Brain is required, stop and tell the user; the user will restart the session so Brain's native session lifecycle performs the upgrade.
- Apply Brain source patches to installed executable bytes and keep them compatible with native updates. Repairing the updater or its validation does not itself authorize a manual upgrade, corpus rewrite or cache cleanup.
- NEVER create files unless absolutely necessary; prefer editing existing files
- NEVER create documentation files unless explicitly requested
- NEVER save working files or tests to root; use `/src`, `/tests`, `/docs`, `/config`, `/scripts`
- ALWAYS read a file before editing it
- NEVER commit secrets, credentials, or `.env` files
- Do NOT add a `Co-Authored-By` trailer to user commits unless this project explicitly opts in
- Keep files under 500 lines
- Validate input at system boundaries

**ruflo-interface-contract:v2**

## Ruflo Interface Contract

- Use `search_ruvnet` for RuvNet source and capability claims when the Brain is installed; cite its source.
- Use `guidance_brain` / `guidance_recommend` and the live MCP registry for this process's actual registered, configured, reachable, healthy, and authorized state.
- Prefer a live structured Ruflo MCP tool for coordination, memory, routing, learning, and status. Discover deferred tools and schemas; never guess names or arguments.
- For a genuine Ruflo CLI-only gap, use `ruvnet_cli_help({executable: "ruflo", argv: ["<group>", "<command>"]})`, then `ruvnet_cli_run({executable: "ruflo", argv: [...]})` with the exact literal arguments that help authorized. Never guess `claude-flow` as the executable merely because an old package or instruction used that name.
- Direct shell is for bootstrap and administration that cannot depend on MCP: install/init, first MCP registration/start, diagnostics, and deliberate daemon work.
- Native Claude/Codex agents execute. Ruflo tracks a swarm only after `swarm_init` and `agent_spawn` create records; a native agent alone is not proof.
- Before generic testing or security agents, discover specialized installed QE or adversarial-security capabilities and disclose any fallback.

**ruflo-managed:swarm:v2**

## Swarm & Coordination

Use the smallest capable structure derived from dependency edges, shared-state risk, and required evidence instead of a file count.

- Independent one-shot native agents need no Ruflo swarm.
- For persistent topology, shared memory, or tracked handoffs, discover the live schemas, call `swarm_init`, then register each worker with `agent_spawn({agentType: "...", agentId: "..."})`.
- A tracked record does not launch a native Claude/Codex agent; launch the matching executor separately.
- Give every writer an isolated worktree and non-overlapping ownership; name one integration owner.
- Read-only research may run concurrently. Continue independent work after spawning and wait only on a real dependency.
- Role strings such as `researcher`, `architect`, `coder`, and `reviewer` are labels, not proof of a specialized runtime.

**ruflo-managed:mcp:v2**

## MCP Integration

Use structured MCP tools for normal runtime work, then continue implementation. Coordination calls return immediately. Host-level registration is not proof of a tracked worker or a generated MetaHarness verifier.

| Need | Live structured tools |
|------|-----------------------|
| Guidance | `guidance_brain`, `guidance_recommend` |
| Swarm | `swarm_init`, `swarm_status`, `swarm_health` |
| Agents | `agent_spawn`, `agent_list`, `agent_status` |
| Memory | `memory_store`, `memory_search`, `memory_search_unified` |
| Hooks | `hooks_route`, `hooks_pre_task`, `hooks_post_task`, `hooks_worker_dispatch` |
| Status/performance | `system_status`, `performance_benchmark`, `performance_profile` |

Use AIDefence or other plugin tools only when the live registry reports them configured and reachable. Do not invent Hive-Mind, federation, workflow, claims, or session interfaces; discover the exact installed tool first.

**ruflo-managed:memory:v2**

## Memory & Learning

Memory is optional context, not a delivery gate. Use native Ruflo MCP/AgentDB tools for store, search, retrieve, recall, list, delete, statistics, diagnosis, and verification.

Default storage follows upstream: CLI/sql.js owns `.swarm/memory.db`; native
controllers own `.swarm/agentdb-memory.db`. Ordinary memory can live in AgentDB too.
Explicit ordinary and retained-graph source/user bindings retain their exact authority (#4291); they do not
redirect implicit native controllers. Existing combined
corpora and aliases need native reconciliation and controlled host reconnects;
patch installation does not migrate data. Native-only recovery snapshots require
`memory backup --native-only` and a verified `sqlite-online-backup` receipt.

- Never open managed memory through direct SQL, `sqlite3`, `sql.js`, raw file reads/writes, or whole-image operations.
- A live `memory.db-wal` is expected while a native owner is active. Never checkpoint, delete, rename, replace, or unlink database sidecars.
- If recall fails or is safely refused, report it once and continue from repository/source evidence. Do not force a second driver or claim an empty result is healthy.
- Before relevant work, use `memory_search` / `memory_search_unified` and `hooks_route` when available.
- After a validated success, use `memory_store` and `hooks_post_task` when the result is genuinely reusable.
- Dispatch background work through `hooks_worker_dispatch` only after discovering its current schema and confirming that a worker is appropriate.

## Code Standards

- File organization: never save to root; use `/src`, `/tests`, `/docs`, `/config`, `/scripts`
- Files under 500 lines
- No hardcoded secrets or API keys
- Input validation at boundaries; typed interfaces for public APIs
- TDD (London School / mock-first) preferred

### Commit messages

```
<type>(<scope>): <description>

[optional body]
```

Types: `feat`, `fix`, `docs`, `style`, `refactor`, `perf`, `test`, `chore`.
(Do NOT append a `Co-Authored-By` trailer to user commits unless the project opts in.)

## Security

- NEVER commit secrets, credentials, or `.env` files; NEVER hardcode API keys
- Always validate user input; use parameterized queries for SQL; sanitize output (XSS)
- Path security: validate all file paths, prevent directory traversal (`../`), use absolute paths internally

## Build & Test

- ALWAYS run tests after code changes; ALWAYS verify the build before committing

```bash
npm run build && npm test
```

## Codex platform notes

- **Skill syntax**: invoke skills with `$skill-name`. (Claude Code uses `/skill-name`; see `CLAUDE.md`.)
- **Execution model**: `claude-flow` = LEDGER (coordinates memory, routing, swarm state); **Codex = EXECUTOR** (writes code, runs tests, creates files). Coordination commands return instantly, so DON'T STOP after them; continue immediately with the next implementation step.
- Codex instructions live in `AGENTS.md`. Trusted projects may also have `.codex/config.toml`; approval and sandbox policy are user-owned. Do not generate, overwrite, or weaken them.

## Links

- Documentation: https://github.com/ruvnet/ruflo
- Issues: https://github.com/ruvnet/ruflo/issues
