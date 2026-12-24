# Codex/Ruflo parity with the Claude integration

**Delivery plan 4 · 24 December 2026**

The implementation scope for currently known capabilities is isolated in the
[known-capabilities plan](codex-integration-known-capabilities-20261224.md).
This document remains the broader parity plan and retains the upstream-blocked
rows and release history.

## Objective

Implement parity with the Claude integration of Ruflo, as we have for Codex
integration with Ruflo.

Parity means the same Ruflo user-visible contract for the same supported
behaviour. It does not mean copying Claude internals into Codex, adding a new
scheduler, or adding capabilities that Claude does not provide. When Codex has
no supported seam for a Claude behaviour, the result must be recorded as an
explicit upstream limitation with evidence. It must not be represented as
complete parity and it must not be filled with a vendor-client patch.

## Accepted research boundary

The accepted [harness coverage report](../research/ruflo-codex-harness-deep-research-20261224.md)
defines the only role a harness may have in this plan. It may broker work and
provide bounded controls at a mandatory system boundary. It cannot turn those
controls into native Codex parity.

| Area | Harness contribution | Required status in this plan |
| --- | --- | --- |
| Budget | Reserve, account and stop new work at task boundaries | `bounded-equivalent` only. Exact live hard stop remains upstream-blocked |
| Delivery | Screen and quarantine brokered Run handoffs | `bounded-equivalent` only. Direct paths require a bypass record |
| Tool hints | Describe harness-owned wrapper tools | Partial wrapper behavior. Native descriptions remain unchanged |
| Agent roster | Refuse dispatch outside the approved roster | Coordinator control. Codex's visible list remains unchanged |
| Guidance | Send a versioned task context envelope | Additive context only. Full Claude mutation remains upstream-blocked |
| UI | Show external status and receipts in RuPro or a TUI | External operational surface. No Claude UI emulation |
| Function hooks | Translate supported Codex command-hook events | Host adaptation only. Claude callback semantics remain distinct |

The release gate must preserve `native-equivalent`, `bounded-equivalent`,
`unknown` and `upstream-blocked` as separate states. A harness route is eligible
for `bounded-equivalent` only after mandatory-route enforcement, consumer
readback, exact receipts and a direct-path bypass test. No task may add a second
Codex scheduler, memory owner, client adapter or trust bypass.

## Correction to delivery plan 3

Plan 3 delivered a narrow edit-check and sourced-lesson slice. Its isolated
results are useful evidence, but they did not prove parity, native consumer
coverage, or three-host release acceptance. RCI-08 remained blocked for exactly
that reason. The active source slice has been rolled back to the pre-slice
baseline. Its evidence remains in Git history and `.local`; it is not an
active Codex integration.

The rollback is intentionally narrow. Existing Ruflo, Brain, monitor,
security, memory and hook safeguards remain. The removed edit-consumer and
lesson-delivery modules, their tests, and their test-runner registration are
not deleted from history. The previous Beast candidate still requires a
controlled host rollback before this Run can close the rollback task.

## Delivery shape

Reuse the existing RuPro Run `run_a1e1dad19527`, mission
`9e03f83c-4c70-49ec-963e-b3b5105e287e`, team
`fb65b6ea-1c85-4e49-b7c9-e815330665e5` and workflow
`a61cc9c1-f18c-48d5-bf81-b4337383de46`. Do not create a second lead, Run,
workflow or scheduler. The old RCI tasks remain historical records. New
`PARITY-*` tasks supersede the blocked release task after the rollback is
recorded.

The lead owns the Run, decisions, dispatch, integration and release. Reuse
three roles in the existing team and give each one file/decision boundary.

### Run activation

The detailed tasks are recorded in the existing Run. They are deliberately
pending behind PARITY-00 so the old RCI records cannot be mistaken for current
parity acceptance.

