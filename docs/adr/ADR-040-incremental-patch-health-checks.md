# ADR-040: Fast hash checks and change-specific patch validation

**Status**: Implemented
**Date**: 2026-12-01
**Updated** 2026-12-25. INC-1225-CLAUDE-START reproduced a 140.93 s repair after a
stale pin. Four 60 s dispatch failures remain individually unattributed. In 4.46.286
`hooks-migration` checks exact replacement and reinstall. `structured-startup` checks
two generations, interrupted publication, unchanged proof under lock and ordinary
repair. Only the private observer has a 12 s limit. It warns on failure and leaves
scheduled repair pending on shared-only hosts with installed composition.

## Installation and consumer check on 25 December 2026

Tag `v4.46.286` at `12bb825` installed 510 package files on each host.
Mac, Gene and Beast verified all 505 library members in generation
`3a3aa339611e3cc57299148cd94c0a7c79b2e30661e97fa06ebd906481e9daf2`.
The published entry points and source matched. The five-minute monitor ran on
each host. The Mac and Beast completed composition with zero incomplete files.
Gene deferred 13 files in four groups because Codex readers were active.
The hourly fixture jobs passed all 33 suites. The Mac's separate live check
could not verify the absent Gene Business Architecture session.

Gene's previous unmarked command selected a temporary observer by a digest
that changed on publication. The former installer could also add a second
hook alongside it. The installer now adopts the exact command for the current
home, preserves its position and timeout, and leaves other hooks intact.
Reinstallation produced identical bytes. Gene has one marked patch hook.
With the writer lock held, the registered hook exited successfully in
4.687 seconds and preserved the pending work and the health records.

The Modelling lead verified one structured Claude Code 2.1.358 launch with
Opus 5.6 Max. Four startup hooks succeeded. The patch hook took 5.126 seconds,
Claude reported ready at 7.160 seconds from spawn, and the worker-start
command returned in 28.371 seconds. The worker finished and was released.
The request specified default permissions and the session reported
`bypassPermissions`. This check establishes startup only. Permission
enforcement, independent connector warnings and repeated load remain unverified.

## Historical verification

On 8 December HZ verified 4.46.247. Its separately authorized protected pass refused
an oversized proof before source repair or proof publication; current recovery is
not established. The schema-5 lossless serialization candidate below has parent
source review and six focused suites passing. The full guarded run passed 207 of
208 code suites; its sole failure was the capacity test rejecting the runner
sandbox argument. A test-only correction passes the guarded runner, direct and
retained-proof modes plus malformed-argument checks. Original full-run failure
and the same 206 archived Markdown findings are preserved. Private 4.46.248 is now
installed on HZ after coordinated affected-reader admission holds: all 483 package
files and 478 stable bodies match, with one changed serializer and 477 complete
retained identities. Twelve controls are preserved; the administrator and locks
are settled. The one separately authorized fresh protected pass completed and saved
a native schema-5 pending-repair proof: 8,836,532 bytes, 18,415 facts and 1,657
current units, with full selection, matching context and exact native roundtrip.
No capacity exception occurred. Required source effects remain refused under
empty grants: zero sources repaired, 66 native errors and 149 incomplete items;
135 files and 450 owner entries remain pending. The read-only current comparison
is unsettled and unhealthy. Package/stable identities, state and other controls
are unchanged; the proof changed and both locks/processes settled. No retry ran.
This pending representation disables alternate healthy-context reuse; it is not
a settled multi-context acceptance. Timer restoration and original-author
admission remain separate from serialization success. Retained classification
joins all 35 unit changes to non-reusable qualification outcomes, with one
additional pending sentinel; it does not establish 35 filesystem drifts.
Twenty-six helper/protection limits and nine descriptor/read observation limits
require narrow framework compatibility work, currently proposed only. All 14
recorded vendor bundle units pass. Pending paths are conservative candidates,
not required writes. The actual startup edge is ordinary unprotected maintenance
while pending; unrelated unchanged negatives do not create a fleet-wide gate.
Earlier history from 2026-12-02 includes common 4.46.235 deployment. A three-context
retention correction is implemented and independently reviewed in source, with
seven focused and all 190 guarded code suites passing. Version 4.46.236 is
published and installed on all seven owners. Laptop normal checks pass in
0.436 to 0.567 seconds; HZ intended-operation qualification remains separate.
Eight preexisting archived Markdown findings remain disclosed.
**Deciders**: Henrik Pettersen
**Tags**: monitor, performance, composition, safety

