# Codex integration plan for known capabilities

**Date** 2026-12-24
**Status** Planned only. No implementation or deployment is authorized by this document.
**Parent architecture** [ADR-044](../adr/ADR-044-codex-parity-architecture.md)
**Accepted research** [Harness coverage deep research](../research/ruflo-codex-harness-deep-research-20261224.md)
**Existing delivery plan** [Codex integration plan](codex-integration.md)

## Objective

Implement the Ruflo Codex capabilities that already have a supported client
seam or a controlled system boundary. Preserve the Claude behavior as the
reference contract and use native Codex hooks, plugin interfaces and the
existing Ruflo owner. Keep every unsupported Claude-only capability visible as
an explicit limitation.

This plan covers bounded behavior where the route can be made mandatory. It
does not attempt to turn bounded behavior into native Codex parity.

## Included scope

| Capability | Planned implementation | Completion claim |
| --- | --- | --- |
| Context injection | Normalize accepted task context and emit Codex-valid `SessionStart` and `UserPromptSubmit` context | `native-equivalent` only after next-turn consumer proof |
| Supported tool control | Translate supported `PreToolUse` and `PermissionRequest` decisions through the shared policy core | `native-equivalent` for each proven event and tool class |
| Evidence capture | Normalize supported `PostToolUse`, `Stop`, `SubagentStop` and advisory `SessionEnd` events | Exact receipt and native consumer readback. `SessionEnd` is never the sole persistence point |
| Native persistence | Use one existing Ruflo owner, stable event identity, exact namespace/key/value readback and fresh-process verification | `native-equivalent` for the verified record path |
| Deduplication | Deduplicate project and plugin paths using one event identity and one policy decision | One side effect per event under overlap tests |
| Run delivery broker | Screen, quarantine and receipt explicit Run handoffs before release | `bounded-equivalent` for brokered paths, with direct bypass recorded |
| Dispatch roster | Enforce an approved roster before harness-owned worker dispatch | `bounded-equivalent` coordinator control |
| Budget admission | Reserve budget before dispatch, record spend and stop new work at task boundaries | `bounded-equivalent` admission control |
| Context envelope | Build a versioned envelope containing goal, scope, decisions, evidence rules and route | `bounded-equivalent` additive context |
| External status | Show holds, receipts, budgets and unknown states through RuPro, the TUI or an existing dashboard | `bounded-equivalent` external operational surface |
| Packaging and trust | Validate manifests, installed bytes, trust state, discovery and fresh-session activation | Release evidence only. Trust remains user-controlled |

## Explicitly excluded

The following rows remain outside this implementation plan.

- Exact live token measurement and a guaranteed in-flight cost hard stop.
- Universal interception of direct peer, session or filesystem delivery.
- Mutation of native Codex tool descriptions.
- Mutation of Codex's visible agent list.
- Full Claude `guidanceContext` object mutation and precedence.
- Claude panes, toasts, segments and `/ruflo-mods` UI inside Codex.
- Claude's in-process function-hook registration and callback ABI.

These rows remain `upstream-blocked` or `unknown` according to their current
evidence. No client patch, second scheduler, second memory owner, trust bypass
or unsupported adapter is permitted as a substitute.

## Delivery phases

### Phase 0 · Baseline and contract freeze

**Owner** integration lead
**Inputs** current checkout, ADR-044, Claude hook contract, current Codex
version and installed manifests
**Outputs** `known-capabilities-matrix.json`, baseline revision and clean-tree
receipt

1. Record the actual Codex and Claude client versions, provider, model, effort,
   approval mode and route.
2. Inventory loaded plugin manifests, hook bytes, trust state and current
   discovery. Preserve empty manifests as valid findings.
3. Freeze one Claude control and one Codex target for each included row.
4. Mark each row `native-equivalent-candidate`, `bounded-equivalent` or
   `excluded` before any writer starts.
5. Define the consumer and exact readback for every included row.

**Exit** The lead has read the matrix and every row has an owner, fixture,
consumer, refusal case and evidence path.

### Phase 1 · Shared policy core

**Owner** integration writer
**Files** approved files under `lib/codex-hooks/` and the shared policy module
identified by the matrix
**Dependency** Phase 0

1. Separate pure policy decisions from Claude and Codex host wiring.
2. Define a versioned event envelope with source host, event, session, turn,
   tool, input digest, decision, receipt and uncertainty fields.
3. Make malformed input, missing receipts, unsupported events and missing
   consumer results explicit `unknown` or fail-closed results.
4. Keep ownership with the existing Ruflo native store. Do not add a writer,
   scheduler or alternate persistence path.
5. Add stable event identity and deduplication before any host adapter calls.

**Exit** Unit tests cover valid, malformed, missing-record, duplicate and
unsupported envelopes without invoking a client.

