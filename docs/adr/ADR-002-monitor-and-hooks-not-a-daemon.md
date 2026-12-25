# ADR-002: Keep patches live with a scheduled monitor and session hooks, not a daemon

**Status**: Implemented
**Date**: 2026-07-14
**Updated**: 2026-12-25

**25 December 2026, expected Codex deferral and service health.** A live
Codex reader still prevents the monitor from changing loaded plugin bytes.
That refusal remains visible and the direct `monitor run` command remains
nonzero. The scheduled job now returns `EX_TEMPFAIL` (75) only when the
complete pending set is proven to be the same active-Codex hold. The Linux
user service accepts 75 as `SuccessExitStatus`, so its oneshot service does
not enter `failed` while the timer keeps retrying. Other incomplete,
mixed, malformed or maintenance failures still return 1. This changes the
service health classification only. It does not bypass `requireIdle`, write
plugin files, restart sessions or clear the pending proof.

**Pending, 23 December.** Gene's cache matched both backups. Loaded versions
remain unknown. The simulated reader now holds all four writes or the last three.
Losing a known Core directory allowed two writes to the survivor. Scheduled
composition and fresh protected reapply flag either loss with retained proof.
A disputed upgrade still rewrote the incoming hooks.json at dea3fa1. Hold Core
hooks and manifests across cache versions until declarations agree, then retry
drift. Other plugins proceed. Pause starts on upgrade. Lost pair proof limits detection.
Per-process V8 coverage confirms recovery, maintenance and update checks on four
ticks. Direct refusals remain nonzero. A pure Codex-reader deferral uses 75,
which the Linux oneshot service accepts as expected, while mixed refusals exit
1. Clean runs exit 0 even with a separate update warning.

**4.46.283, shared learning file.** On Beast the direct plugin check
reported four unpatched user learners after the scheduled tests and
composition passed. The other two hosts had already retired this target.
All 12 copies of `learning-store.mjs` had identical bytes. The exact
reader added a helper inside the range used to recognise the native
learner. Direct inspection then rejected the reviewed owner function.

The regression failed with the published learner and our reader. Accept
the reader only after reversing a complete known edit, checking the native
owner boundary and reproducing every byte on reapplication. This leaves
the separate native retirement proof intact. Refuse altered ownership,
partial imports, changed helper code and duplicates. Keep this case in the
hourly suite. No installed Brain code or store needs changing for this fix.

On 23 December 2026 the three hosts matched all 490 library members
and four launch selectors for `032da4f`. All 27 scheduled suites passed
on each host. The Mac also passed the live checks. Before and after
installation the 12 learner files had the same SHA-256 digest. The old
predicate rejected all 12 and the new one verified every copy. Direct
monitor checks passed on the Mac and Beast. Gene's scheduled check at
00:24:45 UTC kept the same 13 files pending for four owners. The protected
files retained their original hashes. No session was restarted.

**4.46.282, exited Codex processes.** On 22 December Gene showed 18
zombies and 31 live readers. The old check kept files pending even for
the 18 exited rows alone. Check status and command at every writer,
including backup creation. Ignore only confirmed zombies. Refuse live or
unknown readers and empty or malformed listings. Never signal clients.
Seven suites verified both regressions, held bytes and idle repair. On
23 December all three hosts verified installed files, selectors and 26
scheduled suites. Gene accepted the exited rows alone and held 13 files
for four owners during live use. The Mac passed the direct monitor check.
Beast identified the separate finding above.

**4.46.281, active Codex readers.** On Gene a refusal to write 13 cached
plugin files put the entire set of 185 owners back in the repair queue.
An isolated test reproduced this with one blocked hook and one unrelated
healthy Brain target. The writer now returns the exact files and owners
for each `RSP_CODEX_BUSY` refusal. Narrow the queue only when these account
for every failure and the independent file checks agree. Keep the full
scope for mixed failures and outstanding maintenance.

Recheck readers on unchanged passes. Count each incomplete file once,
showing both the failed source check and refusal. Preserve the queue
until idle or independent drift triggers qualification. Thirteen suites
verified pending bytes, the count, unrelated drift, idle repair, pristine
backup and empty queue.

