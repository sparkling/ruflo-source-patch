# Ruflo integration for Codex

**Delivery plan RCI · revision 2 · 22 December 2026**

Henrik authorised planning and kickoff on 21 December. The first deliverable is
a reproducible test of what happens after a Codex edit. Keep Codex as the
primary client. Preserve Claude Code behaviour. Change Ruflo only when
a supported configuration cannot close a measured gap.

[ADR-042](../adr/ADR-042-ruflo-execution-in-codex.md) defines the patch boundary.
[ADR-043](../adr/ADR-043-ruflo-in-codex-claude-code-and-rupro.md) records the
clean comparison, launcher checks and division of responsibilities.
The starting revision is `93d731f`. Record a new baseline if package versions change.

## Mission and team

Use one connected RuPro lead in the local ruflo-source-patch main checkout.
The Mission is **Preserve edit evidence, verified learning and safeguards for
Codex across all three hosts**. Save the dependency graph in Workflow Builder
as **Codex integration and verification**. Use the **Ruflo integration** team.
Match existing records by scope before creating any. The Run coordinates work.
The lead links the Mission, Team, Workflow revision, board and dispatch IDs
and checks each transition against its actual decision.

| Role | Responsibility |
| --- | --- |
| Codex lead | Own the Run, task dependencies, release checks, handoffs and acceptance evidence. |
| Integration engineer | Reproduce the gap, implement the smallest supported Ruflo correction and test restoration. |
| Learning engineer | Verify outcome attribution, negative controls, storage and fresh recall. |
| Safeguards reviewer | Independently audit tool coverage, refusals, data minimisation and overhead. |
| Verification reviewer | Reproduce results on withheld cases without editing the candidate. |

Roles describe assignments. Launch only the agents needed for ready work.
Use the configured native model and effort. Read them back for each dispatch.
Assign one writer per file and serialize shared integration edits. Preserve
unrelated working changes. Keep reviewers independent of the work they assess.

## Workflow and task contracts

| ID | Depends on | Assignment | Evidence required to accept |
| --- | --- | --- | --- |
| RCI-01 | None | Integration engineer · Reproduce Core edit capture in an isolated profile. | Identify the exact release and event. Compare command input with both path controls. Check the resulting files and recorder together. Separate real client events from direct fixtures. |
| RCI-02 | None | Safeguards reviewer · Inventory the existing plugin checks and establish their cost. | Map native matchers, aliases and refusals across all 23 exports. Record matched and unrelated call latency, CPU and writes. Include malformed input and an independent withheld set. |
| RCI-03 | RCI-01 | Integration engineer · Correct confirmed edit capture gaps. | Prefer upstream configuration. For a patch prove an upstream defect, link the issue, preserve original bytes, test add, multi-file, move, delete, malformed, failed and uncertain edits, then restore and reapply. |
| RCI-04 | RCI-03 | Learning engineer · Connect the final revision to a verified outcome. | A check before the last edit is stale. Pass, fail, unknown, refused and repeated deliveries retain their meaning. One owner records once. Verify exact retrieval and independent fresh recall. |
| RCI-05 | RCI-01 | Learning engineer · Qualify prompt enrichment, routing, decision handoff and continuity. | A relevant lesson with a source reaches the intended consumer. Unrelated, untrusted, stale and wrong-project items stay out. Check parent, child and compaction separately. Prefer the existing route helper. |
| RCI-06 | RCI-02 | Integration engineer · Decide whether reducing redundant hook work is safe and worthwhile. | Compare unchanged writes and narrower matchers against the same corpus. Apply a change only with lower measured overhead, zero missed required denials, no new false denials and preserved diagnostics. An independently verified negative result can close the investigation with the original implementation retained and no speedup claimed. |
| RCI-07 | RCI-04, RCI-05, RCI-06 | Independent verification reviewer · Qualify the exact candidate across launch paths. | Reproduce positive, negative and withheld cases in interactive and headless Codex, a native subagent and a RuPro worker. Check Claude parity controls. Publish gaps, rollback result and a release or revise verdict to the lead. |
| RCI-08 | RCI-07 | Lead · Release only independently accepted changes, with rollback. | Verify the immutable release, installed generation, effective trust, running services and a fresh consumer on Mac, Gene and Beast. Report the actual result on each. |

