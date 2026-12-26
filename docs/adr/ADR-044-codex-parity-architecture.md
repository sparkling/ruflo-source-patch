# ADR-044 Codex parity architecture for the Ruflo Claude integration

- **Status** Proposed
- **Date** 2026-12-24
- **Updated** 2026-12-26. Added interactive Codex evidence for U-03, U-04 and U-08.
  The 2026-12-24 research remains the baseline. Delivery machinery
  reduced to one lead, one sequential writer, one reviewer and four bounded
  tasks. The existing Codex adapter is the implementation baseline. No parity
  claim or vendor-client change is authorized by this ADR.
- **Decision owner** Henrik Pettersen
- **Tags** ruflo, codex, claude-code, hooks, parity, architecture
- **Depends on** [ADR-042](ADR-042-ruflo-execution-in-codex.md) and [ADR-043](ADR-043-ruflo-in-codex-claude-code-and-rupro.md)
- **Known-capability plan** [Codex integration known-capabilities plan](../plans/codex-integration-known-capabilities-20261224.md)
- **Baseline matrix** [Codex parity matrix](../plans/codex-parity-matrix.json)

## Context

The goal is to reproduce the Claude-side Ruflo contract in Codex. The target is
behavioral parity at the actual client boundary. Matching file names, plugin
counts or hook exit codes is insufficient.

Ruflo's Claude integration has two host-bound entry points.

- `plugins/ruflo-mods/hooks/register.ts` registers in-process Claude function hooks.
- `plugins/ruflo-core/scripts/ruflo-hook.cjs` adapts classic command-hook stdin to
  Ruflo CLI calls.

