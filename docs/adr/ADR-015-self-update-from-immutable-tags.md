# ADR-015: Self-update from immutable tags, on the monitor tick

**Status**: accepted
**Date**: 2026-07-14
**Updated**: 2026-12-11. Correct the next-tick-only claim for deferred imports; the generation-consistent
publisher in ADR-003 passed source review and all 210 code suites across two disjoint runs. Completed-sync identity,
equal-tag adoption and partial-failure reporting from framework #14 remain required. Add the reusable
committed-artifact operator release command; its ten focused fixture groups pass. HZ framework 4.46.251
publication and independent package/generation/selector readback are verified through the preceding
administration path. The first live `make release` invocation now published the distinct 4.46.252
successor on HZ. Separate readback verifies 484 package members, 480 generation files, four selectors,
474 retained legacy files and 12 unchanged controls; provenance is complete and both locks are absent.
The prior generation remains retained. Other hosts, target maintenance, author startup and timer
activation remain separate; no public tag was published.

**Release 4.46.253 installed on HZ, 10 December 2026:** The reviewed Ruflo
3.85.6/Brain 5.5.7 compatibility implementation was published through the same
committed framework command. Separate readback verifies 484 package files, 480
generation files, four selectors and 12 unchanged controls; both locks are absent
and the previous generation is retained. The original 212-suite run retains one bounded-admission
fixture refusal; that unchanged suite passed in isolation. No production timing
or retry guard changed. The same 206 archived Markdown findings remain. Public
tag, package-owner replacement, target maintenance and loaded-client activation
are separate; framework publication does not claim their completion.

**11 December protected discovery correction installed in framework 4.46.258:**
A laptop capture application stopped before writes because protected path resolution
raised `ENOTDIR` while checking npm's ordinary `.metadata_never_index` file as a
directory. Resolution now retains the real ancestor before the native operation:
existence remains false, stat errors remain intact, and managed physical aliases
and source writes still refuse. All 30 protection and 12 continuation checks pass.
The original refusal and unchanged source/backup readback are retained. After the
immutable framework update, the previously unexecuted laptop capture application
and native shared-host uptake passed. No guard was bypassed or failed write replayed.

**11 December framework 4.46.258 installed on both hosts:**
Separate readback verifies the same immutable archive: 486 package files, 482
generation files and four selectors, with 12 HZ and 11 laptop controls unchanged.
Both locks are absent and the previous .257 generation is retained. The accepted
non-directory discovery correction is installed; named capture activation and
actual caller persistence are separate outcomes. No public tag, monitor restoration,
manual Brain upgrade, cache pruning or vendor-client change occurred.

**11 December native Codex client activation:**
Installation is followed by native client uptake. On the existing HZ Codex
0.177.1 server, the supported optimistic configuration update changed only
`mcp_servers.ruflo.env.RSP_HOST_REFRESH` to the accepted installed release marker;
the native MCP reload then completed. All ten administrative requests settled.
Eleven old Ruflo helpers exited and eleven replacements select the verified
3.85.6 CLI and 4.46.258 generation. Query's connected version and exact native
owner identity pass. The shared server was not restarted, and the original
Query frontend, model/effort and unsent draft were restored with its goal paused.
Physical uptake of the other ten helpers does not prove their individual
operations or recover historical captures. Fable remains separately owned.
Changing installed bytes alone, or reloading unchanged connection settings,
is not sufficient evidence that an old helper was replaced.

**11 December framework 4.46.256 installed on both hosts:**
Separate readback verifies the same immutable archive: 485 package files, 481
generation files, four selectors and unchanged controls, with prior .255 retained.
The reviewed host-recovery retirement correction and focused tests are included;
the HZ named source repair and genuine native receipt are verified separately.
No public tag, synthetic readiness, cache pruning, route/store change or monitor
restoration occurred. Unrelated working source and package dependencies are excluded.

