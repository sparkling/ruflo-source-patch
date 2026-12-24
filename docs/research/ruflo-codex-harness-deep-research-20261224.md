# Deep research on harness coverage of the Ruflo Codex parity gap

**Research date** 2026-12-24
**Question** How much of the Claude-side Ruflo integration gap can a harness
cover for Codex without claiming native parity?
**Status** Research accepted and integrated. Implementation remains unauthorized.
**Initial assessment** [Harness coverage assessment](./ruflo-codex-harness-gap-coverage-20261224.md)
**Architecture** [ADR-044](../adr/ADR-044-codex-parity-architecture.md)
**Unknowns register** [Codex parity unknowns](./ruflo-codex-unknown-implementation-list-20261224.md)

## Executive summary

A harness can close the operational gap at a controlled system boundary. It can
admit work against a reserved budget, screen deliveries that pass through its
broker, expose an approved agent roster, construct task context, provide an
external status surface and translate lifecycle events into a shared Ruflo
policy core.

That result is bounded system behavior. It does not make Codex behave like
Claude internally. Direct Codex tools, direct peer delivery, native tool
descriptions, the native agent list, Codex's own context precedence and the
Codex UI remain outside the harness unless every relevant operation is forced
through the harness boundary.

The seven previously identified strict-parity rows therefore divide into three
classes.

| Class | Rows | Result |
| --- | --- | --- |
| Bounded system mitigation | Budget admission and task-boundary stopping, brokered delivery screening, approved dispatch roster, task context envelopes and external status | Useful controls are achievable when the harness is the mandatory route. They do not prove native Codex equivalence. |
| Partial host adaptation | Tool-description hints and lifecycle/function-hook behavior | A harness can wrap owned tools and translate supported command-hook events. It cannot mutate native descriptions or reproduce Claude's in-process callback semantics. |
| Explicit native boundary | Exact live cost hard stop, universal delivery interception, full guidance-object mutation and Claude UI surfaces | These require Codex support or an explicit change to the parity contract. |

The practical coverage is six useful bounded behaviors out of seven rows when
the rows are judged by their operational outcome. The budget row can stop new
work at task boundaries, but cannot guarantee an exact live token threshold.
Tool hints are useful only for harness-owned wrappers. None of the seven rows
becomes strict Codex-native parity through a harness. The strict-native score
is therefore zero of seven.

## Research questions

1. Which current Codex lifecycle seams can a Ruflo adapter use for context,
   control, evidence, compaction and delegation?
2. Which of the seven gap rows can a harness enforce before or after Codex?
3. Which rows are bypassable through direct Codex operations?
4. Which claims are documented by current Codex sources, measured in upstream
   Ruflo work, or inferred from the local architecture?
5. What evidence is required before a bounded-equivalent claim can be accepted?

## Method and evidence standard

The research used the current local repository, installed source-patch adapters,
the local parity ADRs, native Ruflo memory and pattern recall, RuvNet Brain
source retrieval, and public upstream sources. Public material was screened
before it was retained. A source that contained an injection signal was excluded
from the evidence set rather than paraphrased.

Evidence grades in this report have a narrow meaning.

| Grade | Meaning |
| --- | --- |
| A | Current official Codex documentation or a direct current client contract |
| B | Local implementation, regression test or current local ADR with a concrete consumer |
| C | Upstream Ruflo or MetaHarness proposal, or a version-specific experiment |
| D | Architecture inference that still requires a native consumer probe |

Upstream ADR-491 is grade C. Its matrix was measured on Codex 0.162.0 through
OpenRouter on Linux. It cannot establish behavior for the current Codex route,
model, provider, operating system or installed plugin bytes.

## Current Codex seams

