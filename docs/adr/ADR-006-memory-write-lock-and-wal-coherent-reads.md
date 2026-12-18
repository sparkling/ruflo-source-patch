# ADR-006: memory: path identity, fail-closed serialization, and WAL refusal

**Status**: Implemented
**Date**: 2026-07-14
**Updated**: 2026-12-18. The 3.88.0 CLI entry missed the npx check because the
selector and the monitor each required 3.87.0. Both use one explicit release
list now. The two published entries and five owner files are byte identical.
Keep all existing digest checks, verify each wrapper against its own CLI and
reject unqualified releases in maintenance. A later release still requires
independent qualification. The retirement condition below remains in force.
Status now follows preflight when verifying owner forwarding. It removes a
sibling policy layout in memory only after reproducing the combined source
exactly. This avoids reporting every paired runtime as modified. The failure
case still counts a pristine or damaged owner contribution as unsatisfied.
Two roots can resolve to the same physical CLI. Preserve alias discovery
while applying each descriptor once per physical file in checks and writes.
The 4.46.270 follow-up applies the same rule inside a CLI descriptor. A
linked project can contribute the same edit as its global package. Compare
entry identities to preserve distinct edits that share the same target file.

**Activation on 18 December 2026.** The published 4.46.270 release at
`3ded423` produced archive SHA-256
`81505314fc4c1b5e28f7d0c4725142a4aa69ce12e335c5d2959e5ec9ecbed04c`.
All three scheduled checks verified the same owner bundle. The global
packages and five project installations passed 610 per-file composition
checks and 120 native dependency loads. Beast's Fabric harness now appears
in the recorded installation roots. The 13 Mac, 19 Gene and two Beast
services retained their bindings after graceful refresh. Fresh 3.88.0 clients
verified a scoped read on each. The restricted Mac user service exposes
no package status command. Its launcher, process change, binding and existing
client read were verified separately. No claim of universal session reload.
The broader checks retained two, twelve and 42 warnings respectively.
Active plugin caches and Brain upgrades remain under native lifecycle control.

**Updated**: 2026-12-13. A nested npx CLI retained the patched 3.87.0 MCP
client while its policy runtime lost the projection callback. The same version
and a healthy hoisted sibling both missed the failure. The writer is unknown.
Verify the five files relative to the executing entry before importing the
stdio client. The runtime digest selects one complete profile, either owner
forwarding alone or forwarding with the anchor patch. This lets normal anchor
removal keep working without consulting stale desired state. Reject unknown,
aliased and mixed members. Keep pristine backup verification at repair time.
The check applies only to patched npx 3.87.0 entries. It cannot protect a
replaced entry or refresh a running client. Retire it when native resolution
verifies this contract or removes the downstream projection dependency.

**Updated**: 2026-12-11. The reviewed owner-policy correction validates the native
projection before reading its authority root. Malformed projections retain the
existing explicit refusal instead of an accidental TypeError; valid authorization,
store bindings and no-fallback behavior are unchanged. Exact preceding client
compositions remain reversible and upgradeable. Focused, acquired-HZ-source inert
and owner regression checks pass. This is a downstream diagnostic correction;
the historical trigger and original-client recovery remain unproved. Release
4.46.254 is installed on both framework hosts. Its exact one-file HZ global CLI
correction is active in all 19 existing HTTP owner services after native refresh
and identity/health verification. The fresh registered HOME identity request
returns the concrete missing/ambiguous binding because no HOME mapping exists;
setup and historical capture effects remain unchanged. The first immediate
post-restart connection failure and later successful reconciliation are retained.

**Subsequent activation, 2026-12-11**: the affected HZ npx installation's two
clients and nested four-member native policy callback composition are repaired.
Exact installed source/backup checks pass. The selected nested CLI is 3.85.6;
the hoisted CLI remains 3.80.7. Normal client exit and same-history resume left
the shared Codex app server running. The original configured `guidance_brain`
request then succeeded once with exact retained arguments and `isError: false`,
returning five domains and twelve implementation steps without the prior
`authority.root` error. This closes the original guidance operation's recovery;
historical captures/effects, other package owners and the HZ global 3.80.12
upgrade remain separate. No migration or goal continuation was executed.

**Later global activation, 2026-12-11**: HZ's global Ruflo/CLI pair now runs
3.85.6 with 621 package manifests, 76 selected source members, native dependencies
and disposable MCP write/read/reopen checks verified. All 19 existing HTTP owners
were restored using unchanged service definitions; native identity, health and
version 3.85.6 pass for each. The supporting Modelling service and EA daemon are
restored, 23 controls are unchanged and locks are absent. Builder's original
Claude session reconnected its selected Ruflo server through the native menu;
the old helper is absent, its new child selects the verified CLI, and the UI
reports RuFlo V3.85.6. No author history or shared Codex server was replaced.
The completed Opus resident and its helper subsequently retired through the
original guarded EOF control, with native/wrapper exit 0 and no pending tools or
resumed model turn. The eleven old Codex Ruflo helpers subsequently retired after
one native release-marker update and MCP reload; eleven replacements select the
current installed generation. Query reports 3.85.6 and returns its exact owner
identity. Its same-history frontend, Astra/max selection and unsent draft are
restored with the goal paused. The shared app server is unchanged; other ten
helpers have physical uptake evidence without repeated operations. Fable's old
helper and four unacknowledged directions remain preserved. Builder's native
AutoMemory preparation separately repairs its missing dependency sidecar without
changing its helper/settings/owner bindings or replaying import/sync. Historical
captures and the remaining package-owner rollout are not declared complete.

