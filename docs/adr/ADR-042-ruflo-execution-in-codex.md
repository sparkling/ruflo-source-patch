# ADR-042 Preserve Ruflo execution in Codex while reducing hook overhead

- **Status** Accepted
- **Date**: 2026-12-21
- **Updated** 24 December 2026. The existing 23 exports and native safeguards remain
  the accepted baseline. Delivery plan 3's edit-check and lesson slice did not
  meet the parity objective and is rolled back from the active source. The
  [parity plan](../plans/codex-integration.md) now supersedes its delivery scope.
  No client source is modified and no parity claim is made until actual Codex
  consumers pass the six-row matrix. The expanded plan requires one sequential
  writer, a foreground receipt harness and a zero-blocked-row release gate.
- **Decision owner** Henrik Pettersen
- **Implementation owner** ruflo-source-patch
- **Scope** Ruflo 3.88.0, Codex CLI 0.179.0, Claude Code 2.1.346 and patch release 4.46.275
[Read the offline report](../research/ruflo-execution-in-codex.html)

## Decision

Keep Ruflo Core, client permissions, hook trust and training policy intact.
Prove each edit outcome reaches the next prompt before cutting unrelated hook work.
Prefer native replacements and retire exports only after equivalent safeguards pass.
Use supported hooks or configuration for gaps and leave clients unchanged.
Treat optional features as requests unless a contract and reproduction establish a defect.

## Edit recording

