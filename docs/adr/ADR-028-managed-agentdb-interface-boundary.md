# ADR-028: Managed AgentDB stores refuse raw SQLite and expose one audited diagnostic

**Status**: Implemented
**Date**: 2026-08-03
**Updated**: 2026-12-22. Release 4.46.279 verifies five existing Console copies against the active generation and the complete forward composition.

2026-12-01. Release 4.46.231 extends the same transaction to
qualified installed native publisher inputs. Repeated native host synchronization
can otherwise replace a patched persistent MCP shell with its unpatched packaged
server. Discovery remains opt-in and MCP-only, validates the native copy functions,
package identity, every static dependency and the copied plugin manifest, and
preserves the actual active generation as the decision handler owner. Existing
#102 helpers and #569 companions are committed before their server. The native
publisher, update policy and lifecycle are unchanged. This qualifies reviewed
installed input bytes only: eviction, same-version refetch or an unknown new
package can still publish before monitor qualification. Installed source and common
framework bytes are verified across seven account scopes; legacy planner limits
and the frozen guest scheduler are retained. Intended native startup remains with
the originating owner; installed byte proof is not a lifecycle recovery claim.

Fleet qualification preserves exact Brain 4.7.14 boundary-only publishers. Its
unsupported decision integration remains visible as incomplete; new discovery
must not turn that existing limitation into a failure of the older boundary.
Legacy inputs cannot qualify prevention for a modern planner. Previously owned
planner inputs stay discoverable after a generation rollback, so unsupported
compositions refuse instead of silently losing ownership or restoration scope.
Enumeration does not admit source: unknown publisher members remain visible to
status and restoration, while selected preflight and custom mutation retain exact
qualification. This prevents unrelated historical-owner enumeration from failing.

**Updated**: 2026-11-02. Version 4.46.98 closes the omitted native controller-store
identity: `.swarm/agentdb-memory.db` receives the same host-native raw-SQL refusal
as `.swarm/memory.db`, including Brain-off operation. The finite historical
`memory_entries` diagnostic does not extend to controller stores; those require
Ruflo's managed memory interface. This is a command boundary, not a storage adapter,
database migration, vector-path override or controller-initialization change.

**Earlier qualification, 2026-08-15**: Published Brain 4.0.36 contains #102's structural invocation detector and
#103's opt-in `managedMemoryBoundary` setting. The maintainer's final #103 measurement explicitly says
host non-execution is asserted but unproved. The default remains `advise`, and the finite audited
diagnostic plus truthful doctor/Console state did not land. The patch preserves the native detector and
setting and adds only the still-missing default refusal, host proof, and diagnostic boundary.
**Deciders**: Henrik Pettersen
**Tags**: brain, agentdb, hooks, mcp, enforcement, patch-target

## Context

Brain #48 correctly moved ordinary AgentDB work toward structured Ruflo CLI/MCP interfaces. Brain
4.0.36's shipped managed-memory boundary still contains two separate residual problems:

- #102's structural parser now distinguishes actual `sqlite3` invocations from prose and understands
  flags before the database operand; and
- #103's native setting remains opt-in/advisory by default, so direct `sqlite3` access to managed
  `.swarm/memory.db` and user-memory stores remains possible without explicit hardening. Host
  non-execution, an audited diagnostic, and truthful doctor/Console state remain unproved.

The earlier project rule against modifying Brain versions was written after manual version pinning left
the KB stale. Its intended boundary is the native updater and KB plane, not exact issue-backed source
patches to the executable generation that `active.json` has already selected.

## Decision