## Context

ADR-002 specifies a short-lived monitor every 300 seconds and an inexpensive
steady-state check. The implementation has accumulated substantially more work.
`installedCompositionHealthy` builds descriptor discovery maps;
`observeComposition` reads current and pristine files, runs their patch transforms,
invokes descriptor preflights, and repeats discovery. Its caller also checks
retirement, stable-library and supersession state. Selecting
`ruflo-codex-mod-exports` currently makes the composition health shortcut return
false even when its installed outputs have not changed.

SC-HOOK-20261201-220148 observed a SessionStart reapply lasting about 260 seconds
and a monitor refusing to overlap its mutation lock. The hook eventually exited
successfully. Reported process read-API bytes exceeded 77 GB; this is not a
measurement of physical disk traffic. These observations establish excessive
latency, not attribution of that latency to a particular transform or hash.

The owner requires a very quick five-minute check, with deeper checks specific
to what changed. The same principle applies to SessionStart. A normal tick must
not repeatedly perform release qualification or reconstruct unchanged patches.

## Decision

### Observe content against an established proof

Reuse the existing installed-file ownership, composition, pristine and atomic
bundle mechanisms. Record the exact content identities and dependencies of a
successfully qualified installation. This is generated evidence, not another
user-maintained patch-selection file or a per-project configuration.

On a normal tick, compare current content hashes and relevant installation
identities with that evidence. Read each distinct physical input once per
observation, sharing the result between claimants. Include source and pristine
files, required additive outputs, selected targets, patch implementation inputs,
native selectors and the manifests/dependencies that determine their meaning.
File timestamps alone must never establish health. Preserve before/after file
identity checks so a replacement or concurrent edit cannot yield a healthy
result from mixed bytes.

An unchanged proven installation exits without patch transforms, historical
composition enumeration, behavioral probes, full bundle reconstruction or entry
into the source-mutation path. Existing bounded heartbeat and diagnostic duties
remain; they do not justify unrelated source validation.

### Invalidate only affected ownership and dependencies

Calculate the affected set from the changed inputs and existing ownership:

- A changed shared file includes every installed patch claiming that file.
- An atomic bundle includes the members necessary for its complete proof.
- A changed dependency includes the consumers whose proof actually uses it.
- A target addition, removal or implementation change invalidates that target
  and its actual composition/dependency closure.
- A selector, package replacement, new root or removed path invalidates the
  affected discovery scope, including changed ownership and absent outputs.

Use bounded discovery of known installation roots and their membership inputs
to detect additions and removals. Do not recursively read unrelated package
contents on every tick. Where a target's discovery cannot yet be bounded safely,
report that specific limitation; do not call an incomplete scan healthy.

Run the existing deeper qualification and repair only for the affected set.
Unchanged independent targets must not have their transforms, preflights or
behavioral probes invoked. A missing proof is unknown for its dependent scope,
not permission to repeat the entire catalogue. Initial qualification can cover
the full selected installation once because all of it is then unproved. Full
qualification remains available for an explicit release or diagnostic operation.

Dependency scope is evidence, not a hand-tuned allowlist. If a shared change
really affects all targets, report that relationship; never silently broaden
every ordinary file change into a global recheck.

### Preserve repair authority and truthful results

Keep the existing mutation lock, live-consumer checks, exact anchors, pristine
ownership, refusal of foreign edits and atomic bundle writes. Recheck affected
inputs before mutation. Publish updated proof only after successful exact
readback; failed or partial work cannot certify health. Corrupt, missing or
incompatible proof must remain unqualified and recover through the affected
owner's normal validation. Proof contains no credentials or application data.

No vendor AI client changes, Brain update suppression, alternate updater,
manual cache cleanup, hook bypass or per-project patch list is introduced.
All hosts retain the common framework release and generated selection model.

## Verification and delivery

