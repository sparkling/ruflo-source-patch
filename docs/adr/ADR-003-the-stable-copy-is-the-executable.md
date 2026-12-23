# ADR-003: The stable copy is the executable; trust provenance, not location

**23 December 2026. MCP registration fixture.** The hourly test reported
a null installer status twice while publishing a disposable library.
The original signal was unavailable. With a controlled 21-second delay,
the fixture killed its installer at 20 seconds with `ETIMEDOUT` and
`SIGTERM`. Removing that fixture cutoff let the same delayed installation
finish in 46.8 seconds. The test verifies the repaired registration and
preserved settings. It also rejects launch errors, signals and nonzero
exits separately. The scheduler and live MCP deadlines stay in force.

**23 December 2026. Lease test completion.** The plugin lease fixture
builds the stable library on install. A full run reported a null exit
status and lost the reason. In a controlled test a 16-second startup delay
reproduced that symptom. The test terminated the child at 15 seconds with
`ETIMEDOUT` and `SIGTERM`. The original signal remains unknown.
The fixture now waits for the local CLI to finish and checks launch errors,
signals and exit status separately. The delayed install completed in 27.4
seconds and both profile cycles passed. Production timeouts are unchanged.

**23 December 2026. Recovery after publisher exit.** The exception tests
below ran cleanup. An abrupt exit just before renaming a selector or the
logger left the staged file in the retained library. The next publisher
correctly refused the changed inventory and could never finish that upgrade.

Stage these five files in the verified control directory on the same
device. Check the destination again before rename and sync both directories.
Recovery leaves any earlier stage alone. It still checks every retained
member, including files whose names resemble temporary files. An existing
unexpected file inside the library still requires reconciliation.

The [exit tests](../../test/stable-publication-exit.mjs) stop a disposable
publisher before and after each rename and resume in a fresh process.
Selecting the helper alone previously exited successfully without running
any tests. It now fails and points to the `stable-generation-publication` suite.
The suite tests that refusal. All 37 checks passed in separate processes
with the prior library under `077` and `022`. Five import checks passed.
Of 1,078 module loads, 1,056 matched the two library versions, 20 matched
inert fixtures and two matched the generated recovery selector. A separate
missing-identity case still refused recovery. These results cover isolated
upgrades only.

**23 December 2026. Candidate hook logger transition.** Four isolated
tests reproduced writes through a linked parent and a relative home,
eviction of a live writer's day-old receipt and deletion of a replacement
file at exit. The logger now checks the physical path before creating
directories, retains live or uncertain writers and checks the open
descriptor against the path before cleanup. Diagnostic failures leave
the hook's output and exit status intact.

The old publisher correctly refused the changed preload in both generation
suites. The preload uses only Node builtins. Keep its existing `--require`
path and allow one atomic replacement from the exact previous digest
to the reviewed successor. Reject relative imports of the preload in the
library. The four ESM selectors retain their existing roles. Apply their
parent checks to the preload, require a strictly owned single-link file
and preserve its mode. The Codex adapter remains pinned separately.

The first interruption test exposed a second problem. An unsolicited
replacement with the right bytes could pass during publication. The
publisher now checks the original inode throughout. Independent review
identified a gap that the original fixture missed. A second call with
the same source accepted the disputed replacement after just one of
four selectors changed. The extended fixture reproduced this failure.

Before rename, record the staged file's identity from its open descriptor
in the durable prepared manifest. Require all selectors and the staged
identity on readback and on explicit recovery. Preserve birth and
modification times in that check because the rename can advance ctime.
If the proof is missing or the inode differs, leave the operation
incomplete. A separate fixture replaces the file after all selectors
have landed. Both unsolicited replacements now stay refused.

With the prior library, 26 publication and five import checks passed.
Exceptions on either side of rename recovered. A separate disposable
upgrade from a complete previous publication changed three of 493 library
members, preserved all 488 unrelated retained files and kept the old
descriptor readable. Fresh Node processes rejected the linked destination
and wrote to the direct one. Both exited 7 as requested. The old publisher
refused to reverse the upgrade. Same-user concurrent writes still require
coordination. This evidence covers isolated publication only. Official
Codex trust, account isolation, installation and activation remain open.

