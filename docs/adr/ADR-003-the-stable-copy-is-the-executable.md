# ADR-003: The stable copy is the executable; trust provenance, not location

**Status**: accepted
**Date**: 2026-07-14
**Updated**: 2026-12-10. Accepted generation-consistent publication amendment is being implemented.
Private import fixtures pass; installed copies still use the prior mirror.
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

`~/.ruflo-source-patch/lib` is **not a cache. It is the executable.** The hook and the monitor run that
copy, mirrored from the package at install time with the full directory shape preserved (a flat copy breaks
the cross-directory imports at exactly the moment they matter: inside the hook, where the failure is
invisible).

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

Private mechanism and retained-route fixtures pass, with lifecycle actions inert
and no native memory recovery invocation. Production durability and native writer
integration remain under implementation. Old loaded and newly started old
publishers still need a specific handoff; package-local imports during npm
replacement are a separate boundary. This amendment grants no installed mutation,
author restart, target write or automatic timer recovery.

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

- Current per-file sync can change deferred dependencies during a running invocation.
  The successor must preserve its complete graph; publication alone does not prove
  which generation an existing process has loaded.

## Links

- [ADR-015](ADR-015-self-update-from-immutable-tags.md)
- `lib/cwd/stable.mjs`