On 22 December 2026 all three hosts matched the 490 library files and
four selectors in release `1ded7e4`. The 26 scheduled suites passed on
each. The Mac and Beast also passed direct monitor checks. Gene's first
pass queued four owners for 13 files. At 22:37:09 UTC the same service
observed 13 incomplete files and zero new errors. Each protected file
appeared once in the diagnostics and the file hashes were unchanged.
The service returned 1 as expected. Keep the timer active and require
an idle pass and a fresh client check before declaring the plugins current.

**4.46.277, installed checks.** The replacement check for Brain's modular
CLI built a second fixture without the Ruflo resolver. It failed even after
the ordinary preflight passed. Both now run the same executable proof with
its dependency, path, dispatch and negative checks. The legacy shell keeps
its own fixture. The monitor disables the default disposable npm compile
cache while preserving explicit cache settings.

Beast installs Gemini under a separate user prefix. Only the three
withdrawn Gemini checks now include that physical package and bundle. The
Ruflo root list and explicit root override retain their previous scope.
The separate-prefix regression failed before this change. Twelve focused
suites and three fleet tests passed after the correction. Before rollout,
the probe qualified five Brain shells per machine and each Gemini check
qualified four files on Mac, seven on Gene and four on Beast. Other target
failures and live-reader deferrals still require separate evidence.

**21 December 2026, separate hourly regression.** The Mac job checks existing
sessions on the Mac and Gene. It reads this checkout directly. A saved thread
can outlive its loaded session. Three expired bindings broke four checks because
Strategy supplies both a document search and a memory read.

Prefer the pinned thread. A private project binding can follow a single loaded
interactive root with the same host, exact checkout and model provider. Verify
its identity again before the first tool call. Reject ambiguous or incomplete
inventories, child sessions, mismatches and owner changes between paired checks.
Never resume a session, retry a rejected tool or issue a project prompt.
Legacy targets remain pinned. [ADR-038](ADR-038-live-research-access-through-native-mcp.md)
governs source authority and the separate document check.

The large executable test needs a 257 MiB sparse file. Keep every other suite
at 32 MiB per file. Exclude the two private evidence archives from default
Markdown discovery and retain explicit file checks. Fixture and protocol
deadlines remain in force. The reviewer can finish its turn under the same
single-owner lock and output limit. An overlapping run must fail closed.

The capture fixtures separate queue capacity from lock contention. A test
schedule orders metadata access during bursts, with eight real workers and
two concurrent writes. A separate occupied gate must refuse admission under
the production deadline. Injected directory replacements use an advancing
test clock. Read each waiter snapshot once and verify cleanup before counting
completed work. This does not guarantee admission under live contention.

**21 December 2026, shared Codex baseline.** Adopted the 28 Ruflo plugins
already enabled on both the Mac and Gene. Used the first-install procedure
below for missing hooks. The catalog remained at Ruflo 3.88.0, revision
`9c032d260830b225d9c75e995d664b1a8cdfe625`. The framework stayed at 4.46.275.
The Mac required no changes. Gene received all 23 missing pairs of startup
and pre-tool handlers. Beast registered its existing local catalog, enabled
the 28 cached plugins and received the two missing pairs for MetaHarness
and RuVLLM. Preserve each host's other plugins and explicit opt-outs.

The inventory below uses the suffix of each `ruflo-` plugin ID at the
catalog revision above. The versions record the rollout on 21 December.

| Codex registration | Plugin and installed version | Hooks |
| --- | --- | ---: |
| Core lifecycle | `core` 0.3.1 | 7 |
| Published startup and pre-tool pairs | `adr` 0.5.8, `ddd` 0.3.6, `sparc` 0.3.7 | 6 |
| Skills only in this registry | `swarm` 0.3.8 | 0 |
| Local observer | `testgen` 0.3.5 | 2 |
| Local startup and guard pairs | `agent` 0.4.4, `agentdb` 0.4.14, `aidefence` 0.3.5, `autopilot` 0.3.4 | 8 |
| Local startup and guard pairs | `browser` 0.3.9, `daa` 0.3.5, `docs` 0.3.5, `federation` 0.4.1 | 8 |
| Local startup and guard pairs | `goals` 0.4.7, `graph-intelligence` 0.3.3, `intelligence` 0.6.2, `jujutsu` 0.3.7 | 8 |
| Local startup and guard pairs | `knowledge-graph` 0.3.7, `loop-workers` 0.3.7, `metaharness` 0.5.6, `observability` 0.3.7 | 8 |
| Local startup and guard pairs | `rag-memory` 0.3.9, `ruvector` 0.4.2, `ruvllm` 0.4.2, `rvf` 0.3.8 | 8 |
| Local startup and guard pairs | `security-audit` 0.3.6, `workflows` 0.7.3 | 4 |