RCI-01 and RCI-02 can start independently. Before a repair, inspect the
upstream implementation and issue history. An optional missing capability
requires a feature decision. If a native path passes, record the proof and
skip that change. Hold only work that depends on missing evidence. Do not
treat a ready flag, a completed worker turn or a successful hook exit as acceptance.

## Revision 2 decisions

Keep the same Run, identities, role assignments and dependency graph. Link this
revision to the saved planning version and retain prior decisions. The owner
approved the following recovery after independent review on 22 December.

- RCI-03 may instrument the Ruflo side of a synthetic edit using supported
  plugin or project hooks. Measure handler entry and outcome separately from
  the file effect and exact recorder readback. Use scoped identifiers and
  hashes only. Keep real prompts, paths, credentials and project data out.
  A separate probe cannot establish that the original handler ran. Preserve
  unknowns, refusals and failed outcomes. If a host hides its internal
  notifications, pursue the handler evidence independently.
- RCI-05 may use an owner-approved project record binding the canonical Git
  worktree, repository and current revision to the reviewed source, digest,
  lesson ID and validity decision. Verify the binding independently of the
  proposed advice. Exclude copied roots, mismatches, missing proof, expired
  or revoked entries. Preserve the existing safety checks. Prove receipt in
  each consumer before relying on it. A user lesson requires its own explicit
  user scope and a separate verified store.
- RCI-06 has a reviewed negative comparison. Retain the current behaviour.
  Document that disposition against the task before advancing. RCI-07 must
  still check the unchanged controls and all required functional results.

Start independent assignments when their prerequisites hold. A completed
investigation can leave implementation open. Reconcile the parent and the
board after each result and keep every remaining eligible assignment moving.
Give the owner a specific missing capability and supporting evidence when
all supported approaches have been exhausted. Never retry a settled
experiment solely because the Goal resumed.

## Verification harness

Use the existing Node fixtures and native Ruflo tools. MetaHarness recommended
`vertical:coding` for this repository. Its initial fit was 60/100, tool safety
82 and memory usefulness 42. These are diagnostics. The tests below decide
whether the candidate works.

1. Use disposable directories, synthetic event data and immutable fixtures.
   Never feed private session logs or credentials into a fixture. Record
   installed versions, trusted events, actual invocation and observed effects.
2. Compare pristine, current, candidate and restored behaviour. Include
   synthetic injection attempts and permitted ordinary usage. Keep client
   code, native permission decisions, tool selection and model routing intact.
3. Attribute each hook to its executing process. Check the actual worker's
   permissions, prompts, selected model, results and received decisions.
   A parent hook cannot certify the worker. Apply the host's verified
   `rupro-uncertain-dispatch-reconciliation-v1` policy. Confirm live work,
   late refusals and settlement independently of the initial receipt.
4. Measure median and tail latency, cumulative CPU, writes, denial accuracy,
   useful recall and delivery time. Compare matched workloads. Record UTC
   times when observed. Preserve failed attempts and unknowns.
5. Require an independent review of the exact revision, full relevant
   regressions and an uninstall/reapply check. Run the repository suite
   with its existing isolation protections before release. Retire a patch
   when the native implementation passes the same tests.

Use native intelligence trajectories and one feedback path per outcome.
Record the assignment, revision, reviewer, task IDs, evidence and disposition
at closeout. Verify project memory with an exact read and a fresh consumer.
Managed learning currently has no configured verifier. Require independent
signed evidence for managed advice. No automatic training, evolution,
promotion, additional schedulers or parallel workflow engine are authorised.
