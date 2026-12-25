# Codex/Ruflo parity with the Claude integration

**Delivery plan 5 · 24 December 2026**
**Status** Active plan, machinery simplified. No parity claim has been made.

The implementation scope is in the
[known-capabilities plan](codex-integration-known-capabilities-20261224.md).
This document defines the behavioral contract and the small delivery path.

## Objective

Implement parity with the Claude integration of Ruflo, as we have for Codex
integration with Ruflo. The target is the same Ruflo user-visible contract for
the same supported behaviour. Codex-specific machinery must stay within the
supported Codex hook and plugin interfaces.

When Codex has no supported seam for a Claude behaviour, record the exact
limitation. Do not fill the gap with a vendor-client patch, second scheduler,
second memory owner, trust bypass or a harness that claims native parity.

## Accepted boundary

A harness can provide bounded controls for brokered work.

| Area | Harness contribution | Native status |
| --- | --- | --- |
| Budget | Admission reservation and task-boundary stopping | Exact live hard stop unavailable |
| Delivery | Screened brokered Run handoffs with receipts | Direct paths can bypass the broker |
| Tool hints | Context for harness-owned wrappers | Native descriptions unchanged |
| Agent roster | Refuse excluded harness dispatches | Codex visible list unchanged |
| Guidance | Versioned task context at launch or prompt submission | Full Claude precedence unavailable |
| UI | RuPro, TUI or dashboard status | Claude UI does not appear in Codex |
| Function hooks | Shared policy through command hooks | Claude callback ABI remains distinct |

Only a mandatory route with consumer readback, exact receipts and a direct
bypass test may be called bounded-equivalent. Native rows remain separate.

## Existing baseline and rollback

The repository already has a Codex hook adapter in
lib/codex-hooks/codex-hook-adapter.mjs, lifecycle wiring in
lib/codex-hooks/native.mjs, and focused tests in
test/codex-hooks.mjs and test/ruflo-codex-hooks.mjs. The delivery starts
from those files. It does not add a duplicate adapter.

Plan 3's edit-consumer and lesson-delivery slice was rolled back before this
plan. Its evidence remains in Git history and .local. Existing Ruflo, Brain,
memory, security and monitor safeguards are outside this rollback. Any host
candidate still requiring rollback must be verified independently before a
release decision.

## Monitored support publication

The reviewed bounded modules are now restored as package-owned support in
`lib/ruflo-edit-consumer/`, `lib/ruflo-lesson-delivery/` and
`lib/ruflo-project-guidance/`. They are not a new patch target and they do not
register client hooks by themselves. The source-patch stable publisher copies
the complete `lib` graph into the immutable generation used by SessionStart.
`stableLibDrift()` and the existing monitor therefore cover these modules with
the same publication, drift and reapplication checks as every other runtime
module. No second scheduler, installer or monitor is introduced.

The checkout entry point `scripts/codex-edit-check.mjs` re-exports the packaged
checker. Focused edit-consumer and lesson-delivery tests run through `make
codex`, alongside the existing Codex lifecycle checks. Activation remains an
explicit project decision because the reviewed evidence did not authorize a
global hook registration.

On 25 December 2026 the Mac, Gene and Beast installed the same tagged
`4.46.290` package. Each passed the scheduled edit and lesson fixtures and
verified the installed checks for unapproved edits, recipient identity and
unproven completion. The [deployment record](../adr/ADR-040-incremental-patch-health-checks.md)
separates these results from the live session check. The next acceptance
step is still to observe the result in the actual Codex consumer for each
candidate row and obtain an independent review.

## Four-task delivery path

Use one supervised lead, one sequential writer and one independent reviewer.
No swarm, fan-out or auto-scaling is needed. The architect responsibility is
held by the lead and reviewer.