Each rehearsal used a disposable Codex home on the destination machine.
Native installation retained each plugin's version and existing bindings.
The shared runtime verified the complete before and after trees. Only
new or changed hook hashes required approval. The scheduled checks found
no pending approvals or catalog drift.

Fresh Codex 0.179.0 readers on the Mac and Gene and 0.178.0 on Beast
agreed across four, five and two project roots respectively. The existing
Mac and Gene control sockets and Gene's additional active RuPro profile
also matched. Compare plugin versions, skill paths, hook keys, events,
matchers and trust. Expect 108 shared skills and 59 trusted Ruflo hooks.
Core supplies seven, ADR, DDD and SPARC supply two each, and the 23 local
exports supply 46. Brain adds 13 separately. Host-specific additions
bring the totals to 84 on the Mac, 82 on Gene and 81 on Beast.

Isolated events against installed handlers on each host verified 26
startups, 26 permitted inputs and 25 synthetic refusals. Testgen counted
both dispatch observations without blocking either. Both Core compaction
commands emitted the same guidance across hosts. Gene retained its existing
Core and ADR implementations. The checks establish a shared configuration
and selected behaviour. Already open workers may retain earlier bindings.
Check their next ordinary event before relying on the new hooks there.

**20 December 2026, first native hook installation.** An always-running
Codex service can prevent the patcher's ordinary idle retry indefinitely.
MetaHarness 0.5.6 and RuVLLM 0.4.2 selected empty native hook lists. Their
historical approvals belonged to earlier versions. Five laptop workspaces
had no bindings for either installed version. The deployment can use a
native first installation after a separate rehearsal of the exact change.

Keep the pinned catalog, plugin identity, version and selector unchanged.
Check for a single physical version, no registered hooks for that plugin,
no pending approvals and a matching baseline. Retain the original tree.
Stage the named export and logging targets outside the active cache.
Test native `plugin/install` from that local source in a disposable profile
with an existing trusted plugin. Check the complete files, settings, new
hook trust and preservation of previous bindings, allowing display order
to change. Stop on ambiguity. Never reinstall a loaded guard this way.

For an operator readback only, supply the measured before and expected
after hashes in a `firstInstalls` Map to `checkSharedRuntime`, keyed by
absolute bundle root. Require the exact native profile, executable, logged
declarations and pristine backups. Recompute the prior directory hash by
reversing just those five files in memory. Confirm the full installed hash
again. Keep an unexpected change visible. Scheduled checks have no such
input. The patch writer, idle guard and native trust checks remain intact.

The 20 December laptop installation preserved the pinned source, enabled
versions and settings. Its launchd review approved four new hashes.
Codex 0.179.0 reported all four trusted in five workspaces in the original
and a fresh server. Existing bindings matched apart from display order.
Both installed handlers passed isolated startup, allow and deny cases.
The monitor verified 138 of 138 export files with no pending repair.
Cold validation took 54.345 s. Claude Fable Max subsequently initialised
in 2.663 s with nine successful hook responses. Existing directory and
bundled memory writer notices are separate. Gene and Beast received the
same framework release without changing plugin enablement or approvals.