### Phase 2 · Codex host adapter

**Owner** integration writer
**Files** approved Codex adapter and manifest files
**Dependency** Phase 1

1. Read the native Codex hook envelope without changing the client.
2. Normalize `SessionStart` and `UserPromptSubmit` into the shared context
   operation and emit only Codex-valid additional context.
3. Normalize supported `PreToolUse` and `PermissionRequest` events into the
   policy decision. Deny malformed and missing-policy cases where the native
   event supports a denial.
4. Normalize `PostToolUse`, `Stop` and `SubagentStop` for evidence receipts.
5. Treat `SessionEnd` as advisory. Persist earlier receipts and do not depend
   on it for durable state.
6. Return the documented Codex output for each event. Never invent fields that
   the current hook contract does not accept.

**Exit** Focused tests prove one positive, one denial, one malformed input and
one timeout for every event class actually used. Unsupported event classes
remain excluded.

### Phase 3 · Native consumer and learning verification

**Owner** integration writer with read-only reviewer
**Dependency** Phase 2

1. Run one harmless context fixture and prove the next Codex turn received the
   marker.
2. Run one allowed and one denied tool fixture through the actual consumer.
3. Run one successful and one failed tool receipt through the native Ruflo
   owner.
4. Read the exact record from a fresh process and verify namespace, key, value,
   event identity and consumer result.
5. Run the overlapping project/plugin path and prove one policy decision, one
   receipt and one persisted record.

**Exit** The actual consumer, not a direct adapter invocation, is observed and
   the receipt is exact.

### Phase 4 · Bounded harness boundary

**Owner** coordinator
**Dependency** Phase 0 and the native persistence contract from Phase 3

1. Add budget reservation and task-boundary stopping before worker dispatch.
2. Add the delivery broker for explicit Run handoffs. Screen source identity,
   recipient, authorization and threat verdict before release.
3. Add the approved dispatch roster and refuse excluded workers.
4. Add the versioned task context envelope and record what was sent.
5. Reuse the existing RuPro, TUI or dashboard surface for status. Do not build
   a Codex UI extension.
6. Add direct-path bypass tests. Any route outside the broker is recorded as
   `bypassed`, not silently treated as screened.

**Exit** Every bounded claim has mandatory-route evidence, exact receipts and
   a bypass result.

### Phase 5 · Packaging and trust

**Owner** integration lead
**Dependency** Phases 2–4

1. Validate strict Codex manifest keys and supported hook event names.
2. Verify installed bytes against the reviewed source revision.
3. Verify trust review and changed-hook behavior in a fresh session.
4. Verify plugin and skill discovery on the actual client route.
5. Preserve user-controlled trust and approval. Do not auto-approve changed
   hooks.

**Exit** A fresh session loads the intended bindings and reports trust state
   separately from registration, configuration, reachability and health.

### Phase 6 · Review and release decision

**Owner** independent read-only reviewer, then lead
**Dependency** all included phases

1. Re-run one held-out positive and one held-out refusal for each included
   native row.
2. Re-run one brokered handoff, one excluded dispatch and one budget-boundary
   case.
3. Check exact consumer readback, deduplication, malformed input and changed
   trust behavior.
4. Verify the excluded rows have no hidden substitute or inflated parity claim.
5. Record each row as `native-equivalent`, `bounded-equivalent`, `unknown` or
   `upstream-blocked`.

**Exit** The lead accepts the evidence packet and records the remaining
limitations. Release is blocked by an unknown included row.

## Required receipt

Every phase receipt records `taskId`, source revision, client, provider, model,
effort, approval mode, Ruflo and Brain revisions, fixture digest, operation,
decision, consumer, evidence path, elapsed time, pending effects, bypass state
and next owner.

## Release gates

- Contract matrix is frozen and linked to the Claude control.
- Native Codex seam is proven for every included event class.
- The actual consumer observes the result.
- Malformed, denied, missing-record and timeout cases fail safely.
- One native Ruflo owner persists the result and a fresh process reads it back.
- Project and plugin paths produce one side effect per event.
- Bounded harness routes have mandatory-route and bypass evidence.
- Installed bytes, trust, discovery and fresh-session activation match the
  reviewed revision.
- Independent review accepts all included rows and confirms excluded rows.

## Stop conditions

Stop the affected row and record the exact boundary when any of the following
occurs.

- A proposed event is unsupported by the current Codex contract.
- A hook fires but the actual consumer does not receive the result.
- A native side effect occurs before a screening decision can be made.
- A direct route bypasses a supposedly mandatory broker.
- A second writer or scheduler would be required to continue.
- Trust, provider, model, effort or approval would need to change.

The plan continues independent rows after a stop. It does not spawn a second
integration owner or turn an unknown into a successful parity result.