The Claude function-hook design is accepted in upstream
[ADR-404](https://github.com/ruvnet/ruflo/blob/v3.88.0/v3/docs/adr/ADR-404-claude-code-mods-function-hooks.md).
Upstream [ADR-491](https://github.com/ruvnet/ruflo/blob/v3.88.0/v3/docs/adr/ADR-491-ruflo-mods-host-integration-claude-and-codex.md)
proposes extracting a host-neutral policy core and adding a thin Codex adapter,
but records that the adapter and `--host` support are not built.

The local research compared the Claude event surface, the Codex hook contract,
the installed manifests, current client versions, local ADR-043 evidence and
native RuvNet source retrieval. No implementation is authorized by this ADR.

## Accepted research disposition

The accepted report is
[Deep research on harness coverage](../research/ruflo-codex-harness-deep-research-20261224.md).
It establishes a boundary between system-level mitigation and strict
Codex-native parity. A harness may provide the following controls when the
affected operation is required to pass through its broker.

| Gap | Accepted harness result | Native parity status |
| --- | --- | --- |
| Budget | Admission reservations, ledger accounting and task-boundary stopping | Exact live cost measurement and hard cancellation remain unavailable |
| Delivery | Screened and quarantined Run handoffs with receipts | Direct peer, session and filesystem paths can bypass the broker |
| Tool hints | Descriptions and context for harness-owned wrapper tools | Native Codex tool descriptions remain unchanged |
| Agent roster | Approved dispatch roster and refusal of excluded workers | Codex's own visible agent list remains unchanged |
| Guidance | Versioned task context envelope at launch or prompt submission | Full Claude guidance-object precedence remains unavailable |
| UI | RuPro, TUI or dashboard status and receipts | Claude panes, toasts and segments do not appear inside Codex |
| Function hooks | Shared policy invoked through supported command-hook events | Claude in-process callbacks, trust and timing semantics are not reproduced |

The operational conclusion is six useful bounded behaviors out of seven rows.
Budget control stops work at a safe boundary rather than at an exact live cost
threshold. Tool hints apply only to owned wrappers. Strict Codex-native parity
remains zero of seven. A direct Codex path, unmanaged handoff or unsupported
event must therefore be reported as `bypassed`, `unknown` or
`upstream-blocked`, never as success.

The delivery control plane is intentionally smaller than the capability
matrix. A separate architect worker, swarm, auto-scaling pool, or second
workflow adds no evidence for this repository. The lead owns the baseline and
the release decision, one writer owns the approved source scope, and one
read-only reviewer checks the final packet.

Current Codex documentation supersedes the older “no hooks” description in the
proposed MetaHarness host ADR. Current documentation confirms process-based
hooks, `PreToolUse`, `PostToolUse`, context injection and lifecycle events, but
also records the relevant boundaries. `PostToolUse` cannot undo a side effect,
`SubagentStart` supplies child context but cannot veto a start, `SessionEnd` is advisory,
model-request hooks are diagnostic and background hooks cannot control the
foreground operation. These are native seam gates for implementation.

## Evidence

- Current local clients are Codex CLI `0.180.0` and Claude Code `2.1.357`.
- A read-only inventory found 28 cached Codex hook manifests. 27 non-empty
  manifests expose only `SessionStart` and `PreToolUse`. The cached
  `ruflo-swarm` manifest has an intentional empty `hooks` object.
- The installed `ruflo-core` hook is a best-effort telemetry path. It swallows
  CLI output and cannot establish a policy decision or durable learning record.
- ADR-491's live matrix was measured on Codex `0.162.0` through OpenRouter on
  Linux. Its results cannot be promoted automatically to Codex `0.180.0` on
  macOS or to another provider route.
- The local ADR-043 comparison found that all four Codex-shaped learning
  fixtures produced zero rows in the existing reader. This is a consumer and
  schema gap, not proof that no hook executed.
- Static syntax checks passed for the local Codex adapter and the installed
  `ruflo-core` hook. These checks prove parseability only.

### Beast interactive checks on 2026-12-26

RuPro Run `run_4fc9b6ba24e9` used one temporary Herdr workspace and two fresh
Codex CLI 0.180.0 sessions on Beast. Both ran `gpt-6.3-astra` at low effort
through 9router with a read-only sandbox and on-request approvals. The
[matrix](../plans/codex-parity-matrix.json) links the task IDs and private
receipt. The test hooks ran only in this fixture.

- **U-03**. Returning `continue: false` from
  [SubagentStart](https://learn.chatgpt.com/docs/hooks#subagentstart) still
  produced a child. It used no tools and returned a label generated inside
  the hook. The child transcript, `SubagentStop` and parent answer agreed.
  In the second session the project denied the earlier `PreToolUse` request.
  The native call was `spawn_agent`, while the hook saw
  `collaborationspawn_agent`. The refusal matched the call ID, the parent
  received it and no child start or stop followed. Check the observed name on
  each route before relying on this control. It cannot enforce a live cost cap.
- **U-04**. Both manual `/compact` runs produced a native compaction record
  between `PreCompact` and `PostCompact`. The next answer retained ordinary
  conversation text and omitted both hooks' `systemMessage` labels. In the
  second session `SessionStart` with source `compact` loaded the same session's
  saved marker after `PostCompact` and returned it in `additionalContext`.
  The first answer repeated the exact marker without a tool call.
  `UserPromptSubmit` also worked as a separate reload in the first session.
  Automatic compaction and the production Ruflo reader still require proof.
- **U-08**. One project hook denied a synthetic `ruflo_user` read and recorded
  one decision. The parent received that refusal. The installed
  `ruflo-rag-memory` 0.3.9 plugin counted one observation in its session
  record. Its status view matched. Keep one owner for each effect. This
  check covered distinct roles and leaves competing writers untested.

The eight project command hashes were scoped to each test process. On exit
the commands were untrusted again. Cleanup removed the earlier disposable
project trust entry. All other configuration keys and all 81 non-project
hook identities, enablement and trust states matched the baseline.

## Decision

Use the Claude integration as the behavioral template and implement host
adaptation explicitly.

### Shared policy core

Extract pure policy operations from Claude host wiring. The core owns route
context, safety projection, edit-learning normalization, budget arithmetic,
compaction payload construction, screening and receipt formation. It accepts
plain data and returns a policy result without knowing which client called it.

### Claude adapter

Keep `register.ts` as the Claude function-hook adapter. It supplies Claude's
`$` facts, registers the Claude event names and preserves existing Claude
behavior.

Keep the classic `ruflo-hook.cjs` path as a separate fallback. The function
adapter and classic adapter must share ownership and never record one event
twice.

### Codex adapter

Add a separate Codex plugin adapter only after the gates below pass. It must:

1. Read the native Codex hook envelope.
2. Normalize it into a versioned Ruflo event envelope.
3. Invoke the shared policy core.
4. Emit only the native Codex output shape.
5. Use one stable event identity for deduplication.
6. Persist through the existing native Ruflo owner.
7. Return an explicit unknown result when a required receipt is missing.

The adapter must not patch Codex, add a second scheduler, add a second memory
owner, emulate Claude UI, bypass Codex hook trust or silently change providers.

An optional harness may sit outside this adapter as a broker for dispatch,
delivery, budget admission and external status. It must use the same shared
policy core and native Ruflo owner. It must not become a replacement Codex
client or claim coverage for direct operations that bypass it.

### Capability planes

| Plane | Claude contract | Codex design | Required proof |
| --- | --- | --- | --- |
| Context | `prompt.submit` and session context | `UserPromptSubmit` and `SessionStart` additional context | Next-turn consumer repeats the intended marker or records a verified use |
| Control | `tool.check` tightens decisions | `PreToolUse` and `PermissionRequest` | Bash, MCP and edit denial plus malformed and timeout cases |
| Evidence | `tool.call`, turn and session completion | `PostToolUse`, `SubagentStop`, `Stop` and `SessionEnd` | Exact payload, outcome and durable readback |
| Compaction | `session.compact` and compact carry | Save on `PreCompact`, confirm `PostCompact`, restore on `SessionStart` with source `compact` | First following answer uses the same session's saved value |
| Delegation | `agent.spawn` and cost hard stop | Assess the spawn at `PreToolUse`, observe `SubagentStart` and `SubagentStop` | Parent receives the refusal and no child starts on that route |
| Persistence | Claude-owned Ruflo state | Existing native Ruflo owner | One owner, exact key/value readback and restart proof |
| Trust | `plugin.register` and mod trust | Codex's human-reviewed hook hash | Changed bytes remain inactive until human review |
| Observability | status, delivery and session events | Codex lifecycle ledger | Complete event envelope without transcript dependence |

## Blocker classification

### Requires current Codex proof

- Whether edit denials, malformed results and timeouts preserve the intended policy.
- The complete `PostToolUse` payload for successful and failed edits.
- Which additional launch paths expose a controllable pre-launch event.
- Whether automatic compaction restores a real Ruflo checkpoint in the next turn.
- Whether duplicate writers and retries preserve one durable effect.
- Whether current Codex cost information supports a live budget ladder.
- Whether the native plugin installation and trust state are active in the
  current client route.
- Whether current Codex command and skill discovery exposes the intended
  installed bindings.

### Explicit upstream boundaries

The following Claude behaviors have no verified Codex equivalent in ADR-491 or
the current local inventory.

- Live `session.measure` cost updates and a guaranteed cost hard stop.
- `session.send` and `session.receive` delivery screening.
- Tool-description mutation for `toolHints`.
- Agent-list mutation for `agentTrim`.
- Full `guidanceContext` mutation.
- Claude status lines, panes, toasts, `$.ruflo.segment` and `/ruflo-mods` UI.

These rows remain incomplete for strict parity. They must be resolved through
new Codex capabilities or an explicitly accepted change to the parity contract.

### Cross-cutting runtime blockers

- Codex command hooks run as processes and matching hooks run concurrently.
- Hook ordering is not a safe ownership mechanism.
- Hooks may run before MCP startup is complete.
- SessionEnd is advisory and too late to be the only persistence point.
- The transcript is not a stable integration API.
- Existing reader and collector schemas do not yet prove Codex learning parity.
- The old ADR-491 evidence is version and platform specific.
- A broker cannot guarantee controls for direct Codex paths that do not pass
  through the broker.
- A bounded harness result cannot satisfy the parity gate unless its mandatory
  route, consumer readback and bypass behavior are proven.

## Pre-implementation proof plan

The following bounded probes are required before code work begins.

1. Inventory current manifests, trust state, hook versions and actual loaded
   commands.
2. Prove prompt routing reaches the next Codex model turn.
3. Prove denial for Bash, MCP and `apply_patch`, including malformed output.
4. Capture complete `PostToolUse` success and failure envelopes.
5. Verify the real Ruflo reader accepts the Codex envelope and persists one row.
6. Exercise manual and automatic compaction with a fresh next-turn read.
7. Exercise subagent context, identity, completion and start denial.
8. Verify changed-hook trust and fresh-session activation.
9. Run overlapping project and plugin hooks and prove one side effect.
10. Measure cold and warm control-hook latency and asynchronous evidence latency.

Every probe records the client version, provider, model, effort, hook bytes,
input digest, foreground result, receipt creation time, detached process exit,
and next-turn or fresh-process evidence.

## Release gates

Implementation remains held until all required rows satisfy these gates.

- **Contract gate**. The Claude behavior matrix is complete.
- **Native seam gate**. Each proposed Codex event is proven on the current client.
- **Consumer gate**. The actual Codex consumer observes the result.
- **Safety gate**. Deny, malformed, timeout, missing-hook and changed-trust cases pass.
- **Persistence gate**. One native owner stores the result and another exact read retrieves it.
- **Deduplication gate**. Project and plugin paths produce one side effect per event.
- **Performance gate**. Control hooks stay within a measured budget and evidence
  hooks do not block the tool path.
- **Packaging gate**. Installed bytes, trust, discovery and fresh-session
  activation are verified.
- **Independent review gate**. A read-only reviewer verifies the evidence.
- **Parity gate**. Every required Claude row is `native-equivalent` or an
  explicitly accepted `bounded-equivalent`. Unknown and upstream-blocked rows
  cannot be promoted as parity.

The `bounded-equivalent` label is permitted only for a harness-controlled route
with an observed consumer result, exact receipt and a documented bypass test.
It does not upgrade the corresponding native Codex row to `native-equivalent`.

## Consequences

### Positive

- The Claude implementation is the behavioral reference instead of a source
  file to copy blindly.
- Host-specific ABI handling is isolated from Ruflo policy logic.
- Missing Codex capabilities remain visible and cannot be disguised as success.
- Existing native ownership, trust and persistence rules remain intact.

### Negative

- Full parity may require Codex upstream changes.
- The same behavior needs separate Claude and Codex consumer verification.
- Command-hook process overhead must be measured and controlled.

### Neutral

- This ADR authorizes research and architecture only. It does not authorize
  implementation, installation, deployment or client configuration changes.

## Links

- [ADR-043](ADR-043-ruflo-in-codex-claude-code-and-rupro.md)
- [ADR-042](ADR-042-ruflo-execution-in-codex.md)
- [Upstream ADR-404](https://github.com/ruvnet/ruflo/blob/v3.88.0/v3/docs/adr/ADR-404-claude-code-mods-function-hooks.md)
- [Upstream ADR-491](https://github.com/ruvnet/ruflo/blob/v3.88.0/v3/docs/adr/ADR-491-ruflo-mods-host-integration-claude-and-codex.md)
- [Codex hooks documentation](https://developers.openai.com/codex/hooks/)
- [Codex plugins documentation](https://developers.openai.com/codex/plugins/)
