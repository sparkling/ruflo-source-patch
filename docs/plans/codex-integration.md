# Deliver Ruflo integration for Codex

**Delivery plan 3 · 23 December 2026**

Finish two changes in the existing Mac Run. After a Codex edit, Ruflo
must report what changed and whether a check covered that exact version.
A relevant, approved project lesson must reach its intended recipient
once, with its source. Preserve the working Claude Code path.

[ADR-042](../adr/ADR-042-ruflo-execution-in-codex.md) and
[ADR-043](../adr/ADR-043-ruflo-in-codex-claude-code-and-rupro.md) are
accepted. Functional acceptance and deployment remain separate decisions.

## What is left

| Task | Owner | Deliverable and exit condition |
| --- | --- | --- |
| 03 | Edit integrator | Connect the real Core event to the one existing Ruflo recorder. After a real local edit, verify the file effect, exact entry ID and content, then show consumption on the next prompt. |
| 04 | Same integrator | Bind the check to the last edit. Prepare alongside 03 and accept after it. One durable outcome survives fresh retrieval. A further edit invalidates a previous pass. |
| 05 | Lesson author | Work in parallel with 03 and 04. Use native ranking and an approved source. Prove one relevant delivery and actual use separately for the parent, a real child and after compaction. |
| 07 | Independent reviewer | Review the combined revision after 04 and 05. Issue one signed accept or revise verdict with the evidence below. |
| 08 | Lead | Release the accepted revision and verify actual clients and rollback on Mac, Gene and Beast. |

Keep 01 (reproduction), 02 (safeguards) and 06 (retain all 23 protections)
closed. Reopen only the affected result if its inputs change. Preserve the
old 05R refusal. A different turn does not authorise another attempt.

## Work and decisions

One native OpenAI Codex lead at xhigh owns the Run. The edit integrator
owns shared code. The lesson author owns only the lesson path. Both use
max effort. The architect at max resolves questions with the lead when a
changed boundary needs a decision. The independent reviewer at max has
read-only access. Verify the actual launch, permissions and model for each
assignment. Preserve existing sessions. The assigned model is gpt-6.3-astra.

- Give each change one author and one existing parent task. Integrate once.
  An investigation, message, backup or test run belongs in the task evidence.
  Create a new assignment only for a distinct output with its own owner.
- The lead checks each result against the actual consumer, updates the
  parent and board and continues the next eligible step. Use the plan,
  ADRs and verified memory for ordinary decisions. Resolve questions in
  the Run. Preserve explicit permission decisions and cancellations.
- Reconcile a blocked or pending dispatch against its actual turn,
  pending requests, files and inbox. A working author keeps the assignment.
  A receipt timeout alone never justifies a replacement. Reconcile
  uncertain effects before any retry. Report the missing input, owner,
  next action and condition for resuming only the affected task.
- Use supported project or plugin hooks, an isolated trusted test root
  and exact reviewed definitions. Keep credentials, prompts and private
  paths out of evidence. Use synthetic data and one feedback owner.
  Never patch the clients, weaken trust or introduce a parallel scheduler.

### Run the edit and check together

Start the private owner once with `memory_owner_identity`, `hooks_post-edit`,
`memory_retrieve`, `memory_list` and `memory_store`. Confirm the project
identity and a content-inclusive feedback list through the same client.
One missing read operation previously made the check impossible to verify
after the first lookup populated Ruflo's cache.

Verify one trusted recorder and one prompt consumer for the disposable
project. Keep other safeguards unchanged. Use the real edit event and
review the changed file before calling [runEditCheck](../../scripts/codex-edit-check.mjs)
once with the approved test path and digest. Confirm settlement before
the next prompt consumes the edit. If the lookup hits cache, match the
full ID, key, namespace and bytes against the current 32-row page. A
missing result stays unknown. Never repeat a write to make it visible.

## Tests and gates

| Decision | Required evidence | On failure |
| --- | --- | --- |
| Development | Run `make codex` on a changed integration. It selects the Core parser, CLI receipt, edit consumer, lesson recipient, Codex hook and Brain input suites through the protected runner. Use the affected suite alone for a narrow correction. | Give the failing case to its author. Keep independent work moving. |
| 03 and 04 | Use one real command edit and a later check. Trace Core entry, existing CLI invocation, write, fresh lookup and prompt. Cover add, update, multiple files, move, delete, failed, unknown, malformed, refused, stale and duplicate cases. | A helper supplying the missing operation, ticket or receipt proves only the helper. Fix the first missing link. |
| 05 | Bind project, worktree, revision, source digest, lesson ID and recipient to independent approval. Confirm relevant, paraphrased input works. Exclude wrong-project, unrelated, revoked, stale, untrusted and duplicate input. | Hold only the affected recipient. An exact fixture prompt or successful send alone gives no credit for use. |
| 07 | One read-only review of the same frozen change. Include withheld cases, both Node 22 and 24 focused checks, interactive and headless Codex, a native child, RuPro worker, Claude controls and compaction. Run `npm test` once on the assembled candidate alongside review. Verify pristine, applied, restored and reapplied behaviour. | Return concrete defects to the author with the observed effect. Recheck the changed behaviour and dependencies. Refresh release evidence for changed bytes. No review of reviews. |
| 08 | Confirm immutable release, installed bytes, running services, effective trust, scheduled reapplication and fresh consumption on each host. Record the prior generation and rollback outcome. | Stop the affected rollout, restore the prior verified generation where safe and keep that host open until verified. |

Check required denials, false denials, latency, CPU and writes against the
accepted baseline. Claim an optimisation only when measured. Keep the
registered safeguards intact. A user lesson requires separate explicit
user scope. Managed advice requires signed independent evidence. No
automatic training, evolution or promotion.

## RuPro and task bindings

The original Run `run_a1e1dad19527` owns execution on Mac. Its mission
`9e03f83c-4c70-49ec-963e-b3b5105e287e`, team
`fb65b6ea-1c85-4e49-b7c9-e815330665e5` and workflow
`a61cc9c1-f18c-48d5-bf81-b4337383de46` are at saved revision 2.
Workflow version `4d945e77-8909-4c28-b85c-392c6d3b0db8` implements
delivery plan 3. The earlier Git plan was revised without a desktop save.
The eight original node IDs and dependency edges are retained.

| Task | Run task | Ruflo card |
| --- | --- | --- |
| RCI-01 | `task_a1df1a6b5cc1` | `task-1797888644403-xhk790` |
| RCI-02 | `task_57bdd3653a78` | `task-1797888605246-1dpsrx` |
| RCI-03 | `task_3aec7840e160` | `task-1797888612591-3g1ntg` |
| RCI-04 | `task_7c76b767ab12` | `task-1797888617887-imyuou` |
| RCI-05 | `task_9bebbe202c90` | `task-1797888621936-3nxd59` |
| RCI-06 | `task_5e8b215d611f` | `task-1797888626261-3ex5ky` |
| RCI-07 | `task_4dca31dca630` | `task-1797888631622-2uu9ji` |
| RCI-08 | `task_c0691a7b8868` | `task-1797888636288-s1a8np` |

Record the candidate revision, owner, UTC, result, remaining condition
and evidence location once. Reuse that record in the handoff. The lead
checks final receipt and any pending operations before closing.