Measure one representative normal check separately from release qualification.
Retain wall time, CPU time, files and bytes read, discovery calls, transforms and
preflights, with warm/cold conditions and installation size. Set and record a
numerical steady-state budget from that baseline before accepting the repair;
minutes-long checks are not acceptable. Report measured results, not a timing
claim inferred from the presence of hashing.

Regression coverage must demonstrate:

- An unchanged installation invokes no deep target validation or source write.
- One changed file validates its owners/dependencies and no unrelated target.
- Shared-file and atomic-bundle changes include all necessary members.
- New, removed, renamed and replaced roots/files change the relevant inventory.
- Desired-state, implementation, selector and dependency changes invalidate
  the correct proof, including generated Codex export bundles.
- Same-size/retained-timestamp edits, concurrent replacement, poisoned pristine,
  corrupt proof and interrupted repair cannot produce false health.
- Repeated successful checks are bounded and produce consistent outcomes with
  the existing full validator for the same frozen inputs.

Commit, publish and deploy the verified correction through the common release
process, after the in-flight 4.46.231 transaction settles. Do not change that
immutable artifact. Independently verify installed bytes and actual normal
monitor behavior. Update README and the appropriate issue with measured results
and activation status; a defect in this repository is not a new Brain defect.

## Consequences

Routine cost becomes bounded inventory observation and content hashing.
Expensive work follows actual changes rather than the number of elapsed ticks.
Correct dependency/proof invalidation becomes part of the safety boundary and
must be tested; speed is not permission to reuse an invalid proof.

## Measurements and implementation history

The accepted target is at most two seconds for an unchanged local source-health
check on each representative laptop and Linux inventory. Network tag checks and
independently due maintenance have separate costs; this is not a two-second bound
on every scheduled process.

The 4.46.232 source candidate qualified the actual laptop inventory once in 53.95
seconds and the Linux inventory in 189.66 seconds. Warm source observations took
0.369 to 0.375 seconds and 0.902 to 0.985 seconds respectively, with zero deep
descriptor calls. The inventories cover 3,621 and 3,745 physical inputs, reading
287 MB and 455 MB through file APIs; this does not measure physical disk I/O.
A bounded Linux profile identified repeated serialization/comparison of shared
proof facts. Comparing each interned fact once reduced that cost while retaining
all dependent invalidations and the final input replacement check.

Nine actual laptop monitor/reapply/check function calls, with private proof and
routine diagnostic destinations, took 0.405 to 0.457 seconds. Separate read-only
SessionStart duties took 0.346 seconds for the directory walk and 0.073 seconds
for stale-writer detection. The Linux normal-function timing attempt encountered
an existing mutation owner and correctly refused after its normal wait. No
installed source or managed memory was changed by these measurements. All 189
guarded code suites passed for that cut; eight preexisting archived Markdown findings remain.

Version 4.46.232 is installed across seven account owners, ten physical package
prefixes and seven stable libraries. Independent readback passed 7,734 file
checks. Target sources, generated desired state, configuration and schedules
were preserved by the framework-only installation.

A fresh process using the configured laptop interpreter and installed stable
library published a healthy, settled proof. Nine normal monitor/reapply/check
calls took 0.393 to 0.425 seconds with zero deep descriptor calls or source
writes. Routine heartbeat/problem output used its native destinations.

At the 4.46.232 cut, Linux installed warm timing remained unqualified. Its monitor published
a proof containing 11 explicit incomplete verdicts. A later observation refused
53 dependent units after their inputs changed and made zero warm calls. A newer
native proof had no changed facts at a subsequent read-only cut; that does not
establish timing or target recovery. Earlier refused attempts remain retained.
The decision remained Accepted at that cut pending installed performance;
existing compatibility failures are separate from the performance correction.

