# ADR-016: Tests are behavioural and mutation-tested; a green suite must be able to fail

**Status**: Implemented
**Date**: 2026-07-14
**Updated**: 2026-12-23. The hourly host recovery test still requested a
socket directory in `/tmp`. A probe that rejected allocations outside the
selected disk directory caught the request before creation. Bind a short
relative socket name inside the existing private fixture, keep that working
directory through socket cleanup and restore it even on failure. Verify the
resolved socket path and removal. The same probe passed with a scratch
path longer than Darwin's Unix socket limit. The synthetic flywheel
assembler also uses an explicit private template and stops on allocation
failure. Both changes are limited to tests.

The four-slot release test left slots unused while it waited for the
oldest process. A two-slot regression reproduces the stall. The first
suite needs a marker from the third. The second fails early and frees
its slot. Use the system `xargs -P` on Bash 3 and later to fill released
slots. Keep the existing limit, individual sandboxes, protected child
settings and ordered output. Index results by invocation. With one
slot, two visits to the same suite previously printed the second result
twice and lost the first exit 255. The runner now reports both visits
and fails the run. The hourly job keeps its single slot.

Two overlapping release runs on 23 December 2026 saw the mutation lock
refuse a contender during the third install race and during dead-owner
recovery. A separate cold publication under load took 25.2 seconds,
including 12.6 seconds in file synchronization. This leaves little
margin inside the 30-second lock wait. Run one full qualification per
host. In a parallel run, finish the other suites before starting each
concurrency suite. Keep the production lock, the three simultaneous
installers in each race, all eight rounds and the recovery checks intact.
Single-slot runs retain request order.

The regression fixture requires the ordinary publisher's exit receipt
before either race starts. It failed under the previous runner. It now
passes on Node 22 and 24, including a race-only queue, duplicate visits,
ordered output and failures in either group. The mixed run passed on
both Linux hosts. Independent work on the same disk can still cause
contention, and a refusal must still fail the suite.

Independent review found that the runner accepted a failed scan of a
suite's output. A fixture returning grep status 2 reproduced the false
pass. Only status 1 establishes that the guard marker is absent. Report
a match and a scanner failure separately and fail the run in either
case. The miniature runner uses the real protection preload and tests
both failures alongside clean output.

Keep the same 60 seeded command sequences. Partition whole sequences at
fresh sandbox boundaries inside the existing queue. Assign the deliberate
drift, empty file and vendor update cases to the first group only. The
default mixed run gives one fuzz invocation three of four slots. A focused
run can use four. Single-slot scheduling stays serial. On one Mac the
original suite took 36 minutes 49 seconds during a full run. The four
groups took 17 minutes 19 seconds including lint during concurrent work.
This comparison does not predict the duration of a full release run.

A review found two false passes. Selecting the plan helper ran no tests.
Move it outside the selectable directory. A controlled mutation made a
child exit 2, hid a guard marker in captured stderr and returned a signal
from a healthy check. The old driver still passed. Require each command's
expected exit, reject signals and spawn errors, and propagate captured
guard markers. Only deliberate drift and the two empty-input monitor
cases expect exit 1. Verify the original command digest, group boundaries,
isolated sandboxes and failure accounting in the runner tests.

**2026-12-22.** The bridge suite failed on a host with an empty npx
cache because its isolated writer prefix also hid the installed test source.
Anchor-based fixture reads now check the user npm prefix last. A separate
process with a synthetic home reproduces that layout, verifies that the
writer sees only its sandbox and refuses a marked baseline. The auxiliary
test selects both published signatures and checks the exact edits. The
read-only registry fixture removes both the pattern caller and the embedding
writer that selects its row-aware variant. The full bridge and auxiliary
tests ran on the original modules and passed. The current compatibility
fixture also copies the published key derivation module when the installed
vault imports it. That test previously stopped during import and now passes
on synthetic data. Sequence failures now report the action and monitor exit
status, signal and relevant diagnostic. Qualify an immutable copy of the
staged tree when edits are in progress. Changing the package during a test
correctly prevents a stable publication.