**Query project activation, updated 2026-12-11**: the project-local CLI is now
3.85.6 after one native installation. Its 620 dependencies, 47 aliases, 76 selected
source hashes, 15 native dependency loads and exact disposable MCP write/read/
different-process reopen pass. Actual composition patches 58 files; the second
pass changes none. Sixteen controls are unchanged and both locks are absent.
Our private fixture's directory-derived lock name caused the original final
guard refusal; native metadata stayed unchanged and only unexecuted stages
continued after review. The alias-schema correction also preceded execution.
The existing Query HTTP owner selects the previously activated global CLI;
its global Codex helper is now refreshed as described above, with the original
draft and history preserved.
No production-store or historical capture recovery is claimed.

**Mixed npx activation, 2026-12-11**: one HZ cache owner now runs Ruflo/CLI
3.86.0 with its native recipe and AIDefence 3.2.2 preserved. All 622 dependencies,
45 aliases, 77 selected source hashes, 71 pristine backups and 15 native loads
verify. Actual composition patches 58 files; the second pass changes none.
New installed MCP clients pass exact full-value write/read and a separate-process
reopen, then exit. Fifteen controls are unchanged and both locks are absent.
No selected resident consumer or service existed at the observed checks. The
private deleted-mapping collector correction passed 11 cases before the single
installation. Two optional-peer constraints remain; this does not qualify other
loaded clients, production captures or monitor restoration.

**Additional npx CLI activation, 2026-12-11**: a separate CLI-only cache now
runs 3.86.0 while preserving its explicit RuVector 0.3.29 dependency and recipe.
One installation verifies 643 dependencies, 53 aliases, 76 selected source hashes,
70 pristine backups and 15 native loads. Actual composition patches 57 files;
the second pass changes none. Full typed write/read and different-process reopen
pass with cache misses, then all three test clients close. Fifteen controls are
unchanged and both locks are absent. No selected resident consumer or service
was observed; two optional-peer constraints and unrelated owner work remain.

**Retained migration-runtime activation, 2026-12-11**: the configured 3.71.4
runtime now runs Ruflo/CLI 3.86.0 on its original Node 24.14.1. One native
installation verifies 602 dependencies, 42 aliases, 77 source hashes, 69 pristine
backups and 15 native loads. Composition patches 59 files; the second pass changes
none. The configured wrapper and installed native MCP clients report 3.86.0;
complete typed write/read and different-process reopen pass before client closure.
All 53 controls, including 27 worktree selectors and dispatcher/migration records,
are unchanged. Both locks are absent and rollback archives match on both hosts.
No selected resident client or service was observed; existing selectors remain
registered. Three optional-peer constraints remain. This does not qualify
historical captures, other loaded owners or ordinary monitor restoration.

**Mac global-owner release follow-up, 2026-12-11**: both original Node
24.22.0 and 24.14.1 prefixes now run Ruflo/CLI 3.86.0 after one native offline
install and SQLite rebuild each. Each owner verifies 622 manifests, 76 source
hashes, 67 pristine backups and 15 native loads. All eight stages pass; actual
composition is 58 patched/nine unchanged, then zero/67. Complete typed
write/read/different-process reopen passes before all test clients close.
The stored synthetic 3.85.6 label is test content; actual wrappers and servers
report 3.86.0. Eleven controls and eight aliases/absences per owner reconcile;
locks are absent and no selected resident client was observed. The 24.14.1
owner then ran its normal repository command hook. Connected native MCP exact
retrieval returns the entire successful command receipt with a cache miss,
without replay; the hook process PID/exit were not directly observed. Existing
optional-peer constraints, other owners, historical captures and monitor limits
remain separate.

**Mac project-owner release follow-up, 2026-12-11**: AI strategy and the
source-patch repository now run CLI 3.87.0 with bundled MCP 3.1.9. Each native
installation passes nine stages, 622 exact graph rows, 76 source hashes,
67 pristine backups, 44 aliases and 15 native loads. Actual composition is
57 patched/ten unchanged, then zero/67. Installed native MCP servers report
3.87.0/408 tools; complete typed cache-miss read and different-process reopen
pass before all six test clients close. Upstream's read-counter behavior remains
unchanged. No selected resident client was observed. AI strategy's named controls
and routes stay exact. The repository transaction also finished with exact
controls, but five framework/client controls and six additional rows changed
afterward. The original readback refusal and unknown writer attribution are
retained; separate observation verifies installed sources without resetting
controls or repeating installation. Both locks are absent. This accepts those
two installed owners, not historical captures, unrelated loaded clients or
ordinary monitor restoration.