Installed validation then established two framework integration gaps in 4.46.232.
A changed SessionStart qualification discarded previously qualified monitor-only
checks. Global PATH comparison also invalidated independent units before their
recorded dependencies could be considered. The corrective candidate retains and
revalidates monitor scope without granting SessionStart library-repair authority.
It records hashed PATH/RUFLO_BIN inputs at actual resolver and source-bound probe
execution, including indirect callers and cached-probe identity. Older proofs
without this explicit selector contract require qualification. Disposable red and
green entrypoint tests preserve negative candidates, source freshness, refusal
visibility and unrelated-owner reuse. A stable-library drift observed by SessionStart
retains only the monitor-owned pending action; unchanged SessionStart reports it
without healing or repeating unrelated checks. An unset inherited PATH also
invalidates its dependent child proof when later set. The initial corrective cut
passed all 189 code suites, followed by ten affected suites on the final correction;
eight existing archived Markdown findings remain. Independent review accepted
the final corrective source. Version 4.46.233 is installed across all seven
owners, ten package prefixes and seven stable libraries, with 7,734 independent
file checks and unchanged target sources, state, configuration and schedules.

Nine actual laptop monitor/reapply/check calls using the configured interpreter
and installed 4.46.233 library took 0.437 to 0.607 seconds. They reused a native
healthy proof, with zero deep calls, child launches or source writes and no
administrative proof publication. Linux timing remained unqualified at that cut. The first
observer used the user-manager PATH instead of the service's explicit PATH;
the resolved package-root inventory differed and reuse was correctly refused.
A corrected launch was withheld for a native SessionStart observed running for
at least 336 seconds. That process was later absent with a newer proof present;
its phase and terminal outcome remain under reconciliation. This long-run
boundary remained part of performance acceptance, independently of
package installation and any later warm measurement.

The retained Linux proofs establish repeated context eviction: identical
selection and existing source facts, but 32 PATH-dependent units are replaced
when the native entrypoints alternate. A subsequent monitor consumed about
209 seconds wall time and 259 seconds CPU time. Version 4.46.234 retains at
most one coherent previous qualification in the same atomic proof, using sparse
unit overrides and the shared interned fact table. Every reused view must still
match its exact selection, implementation, environment, source and negative
facts; pending repairs veto history. Eviction prunes unreferenced facts. The
retained actual inventory needs 8.62 MB against the existing 32 MiB limit.
Disposable actual-entrypoint A/B/A tests preserve distinct refusals and avoid
repeated child/deep work; executable, code and negative-candidate changes still
invalidate their owners. Independent source review accepts the correction and
all 189 code suites pass on the frozen candidate. The full command retains eight
pre-existing Markdown findings in archived reports. Version 4.46.234 is installed
across all seven owners; independent readback passes 7,734 package/library file
checks with target bytes, state, configuration and schedules preserved.

Actual installed normal functions now pass independent performance review. Nine
laptop calls took 0.391 to 0.410 seconds. Twenty-seven Linux A/B/A calls took
1.020 to 1.211 seconds, with zero deep descriptor calls, child launches, target
writes or proof writes. The same proof remained byte-identical; all eleven
existing incomplete verdicts and their full diagnostics remained visible. A
natural scheduled monitor completed in 5.266 seconds with exit 0, including work
outside the local check; it overlapped the B observation as ambient load.

Initial schema qualification took about 270 seconds on Linux; qualifying the
second context once through the installed source-only owner took 114.257 seconds.
Those costs are separate from unchanged reuse. The observed two-view proof uses
8,619,802 bytes, 18,685 shared facts and 32 prior overrides. Changed inputs and
new contexts still require qualification. These results close the demonstrated
performance defect, not existing target incompatibilities or historical hook
outcomes. No author/application hold is released, and no client restart, manual
Brain upgrade or lifecycle replay was used.

## Accepted guest proof-root and diagnostic follow-up

The 4.46.234 warm measurements did not qualify an approved guest layout whose
stable directory is an owned symlink to an owned physical directory.
`writeHealthProof` rejects that logical directory as foreign, so the guest cannot
publish the reusable proof. A later native SessionStart took 249.303 seconds and
ended with `Qualified input changed before proof publication`; wrapper exit zero
did not establish success. Its retained sample recorded 34.77 GB of logical reads,
663 MB of physical reads and approximately 180 CPU seconds. The exact expensive
phase, changed input, writer and earlier patch effects remain unproved. A native
client update overlapped the run; that alone does not establish causation.