The root, session, reporting and installation tests follow the CLI's nested or hoisted
`cli-core` dependency when no local staging tree exists. The suspension fixture binds
the status predicate on the actual composition descriptor to its private
operator state. The timing test removes both later contributions in reverse
order and checks the result against the output of tag `v4.46.173`. The
symlink escape test now uses a child temporary directory and an outside
destination in the same disposable fixture. The old test assumed the
checkout was outside the temporary base, which failed in a private archive.
All seven affected tests passed from staged Git archives after the corrections.
The historical Gemini suite also passed in the archive when supplied with
the reviewed Brain and Gemini source files through its two existing fixture
options. The local audit directory is outside Git. No installed Brain state
was changed.

On 22 December, the Mac placed both hourly test sandboxes outside the
selected disk directory. The system `mktemp -d` chose its own location
despite the exported `TMPDIR`. Pass explicit templates for the run and
each private child beneath it. Remove the run after collecting every exit
code and report cleanup failure. The two synthetic suites reproduced the
old behaviour. Both now verify their physical location and permissions.
The runner leaves the original scratch directory contents unchanged.

2026-11-03. Recall lifecycle diagnostics require success, unconfirmed-retirement, delayed-close, bounded-output and logging-refusal tests; instrumentation must preserve the native deadline and verdict.
2026-11-02. A marker-preserving foreign edit must fail both shared-file installation and read-only monitor checks; known CLI/plugin compositions remain healthy and status never rewrites live bytes or backups.
2026-10-20. Suite execution defaults to four concurrent suites, with validated `RSP_TEST_JOBS=1..16`; sandboxing and complete failure aggregation remain unchanged. The existing native policy qualification can assess a new pristine artifact before its digest is admitted, without granting that artifact installation authority. Backup/graph tests retain native behavior and reject removed residual guards.

Historical 15 August qualification: Current-release tests now cover Ruflo 3.38.12's native daemon resolver,
native #2878 writer-sharing baseline, residual permission/swarm/neural/helper cwd sites, runnable
custom-prefix discovery without an npm binary, and fail-honest status parity. Brain #102/#103 fixtures
now represent published 4.0.36 bytes rather than an unreleased shape. The complete suite also sandboxes
the monitor-health probe in a fresh process so a green result cannot depend on the developer's real
user-level heartbeat.
**Deciders**: Henrik Pettersen
**Tags**: testing, core, safety

## Context

This package patches compiled `dist` output, so there is no upstream type check and no upstream test suite to
lean on. The tests carry all of it.

And the failure mode that matters is not a red suite. It is a GREEN one that asserts nothing. This has
happened, repeatedly, and every instance was caught only by deliberately breaking the code:

- The property fuzzer's oracle was `state.json`, so 480 steps a run asserted "the files agree with the
  bookkeeping" and never that either agrees with what the user typed. A CLI mutated to uninstall targets the
  user never named passed all 60 sequences.
- Six tests asserted a patch by grepping for the injected STRING. A resolver returning the wrong directory
  would have passed all of them.
- Three tests of the `verify-interface` gate passed because upstream's regex-based JSON parser truncated the
  command at the first quote, so the gate never saw it. They were green because it was blind.
- A test of the monitor destroyed the REAL monitor, because `paths.mjs` reads the sandbox env at module load
  and static imports hoist above the assignment.

## Decision

- **Behavioural, not textual.** Drive the real thing. The `verify-interface` suite feeds the real script the
  real JSON payload on stdin; the resolver is EXECUTED, not grepped.
- **Mutation-test every guard.** Remove the guard, confirm the test fails, and say so. A test that cannot
  fail is worth nothing, and this is the only way to know.
- **The oracle is what the user typed**, never the code under test.
- **Assert the feature still works, not only that the bug is gone.** A gate tightened until it matches
  NOTHING would sail through every false-positive test.
- **Sandbox everything**, before any lib module is imported, or the suite operates on the developer's real
  machine.
- **Never silently truncate coverage.** If a bound is applied, say so.
- **Treat inserted vendor text as literal bytes.** Probe JavaScript replacement tokens directly and assert
  the rendered structure; marker presence and selected substrings do not prove that a transform is correct.
