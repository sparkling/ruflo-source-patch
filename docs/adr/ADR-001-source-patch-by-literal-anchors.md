# ADR-001: Source-patch the installed library by exact literal anchors, rebuilt from pristine

**Status**: Implemented
**Date**: 2026-07-14
**Updated**: 2026-12-11. Laptop and HZ framework 4.46.253 includes the reviewed Ruflo 3.85.6/Brain 5.5.7 compatibility corrections and earlier protected restoration/diagnostics. Framework publication is verified. The laptop mise Node 24.22.0 and 24.14.1 global Ruflo/CLI owners are upgraded to 3.85.6 with native dependencies, exact scoped composition and disposable MCP readback verified. The 24.14.1 owner also has a naturally admitted repository hook with its exact successful command receipt verified through the qualified native reader; an older connected MCP reader discrepancy remains separately reported. The laptop AI strategy project CLI owner is also upgraded to 3.85.6 with no dependency downgrades, 76 exact source members, 59 changes, 44 aliases and native disposable MCP verification. Its original administrative hidden-lock refusal is retained; only unexecuted stages continued after the native metadata behavior was proved. Project routes and notebook pipelines were preserved, with no existing local CLI client observed or restarted. This repository local CLI owner is now also upgraded and native-verified at 3.85.6: 622 packages, 76 exact source members, 59 changes and 44 aliases, with no dependency downgrade or helper/configuration change. Its local dependency manifest remains excluded from framework release commits. The native npx owner, already 3.85.6, now has 41 applied source corrections and 77 exact source members with native dependency/disposable MCP checks passed. Concurrent native npx reification changed its graph during the transaction; the final lock refusal is retained. Fresh 623-package readback, all 77 source members and the configured client’s native forwarding route are verified. The separate global receiving HTTP owner is now upgraded to 3.85.6: 622 packages, 76 source members, 58 changes, four aliases and native disposable checks verified. All ten original launchd services have new processes and verified owner identities; nine expose and report the CLI version. The user-memory service lacks that tool but has the exact new package/process binding and a successful search through the existing user MCP connection. The existing project MCP connection reports 3.85.6 and its correct owner identity without a client restart. Original KeepAlive-handoff and private-path projection refusals remain retained as administrative errors; one installation and only unexecuted verification stages completed. All 22 controls remain unchanged, locks are absent and the monitor remains held. Historical memory recovery and unknown component health are not claimed. The HZ Fabric coding-harness owner is also installed and native-verified at 3.85.6: 662 manifests, 51 aliases, 77 selected source hashes, 58 actual patches and 13 native dependency loads. Its four existing-version upgrades and three new native dependencies preserve all 655 unrelated versions without downgrade. Disposable MCP exact write/read and fresh-process reopen pass. No selected existing service or process was present; newly loaded installed CLI/MCP was exercised without unrelated restarts. Thirteen controls and dormant linked trees remain unchanged; optional-peer and blocked-script limits remain explicit. Remaining owners, Brain target installation and other existing-client activation remain separate.
**Earlier update**: 2026-11-02. Read-only shared-file status now uses the same saved-pristine
composition refusal as installation; retained markers cannot hide foreign edits.
2026-10-27. Brain 4.7.21 adopted-user-learning retirement now requires
exact native ownership and inert capture/readback behavior proof.
The 2026-08-15 contract remains: A target is now satisfied only when every discovered entry is either
locally patched or passes an explicit behavioral native-replacement predicate. Zero discovered
files, an unsatisfied entry, or an uncovered runnable build is failure, including in `all status`.
**Deciders**: Henrik Pettersen
**Updated 2026-10-19**: The issue-backed `brain-user-learning-root` target applies this
same exact-anchor ownership to Brain's adopted user store; initialization remains
an explicit native administration step, separate from patch installation.
**Tags**: patching, safety, core

## Context

`ruflo` / `@claude-flow/cli` ships bugs that bite every session, and upstream fixes land on their own
schedule. Waiting is not free: the daemon proliferation alone cost measured tokens continuously, and the
cwd anchoring silently loses learning state. So the installed library has to be corrected locally.

Every mechanism for doing that is dangerous in a different way. Line numbers and byte offsets drift the
moment upstream reformats. Regex edits match text the author never intended. In-place edits cannot be
composed: `memory/memory-initializer.js` is patched by two targets, so uninstalling one would have to
un-apply its edits while leaving the other's intact.

And the failure that matters most is not a broken patch. It is a patch that silently stops applying while
`status` still reports it as installed.

## Decision