**23 December 2026.** A private test runner with umask `077` created the
empty asset directory with mode `0700`. Publication preserved that mode
and the test expected `0750`. Set the intended modes explicitly on the
disposable directory, copied selectors, historical directories and adapter.
Keep the original mode assertions. The same 21 publication checks passed
under `077` and `022`. This changes fixture setup only.

The reporting suite exposed a second fixture error on macOS. Its checkout
copy changed the hook failure logger and Codex adapter from `0644` to
`0600` under `077`. Both digests matched. Publication correctly refused
the mode mismatch. The fixture now preserves the original permission bits
on those two regular files in a new private directory. Its publication
and drift checks passed. All 22 publication tests passed, including a
comparison of both copies under `077` and `022` and refusal to reuse a
checkout. The installed files and publication rules are unchanged.

**13 December 2026.** Accept a uniform device-number change on Darwin only
when comparing a completed retained library with the current control volume.
All file digests, paths, inode numbers, modes, times and directory identities
must otherwise match. Prepared transitions and live descriptor checks still
require exact identities. Mixed-device snapshots fail closed.

**Status**: accepted
**Date**: 2026-07-14
**Updated**: 2026-12-10. Generation-consistent .251 installed and independently verified on HZ.
The complete generation, selectors, retained legacy files and preserved controls match; startup qualification is separate.
The completed-sync provenance correction from framework #14 remains required.
**Deciders**: Henrik Pettersen
**Tags**: runtime, safety, self-update

## Context

The SessionStart hook and the monitor must run code that does not vanish. The npx cache is volatile: it is
content-addressed, re-fetched on version change, and garbage-collected. Pointing a persistent hook at a
path inside it is pointing it at something that will disappear.

Worse, the first version of this had a silent failure: the package could upgrade and NOTHING it does would
upgrade with it. The hook and the monitor kept executing the old library forever, and because every
reporting surface was ALSO the old code, it never said so. Found live at nine modules behind.

## Decision

`~/.ruflo-source-patch/lib` is **not a cache. It is the executable entry surface.**
HZ .251 keeps those entry paths while placing complete executable graphs in
retained generation directories. Older installations still mirror the package
there. Both preserve the relative directory shape required by imports and assets.

The freshness invariant is **provenance, not location**: the source path is recorded at sync time, and
drift is measured against THAT source.

The same provenance supplies the completed-sync release identity for ADR-015. Because the manifest
records `lib/`, its package version is read from the parent at sync time and published atomically with
the source path. Failed enumeration or copying does not publish a new identity. Later source deletion
or replacement cannot change that recorded version. Legacy manifests use the original owner lookup;
unresolved provenance is reported. This metadata does not certify loaded client bytes or successful
patch adoption, which remain separate checks.

Diffing against the globally-installed package is the obvious answer and it is wrong. Develop from a clone
and the global install is OLDER, so the CLI would sync the clone in and the monitor would heal it BACKWARD
to the stale release: two writers fighting on a timer. The fuzz suite caught exactly that.

### Generation-consistent publication amendment

The unchanged 4.46.249 writer demonstrates that an entrypoint loaded before sync can
import its first deferred dependency afterward and combine old and new source. An
atomic provenance manifest does not make the library copies atomic. The earlier
claim that updates cannot affect the current tick was therefore too broad.

The accepted successor direction stages and verifies a complete immutable library,
including relative assets, before publishing fixed regular-file selectors at the
qualified external entrypoints. Already-loaded legacy entrypoints retain their
dependency tree; new entrants select a complete generation. Native sync, healing,
pruning and drift/provenance readback must share this representation. Retained
dependencies and old generations are not automatically collected without reader
custody. Interrupted selector publication remains explicitly incomplete; rollback
does not revoke modules already loaded or reverse their effects.

