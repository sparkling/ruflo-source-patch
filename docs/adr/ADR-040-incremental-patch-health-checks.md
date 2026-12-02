# ADR-040: Fast hash checks and change-specific patch validation

**Status**: Accepted
**Date**: 2026-12-01
**Updated**: 2026-12-02. Candidate implementation and independent source review
complete; common deployment and installed behavior remain unqualified.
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

## Candidate measurements

The accepted target is at most two seconds for an unchanged local source-health
check on each representative laptop and Linux inventory. Network tag checks and
independently due maintenance have separate costs; this is not a two-second bound
on every scheduled process.

The final source candidate qualified the actual laptop inventory once in 53.95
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
guarded code suites pass; eight preexisting archived Markdown findings remain.

A fresh process using the installed stable library remains required on every
activated owner. A proof made from an administrative source snapshot cannot qualify an
installed module path. The decision remains Accepted until common activation and
that actual installed behavior have been verified.

## Links

- [ADR-002: Scheduled monitor and session hooks](ADR-002-monitor-and-hooks-not-a-daemon.md)
- [ADR-016: Behavioral and mutation tests](ADR-016-tests-are-behavioural-and-mutation-tested.md)
- [Framework performance issue #15](https://github.com/sparkling/ruflo-source-patch/issues/15)
- `lib/plugin-compose.mjs`, `lib/composition-proof.mjs`
- `lib/cwd/monitor.mjs`, `lib/cwd/state.mjs`, `lib/cwd/session-start.mjs`