Patch by **exact literal find/replace**: `src.includes(find)` then `split(find).join(replace)`. Never line
numbers, never offsets, never regex against vendor code.

Anchor count is the safety rule:

- exactly 1 occurrence: apply
- 0 occurrences: `skip:anchor-not-found`, reported loudly, nothing written
- more than 1: `skip:ambiguous-anchor`, refuse. An ambiguous anchor is not a licence to guess; it means
  upstream restructured and a human must look
- more than 1 with an explicit `all: true`: apply to all, deliberately (e.g. `process.cwd()` at several
  call sites in one file)

An edit may also be marked `optional`, which makes zero occurrences of an `all` edit a deliberate no-op
rather than a skip, for a file that legitimately does not use that anchor. Uniqueness and the ambiguity
refusal are unchanged, and an entry of only optional edits must still match at least one of them. See
ADR-017.

Every apply **rebuilds the file from a pristine backup**: `pristine (.rsp-backup) -> fragments -> edits`.
The file is always exactly "pristine plus the entries currently asked for", which makes install and
uninstall of any subset trivially correct and idempotent, and lets a stale patched version be replaced
wholesale rather than layered on.

Interdependent edits are **atomic**. Bash ERE has no non-capturing group, so a regex edit shifts the
capture indices its readers use; a partial apply would leave a gate reading the wrong group. On a partial
match, write nothing.

An upstream-native implementation may satisfy an entry without local bytes. That is a separate state
from `patched`: the predicate must prove the actual replacement behavior or structure and be
mutation-tested. Native bytes remain pristine and uninstallable; a marker, version, closed issue, or
missing old anchor is not evidence. Status, monitor checks, and mutating applies all use the same
`patched | native | not-applicable | drift` outcome model.

### Protected restoration and native diagnostics

The 10 December source correction addresses two downstream maintenance defects.
Native helper permission failures must retain bounded, sanitized error code,
operation, resource and helper identity on the failed qualification unit, including
simultaneous fd3/native errors and actual empty native fields. Existing fd3 refusal
records, native permissions and non-reuse remain unchanged. Raw helper
arguments, source excerpts and complete stderr are not diagnostic fields. This
does not establish the cause of an earlier failure whose details were lost.

The legacy CLI restoration path must admit both source and backup before effects,
use its existing atomic writer, and verify the backup's exact bytes and mode before
removing the backup. Failed publication or readback retains the backup. Native
preservation and no-op paths retain their existing behavior; a write grant does
not permit a direct overwrite or an unverified replacement. Read-only opens must
not refresh a captured write grant; source and backup are checked together again
immediately before backup removal.

Independent parent review accepts the two-file correction. All 14 focused groups
pass on Node 24.22.0. Eight existing consumer suites pass, including 60 sequences
of eight randomized steps. The final diagnostic-only refinement separately passes
the diagnostic subset, 29 protection cases and 12 continuation cases, followed by
the complete 14-group normal entrypoint. The five-suite guarded run exits 1 only
for the exact same 206 prior Markdown findings across 543 files; earlier failing
fixtures and their distinct corrections remain retained. No full-suite rerun is
claimed. HZ framework 4.46.252 now includes this correction through the single
verified `make release` publication. Original-startup admission, target writes and
the ordinary timer remain separately held. Applying target changes still requires
the actual selected owners and complete coupled effects; framework installation
grants no target writes.

## Consequences

### Positive

- A patch that no longer applies is LOUD, never silent. The one thing we refuse to ship is a target that
  reports `installed` while doing nothing.
- A tracked target with zero discovered files, a partial entry set, or an uncovered executable package
  exits nonzero instead of printing a healthy checkmark.
- Upstream reformatting breaks an anchor into a visible skip, not a corrupted file.
- Targets compose: several may patch the same file and each can be removed independently.
- A superseded patch version is replaced, not stacked, because every apply starts from pristine.

### Negative

- An anchor that still matches, matches uniquely, and no longer MEANS the same thing is the one failure
  mode with no automated guard. Only a human reading the re-baselined diff can catch it.
- Literal anchors are brittle by design. Every upstream release may turn some into skips, which is work.
- The entry table must be maintained by hand; it cannot be generated from the vendor source.

### Neutral

- Patching compiled `dist` output rather than source means no type checking and no test suite from
  upstream. The tests here have to carry that weight instead (see ADR-016).

## Links

- [ADR-016](ADR-016-tests-are-behavioural-and-mutation-tested.md)
- [ADR-017](ADR-017-optional-anchors-and-the-hidden-alias-layout.md)
- `lib/cwd/patch-library.mjs`