- **Test the host contract, not only the handler.** A valid denial must prevent a following sentinel from
  executing in both host envelopes; empty allow output is different from malformed success JSON.
- **Use the same discovery and outcome model everywhere.** `install`, target `status`, `monitor check`,
  `monitor status`, and `all status` must agree on patched, native-satisfied, not-applicable, and drift.
  A tracked zero-file target or uncovered runnable build is nonzero.
- **Probe the executable replacement.** Native daemon retirement executes root resolution and mutates a
  route back to raw cwd. Native reindex retirement removes one writer's lock call. Either mutation must
  keep the downstream target live.
- **Sandbox module-load configuration.** A test that imported `paths.mjs` before setting its sandbox
  once inspected the real monitor heartbeat. HOME-dependent probes run in a fresh process with the
  sandbox environment established before imports.

## Consequences

Brain #518 regression tests execute native logger and capture functions with
inert memory-driver seams. They reproduce cross-store aggregation before repair,
then prove scope retention, native stderr redaction, cancellation/timeout
precedence, and unchanged two-slot shedding without a new child or memory write.
All dependent source members must qualify together; source reversal and unknown
anchor refusal remain separately tested.

### Test environment checks, 23 December 2026

The optional installed-package test expected AIDefence to flag ordinary
pricing text whenever rule packs were active. AIDefence 3.2.2 accepts that
text in both modes. Compare prose with the native detector configured for
the same mode. Use the package's TI-001 example to check that both scans
honour the startup selection. Forcing packs always on or always off failed
the test on the Mac. The corrected suite passed on the Mac, Gene and Beast
with identical package bytes. On Beast the first CLI check correctly
refused a group-writable test directory. Extracting a fresh private copy
with umask 077 passed with the publication guard unchanged.

Gene rejected a usable fixture socket because the test capped the length
of the temporary directory at 39 characters. Check the byte length of the
complete nested socket name, including room for the terminating NUL, then
bind it and verify the socket at that exact path. On the Mac the old check
rejected a valid 102-byte path. The new check accepted it and rejected a
105-byte path containing multibyte characters.

For the same denied read, Node 24.22 reported the parent directory on Gene
and the Mac, while Node 24.24 on Beast reported the file. Require the
diagnostic to match the child's exact resource and restrict it to those two
paths. A mutation that substituted the file for the reported parent failed.
All nine additional suites passed on both servers and all three focused
Mac suites passed. The tests use the existing permissions.

One parallel run stopped the first all-mode adoption check inside its
fixture lock before V8 recorded coverage. The test killed its own child
after ten seconds. A delay of 10.3 seconds before the first disposable
tick reproduced the timeout. The fixture now waits for the actual exit
and checks the child's own coverage, log and problem records. Bind its
home and Codex directory to the fixture and keep registry calls off the
real client. With the same delay the first tick took 15.458 seconds.
Both incomplete cases exited 1, both clean cases exited 0 and all four
paths ran exactly once per tick. Production monitor limits are unchanged.

The full run under a private home and a `0077` umask exposed five test
assumptions. Check every hook command against the actual fixture adapter
and reject foreign paths. Establish and verify the read-only client fixture
mode before testing preservation. Restore the original diagnostic helper
mode along with its bytes after the missing-file test so that the composer
can check ownership normally. Use a short socket name inside the private
home to fit the macOS path limit. For split input, wait for the child's first
readable event before sending more bytes. A fixed sleep sometimes delivered
one complete JSON value and missed the original double read.

### Positive

- Six vacuous tests were found and fixed, each by mutation.
- The real bugs found by writing the test, rather than reading the code, include our own `state.json` having
  ruflo's #2621 (last-writer-wins dropping writes) in the one file that decides what stays patched.

### Negative

- Mutation testing is manual and slow. It is done at the point a guard is written, not continuously.

### Neutral

- The suite runs independent groups in parallel (each takes its own sandbox), which turns the sum into the max.
  Failure propagation is itself mutation-tested.

## Links

- [ADR-001](ADR-001-source-patch-by-literal-anchors.md), [ADR-028](ADR-028-managed-agentdb-interface-boundary.md)
- `test/`, `scripts/run-tests.sh`