| Task | Owner | Dependency | Result |
| --- | --- | --- | --- |
| BASELINE | lead | none | Source-bound matrix, current client facts and clean baseline receipt |
| IMPLEMENT | sequential writer | BASELINE | Minimal adapter or policy correction plus focused tests |
| PROVE | lead/writer | IMPLEMENT | Actual Codex consumer, native Ruflo readback and bounded harness evidence |
| REVIEW | independent reviewer | PROVE | Held-out checks, gap classification and release decision |

The lead advances one task after reading its result and updating the parent.
There is one writer scope and one review scope. A failed seam stops only its
row while independent checks continue.

## Acceptance matrix

The baseline file is docs/plans/codex-parity-matrix.json. Each included row has one Claude control, one Codex operation, one refusal or
malformed case, one next-turn or fresh-process check and one receipt.

| Claude behaviour | Codex proof |
| --- | --- |
| Prompt preparation and scoped recall | SessionStart or UserPromptSubmit marker reaches the next Codex turn |
| Tool control | Allowed, denied, malformed and missing-policy cases through the actual consumer |
| Edit and turn evidence | PostToolUse, Stop and SubagentStop result in exact native receipts |
| Compaction | PreCompact/PostCompact carry is proven or marked unavailable |
| Delegation | Child context and completion are proven or marked unavailable |
| Persistence | One native owner, exact readback and fresh-process verification |
| Deduplication | Project and plugin paths create one decision and one side effect |
| Packaging and trust | Installed bytes, discovery, trust and fresh-session activation |

Unknown and upstream-blocked rows cannot pass the parity gate.

## Harness and regression commands

The checked-in harness is
scripts/codex-parity-check.mjs. It runs the existing consumer and lifecycle
fixtures with private disk-backed scratch directories and emits a receipt.
The MetaHarness suite in
.metaharness/bench/codex-known-capabilities-20261224.json invokes the
consumer, lifecycle and combined phases. It does not invoke npm test three
times.

Run the focused delivery check with:

    node scripts/codex-parity-check.mjs --phase all

Run the structure-neutral live consumer check for an existing RuPro checkout with:

    node scripts/codex-parity-check.mjs --phase live-consumer --project-root <checkout> --receipt-root <disk-backed-evidence>

The live phase discovers the RuPro/Codex surfaces that are actually present and
does not require a Mission, Workflow, Team, Kanban, Run or any other optional
RuPro object. It runs one read-only Codex turn through the existing native
plugin and hook configuration, then records the observed event lifecycle and
receipt. Non-fatal Codex advisory items do not turn a successful consumer into
a failure, while failed tool or turn items do. It does not register hooks,
change settings or create a second owner.

Run the full source-patch regression suite once at the release gate:

    npm test

## Receipts and gates

Every task records the source revision, client, provider, model, effort,
approval mode, Ruflo and Brain revisions, fixture digest, operation, consumer,
evidence path, elapsed time, pending effects and next owner.

Release requires the frozen matrix, actual consumer proof, safe negative cases,
one native owner with fresh exact readback, one side effect per event, mandatory
broker evidence where claimed, installed-byte and trust verification, and
independent review of included and excluded rows.

## Stop conditions

Stop the affected row if the Codex event is unsupported, the consumer does not
observe the result, a direct route bypasses a mandatory broker, or continuing
would require a second writer, scheduler, memory owner, client patch or trust
bypass. Preserve the failure and continue independent eligible work.

## Known upstream boundaries

The following remain explicit limits until Codex supplies a supported seam.

- Exact live token measurement and guaranteed in-flight cost cancellation.
- Universal interception of direct peer, session and filesystem delivery.
- Native tool-description and agent-list mutation.
- Full Claude guidance-object mutation and precedence.
- Claude panes, toasts, segments and /ruflo-mods UI.
- Claude in-process function-hook registration and callback timing.

## Release decision

The release is accepted only when every included row is native-equivalent or
an explicitly approved bounded-equivalent. The report must retain the
upstream-blocked and unknown rows with their evidence and owner.
