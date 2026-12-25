# Codex integration delivery plan for known capabilities

**Date** 2026-12-24
**Status** Active delivery plan. The delivery machinery was reduced on 2026-12-24.
**Parity claim** None until the actual Codex consumer and independent review pass.
**Parent architecture** [ADR-044](../adr/ADR-044-codex-parity-architecture.md)
**Accepted research** [Harness coverage deep research](../research/ruflo-codex-harness-deep-research-20261224.md)

## Objective

Deliver the Ruflo behaviour that the current Codex hook contract can express.
Use the existing Codex adapter and native Ruflo owner as the baseline. A
harness may enforce a bounded brokered route, but it is not a second Codex
client, scheduler or memory owner. Unsupported Claude-only behaviour stays
visible as `upstream-blocked` or `unknown`.

## Included scope

| Area | Delivery result | Evidence required |
| --- | --- | --- |
| Context | Existing `SessionStart` and `UserPromptSubmit` mappings | Next-turn Codex consumer sees the marker |
| Tool control | Existing supported `PreToolUse` and permission decisions | Allowed, denied, malformed and missing-policy cases |
| Evidence | Existing `PostToolUse`, `Stop`, `SubagentStop` and advisory `SessionEnd` mappings | Exact receipt and consumer readback |
| Persistence | One native Ruflo owner | Fresh-process exact namespace, key and value readback |
| Deduplication | One event identity across project and plugin paths | One policy decision and one side effect |
| Bounded controls | Harness admission, task-boundary stop, roster and brokered Run delivery | Mandatory-route, bypass and receipt checks |
| Packaging | Existing plugin bytes and trust flow | Installed bytes, discovery and fresh-session activation |

The repository already contains `lib/codex-hooks/codex-hook-adapter.mjs`,
`lib/codex-hooks/native.mjs` and focused lifecycle tests. The implementation
phase must baseline and reuse those files before proposing a new adapter.

## Explicit exclusions

The current Codex contract does not prove these Claude behaviours. They are
not replaced by extra machinery.

- Exact live token measurement and a guaranteed in-flight cost hard stop.
- Universal interception of direct peer, session or filesystem delivery.
- Mutation of native Codex tool descriptions or the visible agent list.
- Full Claude `guidanceContext` mutation and precedence.
- Claude panes, toasts, segments and `/ruflo-mods` UI inside Codex.
- Claude in-process function-hook registration and callback ABI.

## Lean delivery shape

One supervised lead owns the Run. One sequential writer owns the approved
source files. One independent read-only reviewer checks the final evidence.
The architect role is a review responsibility of the lead and reviewer, not a
fourth worker or a separate phase. No swarm, fan-out, auto-scaling or second
workflow is required for this delivery.

### Phase 1 · Baseline and seam freeze

Record the current client, provider, model, effort, approval mode, Ruflo and
Brain versions, hook manifests, trust state and dirty-tree manifest. Read the
existing adapter and focused tests. Freeze one Claude control, one Codex
operation, one refusal case and one actual consumer for each included row.

**Exit** `docs/plans/codex-parity-matrix.json` is source-bound, names the existing adapter or an
explicit missing seam, and has an owner and evidence path for every row.

### Phase 2 · Minimal implementation

Reuse or correct the existing adapter and shared policy boundaries only where
the frozen matrix proves a gap. Do not add a second scheduler, recorder,
memory owner, client patch or trust bypass. Keep `SessionEnd` advisory and
persist durable evidence before it. Add focused regression coverage for the
changed behaviour.

**Exit** focused tests cover one positive, one denial, one malformed input and
one timeout for each event class actually used.

### Phase 3 · Consumer proof and bounded harness checks

Run the actual Codex consumer through the existing plugin and hook path. Prove
context delivery, a permitted tool, a denied tool, one exact native Ruflo
readback and one overlap case. Exercise the harness only for brokered work.
Record direct paths as `bypassed`; never call them screened by implication.

The checked-in focused harness is
`scripts/codex-parity-check.mjs`. It runs the existing consumer and lifecycle
fixtures once per requested phase. The MetaHarness suite in
`.metaharness/bench/codex-known-capabilities-20261224.json` invokes those
phases. The full `npm test` suite remains a release gate and is not repeated by
the focused harness. Its optional `live-consumer` phase discovers the native
surfaces in any existing RuPro checkout, runs one harmless read-only Codex
turn, and emits a receipt without assuming a particular RuPro structure or
adding another scheduler, owner or workflow. A warning item is retained in the
receipt but does not fail acceptance; failed tool or turn items do.

**Exit** the real consumer observes the result, the native owner returns an
exact record from a fresh process, and the harness emits an evidence path.

### Phase 4 · Independent review and release decision

Use one read-only reviewer on a fresh route. Re-run one held-out positive and
one held-out refusal for each included row, inspect installed bytes and trust,
and classify every remaining row as `native-equivalent`,
`bounded-equivalent`, `unknown` or `upstream-blocked`.

**Exit** the reviewer accepts the evidence packet, the release notes retain
all limits, and no included row remains unknown.

## Required receipt

Each phase emits one JSON receipt containing the task ID, source revision,
client, provider, model, effort, approval mode, Ruflo and Brain revisions,
fixture digest, operation, decision, consumer, evidence path, elapsed time,
pending effects, bypass state and next owner. A hook invocation without an
observed consumer result is incomplete.

## Release gates

- The matrix is frozen and linked to the Claude control.
- The existing Codex seam is proven for every included row.
- The actual Codex consumer observes the result.
- Denied, malformed, missing-record and timeout cases fail safely.
- One native Ruflo owner persists the result and a fresh process reads it back.
- Project and plugin paths produce one side effect per event.
- Brokered harness routes have mandatory-route and bypass evidence.
- Installed bytes, trust, discovery and fresh-session activation match review.
- Independent review accepts all included rows and confirms exclusions.

## Stop conditions

Stop only the affected row when a proposed event is unsupported, the consumer
does not receive the result, a direct route bypasses a supposedly mandatory
broker, a second writer or scheduler would be required, or trust/provider/
model/effort/approval would need to change. Continue independent eligible
rows and record the exact boundary.