**11 December framework 4.46.254 installed and HZ identity correction activated:**
Both hosts verify the same immutable archive: 484 package files, 480 generation
files and four selectors, with prior generations and existing controls retained.
The exact one-file identity correction is installed on the HZ global CLI 3.80.12;
all 19 existing HTTP owner services were refreshed once through their native
systemd definitions and passed actual identity/health checks. No route, store,
service definition or configuration changed. A fresh registered HOME client now
reports the concrete missing/ambiguous owner binding on `memory_owner_identity({})`;
HOME has no implicit owner mapping. The historical TypeError/capture and original
long-lived client state remain unproved; no capture was replayed or new owner added.
The first service's immediate connection failure is retained separately from its
successful readiness reconciliation. Other package-owner upgrades remain separate.

**Laptop initial publication, 10 December 2026:** The same immutable .253
artifact replaced the legacy .243 framework through the accepted initial-owner
handoff. Separate native readback verifies 484 package files, 480 generation
files, four selectors and 11 unchanged controls; complete provenance selects the
immutable generation and both locks are absent. The idle launchd monitor was
unloaded under its native scheduling interface; its plist is preserved. The
monitor remains held because bootstrap would invoke RunAtLoad ordinary maintenance
before its selected targets are qualified. No target reapplication, package-owner
replacement, author/client restart, manual Brain upgrade or public tag occurred.

**Deciders**: Henrik Pettersen
**Tags**: lifecycle, security, self-update

## Context

A supersession predicate (ADR-014), or a fix to the patcher itself, is worthless if it never arrives.
Nothing about a patched `node_modules` updates itself, and a predicate published today reaches a machine
only when that machine next runs the tool.

Putting the update on the SessionStart hook is the same mistake the monitor exists to fix: the hook fires
only when a session STARTS, and people leave Claude Code running for days. A patch that upstream's
restructuring has turned from redundant into actively WRONG would keep re-applying itself every five
minutes, for a week.

But auto-updating from `github:sparkling/ruflo-source-patch` is not "fetch the newest release". That is a
GIT REF: no semver, nothing immutable, and a force-push retroactively changes what everyone already
installed. It would be standing remote code execution from a moving target.

## Decision

The MONITOR TICK checks for a newer **immutable semver TAG** and installs it. Not the hook, because staleness
must be bounded by the scheduler, not by how long someone leaves an editor open.

Tags only, never a branch. `v4.16.0` is the same bytes forever, a bad commit on `main` reaches nobody until
it is tagged, and the version that ran is one you can go back and read.

Every rule is load-bearing and tested:

- immutable semver tags only; a branch or a moving `latest` is refused
- FORWARD only. A downgrade would reinstate patches upstream already fixed and un-retire what was retired on
  proof
- installs the PINNED tag, never `#main`
- derives the running version from the package that owns the provenance-recorded `lib/` directory;
  completed copies retain that release identity in the provenance manifest. This identifies the last
  completed sync, not code already loaded by live consumers. Legacy unresolved provenance is reported
- an equal published tag can repair incomplete all-mode adoption without a package-version increase;
  explicit subset installs remain unchanged
- offline, or GitHub down: keep the working version, silently. A tool that breaks itself upgrading is worse
  than a stale one
- a failed install is reported to the existing problem feed. Some files may already have changed;
  neither rollback nor retained old bytes are asserted, and unrelated warnings remain visible
- runs at the END of the tick. Already-loaded modules remain cached, but the installed per-file
  publisher can change a later deferred dependency import. Scheduling alone does not make that
  safe. The ADR-003 source successor retains complete dependency generations and refuses to
  advertise a completed release during an incomplete transition. The first broad run passed
  185 of 210 code suites; those failures remain recorded. After fixture correction, all 210
  pass across disjoint runs of 20 and 190, with aggregate failures solely from the same 206
  Markdown findings. HZ 4.46.251 publication is now independently verified: 484 package members,
  480 generation files, four selectors and 12 preserved controls, with both locks absent and the
  administrator naturally exited. No restart was needed. Other hosts and startup qualification
  remain separate; future old-publisher and package-loader custody still depends on the actual entry
- `RSP_NO_SELF_UPDATE=1` kills it

