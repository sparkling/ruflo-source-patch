# ADR-043 Choosing how to run Ruflo in Codex CLI, Claude Code and RuPro

- **Status** Accepted
- **Date**: 2026-12-21
- **Updated** 2026-12-25. Delivery plan 3's narrow edit/lesson attempt was rolled back
  after it failed to meet the parity objective. Its reviewed bounded modules are now
  restored as package-owned support in the immutable `lib` publication graph, with
  the existing monitor checking publication and drift.
  [Delivery plan 5](../plans/codex-integration.md) reuses the original Run with
  one lead, a sequential writer and an independent reviewer.
- Deep research and the Claude-template architecture are recorded in
  [ADR-044](ADR-044-codex-parity-architecture.md). Implementation remains held
  until its current Codex consumer gates pass.
- **Decision owner** Henrik Pettersen
- **Tags**: ruflo, codex, claude-code, rupro, plugins, headless, learning
- **Depends on** [ADR-042](ADR-042-ruflo-execution-in-codex.md) for the local patch boundary and learning controls.

## Context

Henrik prefers Codex for everyday work. Would a Claude Code lead give Codex
workers the same automatic Ruflo checks as Claude workers? The decisive
question is which client sees each prompt, tool call, edit and test result.
Selecting a model or enabling a plugin alone cannot establish that a check ran.

Henrik accepted the corrected research report on 21 December. The first
assignments cover edit capture and the cost of existing safeguards. Each
later repair depends on evidence from its own execution path. The kickoff
leaves production settings, permissions and client software unchanged.

## Decision

Keep Codex as the usual RuPro lead and primary worker. Assign work to Claude
Code when it depends on a specific Claude function hook and the worker can
demonstrate that the hook runs. Give an independent reviewer the evidence
needed to check the outcome. Credit automation to the client or service
that actually performs the check.

Keep one connected lead. The approved Workflow describes the plan. The Run
coordinates execution. The lead passes current decisions, scope, prerequisites
and acceptance criteria to each worker and reconciles delivery with Kanban.
Require an actual approval for a protected action. A ready flag alone is
insufficient.

| Execution path | Practical effect | What to verify |
| --- | --- | --- |
| Direct CLI without a RuPro harness | Claude Mods can supply context, filter eligible messages and record qualifying checks. Codex has skills, MCP tools, native command hooks and explicit retrieval. | Check what reached the prompt and what the client recorded after the final edit. |
| Non-interactive CLI | Headless describes the interface. Claude print mode can still load Mods. Codex workers use their own client configuration. | Check the actual launch flags, working directory, plugin version, trust and a harmless matching event. |
| Nested research agent | A child has its own context. Some Claude learning and compaction paths exclude nested events. A Codex subagent request alone does not prove a separate CLI process. | Give the child its source boundaries. Check citations, conflicting evidence and unresolved questions independently. |
| Separate RuPro worker | The lead can require evidence and review it. We have no demonstration that a Claude parent's hooks intercept operations inside a separate Codex process. | Match the worker's tool results, decisions, revision and tests to the dispatch. Confirm any required guard at the point of use. |

## Clean comparison

