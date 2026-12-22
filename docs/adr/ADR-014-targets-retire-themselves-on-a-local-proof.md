# ADR-014: Targets retire themselves on a local proof, never on a published verdict

**Status**: Implemented
**Date**: 2026-07-14
**Updated**: 2026-12-22. Version 4.46.280 preserves backups shared by surviving Ruflo hook owners and verifies the original before recovery.

2026-12-02. The reviewed learning-receipts correction retires an
already-native target through source preservation, without recomposing unrelated
siblings. Its proof includes active, registered and older owned claimants even
when unrelated members are absent, and refuses missing selection, path escape
or changed files. Native capture, historical backups and sibling selections stay
unchanged. Source and regression proof are complete; .238 is published and
independently installed across seven owners. Retained scheduled-monitor evidence
now verifies the specific Oxigraph guest retirement with two native claimants;
source preservation is retained, while full startup/review qualification remains
separate from this implemented and observed retirement contract.

**Updated**: 2026-12-01. Brain #525 exposed a retirement regression: a native
package can later publish a previously defective wrapper after a newer installed
generation justified retirement. The source correction rechecks this one known
recurrence under all-mode or an explicit named install. It requires the complete
current ownership, exact source profile and reversible composition proof; unknown
files preserve retirement and report the missing proof. The old receipt and new
file identities/hashes are archived before the same target returns to the selected
set. This is source behavior, not an installed or native hook recovery claim.

**Updated**: 2026-11-10. Published Ruflo/CLI 3.75.0 supplies native replacements
for #4886, #4887, #4888 and #4892. Exact-source predicates recognize the native
schemas and atomic writer without rewriting them. Executable boundary tests
cover BMP/astral text, optional and reserved IDs, unchanged tier forwarding,
short writes, zero progress and failure cleanup. Delegated validator preflight
still rejects unknown dependencies. Compatibility remains for older copies;
this qualification is not a fleet-upgrade or cached-client activation receipt.

The same qualification covers the five native root consumers, plugin-aware init,
model-ID constants and the complete six-tool native controller inventory. Inventory
proof includes its imported validators, JSON decoders, pagination and tier
statistics dependencies; unknown dependency bytes prevent retirement. Current
native root/init files remain untouched on uninstall even when an older unknown
backup remains beside them. The backup is preserved for inspection, never restored
over a qualified native replacement. Owned patch compositions still reverse normally.
Residual host, instruction, search-yield and persistence acknowledgment patches
remain independently qualified; native replacement of one boundary does not retire
another boundary's protection.