### One operator command

The 23 December 2026 release rehearsal ran under a private `0077` umask.
Archive extraction narrowed the mode of `LICENSE` and verification correctly
refused the package. The rehearsal now uses the receiver's `0022` umask
inside its private fixture and restores the incoming mask on exit. Exact
file modes remain mandatory in production. Local packaging under a more
restrictive mask can still refuse publication.

`make release` now packages the committed `REF` (default `HEAD`) and publishes the framework locally.
The same command uses native SSH for a remote host:

```sh
make release HOST=claude@gene PREFIX=/home/claude/.npm-global \
  NODE=/home/claude/.local/share/mise/installs/node/24.22.0/bin/node
```

`make pack` stops after artifact verification. `make install-global` uses the same local release path.
`scripts/release.mjs` replaces the old working-tree pack and duplicate `npm pack` in the Makefile; it does
not create a controller or an approval packet for each release. It accepts an exact main-reachable commit
or immutable semver tag, checks the committed version, runs native `git archive` and one `npm pack`, and
compares every archive body and mode with Git. Uncommitted dependencies and unrelated work cannot ship.
The output directory retains the archive, one immutable release manifest and one deployment outcome.

Installation uses the transferred archive and manifest digests, the existing native mutation lock,
`npm install -g --ignore-scripts --no-audit --no-fund`, `syncLibFrom` and `publishedLibRoot`.
Known selector-parent/file refusals are checked before npm, including the exact retained 0775 chain
beneath a canonical 0700 control root. Native publication rechecks the atomic writer boundary. Arbitrary
empty legacy directories require only canonical owner-bound metadata; unknown payload files are refused
before content reads. Final verification covers the package, complete native generation, provenance,
desired state/proof preservation and native lock release. A failed install can have partial effects;
an unsuccessful SSH transport cannot turn a reported remote success into a settled success. Neither
case retries, rolls back or restarts processes automatically.

The first HZ execution required one administrative prerequisite: the canonical npm
prefix was `0775`. Fresh owner/group checks found only the owning `claude` account
in that group. Removing only group-write (`0755`) preserved its identity, owner and
contents; no release guard was relaxed. The command then completed once with native
npm exit 0. A separate readback confirmed all release bodies and modes, the complete
generation and selectors, retained legacy graph, unchanged controls and inactive
monitor. This proves framework publication, not later protected target operations.

This command publishes the framework only. It does not reapply targets, change the monitor schedule,
publish a public tag, access managed stores or grant source writes. Public immutable tags continue to
drive the existing automatic updater. The one-time legacy per-file publisher migration still needs its
actual owner handoff; later generation-aware releases do not require project-by-project approval or a
fleet pause. The writer lock does not exclude old publishers or package-local readers, so those concrete
dependencies must be settled when they exist. The command does not invent an isolation claim.

The focused tests use real disposable Git repositories, native npm packing and the native publisher.
Installation copying and SSH are inert test boundaries, not live deployment proof. The first fixture run
correctly failed when npm attempted its default user cache; the corrected fixture gives native npm owned
cache, log and configuration paths while retaining the real-runtime guard. Ten groups then passed with
empty stderr, no protected-runtime marker and no bound-source drift.

## Consequences

### Positive

- A fix, or a retirement, reaches every machine within one interval, with no user action.
- The rebuild-from-pristine design (ADR-001) means the old, possibly broken, patch is REPLACED wholesale
  rather than layered on. Verified on the real upgrade path.

### Negative

- It executes fetched code, unattended. That is a real trust surface, and the only thing making it defensible
  is that tags are immutable and the package is the user's own choice to install.
- Commits reach nobody until they are tagged, so an untagged fix is an undelivered fix.

### Neutral

- The kill switch is not a nicety: without it, running the test suite would reach the network and genuinely
  reinstall the developer's own tool.

## Links

- [ADR-003](ADR-003-the-stable-copy-is-the-executable.md), [ADR-014](ADR-014-targets-retire-themselves-on-a-local-proof.md)
- `lib/cwd/update-check.mjs`