The accepted correction resolves the already approved stable root without
weakening link, directory, file, owner or replacement checks. It also preserves
the first mismatching unit/input and qualification phase in bounded diagnostics,
without source contents, raw environment values or credentials. Final equality
checks still refuse inconsistent evidence. Disposable fixtures already show that
distinct file and directory changes produce the same current generic error;
those fixtures demonstrate diagnostic ambiguity, not the historical cause.

The candidate passes five guarded suites, including actual normal-entrypoint
proof reuse through an owned stable-root symlink. Foreign and retargeted roots,
unsafe proof files, concurrent replacement, file/directory/selector mismatch
identity, qualification phases and preserved refusal verdicts are exercised.
Independent review and all 189 code suites accepted the initial candidate.
Fresh activation preparation then found that all five approved guest physical
roots use mode `0775`. The candidate added an unsupported group-write refusal,
so its fixture acceptance did not qualify that actual native layout. No install
occurred. The corrected candidate accepts that native layout without chmod and
retains world-write refusal, owner, link, private-file and replacement guards.
Independent review accepted this final cut; five affected guarded suites pass
with the exact `0775` fixture. The earlier 189-suite run remains attributed to
the preceding cut. Aggregate Markdown lint retains eight existing
archived-report findings. Changed documentation passes separately. Issue #15 is reopened and updated with
verified readback. The initial work-account authorization refusal was recovered
through the repository owner's existing login without changing global settings.
Release 4.46.235 is published and installed across all seven account owners, ten
package prefixes and seven stable libraries. Independent readback verifies 7,734
package/library members. All transaction-bound preservation checks passed; later
PLM observation found twelve backup paths absent, with their corresponding source
bytes and all framework/configuration/state/scheduler bytes unchanged. The removal
actor and historical effects remain unproved.

Nine installed Mac normal calls, in the actual configured interpreter and launchd
PATH, take 0.397 to 0.429 seconds with zero deep calls, children or source/proof writes.
An administrative attempt in a different PATH/root order refused before any warm
call; no setting was changed. The guest now has a native proof through the approved
symlink. Its existing `retirement:brain-learning-receipts` work remains pending, so
the guest warm observer refuses before invoking a normal function. No native proof
was administratively replaced, pending work cleared or target repair replayed.
Guest zero-deep-work timing and existing target compatibility remain unqualified.
This scope does not enable native client feature flags, resolve unrelated target
compatibility rows, replay a hook or release application work.

## Recurring host maintenance after 4.46.235

A later native host monitor ran from 11:52:57 to 11:58:29 UTC on 2 December:
331.283 seconds wall time and 569.592 CPU seconds, ending with exit zero. Its
retained log enters apply/restore paths, so this was not an unchanged hash-only
check. The resulting proof contains 1,622 units, seventeen negative verdicts,
zero nonreusable units and no pending repair. The separate guest retirement
therefore does not explain this host run.

A subsequent authorized host review remained in SessionStart maintenance after
252 seconds at 12:15:02 UTC, with 54 GB logical reads and 4 GB physical reads;
three other startup hooks had passed and no model message had started. These
observations reopen production recurrence investigation without invalidating
the earlier bounded warm measurements or attributing the cost to hashing alone.

Retained alternate proof views show 65 backup metadata changes with unchanged
content hashes. They are not an independently captured pre-run proof, so neither
their writer nor their role in triggering deep work is established. The next
test used disposable metadata churn and alternate-view invalidation against the
existing implementation. Six cases pass, independently repeated. Unchanged
A/B/A contexts reuse proofs; the existing identical-byte writer leaves metadata
unchanged. An explicit inert same-byte rewrite invalidates only its dependent
unit and settles after each affected view qualifies once. Neither case identifies
the production writer.

The three-context case establishes a framework limitation: A/B/C/A evicts A from
the two-view proof and repeats dependent validation without a source change.
Retained host proofs have three exact PATH identities with the same full desired
selection. Independent review accepts a narrow correction: retain coherent exact
context views in the existing single proof, replace a view only with its own fresh
qualification, and select one complete matching view without combining outcomes.
Re-intern retained facts and enforce the existing proof-size/fact limits; capacity
refusal must preserve the prior proof rather than silently cycle through contexts.
No per-project configuration, selector normalization or metadata/ownership/race
relaxation is authorized by this correction.