* [Ruflo #5469](https://github.com/ruvnet/ruflo/issues/5469) concerns dispatch.
  Codex 0.179.0 supplies a command for a direct patch. Core 0.3.1 reads two path
  fields and exits zero when both are absent. A pristine shim with a local
  argument collector made zero calls for the command and one for the path
  control. The official edit produced the expected file. Its original hook
  input and exact recorder outcome remain unverified.
* [Ruflo #5470](https://github.com/ruvnet/ruflo/issues/5470) concerns the CLI
  result after dispatch. The edit can fail while recording succeeds. Keep
  `success: false` in the payload. Require matching path and outcome, a
  positive bridge-store receipt and no error before returning exit zero.
  A receipt alone cannot prove durable storage.
* [Ruflo #5473](https://github.com/ruvnet/ruflo/issues/5473) concerns input
  decoding before dispatch. The published 3.88.0 and 3.88.1 shims have the
  same digest. Both the original and locally composed Core reader delivered
  the wrong path to an argument collector when the first byte of `é` in
  `café.txt` landed at offset 65,535. Moving it one byte in either direction
  preserved the path. A streaming decoder preserved all six interior splits
  of two-, three- and four-byte characters in isolation. Require full handler
  verification, including truncated input and read errors, before activation.
* [Ruflo #5474](https://github.com/ruvnet/ruflo/issues/5474) concerns feedback.
  The published CLI 3.88.0 and 3.88.1 bridge files are identical. With no
  other controllers active, rejecting both the trajectory and store still
  returned success, controller `none` and zero updates. In both versions a
  proposed count check and a separate store flag passed all four controlled
  combinations in isolation. They have no installation authority.
After reproducing these defects on 22 December, we tested the proposed changes on 23 December.
We paired [#5471](https://github.com/ruvnet/ruflo/pull/5471) at `86043fc6`
with the return projection from [#5476](https://github.com/ruvnet/ruflo/pull/5476) at `48601ba8`.
Across four synthetic trajectory and store combinations, both edit outcomes
and both output formats, four of 16 cases reported success with `stored: false`.
Require explicit store confirmation and fresh readback. We used no live recorder.
In two isolated paired deliveries, both children started with capacity
available. Each fresh read found one of the two expected entries. One
observed child exited zero with an intelligence update and a failed store.
The CLI candidate rejects that exact feedback shape in text and JSON. In
one subsequent cold test the local recorder reported a database lock on
open and no feedback entry. A separate warm test returned exit 1 with
the CLI candidate and still retained only one entry. These observations
do not establish one cause across all failures. Require independent paired
readback before accepting multi-file delivery.
The first Core candidate remains withheld. Independent review matched 76
distinct outcomes across 300 synthetic deliveries, including 35 command
records. The candidate accepted impossible durations and could route
ambiguous duplicate fields to the legacy handler. Both are defects in our
candidate. Retain the counterexamples and require independent review of the
correction. Those results do not establish an outcome for the original edit.
The revised isolated handler passed all six interior UTF-8 splits on
both baselines. Each baseline covered six accepted and 25 rejected
durations. In the duplicate and alias matrix only the three legitimate
legacy paths recorded. A separate reviewer regenerated the 21,389 duration
samples. Independent testing also reproduced the missing paired entry
without instrumentation. Keep dispatch, store acknowledgement and fresh
readback as separate checks. Version 4.46.281 leaves all recording changes
inactive.

The isolated CLI 3.88.0 test ran positive, negative and invalid-path cases
with the original command, the candidate, restoration and reapplication.
Fresh native readers obtained one, two and two records in each pass.
Only the valid negative case changed exit status, from 1 to 0 and back on
restoration. The regression also covers missing or contradictory evidence.
All nine discovered command blocks across the Mac, Gene and Beast matched
the same qualified bytes. Behaviour was exercised locally in isolation.

Independent review confirmed the negative and invalid-path controls. The
candidate remains outside automatic installation pending the full recorder
review and the integration release decision. Retire it when the published
command passes the same positive, negative and failure controls in both
output modes with fresh readback. Keep the separate Core correction subject
to original-handler and consumer verification.

### RCI-03 owner decision, 22 December 2026

We accepted the investigation and held Core, integration and RCI-04.
Review found a static path to legacy credit with conflicting `tool_use_id`
and `toolUseId`. No new record was observed. Test both field orders, escaped
names, contradictory outcomes and large inputs against both compositions.

After recorder review, use new disposable fixtures. Verify one native owner,
project and store before each pair. Preserve slot limits and refusals.
Synchronous diagnostics bypass admission. Require per-path outcomes and
fresh exact reads or report the gap. Keep interrupted cases closed.
No global override, extra official edit, new permissions, live owner change
or replay was authorised. Keep the separate lesson delivery refusal.

### Follow-up on isolated recording, 22 December 2026

Both Core bases reproduced the conflicting-ID finding with actual feedback
entries. Each earlier projection credited eight conflicting tool or session
IDs, including reversed and escaped names. Each corrected projection
rejected all 31 ambiguous or contradictory cases, including those eight.
The 109 additional controls produced the expected 20 entries on each base.
Independent review accepted only this isolated correction on 22 December.
The recording path and integration remain unapproved.

The Mac reported `EPIPE` during synchronous forwarding for all twelve
legacy inputs of 65,575 or 98,304 bytes across the original handler and
both revisions on the two bases. All six 4,096-byte controls avoided it.
All 18 children exited zero with one exact feedback entry each. The issue
predates the correction. Neither a complete stdin read nor a missing
record follows from these results.

Independent review on 23 December confirmed that the CLI 3.88.0
post-edit action constructs the request from its file and outcome
arguments. Core needs the full event to select those arguments.
Preserve the transport diagnostic. No separate forwarding change
is warranted by the 18 cases.

Nine closing reads verified 70 distinct feedback keys in disposable
storage. With no shared owner configured, six detached pairs admitted
both paths and saved one entry per pair. Five traces identified an absent
key confirmed by fresh lookup. One reported a lock, two a format refusal
and two a concurrent change refusal. Preserve those guards. The sixth
omission has no matching child trace. The proposed CLI check signalled
both traced omissions in its two trials. The original command exited zero
for the other three. Sixteen synchronous controls retained all 42 expected
entries. Those tests leave shared-owner delivery and slot admission unproved.

### Single-owner control on Gene, 22 and 23 December 2026

Independent review confirmed a synthetic single-path edit under pristine
Core 0.3.1 and the isolated CLI 3.88.0 with owner forwarding. The first
native slot admitted one detached child. The owner allowed its actual
request separately from the preliminary policy check. The summary list
shortened the ID to 20 characters. Content-inclusive listing and exact
retrieval agreed on the full ID. Both exact reads returned the same
73 bytes with a cache miss, including the read after a full owner restart.
The missing key and wrong namespace both missed. Four trial directories
were removed and the reviewer confirmed settlement.

Accept persistence for that path only. The detached exit, explicit store
receipt and physical file identity were unverified. Keep the pair on hold.
Require distinct store acknowledgements and fresh reads before qualifying
concurrent delivery. No official edit was repeated.

In a separate test of the published bridge function and the two hook
response expressions, the original responses discarded the proposed
`stored` flag. Passing it through preserved the controller, update count
and recording result in 40 comparisons. Older results and a thrown store
left the flag unavailable. Only an explicit positive receipt confirms
acknowledgement. Require fresh lookup for persistence. The proposal in
[Ruflo #5474](https://github.com/ruvnet/ruflo/issues/5474) remains inactive.

### Explicit store receipt, 23 December 2026

The isolated bridge now reports whether any controller updated separately
from whether the store explicitly succeeded without an error or persistence
warning. Both hook responses pass on `stored`. The command requires
`stored === true` alongside the existing identity, outcome and recording
checks. Tests first reproduced acceptance of a negative store receipt.
The corrected candidate passed 64 checks on each of the published and
locally composed CLI 3.88.0 sources, including exact reversal.

A distinct synthetic edit on Gene used Core 0.3.1, a single owner and
test-only exit instrumentation. Independent review confirmed a positive
store receipt, two controller updates and two uncached reads of the
same full ID and 75 bytes across an owner restart. The file identity
matched. The Node exit event reported zero. The operating system exit
status and the forwarding child's input digest remain unverified.
The lead subsequently verified the separate cleanup receipt for both
disposable directories. The earlier 73-byte trial retains its original
limits. No paired test, client change or activation follows from this
result. Keep the candidate outside the installation registry.

### Uninstrumented command, 23 December 2026

Independent review accepted one further synthetic Edit on Gene using
Core 0.3.1 and the three candidate files composed over CLI 3.88.0.
This run omitted the Node exit listener. A Linux container observer
running as PID 1 matched the native slot-0 PID, birth tick, command,
working directory and entry digest. Both `waitid` and `waitpid` confirmed
normal exit zero for the detached child. A separate control distinguished
a successful parent from an adopted child that exited 19. Reparenting
could affect timing.

The preliminary and actual policy approvals were distinct. One matching
input reached the owner. Two uncached exact reads across an owner restart
returned the same full ID and 82 bytes with matching physical file identity.
Three negative lookups missed. Both owners exited normally and cleanup
of the two disposable directories was verified.

The raw acknowledgement and forwarding digest were unobserved. One
surviving record cannot exclude repeated writes to the same key. This
result applies only to the new edit.

### Concurrent edits with a shared owner, 23 December 2026

Accept the independently reviewed results for two new pairs on Gene.
Both ran Core 0.3.1 with the isolated CLI 3.88.0 candidate. Each used
a fresh native owner. All four detached children exited normally.

* **First pair.** Both commands reported `feedback.stored === true`.
  The children shared a birth tick and the second path received the
  first policy receipt. Joining by time or position could credit the
  wrong edit. The two records retained their distinct IDs and exact
  values of 87 and 88 bytes across restart. The test log's
  `rawReceipts` count describes projected results only.
* **Second pair.** An observer recorded the argument digest immediately
  before each SDK call. Each digest matched one authorised owner
  invocation. Each invocation contained one observed feedback store
  call. Before projection, both results had their own Boolean
  `success: true` and matching ID, with no error or persistence warning.
  Four uncached reads across restart matched both distinct IDs and
  both 87-byte values. Five negative lookups missed.

The reviewer found that a separate offline checker could accept a swap
of two complete key and ID pairs. We reproduced that error and required
the invocation, owner PID, key and ID to match in the same response.
The original assertions and independent review already used that binding.
The corrected checker accepted both observation orders and rejected
all 15 altered cases, including the combined swap. No edit was replayed.

### Occupied slots and failed edits, 23 December 2026

A separate instrumented test filled all four default slots. Three
positive edits and one `PostToolUseFailure` each produced a matching
store acknowledgement. The failed edit retained `success: false` and
quality 0.3. All four detached commands exited zero. Eight uncached
reads matched the four records across an isolated owner restart.

The fifth event acquired its duplicate marker and exited zero while
the four original child identities remained live in the same slots.
There was no fifth child, policy receipt or record. Core explicitly
permits dropping telemetry at capacity. Preserve the limit. Credit
only individually verified records.

The independent reviewer checked all four processes and found that
the offline checker would also accept an empty list. We reproduced
that error on a copy of the evidence. The revised check requires all
four distinct slots and matching process identities at admission,
overflow and exit. It also checks both owner lifetimes for each record.
Both observation orders passed. The checker rejected 15 new altered
cases and all 15 earlier ones. The original events were never replayed.

Instrumentation and the process observer can affect timing. They cannot
establish wire bytes, transaction overlap or exactly-once physical writes.

### Legacy file paths and duplicate claims, 23 December 2026

Require equal decoded `file_path` and `path` when both appear. Review
reconciled 576 results across 96 inputs, three stages and two Core bases
with simulated claim and CLI calls. Each corrected base suppressed eight
conflicting strings, eight malformed alternatives and one conflicting
failure. The other 79 outcomes matched. Accept this selection change.

With native claims and an inert CLI, 144 events across both bases and four
stages produced 104 markers, all since removed. A conflict claimed its ID
before rejection and suppressed a valid edit with that ID and lifecycle.
A distinct tool ID passed. Two reviewers verified all 72 pairs. All eight
session-only cases suppressed the second path, even on the original base.
Neither reviewer found a real session-only edit. Four notifications matched
the original edit. Its marker matched the tool invocation digest and
differed from the session digest. Retain duplicate protection.

### One mixed command, 23 December 2026

One synthetic Gene invocation preserved `A M M D` order. Four children exited
normally. Eight uncached reads across restart matched receipt IDs and values.
Both inventories showed the move destination and omitted its source.
The revised offline checker rejected 95 alterations to policy, child receipts,
parent exit, arguments to 23 reads and trace order. Official recording remains open.

### Portable Core regression, 23 December 2026

The [Core test](../../test/ruflo-core-codex-edit.mjs) covered 1,304 events, 612 requests,
320 CLI trials and 22 drift refusals. Initial checks accepted 2/6 mixed excerpts,
28/60 mixed triples and swapped inputs. Pinning each 3.88.0 backup and current file
rejected 15 wrong pairs, 60 mixes and 12 one-byte changes on three Mac and three Gene
installs. Both bases reversed exactly. Two edits of one path had distinct records.
The [candidate](../../lib/ruflo-post-edit-status/feedback.mjs) now returns namespace,
key, entry ID and content digest on confirmed edit stores with complete IDs. Node 22
and 24 tests reject missing IDs and warnings. Fresh consumption remains unverified.
The first three-owner trial needed 62 repairs in 68 failures. Missing manifests hid
peers. Prepare both backups first. Both removals previously started at the marketplace.
Each order passes 75 inventory (39 original and 36 added), 53 prior and eight scope
cases. Exact declarations catch 30 misses. Handler resolution remains open.
Of 136 faults, 124 needed repair, 52 exposed mixed pairs and 32 left temporary files.
Direct two-owner reapply followed saved intent in 13 cases per series (six rollbacks).
Earlier series lack revision proof. Verified inputs recovered all 23 second interruptions
(10 mixed, 13 needed writes). Synthetic backup losses after one restore were 6/8 at
9b01d2e and after both were 6/8 at de641a8. All 16 preserved at dea3fa1.
Missing-peer tests assume discovery. Recheck CLI backups and plugin identity and links.
Hold registration for reader exclusion, durable intent and cleanup. Never replay the
official edit. It proves entry only. Require trusted code, isolated logging and writes,
and a trace from input through branch, child and storage to fresh lookup and use.

## Context

A clean Codex installation can discover tools and skills without running a
single automatic action. Conversely, a large hook count proves little about
what is learned. There are four distinct questions.

1. Did a client load the right plugin and list its hooks?
2. Did the user trust the current definitions and did the event match?
3. Did the intended command run and produce the right effect once?
4. Could a later consumer retrieve and use the right evidence?

The last two questions govern acceptance.

## Evidence and limits

The following are independent observations from the Mac on 21 December.
The release catalogue was pinned to `9c032d260830b225d9c75e995d664b1a8cdfe625`.
Clean profiles had separate homes, a local release catalogue and no network.
No production credentials or live session transcripts were used.

| Profile | Codex registrations | What the test established |
| --- | ---: | --- |
| Original Core 0.3.1 only | 7 | Five skills. Two bindings before tool use, two after, two before compaction and one at Stop. All awaited trust. |
| The 23 optional originals without Core | 0 | The client found 90 skills across all 23. This test deliberately excluded Core. |
| 29 original plugins including Core | 15 | 132 skills. Core contributed seven. ADR, DDD, SPARC and Cost Tracker contributed two each. |
| Current laptop project | 84 | 15 corresponding Ruflo bindings, 46 local exports, 13 Brain and 10 user hooks. All were enabled and trusted in the sampled registry. |

The published CLI with its bundled Codex initializer 3.0.10 installed Core in
both the ordinary auto-detection and explicit dual setup tests. The two original
pre-compaction commands emitted guidance in isolation. Codex listed neither
of Core's two additional Claude failure-event bindings. The laptop has local
instrumentation. Its Core files differ from the published bytes. Counts alone
establish neither identical execution nor training. See the
[Core manifest](https://github.com/ruvnet/ruflo/blob/v3.88.0/plugins/ruflo-core/hooks/hooks.json)
and the [Codex initializer](https://github.com/ruvnet/ruflo/blob/v3.88.0/v3/@claude-flow/codex/src/initializer.ts).

### The maintainers' stated reasons

- [Issue 3688](https://github.com/ruvnet/ruflo/issues/3688) tracked Codex
  rejecting a Claude-specific module declaration. The
  [October Swarm change](https://github.com/ruvnet/ruflo/pull/4050)
  described a UI pane without a guard to port. That assessment dates from
  the original fix. The [3.88.0 Swarm code](https://github.com/ruvnet/ruflo/blob/v3.88.0/plugins/ruflo-swarm/hooks/register.ts)
  can now append a mission's decisions to a subagent prompt. The
  [decision digest](https://github.com/ruvnet/ruflo/blob/v3.88.0/plugins/ruflo-console/hooks/data/adr-scope.ts)
  can include drafts and historical decisions. Only accepted decisions are in force.
- [The November fix](https://github.com/ruvnet/ruflo/pull/5206) supplied empty
  Codex hook lists for 39 additional plugins to eliminate loader failures.
  MetaHarness's startup step depended on a Claude-only environment file.
  The maintainer said a Codex review prompt for that ineffective step would
  serve no purpose. The published test addressed loading. It did not assess
  equivalent execution. The 39 count covers a different population from our 23.
- [The ADR, DDD and SPARC port](https://github.com/ruvnet/ruflo/pull/3755)
  shipped through [PR 3917](https://github.com/ruvnet/ruflo/pull/3917).
  It shows that individual checks can use Codex command hooks. No reviewed
  maintainer statement explains every remaining omission or sets a delivery date.

We also selected the exact 39 paths changed by PR 5206 in a separate clean
profile. The [3.88.0 catalogue](https://github.com/ruvnet/ruflo/blob/v3.88.0/.claude-plugin/marketplace.json)
installed 38. It had no entry for `ruflo-chatgpt-federation`. The 38 listed
zero hooks and 129 skills across 35 plugins. Arena, Mods and Protector
contributed no listed skills. This inventory did not test Arena commands.
Adding Core in another profile supplied seven hooks. This explains why a
plugin manifest count cannot predict which tools a user can invoke.

### What our patch covers

Across the same 23 installed Claude modules, source inspection found 23 start,
23 tool, 23 command and one optional prompt callback. These are registration
sites, some conditional. Claude can run them in process. The Codex patch adds
23 session-start and 23 pre-tool commands. It reuses selected checks, updates
counters and keeps Testgen observational. It leaves prompt recall, interactive
commands, Claude's option store and the rest of its module engine outside
[the export implementation](../../lib/ruflo-codex-mod-exports/entries.mjs).
Local policy also treats findings limited to personal data as informational.

Claude's plugin list in this checkout showed Core, AgentDB and Swarm enabled
and Mods and Console disabled. Configuration does not establish that a
particular callback ran. Other projects and hosts need their own readback.

| Behaviour | What is missing from these Codex exports | How to establish the outcome |
| --- | --- | --- |
| Prompt preparation | In-process routing, ranked memories and AgentDB's optional recall | Trace citations into a new prompt. Compare a relevant query with an unrelated one and verify project boundaries. |
| Verified learning | Capture of main-turn edits, checks after the final edit and reuse of verified lessons | Prove success, failure, unknown, suppression of duplicate results and independent recall. |
| Compaction | Mods' bounded snapshot and context restoration | Recover a known decision once after manual and automatic compaction. Static guidance is a separate result. |
| Delegation | Swarm's automatic mission decision context and optional agent configuration | Inspect a child's received instructions with and without an attached decision. Preserve the assigned model and authority. |
| Policy and budgets | Claude-specific policy tightening, mod trust, optional spending limits and Protector | Check existing client controls before adding anything. Preserve permission boundaries and rejection evidence. |
| Interface | Live panels, mod-specific commands and status segments | Keep optional UI separate from the acceptance of real work. |

### A controlled learning check

[Ruflo ADR-512](https://github.com/ruvnet/ruflo/blob/v3.88.0/v3/docs/adr/ADR-512-learning-loop-on-classic-hooks.md)
is accepted and implemented. Its classic helper can derive verified turns
without an active Claude mod. A disabled mod is insufficient evidence of a
learning failure. The separate Codex path still needs an end-to-end test.

We exercised the [published helper](https://github.com/ruvnet/ruflo/blob/v3.88.0/v3/@claude-flow/cli/.claude/helpers/learning-loop.cjs)
with Git blob `df55d4bc7e9fe109a02a9ab8cbaa9f235b6d6356`. In isolated
directories, create an empty `.claude-flow` and a separate synthetic JSONL
transcript per case. Supply a prompt, successful source edit, and a simulated
passing or failing `npm test`, or `pwd` as the non-verifier. Call
`recordTurns` with a fresh session ID, transcript path, project root, fixed
agent and `final: true`. Inspect the emitted outcome and consumed offset.
Repeat the identical read in the same scratch session.

| Input shape | Passing check | Failing check | Non-verifier |
| --- | --- | --- | --- |
| Claude user, assistant tool use and tool result | verified-success | verified-failure | unknown |
| Codex response items with apply_patch and exec_command | no row | no row | no row |

The helper consumed each file and emitted no duplicate on the second read.
Without an edit the three Claude controls all yielded unknown. The synthetic
[Codex event shape](https://github.com/openai/codex/blob/rust-v0.179.0/codex-rs/rollout/src/recorder_tests.rs)
tests one reader's input contract. It does not establish that Codex passes
live records into that reader, that records were lost or that other native
learning paths fail. No training ran. Never feed a live history to this test.

### Lesson selection, 23 December 2026

Keep the existing three-item limit, ordering and ambiguity checks.
In 1,168 isolated cases the helper selected 306 items and abstained
862 times, matching the bounded rule. The broader relevance assessment
identified 492 positive requests. The helper missed 186 of those and
selected nothing for 676 negatives. Input order can push a named item below
the cutoff. Independent review confirmed the counts. This leaves
delivery to a parent, child or resumed session unverified.

### Cost of the current exports

We invoked the installed commands in a network-disabled scratch profile
using a synthetic `mcp__ruflo__memory_search` event. No memory request was
sent. We warmed the group, then alternated one AgentDB process with a batch
of 23 concurrent processes five times. We measured elapsed time and summed
child CPU. The [runtime](../../lib/ruflo-codex-mod-exports/native-runtime.mjs)
rewrote all 23 status files on the instrumented warm read.

| Commands | Median elapsed | Median child CPU |
| --- | ---: | ---: |
| AgentDB alone | 39.2 ms | 30.1 ms |
| All 23 | 205.8 ms | 944.5 ms |

Codex [matches an omitted filter broadly](https://github.com/openai/codex/blob/rust-v0.179.0/codex-rs/hooks/src/events/common.rs).
All 23 pre-tool entries omitted a filter. A single guard provides less coverage
than the full batch. These medians describe fixture cost only. They cannot
predict user latency, explain an unrelated timeout or establish a speedup.

## Repair and acceptance

1. **Prove the existing path.** The project lead should run one disposable
   edit and a recognised check per client, plus failure and unknown controls.
   Follow the actual events through storage and a fresh consumer. Keep explicit
   native trajectory capture available. Select one feedback owner per outcome.
2. **Reduce unnecessary work.** First compare status writes with unchanged
   counters. Test narrower supported matchers only after enumerating native
   tool names and aliases. Preserve guarded writes, malformed input refusals,
   import checks, worker limits, error reporting and default permissions.
   Compare against the complete current set under matched load. Record median
   and tail latency, CPU, writes, missed denials and false denials.
3. **Cover one missing behaviour at a time.** Prefer native tools and explicit
   handoff of accepted decisions. Use a supported integration only for a proven
   gap. Never infer success from a missing result or promote an unverified lesson.
4. **Independently qualify release and rollback.** Require the same decisions
   on positive, negative and withheld cases, one durable outcome per assignment,
   zero missed required denials and lower cost for any claimed optimisation. Verify the
   generation, effective trust and a fresh consumer on the Mac, Gene and Beast.
   Preserve the original manifests and restore the previous verified release if
   outcomes diverge. Preserve live work. Evolution and promotion require separate
   approval.

## Alternatives and consequences

- Removing all exports is simpler but could remove working safeguards.
- Porting every Claude callback would duplicate existing mechanisms and
  couple execution to features the other client does not expose.
- A single shared process could reduce startup costs but would combine failure
  modes, configuration and trust across independent plugins. Defer this option.
- Keeping the existing handlers during qualification preserves coverage
  and leaves their overhead in place. The proposed optimisations remain untested.

## Related decisions

- [ADR-002](ADR-002-monitor-and-hooks-not-a-daemon.md) governs first installation and recovery.
- [ADR-020](ADR-020-plugin-targets-compose.md) governs composition and restoration.
- [ADR-029](ADR-029-metaharness-codex-project-hooks.md) covers the separate MetaHarness project hook renderer.
- [ADR-040](ADR-040-incremental-patch-health-checks.md) governs patch health checks and startup costs.

## 24 December 2026 correction

Parity scope and rollback.

Plan 3 proved only an isolated edit/check and sourced-lesson slice, not Claude
parity or actual consumers, so its release task stayed blocked and its active
source additions were rolled back. Evidence remains in Git history and `.local`.
Delivery plan 4 defines the six behaviour rows, supported-seam rule and
three-host release/rollback gate. Missing Codex hooks, lifecycle or interfaces
remain explicit upstream limitations, never a client patch or second scheduler.