**20 December 2026, Brain automatic downgrade.** An older nightly package
can replace the runtime identity and host declarations before Stable Spine
compares the staged payload. The exact-match branch then permits a downgrade.
See [Brain #610](https://github.com/stuinfla/ruvnet-brain/issues/610).

Extend `brain-host-recovery` on the reviewed 5.5.10 active and marketplace
sources. For automatic npm updates on POSIX, resolve the configured latest
version with npm next to the selected npx. Use the shipped semver comparator.
Bind the resolved version for one invocation to avoid a second tag lookup.
An older target, malformed result or unverifiable active identity defers the
update with a visible failure. The guard applies only to automatic updates of
an existing installation. Initial installation, developer coordination,
explicit rollback, GitHub targets and proof packages keep their native paths.

The native scheduler runs an immutable snapshot. Verify all six modules
and use its own `refreshNightlyModules` to re-register the changed source.
Preserve the runner, registration identity, command, environment, channel
and schedule. Monitor both the source and the registered bytes. A newer
qualified installation may record a deferral only after exact boot and
guarded scheduler checks. A successful installer can republish the original
snapshot even while the registry version matches. The monitor now detects
that case independently of registry freshness. When the target is selected,
verify the six module inputs, native scheduler, lock helper, runner and
destination. Acquire the native developer lock and recheck for another
updater. Use the native refresh operation only on the exact 5.5.10
registration. Re-read the registered hashes, currency and visible fields.
Unknown versions, changed files and failed readback remain visible.
No monitor action installs a Brain release.
Retire after upstream demonstrates forward-only automatic selection before
host writes and under the Spine lock, including an exact older staged match.

A rollback to retained code left the runtime pin behind. Use native executable
verification against matching package bytes before host convergence. A lone
`--host-sync-only` flag enters the generic installer in 5.5.10. Avoid it.
A fresh native MCP read proves search readiness separately from hook trust.

**20 December 2026, active Codex readers.** The laptop recognised two more
installed manifests. Neither had its executable bundle. A refusal to touch
loaded code triggered preflight failures across unrelated packages and
requeued 673 files belonging to 182 owners. In 4.46.274 a recognised bundle
with both original declarations can hold just its own files. Record that
it still needs installation. Only an explicit busy refusal before any
write can avoid the broader retry. Preserve the failure in status, recheck
processes on every observation and guard the actual write again. A fixture
verified the refusal, repeat observation, installation after exit and clean
subsequent check. Unknown ownership still blocks composition.

**Deployment on 20 December.** All three hosts ran the same 4.46.274
generation. Gene and Beast used their existing shared runtime checks.
The laptop also ran full maintenance. Its 104 diagnostics fell to eight
for the two outstanding bundles on repeat observation. The first direct
SessionStart in a different npm environment took 55.636 s and retained
both search orders. The next took 1.593 s. Two Claude Fable Max initialisations
with no prompt returned ready in 2.967 s and 2.563 s across a launchd
monitor check. Each reported nine successful hook responses. The schema 6
proof stayed identical. A new context can still incur the first check.

Hook approval is local to each machine. The laptop checks Ruflo and Brain
plugins every minute with launchd. Gene checks enabled user and plugin hooks
each minute with cron. Beast runs the same type of check every two minutes
for Fabric and Oxigraph. Both Linux jobs exclude managed and project hooks.
These checks use the native Codex inventory and versioned settings writes.
Approvals do not establish that already running clients loaded changed code.

**14 December 2026, same-version changes.** A fixed catalog protects version
selection. Workers can still reject a change anywhere in a loaded plugin
directory, even when a new server lists trusted hooks. Historical approvals
showed multiple hashes for the same versions. The writer remains unknown.

Use the same account process check for promotion and framework edits in
managed Codex Ruflo bundles, including backup, mode and additive operations.
Allow unchanged content. Compare physical version directories on each shared
monitor pass, including retained versions and shared profile aliases. Preserve
the previous digest during live drift. A baseline has no authority to approve
code. A process snapshot cannot exclude concurrent starts or external updates.
Keep admissions paused during a planned promotion. Leave refresh of loaded
workers to the owning host and verify the next ordinary hook outcome there.

**14 December 2026, Codex plugin generations.** A running workflow referenced
Core 0.3.0 after another console had selected and approved 0.3.1. The old
directory disappeared. Native version changes and explicit reinstalls both
reproduced eviction in disposable homes on Linux and macOS. A stable local
source kept both paths through ordinary marketplace refresh.
Stage the two selected Git trees directly. A path-filtered archive of the
whole revision still requested an unrelated documentation blob on Linux.

Use the existing monitor to check an opt-in local Ruflo catalog per host.
Stage the official Git files under a full revision, verify each blob, and
bind the tree digest in package maintenance settings. Keep session startup
independent of remote HEAD. Check every managed account without modifying
hook trust or project settings. Stage new revisions separately and promote
only after workflows drain. Partial profile updates require readback before
resuming. Preserve old paths needed by existing sessions. Retire this policy
after native Codex keeps approved hook generations available across refresh
and concurrent-client regression tests pass. See [upstream evidence](https://github.com/openai/codex/issues/31383#issuecomment-7695852642).

**RuPro Claude profiles.** Console and Core have independent launchers.
Console's offline npm default selected a cached CLI with an incompatible
policy helper even though its version matched the global installation.
On explicitly managed hosts, verify the global launchers and policy files
before setting Console's `cli` option and Core's two environment selectors.
Apply this to the user and existing RuPro profile settings on each tick.
Report unsafe or concurrently changed files and continue with other profiles.
Record alternate npm bundle drift even for retained caches. Preserve profile
isolation and leave account selection, plugin enablement and live sessions
alone. New profiles can precede their first tick.

**22 December 2026, shared patch schedules.** Use the existing local scheduler
on every host. Run authorised hook checks every two minutes, shared inventory
and patch composition every five minutes and the 26 protected suites hourly.
The Mac performs composition inline. The first Linux deployment attached
a separate oneshot service. On Beast a later timer activation arrived while
that service still held the mutation lock. From 4.46.276, set
`composeInstalled: true` in the existing Linux shared-only configuration.
The monitor checks inventory and then applies the installed targets before
exiting. The next interval starts after that process settles. Reject a
second composition link. Preserve local cache, updater, approval and daemon
recovery policy. Keep incomplete targets visible in the monitor log.

Testing on Beast exposed two errors in our retirement checks. The synthetic
Brain generation omitted the Ruflo resolver and the current shell's static
dependencies. The stdin check omitted the invocation guard used by each
coordinator. Stage only those known dependencies from each installation
and reject missing, linked or unrecognised members. Observe shell closure
from spawn so an early exit preserves the original diagnostic. The checks
exercise the native shell and both input paths offline. They neither change
Brain's installed runtime nor grant retirement on version alone.

Publish only committed fixture sources with `scripts/patch-fleet.py --apply`
after a tested main push. Verify the immutable archive against the selected
files, retain the previous revision and switch a private link atomically.
Keep the additional live checks and model review on the Mac. Inspect the
actual receipts for each machine. A timer, a successful test fixture and a
clean installed composition each answer a different question.

**23 December 2026, checking an earlier release.** After the Mac advanced
to `3c84bbd`, both servers reported “Fixture release missing” for that
commit. Both retained the approved `v4.46.283` archive. Keep the default
comparison against pushed main. Add a separate read-only
`--verify-release` check for a published ancestor with matching package
identity. Compare installed libraries and native generation checks on all
three hosts. Verify exact Linux archives and receipt revisions. The first
Mac comparison missed a changed library import when the checkout had
already restored it. Five malformed source receipts also passed. Compare
the recorded commit's packaged code, tests and live probe against the tag.
Require a verified Git tree and regular file count for the Mac. Keep the
checkout runner and direct suite checks. All nine installer tests pass.

**23 December 2026, incomplete hourly runs.** In a private fixture the
hourly runner refused a concurrent start. In a separate case it opened
the next log and stopped before producing a receipt. The release check
accepted the previous success in both cases because it listed only
completed reports.

Match the newest log and receipt by run name, start time, revision and
ordered suites. Withhold verification while the owner marker exists or
when the last refused start has no later completed result. Leave the
marker alone. Check the actual owner before drawing conclusions about
its activity. A later matching success restores verification. Nine
installer tests passed. The isolated runner reproduced both failures
before the change and verified both recoveries after it.

Use private disk scratch under `~/.rsp` for short socket paths. The remote
Product extension owns one temporary directory on the data volume per run.
An identical rewrite on Gene left all observable timestamps unchanged in
65 of 80 trials. Set an earlier fixture timestamp before the write, prove
the inode and contents stayed the same, and require the verifier to reject
the observable change. This test makes no claim about invisible rewrites.

**13 December 2026, boot declarations.** Keep the Codex copy of Brain's
hook declarations byte-identical to the vendor release. A normal maintenance
pass changed a previously verified declaration and invalidated a fresh
native probe. Exclude those manifests from the three downstream writers,
retain executable and other host coverage, and compare installed hashes on
every tick. The cached convergence receipt alone cannot establish this.
Include all retirement decisions when invalidating the recurrence check.

**13 December 2026.** Share the host's global CLI through the supported Claude
launcher override and Codex stdio registration. Keep project and user memory
owners separate. Inspect the resolved wrapper, same-version policy bundle,
other configured roots and Brain proof on the existing timer. Compare npm
hourly. Restrict automatic cleanup in shared-only mode to older, unreferenced
Ruflo or patch framework npm extractions. Retain mixed, active, ambiguous and
state-bearing trees. Repair recognized installer and Codex hook regressions
through the existing composer. Require the normal qualified rollout for
new CLI bytes and affected services. Native Brain owns runtime promotion.
**Updated**: 2026-12-08. Hook approval and loaded-session refresh are separate from patch maintenance. The owner-authorized laptop approval job runs every 60 seconds against the shared Codex daemon; its trusted inventory does not cover a separate embedded TUI runtime. A live embedded session retained stale hook declarations despite successful approvals. A supported native UI configuration refresh restored its current inventory and subsequent tool hooks without restarting agents or bypassing trust. Other embedded sessions and future automatic refresh remain unverified; scheduler success must not be reported as their execution recovery.

**Updated**: 2026-12-01. [ADR-040](ADR-040-incremental-patch-health-checks.md) accepts a corrective implementation for the expensive routine health path: exact content checks and changed-owner/dependency-only validation. The scheduled-monitor architecture remains Implemented; that performance correction is not yet implemented or deployed.

23 October 2026 qualification: Codex whole-plugin fingerprints remain host-owned: a native plugin replacement followed by patch reapplication requires review of the final bundle. Unwrapped modified hooks remain visible as pending; command-only trust migration cannot approve a bundle.

20 October 2026 qualification: Explicitly opted-in daily npm/npx maintenance reuses the existing short-lived monitor and mutation lock. Native engine-strict npm updates, online metadata checks, protected native npx-cache removal and cache verification retain receipts; no separate scheduler or resident process is added. Brain-owned assets and live MCP transports remain outside cleanup authority.

Historical 17 August qualification: Hook reconciliation now recognizes exact patch-owned stable-runtime
commands across migrated home prefixes and collapses duplicate marked entries to one hook per event.
**Deciders**: Henrik Pettersen
**Tags**: runtime, monitor, safety

## Context

`npx -y ruflo@latest` fetches a NEW cache directory the moment a version changes, and a `ruflo update` can
land mid-session. A patch applied once is therefore not a patch that stays applied: a fresh, unpatched copy
can be running for hours.

A SessionStart hook alone does not close this. It fires only when a session STARTS, and people leave Claude
Code running for days.

The obvious answer is a resident watcher process. But this package exists partly BECAUSE ruflo daemons
multiply without bound; shipping another long-lived process would be poor taste and worse engineering.

## Decision

No resident process. The OS scheduler (launchd on macOS, cron on Linux) runs a **short-lived** check on an
interval (default 300s). It keeps the installed target set applied and exits. The
original steady-state intent was a few stats and no writes. Current composition
validation has drifted from that cost expectation; ADR-040 replaces the routine
full check with content-hash verification and change-specific deeper checks.

Three surfaces, each with a distinct job:

- **SessionStart hook**: re-apply on session start, and report problems where a human will see them.
- **The monitor tick**: close the mid-session window the hook cannot reach.
- **UserPromptSubmit notifier**: the monitor is detached and cannot reach a running session, so it leaves
  a note; the notifier surfaces it on the next prompt.

Registration is a reconciliation, not an append: copied user settings can carry absolute stable-runtime
paths from another host. Exact `node "<absolute>/.ruflo-source-patch/lib/..."` commands for this package
are owned migration residue and are removed; duplicate marked entries collapse to one current command per
event. Commands outside that finite signature remain untouched.

And the watchdog is itself watched: a heartbeat plus liveness checks, because a dead monitor is
indistinguishable from a healthy system, which is the most dangerous state a watchdog can be in and the one
it cannot report on itself.

Read-only actions observe; mutating actions repair. `status` and `monitor check` never heal on their way to
looking, or the gate could only ever say `ok`.

## Consequences

### Positive

- The mid-session window is closed without adding to the daemon population this package was written to
  bound.
- A tick that dies still proves the scheduler fired, because the heartbeat is written before any work that
  could throw.
- Problems reach a human on the next prompt rather than dying in a log file nobody reads.

### Negative

- Bounded staleness, not zero: a fresh unpatched copy can run for up to one interval.
- A scheduled job is another thing that can be mis-registered; the schedule itself needs a health check.

### Neutral

- The interval is configurable (`RSP_MONITOR_INTERVAL`), clamped to a floor so a 1-second monitor cannot
  hammer the machine.

## 22 December 2026 • Physical files and cancellation timing

In 4.46.278 the CLI health reader uses the same physical file set as
the writer. Two paths to the same file caused a second transformation
and 12 false drift findings on Gene. A package discovery regression
also checks that distinct files remain independent.

On the Mac a fixed delay could cancel the synthetic recall test before
it entered search. A delayed import reproduced the failure. The fixture
now signals entry from the child and the parent verifies that signal
before aborting. Both reader variants passed with the delayed import.
The application timeout and scheduler remain unchanged.

## 23 December 2026 • Test runner edits during a scheduled check

At 10:44 UTC, adding a suite during execution shifted Bash's next read
into a command. The edit reproduced the unmatched quote at line 214
and exit 2 before cleanup. Separate live reads and Product tests passed.

Bash now parses dispatch through cleanup before starting children. The
edit test preserves both success and failure. At 14:01 UTC the runner
loaded an edited logger under the previous commit ID. A fixture reproduced
this. Pin the Mac suite list, runner, imports and live probe to
one committed tree on private disk. Verify regular blobs before and after
execution. All 27 suites passed with a broken local edit. At 14:46 UTC
launchd also verified 1,176 files at `1a68eb1`, 67 Product checks and
five live targets. Linux keeps its separate release directories.

## 23 December 2026 • Temporary file ownership

Both writers could delete or publish another writer's file. Check the unique
stage against the held descriptor, including link count, contents and mode.
Six path and six in-place mutation tests failed before these checks and pass
now. Plugin restoration lost its backup in three late changes. Verify the live
bytes, mode and backup identity before cleanup. Both withdrawn CLI path edits
ignored the expected source. The shared text writer now refuses both races.
Two late-reader cases pass. Protect the maintenance window through rename and
cleanup. A crash can leave files that need separate proof of ownership.

## 25 December 2026 • Empty approval writes caused loaded-session prewarm

The owner-authorized Codex hook approval job previously sent
`config/batchWrite` with `edits: []` and `reloadUserConfig: true` on every
two-minute tick. Codex treated the reload as a live configuration refresh,
which prewarmed retained sessions and their MCP children even when the native
hook inventory was unchanged. This produced a shared host overload on Gene,
with the same older launcher present on Beast and the Mac.

The scheduled reconciler now computes the native trust update set first. It
skips both `config/batchWrite` and the reload when that set is empty. A real
trust change still uses the existing version-checked write and readback path,
including `reloadUserConfig: true`. The regression suite covers unchanged,
changed and disabled inventories. The fleet installer publishes and verifies
the same private script on all three hosts and re-enables the existing
two-minute scheduler only after the corrected bytes are installed.

The rollout does not restart Codex sessions or replay writes. A scheduler
receipt proves the script and schedule, while the next native hook cycle is
needed to measure the live child-count and memory recovery separately.

The reviewed bytes were installed on all three owners on 25 December 2026.
Mac checked 84 hooks. Gene checked 82 hooks in each of its two Codex profiles.
Beast checked 81 hooks. Each profile reported `status=ok`, `approved=0`,
`reloadRequested=false` and no pending hooks. The installed script hash was
`9ba7ebd0aecae68eb0da90f26db005a9abad45df129658e696a541c73d6d2893` on every
host. The Mac launch agent and both Linux crontabs are active at two-minute
intervals.

## Links

- [ADR-003](ADR-003-the-stable-copy-is-the-executable.md)
- `lib/cwd/monitor.mjs`, `lib/cwd/health.mjs`, `lib/cwd/notify.mjs`