The study used macOS, Codex CLI 0.179.0, Claude Code 2.1.346 and the
[Ruflo 3.88.0 catalogue](https://github.com/ruvnet/ruflo/blob/v3.88.0/.claude-plugin/marketplace.json)
at `9c032d260830b225d9c75e995d664b1a8cdfe625`. Fresh profiles enabled all
49 entries on both clients. We considered every compatible feature, checked
97 Claude plugin options across 40 packages and kept permissions and trust
checks intact.
The report separately examined 34 other integrations and 31 effects on work.
The local extensions and production defaults in ADR-042 are outside this baseline.

| Observation | Result | Interpretation |
| --- | --- | --- |
| Claude declarations | 45 function modules and 12 command hooks | One module can register several callbacks. Declarations alone cannot measure coverage. |
| Codex discovery | 195 catalogue skills and 15 trusted plugin command bindings | Core supplied seven. ADR, DDD, SPARC and Cost Tracker supplied two each. |
| Lesson retrieval | A matching synthetic prompt received a citation and path from the classic route helper. Unrelated, low-confidence and wrong-origin controls received neither. | This proves context emission. Whether a model used it needs a separate check. |
| Edit capture | Core returned success on command-only `apply_patch` input but the recorder saw nothing. Either path field reached it in fresh fixtures. | A successful handler exit can conceal missing telemetry. File editing itself was outside this test. |
| Verified outcomes | The classic reader classified Claude-shaped edit and test records as success or failure. A non-verifying command and a read-only case were unknown. All four Codex-shaped fixtures produced zero rows. | This isolates a reader mismatch. It leaves other collectors, explicit feedback and live end-to-end learning unverified. |

The [Core handler](https://github.com/ruvnet/ruflo/blob/v3.88.0/plugins/ruflo-core/scripts/ruflo-hook.cjs#L677-L684)
and [classic learning design](https://github.com/ruvnet/ruflo/blob/v3.88.0/v3/docs/adr/ADR-512-learning-loop-on-classic-hooks.md)
explain the two different capture paths. Brain 5.5.10 separately declares
13 commands per host. Its grounding and snapshot functions cannot certify
that another plugin recorded an outcome.

In a second Codex configuration we registered the published harness startup
hook and explicitly configured the unmodified route helper. That brought
this example to 17 trusted bindings. The lesson test used that route helper.

The Claude suites had 1,219 passes and six failures, five in Console and
one in a Plugin Creator fixture. Claude's non-strict validator separately
reported 1,087 TypeScript warnings across 20 packages. All 27 selected Codex
guard and packaging tests passed. Codex reported loader warnings for
`agentdb`, `agentic-flow` and `agentic-qe-fleet`. These diagnostics cover
different things. They provide no comparison of model quality, cost or
time to delivery.

## Why the upstream clients differ

Ruflo's Claude Mods register functions inside Claude Code. The tested Codex
plugin loader accepts command hooks and rejects Claude's `modules` field.
The public record separates three decisions.

1. **Port individual checks.** In [PR 3917](https://github.com/ruvnet/ruflo/pull/3917)
   the maintainer incorporated Codex guards for ADR, DDD and SPARC. The
   original [contribution](https://github.com/ruvnet/ruflo/pull/3755)
   reused existing guard logic.
2. **Restore plugin loading.** In [PR 4050](https://github.com/ruvnet/ruflo/pull/4050)
   the maintainer described Swarm at the time as a display pane with no guard
   to port. By 3.88.0 its [Claude implementation](https://github.com/ruvnet/ruflo/blob/v3.88.0/plugins/ruflo-swarm/hooks/register.ts#L425-L440)
   could also pass mission decisions to a child. On 30 November,
   [PR 5206](https://github.com/ruvnet/ruflo/pull/5206) gave 39 more plugins
   valid empty Codex hook lists. The MetaHarness startup command required
   `CLAUDE_ENV_FILE`, which Codex did not provide. The maintainer explained
   that asking users to review an ineffective hook would add friction.
3. **Design a broader port.** [Upstream ADR 491](https://github.com/ruvnet/ruflo/blob/v3.88.0/v3/docs/adr/ADR-491-ruflo-mods-host-integration-claude-and-codex.md)
   is proposed. Its October tests on Codex 0.162.0 demonstrated prompt
   context injection and denial of a shell call. It proposed sharing the
   policy code and translating each verified event for Codex. The authors
   identified process startup cost, duplicate handling, trust differences
   and unverified behaviour for subagent limits and compaction. The
   [3.88.0 Mods manifest](https://github.com/ruvnet/ruflo/blob/v3.88.0/plugins/ruflo-mods/hooks/codex-hooks.json)
   still registers zero commands. The reviewed sources give no delivery
   date or explanation for deferring each feasible feature.

## Headless validation

We installed the unmodified `ruflo-mods` 0.19.1 plugin via a local release
marketplace in three fresh profiles. All 110 plugin files matched the tag.
Each scratch project had a `.claude-flow` directory and a harmless
`SessionStart` command that wrote a marker. We denied network access,
sent only the stream-JSON initialization request and closed input.
No run used `--plugin-dir`, a model prompt or a live workspace.

| Claude Code 2.1.346 | Project marker | Ruflo session callback and heartbeat |
| --- | --- | --- |
| `claude -p` | Present | Present |
| `claude -p --bare` | Absent | Absent |
| `claude -p` in a new profile | Present | Present |

The debug log confirmed the callback. The heartbeat in
`.claude-flow/mods/session.json` reported ownership of `route` and `post-edit`.
Neither event was exercised by this startup check. Recheck after client
upgrades or launcher changes. Anthropic describes discovery in
[print mode](https://code.claude.com/docs/en/headless) and distinguishes
[function hooks from visual elements](https://code.claude.com/docs/en/plugins/mods/overview).

## Consequences and acceptance

- **Use explicit handoffs.** Give each worker the relevant accepted decisions
  and verify what it received. Screen untrusted material before use. A final
  review cannot prevent an earlier unsafe tool call. If a required control
  is unavailable, hold the affected operation.
- **Close the learning loop once.** Record the final revision, passing and
  failing checks, corrections and independent acceptance through one feedback
  owner. Check exact persistence and retrieval from another session. A
  research task needs evidence review even if no code changed.
- **Test the actual launcher.** In an isolated RuPro Run compare the same
  Codex worker under Codex and Claude leads. Trace distinct harmless markers
  in the parent and child. Inspect the worker's effective hooks and tool
  results. Include a refusal, a missing record and a failed check. Count a
  check only where it ran. Seraphina recommended this test. It remains open.
- **Reconsider the lead on evidence.** Repeat comparable engineering and
  research tasks with the same workers, model, effort and acceptance criteria.
  Compare independently verified quality, time to acceptance, clarification
  rounds and useful recall. Measure whether changing the lead improves its
  checks or introduces extra coordination work. Prefer a Claude lead for a
  workload if its checks repeatedly improve results.
  Keep harness evolution and promotion subject to separate approval.

## Recovery decision on 22 December

The original Run exhausted its initial experiments. The reviewer could see
the effect of an edit without knowing whether the handler had run. Several
isolated exclusions admitted unqualified advice. The proposed performance
changes lost required decisions or lacked a measured benefit on affected
calls. Repeating those tests cannot supply the missing evidence.

Use supported Ruflo-side observations on synthetic input and a separate
owner-approved Git and source binding for project advice. Verify the
recorder and the receiving session. Keep the unmodified safeguards after
the reviewed negative performance result. Only the optional optimisation
can finish this way. Every required functional and release check still
applies. The decision authorises engineering and testing. It conveys no
claim of deployment or permission to modify a client.

## Delivery decision on 23 December

The Run completed 36 consecutive edit-capture subtasks without delivering
the combined path. Work on installer recovery, reporting and scheduling
was competing with the edit itself. A helper test could supply the very
call binding missing from the running hook. A green helper test cannot
close the edit task.

Use `make codex` during implementation. Keep the edit and its outcome
with one integrator. Work on sourced lessons in parallel. Review the
assembled change once. Require the original release checks on that
revision. The lead must reconcile blocked labels against actual native
turns, outstanding approvals and delivered effects before any relaunch.
The saved RuPro definitions describe the work. The existing Run executes it.

For a disposable project, scope Codex trust to the reviewed invocation.
Pass the project path as a quoted key in the `projects` table. A dot in
the path can split a dotted setting into multiple keys. Read `hooks/list`
in that directory, compare the full commands with the reviewed definitions
and use the returned hashes for those commands alone. Select one recorder.
Compare the effective hooks on the actual thread and recheck the defaults
in a fresh process. On the Mac, Codex 0.179.0 kept 83 other hooks unchanged.
The two project commands were trusted for the exercise. All 84 original
hooks remained enabled by default. The user configuration was unchanged.

The [isolated check](../../lib/ruflo-edit-consumer/check.mjs) binds one reviewed
Node test to the current edit before starting it. In the first handoff
the identity validator rejected even a normal process result because it
included `signal: null`. A passing process returned `unknown`. Validate
identity and terminal fields separately. The [regression](../../test/ruflo-edit-consumer.mjs)
checks both process exits, missing results and duplicate settlement.
A later edit must invalidate an unfinished check and a previously stored
pass at the same revision. The latter case passed on Node 22.21.1 and
24.22.0. The prior receipt stayed intact and the next prompt reported
the result as stale. The in-memory owner proves only the contract.
Require a fresh native lookup and delivery to the intended Codex session
before accepting either task.

Ruflo 3.88 can cache the first exact lookup. Simulating that behaviour
made a passing test settle as `unknown`. On a cache hit, confirm the
full ID, namespace, key and bytes against the same owner's live
content-inclusive list. Share one page per namespace within a single
verification only. A missing, ambiguous or changed entry, including
one outside the latest 32 rows, earns no credit. The regression also
checks that a missing outcome leaves the edit visible with its result
unknown. This check makes no claim about persistence across a restart.

On 23 December a real Codex parent edited the UTC rollover function in
the isolated Mac project. Its Core hook produced one 78-byte feedback
record. The approved check passed both offset cases and the UTC control.
The owner read back one 573-byte outcome bound to that edit. The following
prompt in the same thread returned the exact independently calculated edit
identifier and a pass. This verifies the new edit only. The earlier
unattributed edit remains unresolved and the candidate is still isolated.

The [lesson hook](../../lib/ruflo-lesson-delivery/delivery.mjs) uses the
actual request for both native selections. Version 2 retains exact text.
Version 3 accepts a bounded paraphrase of an approved operation, topic and
file. An isolated recipient used the UTC rule once and produced 1 March
from a 28 February timestamp. Changed requests, wrong recipients and
repeated delivery received no second lesson. Require an observed child
relationship or completed compaction before accepting that specific path.
The [registration](../../lib/ruflo-lesson-delivery/registration.mjs) is
reversible and inactive by default.

The same Mac parent then rejected 1 March for a held-out offset timestamp
and chose 29 February 2028. It cited the approved rule, lesson, evidence
and source digest. Neither native history view exposed a separate
`hookPrompt` item. The supervising process matched the actual
`hook/completed` context to the thread, turn and command. Encoding that
exact text in the hook's canonical envelope, including its final newline,
matched the original send digest. The receiver verified the source and
recorded one observation. The answer established use separately.

For the first prompt after compaction, Codex assigns the new turn ID
after hook registration. An owner cannot pin that ID in advance.
The [recipient check](../../lib/ruflo-lesson-delivery/recipient.mjs)
accepts a fresh ticket that explicitly selects `turn/started`. The
supervisor binds the actual ID once, after checking the completed
compaction and earlier observed receipt. The prompt hook can only read
that binding. If it is late, missing or mismatched, withhold the lesson.
Existing tickets with a literal ID still require that exact turn.
The [focused tests](../../test/ruflo-lesson-delivery.mjs) cover both
cases, interrupted compaction, wrong recipients and attempted reuse.
On the isolated Mac the first real turn after manual compaction matched
the completed item and earlier receipt. The hook took 414 ms and emitted
one context. The receiver verified it once. The answer changed a proposed
31 December to 1 January UTC and cited the new delivery digest. Automatic
compaction in the middle of a turn remains a separate case.

Codex 0.179.0 reported the nested agent through two `subAgentActivity`
items. Its thread ID differed from the parent, it shared the parent's
session ID and `canAcceptDirectInput` was false. Expecting a completed
`spawnAgent` tool call and a direct child prompt excluded this recipient.
Keep the direct check for clients that actually supply those events.
Use the [native parent follow-up](https://developers.openai.com/codex/subagents/)
for a nested agent. The owner verifies the original start and completion,
the settled parent turn, the exact child and an observed parent lesson.
Recheck the selection and source under a separate child grant. Reserve the
same one-use lesson slot before returning the advisory to the parent.
No child hook, send or receipt is inferred. Require an actual child answer
to a new problem with the expected source and delivery identifier.

## Independent review corrections on 24 December

The original child answered a new rollover question through one parent
follow-up. It selected 30 April UTC, cited the source and returned the new
delivery identifier. This was an isolated Mac exercise. The parent sent
the lesson to the existing child, which had no direct input channel.

The reviewer found five cases outside that successful exercise and three
more during rechecks. Each failed a focused regression before correction.

| Case | Required behaviour |
| --- | --- |
| One turn updates A, then moves it to B | Once a successful move proves A absent, its snapshot covers both paths. Recreating A outside that edit still invalidates the check. |
| Core cannot create its duplicate marker | The combined Codex recorder requires an edit ticket. A second delivery without a ticket issues no CLI call. Preserve the separate legacy handler. |
| An outcome lookup fails or is refused | Keep the independently verified edit and show the check as unknown. Spend the attempt once. |
| The prompt carries an interruption or rejection | Forward every rejection flag to the shared validator before spending the previous turn. Omit the prompt text. |
| A child grant changes or omits the approved query | Require the same bounded query as the verified parent before preparing a handoff. Preserve the separate recipient and grant. |
| A completed tool ID arrives with a different file | Claim the tool ID once. Only the same unfinished batch may admit more files, one ticket per file. Reuse after another batch or turn is refused. |
| A recorded add recreates A after the move to B | Require both receipts and both current files. A missing receipt or an unexplained change to either file prevents check credit. |
| Later edits update the recreated A | Carry the creation receipt digest through updates to that exact path. Check B and the latest A. An update alone cannot explain a missing add. |

Focused checks passed on Node 22.21.1 and 24.22.0. Fresh synthetic
projects on both versions accepted a paraphrased request once and
verified the source and decision in a separate receiver. Unrelated,
wrong-project, revoked, stale and untrusted requests delivered no lesson.
A duplicate produced no second lesson or observation. The original full
test run covers the earlier revision. These results establish neither
live activation nor a new performance measurement.

### Ship the same checker the checkout runs

The release includes `lib/` and omits repository scripts. A package built
from the original file list could not load the reviewed checker. Move
the implementation into `lib/ruflo-edit-consumer/` and re-export it from
the checkout script. The regression requires both imports to resolve to
the same function. It passed on Node 22.21.1 and 24.22.0. An import from
only the files selected by npm also passed. The checker was the sole
addition to the package. Shipping this module leaves activation separate.

On the Mac, interactive Codex edited a fixture and both tests passed.
The next prompt returned the exact 57-byte result without a tool call.
A separate Claude Code exercise recorded a failed check, a passing
check and an unchecked edit. A fresh reader distinguished all three.
The managed worker exercise below tested the RuPro path separately.

### Verify the settled check on the next prompt

In the first managed exercise both tests passed. The worker received
the exact edit but saw an unknown check. The owner allowed the outcome
lookup after verifying all edits. The client returned and never asked
for a live outcome page. The returned fields were unavailable. A later
successful lookup cannot establish which field failed on that turn.

An incomplete cached ID reproduced the lost result with the original
reader, even when the live row was complete. Keep the exact lookup at
settlement. At delivery read one uncached, content-inclusive page of
the latest 32 outcomes directly. Check the full namespace, key, ID,
bytes and digest against the sealed reference and current effects.
Refusals, exceptions, ambiguous rows, mismatches and outcomes outside
the page still spend the attempt and yield unknown. Never retry via a
second route. Keep file counts and a fixed result category in the
sealed turn for diagnosis. These fields grant no later credit.

The focused suite passed on Node 22.21.1 and 24.22.0. The original worker
result remains a failure. On 24 December a distinct managed worker made
one edit. Both tests passed. The next prompt delivered a 57-byte result
that matched the sealed check and the blind answer byte for byte. The
live page contained one matching record. The owner removed the two
temporary hook approvals and the test root approval, then verified that
the original settings were restored. All 84 ordinary hooks remained enabled.

The independent reviewer accepted the combined functional change at
`f69259e`. Release 4.46.284 packages those modules without registering
either hook globally. Verify installed bytes, the scheduled monitor, trust,
fresh use and rollback separately on each machine.

### Platform checks before release

Gene rejected its installed Core file even though the existing edit
transform recognised those exact bytes. Beast selected the Mac Git path.
Both commands now use `/usr/bin/git` on Linux and `/opt/homebrew/bin/git`
on macOS. The additional Core digest is accepted only on Linux. Unknown
platforms and mismatched Git paths fail before registration.

The isolated checks on Mac, Gene and Beast read each host's installed
files and exercised the transform in memory. The simulated recorder ran
zero times before application, once after application, zero times after
restoration and once after reapplication. All three restored the original
bytes exactly and refused mixed inputs. This exercise used a synthetic
ticket and a simulated process launch. Live client and scheduled monitor
verification remain separate.

## Evidence record

The project research library holds the accepted findings and 14 references
under `research-ruflo-codex-vs-claude-all-plugins-202612211420` in `research`.
The clean comparison report is `ruflo-codex-claude-agent-impact-2026-12-21.html`
with SHA-256 `d2c340698b28abe342689f55f1175250b82a0c2b6ecae08fbe3468e6b085c44b`.
The headless validation above followed that report. The existing
[patch study](../research/ruflo-execution-in-codex.html) answers the
separate question of local coverage and overhead.


## 24 December 2026 correction

Do not claim partial parity.

The prior delivery decision was too narrow. It accepted evidence for edit capture
and sourced lesson delivery while leaving prompt preparation, compaction,
delegation, policy and interface parity unverified. Those results are retained as
historical evidence only. The corresponding active source slice was rolled back.

The governing objective is now exact: **implement parity with the Claude
integration of Ruflo, as we have for Codex integration with Ruflo**. Parity is
measured by the same user-visible Ruflo contract and actual client consumption.
It does not require identical client internals. If the Codex loader rejects
Claude's module manifest or the required lifecycle/interface is not exposed, the
row is an explicit upstream limitation. A command-hook equivalent is accepted
only after the actual Codex consumer, refusal path, persistence and next-prompt
behaviour are observed.

No extra capability is in scope. No client patch, second scheduler, second memory
owner, automatic retry or broad permission change is authorised by this ADR.
Release remains held until the independent parity review and the sequential
Mac/Gene/Beast consumer and rollback checks in Delivery plan 4 pass.

The detailed runbooks are part of this decision. They require actual Claude and
Codex consumers, exact native readback, refusal cases, fresh-process or
next-prompt evidence and one measured latency receipt per row. A documented
upstream limitation is an incomplete row and cannot be promoted as parity.

## 25 December 2026 deployment-boundary correction

The edit-consumer and lesson-delivery code is restored as bounded support,
without global activation. These modules live under `lib/`, so the existing
stable publisher copies their exact bytes into the immutable generation used by
SessionStart. The existing monitor uses `stableLibDrift()` to check that graph
and can publish a new generation from a refreshed installed package. It skips
automatic publication from a mutable checkout. The hourly regression exercises
the same modules and verifies detection of a changed distributor file.

The package includes the support modules and `make codex` includes their focused
regressions. Activation remains explicit and project-scoped. The bounded support
is deployable and monitored, while the parity gate stays open for rows that need
native Codex seams or fresh consumer evidence.