| Task | Run record | Dependency | Initial state |
| --- | --- | --- | --- |
| PARITY-00 | `task_3810a99fbf3e` | none | ready |
| PARITY-01 | `task_86b290f25f2e` | PARITY-00 | pending |
| PARITY-02 | `task_5d4d7aab5a5c` | PARITY-01 | pending |
| PARITY-03 | `task_e2937a389c0d` | PARITY-01 | pending |
| PARITY-04 | `task_81ab0a4c412c` | PARITY-01 | pending |
| PARITY-05 | `task_3a2c5f0cdcf6` | PARITY-01 | pending |
| PARITY-06 | `task_da8a1f72d749` | PARITY-02, 03, 04, 05 | pending |
| PARITY-07 | `task_9cd337e65d58` | PARITY-06 | pending |

The lead must read the task result, update its parent and release the next
eligible task. No task is dispatched merely because it is present in the Run.

| Role | Responsibility | Model and effort |
| --- | --- | --- |
| Parity architect | Read-only Claude contract, Codex seam matrix, upstream limits | `gpt-6.3-astra`, max |
| Integration owner | One sequential writer for the supported Codex bindings | `gpt-6.3-astra`, max |
| Independent reviewer | Read-only held-out acceptance and consumer verification | `gpt-6.3-astra`, max |
| Run lead | Planning, RuPro records, release and host rollback | native assigned lead, xhigh |

No author may overlap the integration owner’s files. No worker may introduce a
new client adapter, background loop, MetaHarness evolution or broad permission.

## Execution contract

This plan is executed through the existing Run, one lead and one sequential
writer. The plan is intentionally split into small receipts so a failed seam
stops only the affected row instead of holding the whole build for another
long-running experiment.

Every task has these required inputs before it starts:

1. the exact checkout, Git revision and dirty-tree manifest;
2. the actual Claude or Codex client, provider, model, effort and approval
   mode;
3. the installed Ruflo and Brain revisions and the relevant hook manifest;
4. the fixture digest and the expected consumer;
5. the owner, dependency state and pending-call state in the Run.

Every task returns one JSON receipt with `taskId`, `row`, `client`, `provider`,
`model`, `effort`, `rufloRevision`, `codexRevision` when applicable,
`fixtureDigest`, `operation`, `decision`, `consumer`, `evidencePath`,
`elapsedMs`, `pendingEffects` and `nextOwner`. A receipt that omits the actual
consumer or exact readback is incomplete.

The phase order is fixed. PARITY-00 must settle rollback and baseline state.
PARITY-01 freezes the matrix. PARITY-02, PARITY-03, PARITY-04 and PARITY-05
then run in that order, with no parallel writers. PARITY-06 reviews the frozen
candidate. PARITY-07 is the only release phase. A held row does not authorize a
replacement experiment or a second lead.

RuPro is needed for Run ownership, task records, dispatch and handback. Its
desktop window and external browser driver are not prerequisites for the
source, hook or native Codex checks. A UI-only check is held when that surface
is unavailable; it cannot be substituted with a synthetic direct call.

## Minimal parity matrix

The architect must freeze this matrix before implementation. Each row gets one
same-input Claude control and one Codex control, one negative/refusal case,
one fresh-process or next-prompt check, and a measured receipt. The matrix is
small by design and stops when a required supported seam is absent.

| Claude Ruflo behaviour | Codex parity result required | If the seam is absent |
| --- | --- | --- |
| Prompt preparation, route selection and AgentDB recall | Same relevant Ruflo context reaches the Codex turn with the same scope and refusal rules | Record the exact Codex hook/manifest/API refusal and mark this row upstream-blocked |
| Verified learning and edit outcome consumption | The same accepted result is stored, read back exactly and consumed by the intended next turn | Preserve the failed/unknown receipt and do not add a second recorder |
| Compaction snapshot and restore | The same bounded state survives compaction and is restored once without duplicate capture | Record the missing lifecycle event or storage seam and retain the native safeguard |
| Delegation and child decision context | A child receives the same approved context, identity and policy decision | Record unsupported child/subagent context and keep the operation held |
| Policy, budgets, Protector and safeguards | The same allow, deny, malformed and missing-record outcomes occur with no weaker guard | Keep the native guard and document any Codex-only command-hook limit |
| Interface and operational status commands | The supported Codex surface exposes the same actionable status and failure evidence | Do not emulate Claude UI. Record the missing API and provide only a documented bounded equivalent |

The matrix is a parity contract, not a list of optional enhancements. A row
passes only when the actual client consumer is observed. Synthetic direct calls
are supporting evidence and never close a row by themselves.