The current [Codex hooks documentation](https://developers.openai.com/codex/hooks/)
documents process-based lifecycle hooks including `SessionStart`,
`UserPromptSubmit`, `PreToolUse`, `PermissionRequest`, `PostToolUse`,
`PreCompact`, `PostCompact`, `SubagentStart`, `SubagentStop`, `Stop`,
`Interrupt`, `SessionEnd`, `PreModelRequest` and `PostModelRequest`.

The same documentation establishes several boundaries that matter to Ruflo.

- `PreToolUse` can intercept supported Bash, edit, MCP and local-function tool
  calls and can deny or return an updated input where the event contract allows
  it.
- `PermissionRequest` can answer an approval request. It is a permission seam,
  not a general delivery or budget controller.
- `PostToolUse` observes an outcome after the side effect. It cannot undo the
  side effect and does not provide a general replacement for the tool output.
- `UserPromptSubmit` and supported session events can add context. This is an
  injection seam, not a proof that the model consumed or followed the context.
- `PreModelRequest` and `PostModelRequest` are diagnostic seams. They cannot
  rewrite the model request or impose a guaranteed live cost stop.
- `SubagentStart` has a `continue` field, but current documentation says that
  `continue:false` does not stop the start. It cannot be treated as Claude's
  spawn veto without a current probe showing otherwise.
- `SessionEnd` is advisory and synchronous. It cannot steer Codex or keep a
  thread open, so it cannot be the sole persistence point.
- Background hooks cannot block, approve or rewrite the foreground operation
  and are cancelled when the session ends.
- Direct MCP Apps and hosted WebSearch are outside the local hook coverage
  described for ordinary tool calls.
- Plugin hooks are non-managed and require review or trust. A changed hook
  script can force a new review. Trust is therefore part of the effective
  integration state.

These facts make a process-based Codex adapter viable for selected policy
points while ruling out universal interception through hooks alone. **Grade A.**

The [Codex plugin architecture](https://developers.openai.com/plugins/concepts/plugins)
also separates skills, MCP servers, optional UI resources and lifecycle hooks.
This permits a harness to package a controlled tool surface and an external UI,
but it does not grant a plugin permission to alter native Codex descriptions,
agent discovery or client internals. **Grade A.**

## Harness coverage matrix

| Claude-side capability gap | Harness design | What is actually guaranteed | What remains outside the harness | Evidence |
| --- | --- | --- | --- | --- |
| Live budget measurement and guaranteed hard stop | Reserve a budget before dispatch, record a per-task ledger, refuse new dispatch when the reserve is exhausted and stop at task or tool boundaries | No new harness-owned work after the budget gate and an auditable stop decision | Exact live token cost, an in-flight model cancellation and a provider-independent hard threshold | B, C, D |
| Peer and session delivery screening | Send all Run handoffs through a broker that screens, quarantines and records recipient, source and verdict before delivery | Brokered deliveries are screened before release and have a receipt | Direct Codex messages, ad hoc files, native peer paths and any delivery outside the broker can bypass it | B, C, D |
| Tool-description hints | Wrap harness-owned tools with descriptions and task context, or expose a broker tool whose schema contains the hints | The wrapper description is visible to a caller of that wrapper | Native Codex MCP descriptions and tools that are not owned by the harness remain unchanged | A, B, D |
| Agent-list trimming | Maintain an approved roster, resolve dispatches only against that roster and reject excluded agents | Harness dispatch cannot select an excluded worker | Codex's own visible or discoverable agent list is not mutated, and direct native starts can bypass the roster | B, C, D |
| Full guidance-context mutation | Build a versioned context envelope from accepted guidance, scope, decisions and task inputs, then inject it at launch or prompt submission | The harness can prove which envelope it sent to a harness-owned launch | Claude's guidance-object precedence, in-process mutation and any context applied through an unbrokered Codex path remain unavailable | A, B, C, D |
| Claude status lines, panes, toasts and UI surfaces | Render status, holds, receipts and warnings in RuPro, a TUI or a separate dashboard | The external surface can show the harness ledger and current state | The view does not become a native Codex pane, `$.ruflo.segment` or `/ruflo-mods` surface | B, C, D |
| Claude function hooks | Keep policy code host-neutral, translate supported Codex command-hook envelopes, use one owner and deduplicate by event identity | Supported command-hook events can invoke shared policy and emit valid Codex output | Claude's in-process callbacks, exact timing, trust and registration semantics are not reproduced. Unsupported events remain unknown or blocked | A, B, C |

## What the harness adds for each row

### Budget

The harness adds admission control, a reservation, a ledger and a stop at a
safe boundary. That is enough to prevent the harness from launching further
work after the known reserve is consumed. It is useful for a Run with explicit
task boundaries.

It does not add a reliable live meter to Codex. A hook cannot guarantee that an
in-flight model request will be cancelled at an exact cost. A post-hoc cost
record also cannot prevent the request that caused the overrun. The correct
claim is `bounded-equivalent at dispatch and task boundaries`, not `hard stop`.

### Delivery screening

The harness adds one controlled release point. It can screen text, source
identity, recipient, threat verdict and authorization before a brokered handoff
is released. It can quarantine an unresolved result and retain a receipt.

This is a system property only when the broker is mandatory. Native Codex
delivery, a direct filesystem handoff or an external session can bypass it. A
final review cannot repair an unsafe operation that already happened.

### Tool hints

The harness adds richer descriptions to tools it owns. It can place a task
identifier, decision reference or safety reminder in a wrapper schema and make
that description available to the wrapper's caller.

It cannot change the description returned by an unrelated native MCP server or
rewrite Codex's internal tool registry. A wrapper also adds a new call surface,
so the wrapper's behavior and error mapping need their own consumer tests.

### Agent roster

The harness adds a policy-controlled dispatch roster. It can reject an agent
before a launch and record the reason. This prevents accidental use of an
excluded worker through the harness.

It cannot remove the agent from Codex's own list or stop a direct native launch.
The roster must therefore be enforced at every authorized entry point, with a
clear unsupported state for direct starts.

### Guidance context

The harness adds a reproducible context envelope. The envelope can include the
accepted goal, current decision, scope, evidence constraints, model route and
task-specific instructions. The launch receipt can prove exactly what was
sent.

That is stronger than an unrecorded prompt prefix, but it is not full Claude
guidance mutation. Codex can receive supported `additionalContext`, yet the
harness cannot prove that the model used it, that a later native context layer
did not override it or that every subagent inherited the same precedence.

### UI

The harness adds a place to see holds, budgets, delivery receipts, active
workers and unresolved capability rows. This improves operations and makes
unknowns visible.

It does not add Claude's native UI primitives to Codex. A dashboard can also
become stale, so its consumer must read the same native ledger as the lead and
show freshness and unknown state.

### Function hooks

The harness adds an adapter boundary. It can normalize a Codex envelope, invoke
shared pure policy, emit a Codex-valid result, persist through one native owner
and deduplicate one event. The local [ADR-044](../adr/ADR-044-codex-parity-architecture.md)
defines this as a proposed architecture.

It does not add Claude's in-process registration, callback ordering, object
mutation, trust model or timing. A command hook is a separate process and may
run concurrently with other matching hooks. The local
[`codex-hook-adapter.mjs`](../../lib/codex-hooks/codex-hook-adapter.mjs)
demonstrates a Brain-specific translation boundary, not proof of Ruflo parity.

## Upstream and local comparison

The most relevant upstream proposal is
[Ruflo ADR-491](https://github.com/ruvnet/ruflo/blob/v3.88.0/v3/docs/adr/ADR-491-ruflo-mods-host-integration-claude-and-codex.md).
It proposes a host-neutral policy core and a thin Codex adapter. Its matrix
proved prompt context injection and a shell denial on an older Codex route. It
left delivery screening, tool hints, agent trimming, guidance mutation and UI
without an equivalent. It also marked subagent limits, compaction carry,
consumer persistence and exact budgets as unverified. The proposal is the
closest upstream match for this harness design, but it is not an implemented
adapter and it must be requalified on the current client.

[MetaHarness ADR-004](https://raw.githubusercontent.com/ruvnet/metaharness/main/docs/adrs/ADR-004-host-integration-model.md)
provides a useful host-adapter shape with configuration generation, MCP
registration, hook bridging, model invocation, post-processing and smoke
testing. It is a proposed design. Its older statement that Codex had no
first-class hooks conflicts with current Codex documentation, so its feature
claims cannot be used as current evidence.

The local [ADR-043](../adr/ADR-043-ruflo-in-codex-claude-code-and-rupro.md)
records the measured Claude and Codex inventory, the edit-capture reader
mismatch and the need to verify the actual consumer. The local
[ADR-044](../adr/ADR-044-codex-parity-architecture.md) turns that into a
host-neutral policy core, a thin adapter, explicit unknowns and release gates.
The source-patch test suite proves manifest translation and strict Codex schema
handling. It does not prove that a Codex model consumed a hint, that a delivery
was screened outside the broker or that an in-flight budget request stopped.

## Required proof before implementation

The harness should not be implemented as a broad replacement for Codex hooks.
The smallest useful proof sequence is below.

1. Inventory the current client version, provider, model, effort, manifests,
   trust state and loaded hook bytes.
2. Prove `UserPromptSubmit` and `SessionStart` context reach the next model
   turn with a unique marker.
3. Prove `PreToolUse` denial for Bash, MCP and edit calls, including malformed
   output and a timeout.
4. Capture complete `PostToolUse` success and failure envelopes and compare
   them with the real Ruflo reader.
5. Verify one native-owner persistence write and exact retrieval from a fresh
   process. Do not introduce a second memory owner.
6. Exercise compaction and prove the next-turn context, with an explicit
   unknown result when the carry cannot be shown.
7. Exercise subagent identity, context, completion and the documented start
   control. Treat a failed veto as a Codex boundary.
8. Exercise changed-hook trust and fresh-session activation.
9. Run overlapping project and plugin hooks and prove one side effect.
10. Measure cold and warm control-hook latency separately from asynchronous
    evidence latency.
11. Run a broker bypass test. Confirm that direct delivery is rejected, or
    document it as an explicit unsupported path.
12. Run a budget-boundary test with an in-flight request and record whether the
    provider exposes cancellation or only the next safe boundary.

Every probe must record the client version, provider, model, effort, hook
bytes, input digest, foreground result, receipt time, detached process exit and
next-turn or fresh-process evidence. A successful hook exit is not enough.

## Decision and limits

The research supports a narrow harness with these properties.

- It is a broker and policy boundary, not a replacement Codex client.
- It may claim bounded equivalence only for operations forced through that
  boundary and proven by a consumer readback.
- It must expose `unknown`, `bypassed`, `unverified` and `upstream-blocked`
  states rather than translating them to success.
- It must use the existing native Ruflo owner and one event identity.
- It must preserve Codex trust, provider, model, effort, retry, compression,
  permission and lifecycle machinery.
- It must not emulate Claude UI or invent a second scheduler, memory driver or
  function-hook runtime.

No harness design found in this research can honestly claim strict parity for
the seven rows. A future Codex capability or an explicit change to the parity
contract is required for the native rows. The practical next step is to run the
bounded proof sequence, then decide row by row whether a limited harness adds
enough value to justify its operational cost.

## Sources

- [Codex hooks](https://developers.openai.com/codex/hooks/)
- [Codex plugin concepts](https://developers.openai.com/plugins/concepts/plugins)
- [Codex plugin build guide](https://developers.openai.com/plugins/build/plugins)
- [Ruflo ADR-491](https://github.com/ruvnet/ruflo/blob/v3.88.0/v3/docs/adr/ADR-491-ruflo-mods-host-integration-claude-and-codex.md)
- [Ruflo ADR-404](https://github.com/ruvnet/ruflo/blob/v3.88.0/v3/docs/adr/ADR-404-claude-code-mods-function-hooks.md)
- [Ruflo PR 5206](https://github.com/ruvnet/ruflo/pull/5206)
- [MetaHarness ADR-004](https://raw.githubusercontent.com/ruvnet/metaharness/main/docs/adrs/ADR-004-host-integration-model.md)
- [Local ADR-043](../adr/ADR-043-ruflo-in-codex-claude-code-and-rupro.md)
- [Local ADR-044](../adr/ADR-044-codex-parity-architecture.md)
- [Local Codex adapter](../../lib/codex-hooks/codex-hook-adapter.mjs)