**Mac configured npx client follow-up, 2026-12-11**: the existing recipe now
selects Ruflo/CLI 3.87.0. No reinstall was needed: the current 623-package graph
and all 77 composed sources were already present at rollback acquisition.
Native SQLite rebuild and seven stages pass; 45 aliases, 68 pristine backups,
15 dependency loads and full typed cache-miss read/different-process reopen
verify. Both composition passes report zero changed/68 unchanged. The earlier
57-correction estimate is preserved as an earlier observation, not attributed
writes. The intervening source writer remains unknown.

One native Codex disable/reload retired the old selected helper; one restore
reinstated the exact original registration and connected a fresh Node 24.14.1
helper reporting 3.87.0. The shared Codex server stayed unchanged. All disposable
clients closed and both locks are absent. Pre-write control refusals led to
reconciliation of diagnostic timestamps and an actually reloaded five-minute
monitor. Its exact idle job was stopped once, preserving its configuration;
the rearming actor is unknown and the existing maintenance hold remains.
Eight unrelated script blocks and two optional-peer constraints remain. This
qualifies the configured client and installed sources; separate HTTP owners,
historical captures and ordinary monitor restoration retain their own checks.

**Mac memory-service release follow-up, 2026-12-11**: the separate global
Node 24.22.0 installation now runs Ruflo/CLI 3.87.0. One native installation
passes eight stages, 622 graph rows, 76 source hashes, 67 pristine backups and
15 native loads. Actual composition is 58 patched/nine unchanged, then zero/67.
Complete typed cache-miss read and different-process reopen pass before all
three disposable clients exit. All ten original service definitions restart
with new processes and exact owner identities; native service health passes.
Nine package-version interfaces report 3.87.0. The restricted user owner retains
its distinct 3.0.0 implementation label; exact executable/source binding and a
successful full lesson read through the existing user MCP connection establish
uptake. The existing project connection also returns the correct identity and
3.87.0 status. OPDA's aggregate unhealthy/swarm 0.4 result matches the retained
pre-upgrade result; no project-state or historical capture recovery is claimed.
All 22 controls and eight alias/absence records reconcile, with both locks absent.
The supplemental RVF fixture's repository-resolution mistake is retained;
its corrected nested-owner native test passes. Ordinary monitor restoration and
other package owners remain separate.

**Fabric release follow-up, 2026-12-11**: the coding-harness owner now runs
CLI 3.87.0/bundled MCP 3.1.9. The original administration selected the wrong native
cache and npm returned `ENOTCACHED` after manifest/lock preparation. Complete
107,171-entry reconciliation found unchanged package bodies/versions and aliases,
with six directory/link timestamp-only effects; both locks released. Selecting
the exact previously qualified native cache allowed only the eight unexecuted
stages to complete, without repeating metadata preparation or rolling back.
All 662 package manifests, 77 selected source hashes, 71 pristine backups,
51 aliases, 13 controls and 13 native dependency loads verify. Composition is
57 patched/12 unchanged, then zero/69. Exact full typed cache-miss read and
separate-process reopen pass; all three disposable clients close. No selected
resident service/client existed at the bounded checks, so no service restart or
production-client activation is claimed. Dormant linked trees, optional-peer
constraints, eight blocked unrelated install scripts and historical effects
remain preserved. Fabric consumed all three outcome receipts; its pause remains.

**Query release follow-up, 2026-12-11**: the project-local CLI now runs
3.87.0/bundled MCP 3.1.9 after one native install and seven successful stages.
All 620 package manifests, 47 aliases, 76 source hashes, 70 pristine backups,
16 controls and 15 native dependency loads verify. Composition is 57 patched/
11 unchanged, then zero/68. Complete typed cache-miss reads pass in two separate
native processes; all three disposable clients close and both locks are absent.
Two copied-path qualification refusals were corrected privately before installed
work. No local-package resident client/service was observed. Query's existing
HTTP owner and stdio helper use the separate global CLI and were preserved;
its later 3.87.0 upgrade remains distinct. Original history, goal, draft, production
stores and optional-peer limits are unchanged; historical capture recovery is
not claimed.

**Hetzner global release, 11 December 2026**

The global CLI advanced to 3.87.0. One npm installation and the native
model-cache restore succeeded. The first comparison included a temporary
build permission in the expected manifest. The installed manifest matched
the pristine package and the private installation after that permission
expired. The remaining checks passed without repeating npm installation.