The correction is implemented and independently reviewed against six exact source
and test hashes. All seven focused suites pass. Before-effect capacity refusal
leaves source and prior proof untouched. Capacity refusal after maintenance or
file effects publishes complete pending scope through the existing proof owner,
without retaining alternate healthy views. Its full diagnostic envelope is
size-checked before any effect; no work is truncated to fit. SessionStart's problem
projection and the monitor's actual problem feed retain the phase and refusal.
Validated schema-3 proofs remain readable; that release's qualifications use schema 4.

### Lossless proof-capacity correction, 8 December 2026

HZ's fresh protected pass retained all desired units and refused a 42,985,075-byte
candidate against the existing 33,554,432-byte limit. Its 24,429 facts were below
the 50,000-fact bound. Source, state and the previous proof remained unchanged.
The failed candidate was not retained, so its exact fit cannot be established
offline. Neither context eviction nor a larger capacity limit is the correction.

The source candidate writes schema 5 using shared exact ordered input-index lists
and JSON verdict tables. Readers validate checksums, references and canonical
encoding, then return the existing expanded API with independent verdict objects.
Schema-3 and schema-4 reads remain supported. Current and alternate contexts,
selection, duplicate input order, pending work and negative verdicts remain intact;
the complete encoded proof still has the same byte and fact bounds. The byte bound
does not bound the expanded in-memory representation.

Six focused suites pass, including malformed references, context reuse, mutation
isolation, capacity refusal and protected continuation. The exact retained proof
roundtrips from 29,098,325 to 18,782,821 bytes with all 1,638 current units, 23,324
facts and nine alternate contexts. A full-content synthetic proof exceeding the
old representation's limit now fits with all 190 units and 39 negative verdicts.
These are source-fixture results, not evidence that the unavailable failed HZ
candidate fits. The shared serializer change naturally invalidates dependent proof
units; their next qualification set is not bounded by the previous dirty count.
Old schema-4-only loaders refuse schema 5, so publication and rollback require
explicit loader-generation custody. Ordinary monitor policy remains unchanged;
this correction does not release the separately suspended timer or author admission.

The three retained host contexts require 19,197 interned facts and 9,633,382 UTF-8
bytes in the new representation, within the existing limits. This is an offline
representation measurement, not installed performance or producer attribution.
All 190 guarded code suites pass with the six candidate hashes unchanged and no
protected-runtime mutation. The aggregate command exits one only for eight
preexisting archived Markdown findings; the changed documentation passes lint.
Version 4.46.236 is published and installed on all seven account owners, ten
package prefixes and seven stable libraries. Independent review verifies all
7,734 exact package/library readbacks and 7,989 transaction-time source, state,
configuration and schedule pins. The shared-host transaction followed natural
SessionStart and monitor settlement without process control. Nine
laptop installed normal calls take 0.436 to 0.567 seconds, with no deep work, children
or source/proof changes. The first observer refused changed target facts before
any normal call. An ordinary monitor then supplied a fresh native proof; the
parent did not seed one or replay maintenance. Later ambient target changes are
separate from transaction preservation. The original writer, trigger and share
of production cost remain unproved, as does installed three-context recurrence.

HZ's first native qualification refused before effects after an identical-content
replacement of Brain's runtime package manifest changed its inode and change time.
The prior proof remained intact. The next natural monitor published schema 4 after
496.755 seconds wall time and 829.538 CPU seconds. All 1,622 units depend on both
changed shared verifier modules, so their initial qualifications cannot reuse the
old implementation's evidence. No administrative qualification was submitted.

Nine protected installed normal calls then reused that native proof in 1.359 to
2.126 seconds. The first call missed the two-second target by 0.126 seconds;
the other eight completed within 1.841 seconds. Deep owner calls, children and
source/proof writes were zero; current pins and all eighteen refusal lines stayed
unchanged. This proves reuse in the actual A launch context, not all-target health,
the strict timing target or installed three-context recurrence. Post-install source
and backup changes remain separately recorded without writer attribution.