The implementation reuses the native mutation lock and atomic writer, records
prepared/completed publication, and verifies full content, modes and provenance.
It preserves legacy identities and modes, including existing `0664` members,
without relaxing new-source or selector-write checks. Known external logger and
adapter bodies remain pinned; unsupported changes refuse rather than silently
leaving their consumers stale. Late publication from an older retained generation
also refuses. There is no automatic generation garbage collection.

Focused native publication, retained-.248 import and startup/monitor checks pass.
The first broad run passed 185 of 210 code suites. All 25 failures now have passing
follow-up coverage after fixture/runner corrections; production files are unchanged.
The frozen successor passed all 210 registered suites across disjoint runs of 20
and 190. Both aggregate exits retain only the same 206 Markdown findings; neither
run recorded source drift or a protected-runtime mutation. Lifecycle actions are inert in the import
fixtures and no native memory recovery is invoked. Old loaded and newly started
old publishers still need a specific handoff; package-local imports during npm
replacement and canonical write-parent custody are separate boundaries. No
framework publication grants target writes or automatic timer recovery. HZ now
has the accepted .251 generation; other hosts remain at their retained versions.

### Fixed-selector parent compatibility

The retained host layout has `0775` library parents beneath a canonical,
same-owner `0700` control directory. The original successor rejected that layout
at selector replacement, after it could already have staged a generation and
prepared provenance. Private administration now checks known writer refusals
before package installation; that early refusal alone does not enable publication.

The narrow source correction qualifies the complete control/library/selector-parent
chain for only the four fixed entrypoints. Group-writable components must be
exactly `0775`, with matching owner/group beneath the exact `0700` control root.
Ordinary strict directory behavior remains supported. No retained modes are
changed. Canonical, single-link selector files keep strict ownership/mode checks;
their first admitted identities and bytes remain bound through staging. Parent
bindings are checked before staging and at each native atomic selector write.
Source, generation, staging, provenance and all other writer checks stay strict.

Twenty publication cases, five retained-.248 import cases and seven affected
consumer suites pass. The consumer aggregate retains only the same 206 prior
Markdown findings; changed documentation passes separately. Tests include
same-byte selector replacement, content mutation, parent replacement, aliases,
world-write and foreign owner/group refusals; foreign metadata is injected in the
fixture, not tested with another operating-system account. A later refusal may
leave a complete staged generation or prepared/partially selected publication;
it does not imply zero effects or authorize retry. The private administrator still
refuses unknown legacy payload. Same-UID/privileged writers, inherited handles
and unqualified ACL/mount behavior remain coordination limits. The HZ .251
publication completed with native npm exit 0. Independent readback verified 484
package members, 480 generation members, four selectors, 474 retained legacy
files and 12 controls, with complete provenance and both locks absent. No session
restart was needed. Publication did not execute target maintenance. The later
single protected pass completed with a valid schema 5 proof and unchanged
framework/controls, but reported pending source effects and unqualified contracts.
It applied no target patches under empty source grants. Startup remains unhealthy
and the ordinary timer remains inactive.

## Consequences

### Positive

- The hook and the monitor cannot be broken by npm garbage-collecting a cache directory.
- "Is the running code current?" has an answer, and the monitor self-heals when it is not.
- A clone stays pinned to the clone; a released install stays pinned to the release. One rule, both correct.

### Negative

- The stable copy is a second place the code lives, which must be kept in step (it is, by the monitor).
- Under npx-only usage there is no durable package to compare against, so drift returns `unknown` rather
  than `healthy`. That is deliberate: unknown must never be dressed up as fine.

### Neutral

- Older per-file installations can change deferred dependencies during a running invocation.
  HZ .251 preserves complete generations; publication alone does not prove
  which generation an existing process has loaded.

## Links

- [ADR-015](ADR-015-self-update-from-immutable-tags.md)
- `lib/cwd/stable.mjs`