Composition changed 58 files and kept ten unchanged. A second comparison
changed zero of 68. Checks covered 620 packages, 76 source hashes, 68 backups,
23 controls, four aliases, eight model-cache files and 15 native dependency
loads. Separate disposable clients verified exact typed reads after reopen.
All 19 HTTP owners reported healthy on 3.87.0. The original 20 systemd units
and the separate EA daemon returned to service. All eleven Codex helpers
refreshed with the shared server still running. Query returned the expected
owner identity through its configured connection.

The user authorized closing the interactive Builder Claude session. Its old
helper and Claude both exited. A replacement Claude connection has yet to
be tested. Fable retains four unacknowledged directions and its original
helper. The ordinary monitor remains inactive.

**Earlier update**: 2026-11-09. Owner forwarding preserves bounded native plain-text
validation errors (source-patch #10), retaining refusal/no-replay semantics and
withholding unknown object or malformed JSON-like payloads. Activation is verified
separately from source installation; historical lifecycle effects remain unclaimed.
The exact native 3.74 store anchor retains metadata in both presentations; no
package upgrade or new storage implementation is introduced.
Release 4.46.181 verifies all 365 artifact files in three prefixes and 126 owner
source surfaces across Mac/HZ. Fresh native before/after proof preserves the
specific validation refusal and the complete successful value; original clients
and lifecycle writes remain untouched. Focused tests pass; two full-suite failures
also reproduce on unchanged main, and seven private-evidence lint findings remain.
The named `ruflo-tier-value-schema` target (#4892) exposes the effective native
nonempty/10,000 UTF-16-unit value limit and corrects the contradictory “100KB”
empty-value diagnostic. Exact native guard/validator qualification is required;
storage, supersedes effects, source values and all runtime limits stay unchanged.
Release 4.46.182 verifies 367 package files in each of three prefixes and fourteen
installed tool-source copies. Fresh native metadata on Mac/HZ exposes the bound;
existing client caches and historical writes are not declared recovered. Native
handler fixtures prove exact value forwarding and no bridge effects on refusal.
Retire this overlay when pristine native schemas and diagnostics pass the same
boundary and no-write-on-refusal proof; installation alone is not client activation.
2026-11-04. Release 4.46.136 qualifies CLI 3.71.2's native pagination
and reuses the existing schema/error guard around its unchanged SQL and arguments.
Native shadowed-rowid pages can silently lose or overselect rows, so the target
cannot fully retire. Older source compatibility remains intact; disposable
native/sql.js fixtures cover both query generations, exact fields, full static
enumeration and non-capability errors. The full suite passes with normal 3.71.2
discovery, as do focused 3.71.0/3.71.1 cases. All 322 artifact files are verified
in both Mac prefixes and HZ's global prefix. Eight Mac and sixteen HZ pagination
files qualify, both monitors pass, and a bounded actual MCP offset-page read
passes. Only two Mac 3.71.2 source files changed; active owners retain identical
qualified 3.71.1 query bytes and required no additional restart. Residual upstream
schema behavior is reported on Ruflo #4686; no full retirement is claimed.
Release 4.46.135 corrects shared persistent HTTP-session
recovery: an authenticated matching-request absence receipt proves pre-dispatch
refusal and permits one fresh handshake under unchanged configured authority.
Concurrent callers share the replacement; native identity, policy and auth are
rechecked. Principal mismatch, unqualified 404, authorization refusal and unknown
execution never permit replay. Native expiry/restart and twelve-call concurrency
tests pass. The immutable 4.46.135 package is byte-verified in both Mac prefixes
and HZ's global prefix. Five research-project owners per host plus this Mac
repository owner were gracefully refreshed, with successful native host reloads.
All 16 Mac and 32 HZ session source files qualify. A retained verification client
using the affected HZ project's exact CLI 3.71.0 runtime completed its first scan
after owner replacement on the same stdio process, without a harness retry.
The original child-agent connection remains unexercised: the native host refuses
direct tool input into multi-agent child threads. The preserved scan returned
`safe: false`, so no research admission or author resumption is implied.
The complete suite passes with qualified CLI 3.71.1. Default discovery's unrelated
CLI 3.71.2 pagination anchor failure reproduces on released 4.46.134; it is also
the sole Mac monitor drift at activation. HZ monitoring passes. Source-connector
refresh and source-specific read proof are separate activation responsibilities.
Correct the separate downstream one-call cleanup race: after a
received response, native server completion owns session retirement; the client
closes its transport without a redundant release notification. Explicit cleanup
for unfinished handshakes and persistent/legacy sessions remains, as does
uncertain-operation protection. Its interleaving and exact released migration
regressions pass.
2026-11-03. Release 4.46.116 proves the exact historical timeout
composition during installation; unknown edits still refuse.
2026-11-03. Release 4.46.115 adds negotiated one-call lifecycle
retirement on native handler completion, plus bounded abandoned-handshake expiry.
Persistent callers, in-flight operations and unknown-write outcomes remain intact.
The reviewed HZ 20-second recall profile is retained in the shared patch target;
Codex SessionEnd limits remain native. Actual killed-client and lost-response tests
extend the prior happy-path session qualification.
2026-11-03. Release 4.46.114 reuses fully authenticated anchor bytes
within the native locked transaction, verifying a single-use SHA-256 digest before
atomic publication. Full initial authentication, native format/fallback, receipts
and uncertain-write recovery remain intact. Admission scans now retry normal
owner-retirement ENOENT within their existing bound. All 10 Mac and 15 HZ native
owners activated 4.46.113; reported-project fresh Stop/checkpoint checks pass.
2026-11-03. Owner requested temporary larger finite budgets while
latency is diagnosed: recall 10s, capture 30s, policy-lock acquisition 15s;
native checks and SessionEnd host caps remain authoritative (release 4.46.113).
2026-11-03. Release 4.46.112 adds bounded private phase/lock-owner
diagnostics to native policy transactions; authorization, deadlines and storage
remain unchanged. All owner HTTP tool authorizations now share its per-root
queue; previously non-memory hooks bypassed it and could contend with memory
authorization in the same process. Cross-process contention remains under investigation.
2026-11-03. Release 4.46.111 parses complete bounded anchor lines
with native JSON.parse, preserving the streaming fallback and all hash checks;
policy batches yield to HTTP work between native transactions.
2026-11-03. Release 4.46.110 serializes native owner memory
authorization per policy root, including writes, to prevent overlapping batches
from contending with their own policy lock. Each native decision and receipt is
retained. Monitor inspection verifies the exact composed write guard.
2026-11-03. Release 4.46.109 preserves originating caller policy and
batches concurrent read authorization with individual native receipts; negotiated
protocol controls remove downstream overhead without changing hook deadlines.
Historical incident reconstruction is not a release gate.
2026-11-03. Native owner routing is active on both hosts; full fleet
convergence remains incomplete. Release 4.46.108 adds native completed-client
session retirement for Ruflo #4674, with Mac/Linux 105-client concurrent proof.
Uncertain writes and unrelated sessions remain untouched; capacity and expiry stay native.
2026-11-03. Reject conflicting explicit MCP paths before dispatch;
the former downstream binding silently substituted its configured store. Matching
and omitted paths retain their authority, and historical overlays upgrade from
their preserved pristine source. This correction does not resolve #4654.
2026-11-03. Matched pristine/current-patch and same/different-directory
controls distinguish the 3.71 native failure from our withdrawn vector-path policy.
That older policy remained loaded in five processes despite clean installed source;
native owner refreshes now retire those handles, with exact record/inventory checks
and all former index files preserved. The old 3.66 shared-directory success uses
native RVF fallback and is not shared RuVector ownership proof. Upgrade remains held.
2026-11-03. Requalified published Ruflo 3.71.0 without downstream
patches: a persistent native RuVector owner still prevents a second process from
opening the same store. The first owner and a later fresh process read the exact
record successfully; the concurrent contender fails. This is the separate native
ownership defect tracked by Ruflo #4654, not evidence to restore our withdrawn
vector-path policy. Production upgrade remains held until a compatible native
owner/client path is qualified. Current working runtimes and managed data are preserved.
2026-11-02. Withdraw the downstream AgentDB vector-storage path policy:
its forced shared companion caused concurrent-owner lock failures. Restore only
exactly proven old source compositions; preserve all indexes and retain upstream
storage defaults, including newer explicit-path implementations. This is a
withdrawal of our incorrect policy, not a claim that upstream provides shared ANN ownership.
The dependent capture/recall adapters and both HZ checkpoint overrides are withdrawn;
full native registry initialization is restored. Retain only the independent
retrieve-error propagation fix. Concurrent native owner/CLI store, exact readback
and ordinary search passed on an isolated store before deployment.
2026-10-31. Shared user memory uses the native authenticated
loopback HTTP transport, one owner per host; project stores retain their own
bindings. Concurrent HZ inventory, exact retrieval and search passed without
sidecar manipulation. Per-process path identity does not coordinate exclusive
RuVector companions across processes.
2026-10-19. Restore upstream's separate default AgentDB owner, retain explicit
source/user bindings, qualify native-only recovery snapshots and report global alias clients.
Explicit retained-graph reads and encryption checks also honor the selected file
(#4291); synthetic fresh-MCP checks verify source isolation and refusal behavior.
2026-10-18. Implicit native controllers now honour the configured canonical store;
the legacy encrypted sql.js exception cannot silently override an explicit native binding.
2026-10-10. Raw WAL refusal checks both the supplied path and its canonical symlink
target; unresolved existing aliases are refused (source-patch #7). This corrects a guard bypass,
not database recovery.
2026-10-04. Native auxiliary handles resolve the actual AgentDB SQLite dependency
(#3693); fallback pattern receipts require successful storage and exact readback (#3691).
2026-09-21. MCP memory operations now carry the configured `CLAUDE_FLOW_DB_PATH`
through to the existing memory API (#2105/#3196); initialization alone previously honored it.
2026-09-15. Ruflo 3.41.2+ keys registry instances by `path.resolve()` natively (#3196)
but still latches availability and failure reason process-wide and splits symlink aliases; the
`memory/path-keyed-bridge-maps` entry applies the same canonical state to that shape. 2026-08-31. Exact published Ruflo 3.38.12 routes ordinary sql.js mutators and native
purge through shared `withMemoryDbLock()`, delivering the basic #2878 lost-update baseline. Ruflo
3.38.20 still caches one process-global native registry despite accepting an explicit database path
(#3143). The local target keys that state by canonical database identity and retains its stronger
outer bridge/fallback serialization, fail-closed token/inode ownership, no mtime-only lock theft,
raw WAL-sidecar refusal, integrity gate, and stale-writer enforcement. Closed #2621 remains the
historical lost-update report.
**Deciders**: Henrik Pettersen
**Tags**: patch-target, durability, data-loss

## Context

`.swarm/memory.db` silently drops writes. Ruflo's fallback memory functions perform a whole-file
read-modify-write (`sql.js` export followed by atomic rename). Two processes can each read image
v1 and each publish a valid image v2; the second rename clobbers the first. Atomic publication
prevents a torn file but cannot prevent this lost update.

The clean 3.33.0 reproducer forced the documented fallback with
`CLAUDE_FLOW_DISABLE_BRIDGE=1`: all 12 `storeEntry` calls returned success, only 2 rows remained,
and `integrity_check` still passed. That historical implementation used `withMemoryDbLock()` only
for purge. Ruflo 3.38.12 now makes the ordinary sql.js writers participate too, so the local overlay
is no longer the first or only serialization layer.

There is a separate engine-boundary hazard. The AgentDB bridge uses native SQLite in WAL mode;
the fallback reads and replaces the main file as a complete image. `sql.js` cannot see frames in
`-wal`. Reading that main file while a native holder is attached can therefore produce a stale
image and replacing it can detach or mispair the holder's WAL. A helper must not "repair" that
state by checkpointing or removing another connection's sidecars.

There is also a separate identity hazard inside the native bridge. `getRegistry(dbPath)` accepts an
explicit project or user database, but Ruflo 3.38.20 caches one module-global promise, instance,
availability state, and failure reason. The first database opened wins for the process. Project-first
made a later user request return no user rows; user-first made a later project request return all 212
user rows, including a user-only key. That is an authority-boundary failure, not a WAL or search
quality failure.

## Decision

### Route concurrent callers through the native owner

Ruflo 3.71's native persistent RuVector index permits one process owner. The
issue-backed `ruflo-memory-owner` target routes explicitly configured CLI and stdio
clients through the native authenticated HTTP server and SDK. It preserves the
existing project controller registry, ordinary store paths, retained-graph roles,
immutable write predicates and canonical public/CLI output. Native daemon trajectory
embeddings use the same public boundary; workers and their configured lifetime remain
unchanged. No database migration, new
storage adapter, Brain hook replacement or alternate vector path is introduced.

Owner identity is checked before dispatch. Bindings, private credentials and literal
loopback endpoints are validated; missing authority and uncertain write outcomes
refuse without fallback or replay. Routed initialization is an explicit administrative
refusal. Public forwarding wraps existing export guards, avoiding a client-held lock
while the native owner writes. Actual daemon trajectory and enabled harness tests
prove no managed database/index opens in the worker. Both hosts passed disposable
real CLI/stdio/HTTP tests including distinct graph roles and final public-boundary
composition;
production rollout is in progress. Completed SDK sessions use explicit UUID-bound
retirement at the next valid native initialization (#4674); native session capacity,
expiry and uncertain in-flight execution remain unchanged. This is not the broader
request-local authority repair proposed by upstream PR #3268. Retire on equivalent upstream behavioral proof, not
on a diagnostic change or issue closure alone. See Ruflo #4654 and the README's
3 November qualification for evidence and deployment status.

### Preserve the configured MCP store

The `memory/mcp-configured-store` entry binds the existing MCP memory API functions to
`resolveDbPath(CLAUDE_FLOW_DB_PATH)` when that environment setting is nonempty. Without it,
project behavior is unchanged. The same path reaches initialization, list, retrieval, search,
store and delete; callers cannot override a configured connection's store. An explicit
conflicting path now refuses before native dispatch instead of silently selecting another
store. Matching normalized paths and omitted paths retain the configured identity. No new database
driver is introduced. Initialization status uses the same explicit path. Explicit-store
connections disable legacy migration so project entries cannot leak into shared memory.
Existing bridge, locking and WAL refusal remain authoritative.

Retire this entry only when the native MCP handlers pass the configured identity through all
six operations, refuses a conflicting explicit caller path, and a two-store test proves that project and user results stay separate.
`test/memory-mcp-path.mjs` checks that handoff and the pristine missing-path failure.

### Key native bridge state by canonical database identity

The `memory/controller-configured-store` entry retires on upstream's independent
controller resolution. `CLAUDE_FLOW_DB_PATH` binds ordinary MCP memory operations;
implicit trajectory, ReasoningBank, graph and hierarchy controllers derive their
`agentdb-memory.db` sibling independently. Explicit public bridge `dbPath` arguments
remain database authority boundaries. This removes both the one-file default and
the explicit environment override introduced downstream. Exact historical
composition proof withdraws both known revisions, including shared-file upgrades;
it must never reinstall them during a later monitor cycle.

The native probe covers ordinary path overrides, both encryption settings,
nondefault memory roots and the in-memory sentinel. No database is moved, merged
or deleted by installation. Existing combined stores and aliases require a
separately verified migration and fresh host processes; code installation must
not claim that migration happened. The owner authorized a bounded native SQLite
migration exception for this bugfix on 2026-10-19; ordinary operations continue
through their native interfaces.

Pattern get/delete validates the intended native operation's canonical path and
actual registry, independently of the CLI/sql.js filename. Its guards must not
turn a legitimate two-store default into `native-registry-resolver-mismatch`.

`memory/native-online-backup` and its command entry provide explicit
`memory backup --native-only` recovery (#4287). Native-only failures return a
refusal before any image-copy fallback; successful online snapshots include their
method. The backup uses the existing shared SQLite owner. The default encrypted
compatibility route is preserved. Retirement requires equivalent upstream native
failure refusal, receipt and CLI-forwarding behavior; ordinary JSON exports do
not establish complete vector/controller preservation.

Replace the process-global registry lifecycle with a map keyed by `path.resolve(dbPath)` and the
`realpath` of an existing file or existing parent. Each database owns its initialization promise, registry instance,
availability state, failure reason, and shutdown lifecycle. Relative, absolute, and symlink aliases
of one existing store therefore share one state, while the user store and every project store remain
independent.

First initialization is queued because upstream temporarily replaces process-global `console.log`
while `ControllerRegistry` starts. Once initialized, operations on independent registries remain
concurrent. A failed A initialization cannot disable B. `shutdownBridge(path)` closes only that
canonical store; `shutdownBridge()` closes every unique registry exactly once.

### Serialize every exported writer, and fail closed

Inject one outer `<db>.rsp-lock` protocol around `initializeMemoryDatabase`, `storeEntry`, `getEntry`,
`deleteEntry`, `applyTemporalDecay`, `ensureSchemaColumns`, and native `purgeNamespace`.

- `O_EXCL` creation provides cross-process exclusion across the complete read-modify-write.
- `AsyncLocalStorage` makes a genuinely nested call reentrant without treating unrelated sibling
  Promise chains in the same process as owners. Reentry also verifies that the inherited claim is
  still active, so a detached continuation cannot reuse permission after its ancestor releases.
- An unresolved path, filesystem error, or five-second timeout throws
  `RSP_MEMORY_LOCK_UNAVAILABLE` before the operation runs. An unavailable lock never becomes an
  acknowledged unlocked mutation.
- Each claim records a unique token. Release verifies both the open file's inode and its token,
  so a late cleanup cannot unlink another writer's successor claim.
- The patch deliberately does not steal a lock by age. Age is not proof that a large write died,
  and filesystem unlink is not compare-and-delete. A hard crash may leave a lock that requires
  guarded recovery under ADR-023: positive proof that the recorded owner exited, unchanged
  identity and contents, and preservation of the abandoned claim as evidence. Ambiguity refuses recovery.

The EOF wrapper serializes both native bridge and fallback paths so they cannot race each other,
but the image-safety checks below run only when Ruflo actually crosses its raw `fs-secure` boundary.
A successful transactional AgentDB bridge call is not falsely rejected as a whole-image rewrite.
Ruflo's native `<db>.lock` remains nested and byte-for-byte upstream-owned. It coordinates patched
and unpatched current writers; the outer lock adds the stronger ownership and failure semantics that
native 3.38.12 does not yet provide.

### Use one native SQLite library identity

`ruflo-sqlite-owner` resolves `better-sqlite3` through the actual
`@claude-flow/memory` → `agentdb` dependency owner. The graph writer, bridge attestation,
and native repair/recovery constructor sites use that same library. Auxiliary handles remain
separately owned and close only themselves; no registry handle is borrowed and closed.
Missing authoritative dependencies fail through the existing error paths.

Ruflo 3.51.1 can load CLI SQLite 12.11.1 and nested AgentDB SQLite 11.10.0 in one process.
The executable regression reproduces detached WAL/SHM after the original graph writer closes
against an independently held AgentDB handle. With shared library identity, repeated graph
release preserves the holder's sidecar identity, existing records and integrity. This test uses
an isolated synthetic database; the patch performs no database or sidecar repair.

### Acknowledge fallback patterns only after exact readback

`ruflo-pattern-receipt` preserves unsuccessful native bridge writes before their wrapper can
rewrite them as success, and checks the registry-null
fallback's `storeEntry` result. Only an explicit successful store followed by successful exact
`getEntry` readback of the same key, singular `pattern` namespace and serialized content may
return a verified receipt. A failed or ambiguous store cannot be rescued by an older matching
record. Healthy native ReasoningBank behavior remains unchanged.

Both targets retire only after executable tests prove the installed upstream behavior; versions
and issue closure alone are insufficient.

### Refuse raw access while WAL sidecars exist

At `readFileMaybeEncrypted` and `writeFileAtomic`, fail with
`RSP_UNSAFE_WAL_SIDECARS` whenever the target is a `.db` and either `-wal` or `-shm` exists.
Sidecar presence is the signal, including a zero-byte WAL held by a live connection. A stat error
also fails closed because absence could not be proven.

The patch never checkpoints, truncates, unlinks, renames, or otherwise mutates another
connection's WAL state. `initializeMemoryDatabase({force:true})` is checked before upstream
unlinks the main database, and `checkMemoryInitialization` is guarded outside its catch block so
a live WAL cannot be misreported as an ordinary "not initialized" result.

This is the narrow policy from #2735 applied at the actual whole-image boundary. The upstream
per-function gates remain useful, but the boundary also covers `ensureSchemaColumns`,
`applyTemporalDecay`, purge fallback, and any future caller of the shared helpers.

## Explicit auxiliary ownership: 30 October 2026

Ruflo 3.65.0's primary bridge write accepts an explicit database, but the following
`addToHNSWIndex` call and its `bridgeAddEmbedding` delegate omitted that identity.
The delegate performs another native SQL upsert; it does not construct HNSW.
Thus an otherwise correctly targeted write could copy a full record to the ambient
native store. Brain's scratch cwd made that copy vulnerable to unrelated cleanup.

The existing memory target forwards the optional path through ordinary and pattern
auxiliary calls. Explicit requests never fall back to the unscoped HNSW singleton
or mutate its key/namespace entries during store, delete or purge. A failed auxiliary
sync leaves the committed primary receipt intact and does not replay the primary write.
Calls without a path retain native behavior; native controller initialization keeps
its independent default. No data migration, merge or cleanup follows from installing
this source correction. Source fixtures must reproduce the wrong-store copy before
patching and test explicit failure, native/raw writes, delete/purge, implicit defaults
and sibling patch composition afterwards. Related upstream issue: [#3196](https://github.com/ruvnet/ruflo/issues/3196).

## Consequences

### Positive

- Concurrent cross-process and same-process sibling writes serialize; the executable regression
  keeps all 80/80 cross-process updates and 40/40 sibling updates.
- An explicit project or user path remains authoritative in either call order; a first-opened store
  cannot capture later requests in the same MCP process.
- Availability, degraded-path diagnostics, and shutdown are scoped to the database that owns them.
- Lock acquisition failure aborts before the callback, so failure cannot look like success.
- A raw fallback cannot read or replace the main database while native WAL state exists.
- The patch no longer mutates a live database merely because a helper attempted a read.
- Native purge and ordinary sql.js writers now share the upstream protocol. The executable retirement
  probe for #2666 accepts that complete native set without requiring local `.rsp-lock` bytes.

### Negative

- A lock adds latency to every exported memory operation.
- A process killed without running its exit cleanup can leave `<db>.rsp-lock`. Guarded recovery must
  prove the recorded owner exited and preserve the unchanged claim; it refuses ambiguous owners.
- Fallback access is unavailable while a native connection keeps WAL sidecars present. The native
  bridge must succeed, or the holder must close before retrying.
- One process can now hold several native registries. Their resources remain live until a scoped or
  all-registry shutdown; initialization is deliberately serialized around upstream's global logger.

### Neutral

- Upstream's `<db>.lock` remains nested and is left byte-for-byte intact. It now covers ordinary
  sql.js writers as well as purge, but still uses mtime-based stale takeover and lacks this target's
  token/inode-safe release and outer bridge/fallback boundary.
- The historical #2621 evidence remains relevant. #2878 now establishes the native serialization
  baseline; the local target tracks the stronger fail-closed durability policy above.

## Links

- Upstream: [#2878](https://github.com/ruvnet/ruflo/issues/2878),
  [#3143](https://github.com/ruvnet/ruflo/issues/3143),
  [#2735](https://github.com/ruvnet/ruflo/issues/2735),
  [#2621](https://github.com/ruvnet/ruflo/issues/2621),
  [#2584](https://github.com/ruvnet/ruflo/issues/2584)
- `lib/cwd/patch-library.mjs` (`bridgeRegistryMap`, `memLock`, `walRefusal`, `integrityGate` fragments)
- `test/memory-bridge-paths.mjs` (first-open defect, two-store identity, aliases, diagnostics, shutdown)
- `test/concurrency.mjs` (cross-process, sibling, reentrancy, fail-closed, ownership, WAL tests)