## Tasks and exit conditions

| Task | Owner | Dependencies | Exit condition |
| --- | --- | --- | --- |
| PARITY-00 Roll back plan 3 and restore ADR state | Lead | none | Source rollback committed, prior generation identified, Beast candidate either rolled back and verified or held with an exact host operation and owner |
| PARITY-01 Freeze the six-row parity matrix | Architect | PARITY-00 | Claude evidence, Codex supported seam, upstream source links, refusal limits and one acceptance receipt per row |
| PARITY-02 Implement prompt/context and learning parity | Integration owner | PARITY-01 | One supported Codex path passes the row’s control, refusal, exact readback and next-prompt checks |
| PARITY-03 Implement compaction and delegation parity | Integration owner | PARITY-02 | One supported path passes fresh-process/child checks, or both rows carry an evidence-backed upstream limitation |
| PARITY-04 Implement policy and safeguard parity | Integration owner | PARITY-01 | Existing safeguards remain intact and the same bounded allow/deny matrix passes on both clients |
| PARITY-05 Resolve interface parity | Integration owner | PARITY-01 | Supported interface behaviour passes, or the missing Codex API is documented with no substitute or client patch |
| PARITY-06 Independent parity review | Reviewer | PARITY-02, PARITY-03, PARITY-04, PARITY-05 | Read-only held-out review accepts every feasible row, confirms every blocked row’s reason, and finds no unrecorded extra behaviour |
| PARITY-07 Release and verify | Lead | PARITY-06 | Sequential Mac, Gene and Beast installed-byte, service, monitor, trust, fresh-consumer and rollback checks pass |

A task is complete only after the lead reads its result, updates the parent
record and records the next consumer. A failed or unsupported row does not
spawn a replacement experiment. It goes to the owner with the exact missing
seam and evidence.

## Task runbooks

### PARITY-00 · rollback and baseline

**Owner:** lead. **Inputs:** plan-3 evidence, staged rollback, current host
receipts. **Output:** one rollback receipt and a clean baseline reference.

1. Read the current Git status and staged diff. Confirm that only the plan-3
   edit-consumer, lesson-delivery, guidance route, checker registration and
   their tests are being removed. Preserve all unrelated working changes.
2. Run `git diff --check` and the focused baseline command `make codex` from a
   private disk scratch directory. Record the command, exit status and suite
   list. Do not start the full regression suite at this point.
3. Identify the prior active release and candidate release from the installed
   receipts. Verify the Mac, Gene and Beast package bytes, monitor state and
   affected owner services. Beast's 4.46.284 candidate is a controlled
   rollback operation, not an automatic host change.
4. Commit the scoped source rollback and the matching plan/ADR/README update
   as one reviewed slice. Keep the prior candidate in Git history.
5. If the Beast rollback is unavailable, record the exact command, host,
   owner and observed hold. PARITY-01 may continue for local evidence, but
   PARITY-07 stays blocked.

**Exit:** rollback receipt, baseline test receipt, prior-generation hash and
an explicit Beast state. A staged diff without those receipts is not done.

### PARITY-01 · matrix and seam freeze

**Owner:** architect. **Inputs:** clean baseline and the installed clients.
**Output:** `parity-matrix.json` and one source-bound evidence bundle.

1. Record the Claude contract from the active Claude hook/mod manifest and
   one harmless Claude control per row. Do not infer behaviour from a README.
2. Record the Codex hook manifest, event catalogue and loader result from the
   actual installed Codex. Test the manifest with no project writes.
3. For each row classify the seam as `proven`, `measured-unknown` or
   `unavailable`. `event exists` alone is `measured-unknown`.
4. Define one input, one refusal or malformed input, one fresh-process or
   next-prompt check and one measured receipt for every row.
5. Name the exact upstream source or issue for every unavailable seam. ADR-491
   is context only because it is Proposed. Current installed evidence wins.

**Exit:** every matrix row has a Claude control, Codex operation, negative
case, consumer, evidence path, limitation rule and owner. No implementation
starts before this file is read back by the lead.

### PARITY-02 · prompt/context and learning

**Owner:** integration owner. **Files:** only the approved Codex hook and
Ruflo integration files named by PARITY-01.