The next ordinary scheduled HZ cycle completed in 10.074 seconds wall time and
9.651 CPU seconds. Retained journal and monitor-log bounds identify that exact
cycle; its log contains eight deferred stale-MCP notices and no repair or
qualification-failure entry. The proof retains its earlier bytes and modification
time. This is a post-completion observation, not in-process deep-call counting or
client freshness proof. A different later SessionStart lock remains under its
original owner's custody, with no interruption or additional cycle requested.

## Protected-source continuation candidate, 8 December 2026

A stale qualification proof establishes changed inputs, not that every compared
target requires a write. A protected native vendor member can remain selected and
qualify without a backup, mode change or restoration. Unchanged genuine negative
verdicts must remain visible without forcing unrelated repair on every SessionStart.

The source candidate adds one invocation-scoped boundary to the normal incremental
operation. It preserves full selection, physical claimants, existing composition
and inverse checks, complete native operation plans, retry behavior and proof
publication. Write bindings identify exact current source and parent identities;
the caller separately owns the live loader/writer custody decision. A filesystem
snapshot alone is not authority to modify a live shared dependency.

Required protected effects block their coupled preparation and writer group.
Independent admitted groups can still complete. Vendor-client source, managed
stores and credentials remain protected, including aliases and backup/staging
destinations. Normal lock operations, owned inert fixtures and qualified proof
publication are permitted. Native child fixtures use confined reads and writes;
an unqualified helper remains an explicit refusal rather than a production call.

New policy-denied required writes and preparation failures stay pending.
Policy-dependent qualification refusals cannot become reusable native negatives
when permission changes. Genuine
unchanged negative verdicts retain their identities and diagnostics; current or
settled never means every selected target is healthy.

The initial isolated continuation fixture exercises an allowed plugin repair,
fourteen protected native vendor members and thirty-nine retained false verdicts.
It also exercises unchanged reuse and recovery after exact write custody becomes
available. This is an inert full-selected fixture, not execution of the affected
host's 129 changed units. Independent parent review accepted the source correction;
all 208 normal guarded code suites pass, including 23 protection and 10 continuation
checks. The aggregate result retains only the same 206 archived/reference Markdown
findings, and changed documentation passes. Three original failing cases remain
retained: caught preparation refusals, late dependency propagation and dotted
credential names. Real capture, managed-boundary and export plans now have both
complete refusal and permitted-publication fixture coverage. Denied retirement
preserves its selected target and history.

The boundary is explicit and invocation-scoped through
`reapply({ observe: true, protection })`; ordinary installed hooks are unchanged.
New shared verifier code requires native qualification under its own source
identity. A separately authorized installed maintenance boundary and current
loader/writer custody remain outstanding. No historical hook effects, managed
persistence or same-history author continuation are cleared.

The helper correction passed review and all 208 code suites. The aggregate exit 1 retains 206 Markdown findings.
Opened descriptor reads preserve native offsets, consumed stat fields and exact identity/digest custody through existing proof facts.
Read-only Node hardlinks, owned fixture append/internal aliases and parent-staged bridge aliases are qualified without broader child permissions or preload loss.
The final 29 helper, 32 descriptor, 11 native-probe and 12 continuation cases include actual coupled source/backup/additive refusal, publication and reversal.
Writable hardlinks, foreign descriptors, managed artifacts, vendor mutations and shell helpers remain refused. This source is uninstalled; no host retry, timer action or author admission follows.

See [ADR-002](ADR-002-monitor-and-hooks-not-a-daemon.md) and [ADR-016](ADR-016-tests-are-behavioural-and-mutation-tested.md).

- **25 December 2026 · Unloaded owner coverage.** The live-memory monitor may
  perform one explicit, ephemeral read-only probe when a configured owner is
  unloaded. It uses the bound root/provider, `approvalPolicy=never` and
  `sandbox=read-only`, sends no turn, checks the native owner and exact
  readback, then requires a successful unsubscribe receipt. It never resumes
  history, changes the pinned identity, replaces a lead, or enables this path
  by default. Provider, root, sandbox, approval, owner or release mismatches
  remain failures.

- [Framework performance issue #15](https://github.com/sparkling/ruflo-source-patch/issues/15)
- `lib/incremental-health.mjs`, `lib/installed-source-health.mjs`, `lib/cwd/session-start.mjs`