Add the `brain-managed-memory-boundary` target, backed by
[stuinfla/ruvnet-brain#102](https://github.com/stuinfla/ruvnet-brain/issues/102) and
[stuinfla/ruvnet-brain#103](https://github.com/stuinfla/ruvnet-brain/issues/103).

- Reuse Brain's existing `commandOf()` / `findInvocations()` structural parser. Remove only the flat
  Category 4 payload regex. Leave native Categories 1, 2, and 3 unchanged.
- Parse the actual `sqlite3` executable and its documented flag arities before classifying the database
  operand. Unknown/dynamic operands do not become guessed denials.
- Deny only exact managed stores: `~/.claude-flow/user-memory.db`, `.swarm/memory.db`
  and `.swarm/agentdb-memory.db`. Recognize canonical aliases, relative operands and
  file URIs without classifying nearby lookalike names. Enforcement remains active
  when optional Brain retrieval and advisory guidance are off.
- Emit each host's native PreToolUse deny envelope. An unconditional allow remains empty stdout.
- Add the MCP-only `agentdb_diagnostic_read` escape hatch. It accepts a canonical managed path plus an
  exact namespace/key and a reason, generates fixed read-only SQL itself, returns only a row count, and
  never accepts SQL or returns memory content. This existing exception is limited
  to the ordinary project/user stores. Native controller stores are refused before
  any diagnostic open, even when their path is a recognized managed identity.
- Open a checkpointed WAL-mode image through SQLite's read-only immutable URI only when no WAL/SHM
  sidecars exist. Refuse live sidecars without opening or deleting them, then compare file identity,
  ctime, mtime, and size before and after the query.
- Record private content-free audit receipts before refusal and around diagnostics. Hash paths and reasons;
  preserve and compare DB/WAL/SHM metadata around the read.
- Preflight and apply the active native generation, matching Claude/Codex copies, and persistent MCP shell
  as one transaction. A later native generation flip is authoritative and is rediscovered on re-apply.
- Include exact qualified native publisher MCP inputs and their two managed-memory
  helper files in that transaction. Do not broaden their lifecycle discovery or
  copy the dynamically selected decision handler into the persistent shell.

The patch may change only exact executable hook/MCP bytes and qualified installed publisher inputs. It never downloads,
selects, promotes, pins, or relabels a Brain generation and never modifies `active.json`, updater receipts,
KB/cache/model data, or the updater itself.

## Verification

The regression suite exercises the real current Brain parser, positive flag/nesting/substitution cases,
negative prose/search/heredoc/comment cases, both host envelopes, a sentinel that proves denial prevents
execution, Brain-off enforcement, non-Bash silence, exact SQLite flag parsing, canonical store identity,
checkpointed WAL-mode diagnostics, live-sidecar refusal, content-free private receipts, SQL-literal injection, atomic
anchor refusal, rollback, idempotency, exact uninstall, and a native `active.json` generation flip. A
second fixture uses the published 4.0.36 #102/#103 source shape to prove the upstream structural detector
remains in place while the local boundary adds its missing default enforcement and diagnostic behavior.
The 4.46.98 regression also proves controller-store denial on both hosts with Brain
on and off, canonical path aliases and file URIs, no store creation, lookalike
exclusion and refusal to broaden the diagnostic exception.

Publisher regressions execute the extracted native dependency walk, atomic copy
and host wiring in disposable roots. They demonstrate the overwrite with native
inputs, then repeated publication from composed inputs over both native and
already-composed destinations. Every intermediate static import graph links without
evaluating Brain. The copied non-import manifest, exact sibling composition,
unknown/partial/link refusals, unchanged config/selection and real restoration
order are verified. Dynamic selected-generation execution retains its separate
identity/lease tests and native qualification boundary.

Current Brain 4.7.28 native block mode recognizes managed controller access, but
its shim still gives the hijack hook `offBehavior: 'silence'`. That native path
does not satisfy the owner's requirement to enforce this boundary with Brain off.
Upstream's advisory default alone is not classified as an upstream defect; the
explicitly installed mandatory boundary is the owner policy recorded here.

## Limits

This is an executable-boundary guard, not an operating-system sandbox. It identifies direct `sqlite3`
invocations visible to Brain's structural parser; it cannot prove that arbitrary interpreters, aliases, or
opaque binaries do not open SQLite internally. Upstream should still own a native managed-store policy,
doctor/Console reporting, telemetry, and packaged host contract tests.

## Retirement

Do not guess a version predicate. Retire only after one published active candidate passes the same direct
denial and negative matrix in Claude and Codex, proves the proposed command does not execute, keeps
enforcement active with retrieval off, exposes the audited structured diagnostic without content leakage
or mutation, reports truthful doctor/Console state, and survives a native generation flip. #102/#103 issue
closure and source-only code are insufficient under ADR-014.

## Scratch preservation extension: 30 October 2026

Brain's native scratch cleanup classified `.swarm`, `.claude-flow`, `ruvector.db`
and old run directories as disposable without proving their contents redundant.
Bounded native reads found retained records in nine such AgentDB stores. Preserving
only raw-SQL access boundaries would leave native cleanup able to delete real data.

The issue-backed `brain-scratch-preservation` target therefore composes exact edits
in `ruflo-bin.mjs`, `ruflo-memory-hooks.mjs`, `brain-footprint.mjs` and the
learning, decision, durability and recall cleanup callers. It includes matching native
npm and Console executable payloads as well as active and host plugin copies. They share one
nonthrowing, metadata-only disposition helper. An atomic empty-directory `rmdir` is
the sole permitted scratch deletion; files, links, unknown content, nonempty stores
and races remain untouched. Footprint output reports those retained paths honestly.
This does not stop native updates, modify update receipts, choose a release, access
raw database contents, change bindings or weaken independent KB archive verification.

Gene and Beast had identical originals and identical composed scripts in
the active generation and the script-only Console. The verifier applied
only scratch preservation to the Console original, so five valid files
looked altered. For those five callers the verifier now reconstructs
the active composition in order, requires the two originals and both
live files to match, and preserves those exact copies in place. This
grants no other patch installation rights. The Mac's scratch-only
composition still follows its original path. The regression covers all
five callers, missing and changed members, symlinks, identical unexpected
edits on both sides and an ordinary historical composition.

Behavioral tests must exercise all three cleanup paths, sentinel DB/WAL/SHM and
unknown files, symlinks, concurrent additions, safe empty cleanup, exact reversal
and anchor refusal. Retirement requires equivalent native behavior at all three
call sites, not issue closure. Backups and an honest supported transaction-recovery
route remain separate requirements; this guard provides neither disposal authority
nor a false `ROLLED_BACK` state for an unperformed rollback.

## Links

- Upstream: [#102](https://github.com/stuinfla/ruvnet-brain/issues/102), [#103](https://github.com/stuinfla/ruvnet-brain/issues/103)
- Follow-up boundary: [#48](https://github.com/stuinfla/ruvnet-brain/issues/48#issuecomment-5169487947)
- [ADR-014](ADR-014-targets-retire-themselves-on-a-local-proof.md)
- [ADR-016](ADR-016-tests-are-behavioural-and-mutation-tested.md)
- [ADR-020](ADR-020-plugin-targets-compose.md)
- `lib/brain-managed-memory-boundary/`
- `test/brain-managed-memory-boundary.mjs`