1. Run the Claude route fixture and record the scoped context, recall result
   and refusal result.
2. Run the Codex `UserPromptSubmit` path and prove that the same bounded
   context reaches the actual Codex turn through `additionalContext`.
3. Run the same accepted edit/tool fixture through Claude and Codex. Capture
   the real `PostToolUse` payload rather than assuming an `apply_patch` shape.
4. Read the stored result by its exact native key and verify byte equality.
5. Start the next prompt or fresh consumer and prove that it consumes the
   intended result once. Check wrong key, wrong namespace, duplicate and
   missing-record cases.
6. Stop immediately if the hook fires but the consumer does not receive the
   result. Record the boundary as unknown or upstream-blocked.

**Exit:** both controls, both negative cases, exact readback and actual
next-consumer receipt pass. A synthetic hook invocation does not close this
task.

### PARITY-03 · compaction and delegation

**Owner:** integration owner. **Files:** the lifecycle hook registration only.

1. Probe the installed Codex `PreCompact`, `PostCompact`, `SubagentStart` and
   `SubagentStop` payloads with a harmless fixture. Record the exact wire and
   exit contract.
2. If a real compaction can be induced through the supported client, run one
   compaction and verify one bounded restore. If it cannot, preserve the
   refusal and classify the row as unqualified rather than simulating it.
3. Run one supported child/delegation case and compare identity, approved
   context and policy decision with the Claude control.
4. Test duplicate child start, missing child record and denied child start.
5. Verify a fresh process or next prompt. No second recorder, memory owner or
   retry loop may be added.

**Exit:** compaction and child rows either pass with actual consumers or carry
an exact, source-backed upstream limitation. Unknown remains a release hold.

### PARITY-04 · policy and safeguards

**Owner:** integration owner. **Files:** existing policy/hook integration only.

Run a bounded matrix of four inputs for each policy: allowed, denied,
malformed and missing record. Cover one shell/tool call, one MCP call and one
edit call where the native client exposes them. Verify that:

- `PreToolUse` denial prevents execution;
- allowed input reaches the intended tool;
- malformed and missing policy records fail closed;
- Codex trust and Ruflo policy remain separate;
- no existing Brain, memory, AIDefence, monitor or permission guard changes;
- the same input yields the same user-visible decision as Claude.

**Exit:** bounded receipts for every case and a no-regression focused test.
Anything requiring client trust bypass, broad approval or a new guard is
outside this repository and remains blocked.

### PARITY-05 · interface and operational status

**Owner:** integration owner, then architect. **Files:** no UI adapter.

1. Verify the supported Codex status and error surface for one healthy run,
   one hook failure and one refused operation.
2. Check delivery-screen, tool-hint, agent-trim, pane, toast and command
   surface claims against the current Codex API and manifest.
3. If a supported status equivalent exists, integrate only that bounded
   output and test its consumer. If it does not, record the API evidence and
   stop. Do not emulate Claude panes or rewrite tool descriptions.

**Exit:** an observed interface consumer or an evidence-backed upstream
limitation for each interface row.

### PARITY-06 · independent review

**Owner:** read-only reviewer. **Inputs:** immutable candidate revision and
all PARITY-01..05 receipts.

1. Verify the client/provider/model/effort and read-only boundary before
   reading the packet.
2. Re-run one held-out positive and one held-out refusal per feasible row.
3. Compare Claude and Codex receipts by fixture digest, scope, decision,
   exact readback and consumer result.
4. Check that blocked rows have no hidden substitute, unsupported claim or
   missing upstream reference.
5. Review `git diff`, focused tests, manifests and the rollback receipt.

**Exit:** a signed read-only verdict listing every passed row, every blocked
row and every remaining limit. The reviewer cannot promote a blocked row.

### PARITY-07 · release and rollback verification

**Owner:** lead. **Order:** Mac, Gene, Beast, one host at a time.

1. Build the candidate from the reviewed commit and inspect the package
   contents. Do not batch-replace hosts.
2. On each host verify installed bytes, native Ruflo/Brain owner services,
   hooks, trust, monitor and one harmless fresh Codex consumer.