**Updated**: 2026-11-03. The current native Ruflo core manifest has nine handlers; retirement verifies their required event/command structure and retains strict seven-handler recognition for the historical broken manifest. Detached native telemetry is observed within a bounded proof window. Codex registry discovery retains its deadline and JSON validation with a 16 MiB output bound; the current valid registry exceeds the former 4 MiB bound. These are verification repairs, not changes to native hooks or terminal retirement state. Ruflo 3.71 source compatibility does not overcome its reproduced concurrent-store ownership failure (#4654); activation remains held.

Historical 30 October qualification: Ruflo 3.65.0 passes the existing 5,000-receipt native policy proof and retains the previously qualified runtime and engine bytes unchanged. The fresh 122-reference review found 98 closed issues, 23 open issues and one merged pull request; issue closure never removes residual protections. OPDA's valid legacy segmented history required a separate explicit conversion despite source compatibility. Source retirement does not migrate data or prove a live session healthy.

Historical 23 October qualification: Ruflo 3.59.17 passes the 5,000-receipt native policy proof; exact runtime and unchanged engine bytes remain unmodified. Native backup and graph file-binding fixes supersede those older renditions, while explicit native-only and in-memory-sentinel guards remain separately required. The exact native wrapper now also retains its upstream shutdown fix. The statistics overlay preserves the current caller-path resolver. The review covered 55 targets and 120 previously linked issues plus two newly relevant reports (122 total: 92 closed, 30 open).

Historical 15 October qualification: Ruflo 3.56.10 bridge proof loads the new pure search-defaults dependency. Brain 4.7.6 ownership is accepted by an exact-source executable proof without an installer overlay; old installer compatibility remains.
Native lifecycle proof accepts Brain's exact discovery wrapper only after
executing its runner-selection, argument, output, refusal and timeout boundaries in an isolated fixture.
It follows the installer's bounded, registered native Codex marketplace and compares physical owners,
preserving disabled and foreign registrations. ADR importer proof unwraps an exact installed sibling
composition before testing vendor behavior; unexplained mutations and poisoned backups still refuse.
Existing physical-path containment accepts account-home aliases while rejecting missing paths and
symlink escapes; this restores native ADR and MCP-prefix proofs on migrated Linux homes.
Exact Ruflo 3.38.12 supplies two executable replacements. #2877 now
routes every daemon identity through one native project-root resolver, so `daemon` retires only after
all installed copies pass structural and executable resolver mutations. #2878 now makes ordinary
sql.js writers share native `withMemoryDbLock()` with purge, so `adr-reindex` accepts that complete
native writer set for its legacy compatibility retirement while `memory` remains for stronger residual
safeguards. The later #3097 finding proves that shared locking does not make purge plus rebuild atomic;
the separate `adr-io-safety` target stays live and refuses reindex until one managed transaction/swap
passes executable proof. Brain 4.0.36 now contains
the #102 structural detector and opt-in #103 setting, but not the default refusal, host non-execution
proof, audited diagnostic, or truthful doctor/Console state, so its boundary target stays live.
Published MetaHarness 0.4.7 and `@metaharness/host-codex` 0.1.2 still fail #168's renderer proof.
Issue closure alone retired none of these; local behavior and deliberate mutations decide each result.
**Deciders**: Henrik Pettersen
**Tags**: lifecycle, safety, core

## Context

Every target here is temporary by design: upstream is supposed to fix these, and when it does the patch
should get out of the way. Left installed, a superseded patch is at best dead weight and at worst actively
wrong once upstream restructures around it.

The obvious mechanism is a published list of "fixed" issues that the tool reads and acts on. It is the wrong
mechanism, and one week proved it twice:

- **#2621** was CLOSED without ordinary-writer serialization. The focused #2878 replacement later
  shipped in Ruflo 3.38.x, after the historical reproducer proved the gap.
- **#2666** was CLOSED with both a skill and `memory purge`, but the first delivery locked only purge.
  The plugin/CLI release split also left an earlier window where the skill existed and its command did not.
- **Brain #52** showed the reverse ordering: the installed 4.0.1 artifact passed the full native
  lifecycle/stable-wrapper predicate before the issue closed with the 4.0.2 release. Issue state is
  neither necessary nor sufficient evidence.

`closed` is not `fixed`, and `fixed` is not `runnable here`. A retirement list keyed on either would have
uninstalled a WORKING reconcile on everyone still on an older CLI, unattended.

## Decision

Publish a PREDICATE, not a verdict. Each target declares the condition under which it is obsolete, as CODE,
evaluated LOCALLY against the software actually installed. Retirement becomes a measurement, the same
discipline as the anchors: never trust a version number, check that the thing is really there.

The predicate SHIPS IN THE PACKAGE and is never fetched at runtime. A remote file that an unattended job
parses and acts on DESTRUCTIVELY is a live channel into every user's machine, where one typo is a mass
uninstall with no review at the moment it happens.

Every unknown biases toward KEEPING the patch. Replacement present but not runnable: keep. Replacement
absent: keep, never retire into a hole. Probe throws: keep. The cost of wrongly keeping a patch is a
redundant command; the cost of wrongly retiring one is an index that reports a successful reconcile and
reconciles nothing.

Retirement is PERSISTENT and AUDITED (reason, evidence, issue, timestamp in `state.json`), because the hook
re-applies everything in that file and `make install` installs every target, so a retirement with no memory
of itself would flip-flop forever. `install` on a retired target refuses and prints the evidence. There is
deliberately NO `unretire` and no `pin`. An issue-specific recurrence predicate may supersede a prior
receipt only on fresh, complete source evidence under the mutation lock. Brain #525 is the first such
predicate; other retirements retain their existing behavior. Automatic reconsideration requires
`all:true`, and an explicit named install preserves curated mode. Neither an unknown source nor a
generic failed native-replacement check authorizes reactivation. Read-only checks only report.

## Consequences

### Positive

- `adr-index` and the legacy `adr-reindex` compatibility target retired themselves on this machine,
  on proof, and the audit record says exactly why. ADR-032 records the separate atomic-reconcile gap so
  that retirement cannot be misread as a broader safety verdict.
- `daemon` now does the same only after the native resolver is executed against nested roots,
  independent nested projects, `.git` boundaries, and no-marker fallback. A mutated route keeps it live.
- Announced ONCE, then silence. The old behaviour was a warning that fired every session and could never
  resolve itself, and a banner that always cries wolf is a banner people stop reading.
- A retirement is explicitly NOT reported as a problem, because crying wolf over good news is how the
  warning that matters gets ignored.

### Negative

- A predicate is only as good as the person who writes it, and writing one for a fix that does not
  exist yet is guessing at the shape of someone else's future patch. They are written when a candidate
  fix lands and must exercise its real boundary, not merely search for a version or marker.

### Neutral

- Read-only actions report supersession; mutating actions act on it.

## 22 December 2026 • Current Brain and Ruflo surfaces

Version 4.46.278 evaluates progression applicability before preparation.
On Beast, removed progression files kept eight descriptors waiting for
anchors. Every full root must match reviewed lifecycle bytes, every
surface must match the shell, and every obsolete member and backup must
be absent. A surviving legacy member, unreadable root or changed digest
keeps the former checks. Installation intent survives this decision.
The two remaining diagnostic scripts still qualify independently.

The native gate probe now includes its imported parsers. Scope selection,
PreCompact, an existing timeout overlay, the dual plugin root expression
and the annotated test literal have narrow checks. A timeout overlay must
match its backup and the exact logger and timeout transformations.
Mutated fixtures still fail. All five replacement proofs passed against
the installed Beast sources before release. Scheduled activation needs
its own receipt.

The first scheduled pass on Beast qualified native #52 and then failed
while generating a legacy Codex manifest from a wrapped Claude command.
Version 4.46.279 skips that rendering step during native cleanup when
the file is absent or lacks the compatibility marker. A marked file
still needs an exact comparison. Tests exercise both an intact native
manifest and a refused legacy cleanup with an unsupported command.

## 22 December 2026 • Shared Ruflo hook backups

On Beast the output probe passed, but discovery still selected the
Cursor output statement in a separate branch. Retirement mistook
an independently composed script for a vendor replacement. The test
reproduced removal of its shared backup before the second copy could
be checked. Version 4.46.280 uses the complete old block and the
native output and telemetry checks. It leaves shared originals with
the logger, Gemini outcome and wrapper owners.

For the affected marketplace script, both remaining owners must
reverse and reapply exactly. Require the same package and version,
identical live bytes and an independent cache original to agree again
at verification. The candidate on Beast also matched the local Git
object at 9c032d26. Tests reject changed identities, altered originals,
late drift and indirect files. The cache and live script stay untouched.

## Links

- [ADR-001](ADR-001-source-patch-by-literal-anchors.md), [ADR-015](ADR-015-self-update-from-immutable-tags.md), [ADR-026](ADR-026-brain-memory-doctor-shared-roots.md), [ADR-027](ADR-027-brain-console-provider-catalog-fallback.md), [ADR-028](ADR-028-managed-agentdb-interface-boundary.md), [ADR-029](ADR-029-metaharness-codex-project-hooks.md), [ADR-032](ADR-032-adr-graph-io-must-prove-reads-and-writes.md)
- `lib/supersede.mjs`