3. Run the same parity fixture once and record median and p95 latency. Do not
   run a broad performance battery.
4. Verify the rollback command and prior-generation receipt without applying
   it unless the release fails.
5. Read back every host result into the Run. A missing host, inactive owner
   service or unverified consumer leaves release incomplete.

**Exit:** all three hosts pass installed-byte, service, monitor, trust,
consumer and rollback checks. The release remains held otherwise.

## Single delivery harness

PARITY-01 may specify one small existing `scripts/` harness that executes the
six rows once, emits JSONL receipts and stops on the first unqualified seam.
It must reuse native clients and Ruflo hooks. It must not become a scheduler,
worker fleet, MetaHarness evolution or second memory owner. The harness has no
background timer and no automatic retry. The reviewer runs it once on the
assembled candidate and once for the rollback/restoration check.

The harness is a foreground command, not a worker or scheduler. It accepts a
frozen matrix file and one output directory on private disk. It executes one
row at a time, stops at the first missing seam, and exits non-zero for an
unknown or failed row. It never retries an uncertain write and never creates a
memory owner. The reviewer runs the same command once against the candidate
and once against the rollback baseline.

The command contract is:

```text
node scripts/codex-parity-check.mjs \
  --matrix <frozen-matrix.json> \
  --evidence <project-evidence-dir> \
  --client claude|codex \
  --mode candidate|rollback
```

The script may call existing native helpers and clients. It may not import
vendor-private client code, open a second scheduler, start background timers,
write project files, change trust, or access a managed memory database
directly. It writes JSONL receipts and a final summary only to the supplied
evidence directory.

Required receipt fields are client, provider, model, effort, Ruflo revision,
Codex revision when applicable, project, row, fixture digest, hook/command
actually observed, decision, stored key, exact-read result, next-consumer
result, elapsed time, evidence path, pending effects and limitation. Secrets
and private prompts are excluded.

The harness is optional until PARITY-01 freezes its schema. If the native
client cannot be driven through a supported foreground command, the row is
blocked and the harness does not replace that client with a synthetic call.

## Review and release gates

1. **Matrix gate.** The lead accepts PARITY-01 only when every row names a
   supported Codex seam or a sourced upstream limitation.
2. **Behaviour gate.** PARITY-06 accepts only actual client consumption,
   exact readback, refusal controls and fresh-process/next-prompt evidence.
3. **Release gate.** PARITY-07 requires installed bytes, running native owner
   services, effective hooks/trust, scheduled monitor, fresh consumer and
   verified rollback on Mac, Gene and Beast. A missing host leaves the release
   incomplete.

4. **Strict parity gate.** A documented upstream limitation is not a passed
   parity row. It is an explicit incomplete result. The release may close only
   when every required row passes or Henrik explicitly changes the objective.

The only performance check is the same harmless workload once per client and
one median/p95 receipt. No optimisation is accepted without a measured
regression on an affected row. Do not run a broad battery while a parity row is
unqualified.

## Known upstream boundaries

The current research and installed behaviour establish these reasons for
possible non-parity rows:

- Claude Ruflo Mods register function modules. The Codex loader accepts command
  hooks and rejects Claude’s `modules` field, so a module-only behaviour cannot
  be made equivalent without a supported Codex interface.
- Codex does not expose every Claude lifecycle, UI or child-context API used by
  the integration. A command hook can be a bounded equivalent only when the
  actual consumer and refusal behaviour are observed.
- Upstream ADR-491 is a proposal, not a delivery contract. Its own limits
  include startup cost, duplicate handling, trust differences and unverified
  subagent and compaction behaviour. It supplies context, not permission to
  patch the client.

These are acceptance limits, not reasons to add speculative machinery. The
architect must verify each against the current installed release before a row
is classified blocked.

## Rollback record

The plan-3 source additions are staged for rollback in the current checkout.
The previous release was 4.46.283; the unaccepted candidate was 4.46.284.
The Beast host still reports the 4.46.284 package installed, while its
`rci08-beast-446284.service` is inactive and the source-patch monitor is
healthy. PARITY-00 must restore the prior active composition through the
supported release process, verify the monitor and affected clients, and retain
the prior-generation receipt. No Codex or Ruflo client source is modified.
