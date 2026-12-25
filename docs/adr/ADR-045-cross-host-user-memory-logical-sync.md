# ADR-045 Logical cross-host synchronization for Ruflo user memory

- **Status** Implemented; one-shot sync verified, manual operation remains the active policy
- **Date** 2026-12-25
- **Updated** 2026-12-25. Added the native-MCP sync config and runner, added per-owner pacing, and completed one full logical sync. The first burst attempt was stopped by the Mac native owner with `Rate limit exceeded` before any store call. The paced run completed at 21:21:54.522Z and its receipt is retained under the project scratch root. The vendor RuPro `./impl/format` boundary remains separate.
- **Decision owner** Henrik Pettersen
- **Tags** ruflo, user-memory, cross-host, native-mcp, synchronization
- **Related** [ADR-043](ADR-043-ruflo-in-codex-claude-code-and-rupro.md), [ADR-044](ADR-044-codex-parity-architecture.md)
- **Configuration** [`config/ruflo-user-memory-sync.v1.json`](../../config/ruflo-user-memory-sync.v1.json)
- **Runner** [`scripts/ruflo-user-memory-sync.mjs`](../../scripts/ruflo-user-memory-sync.mjs)

## Context

Mac, Gene and Beast already have separate native `user-patterns` memory owners
bound to each host's local user database. Project memory and user memory are
separate stores. The current owner registry advertises list, search, retrieve
and store, but the live owner does not advertise `memory_export` or
`memory_import`. Copying a SQLite database, WAL, or AgentDB image would race a
live owner and could silently mix transactions. A project must continue to use
the existing `ruflo_user.memory_search` and `ruflo_user.memory_retrieve` tools.

The user requested Mac as the canonical host while allowing reusable learnings
from Gene and Beast to reach the canonical store and then return to every host.

## Decision

Use a one-way logical replication flow through each host's native MCP owner.

1. Read the local `user-patterns` namespace with native `memory_list` and
   `includeContent:true`.
2. Admit only entries with an allow-listed reusable tag. Exclude secret,
   credential, private, client-data and PII tags, and keys that look like
   credentials or private fixtures. Source namespaces are never deleted or
   overwritten.
3. Export Gene and Beast records as JSON in the runner protocol and import them
   into Mac namespaces `user-patterns-source-gene` and
   `user-patterns-source-beast` with native `memory_store` and `upsert:true`.
4. Distribute three logical snapshots from Mac to each replica as
   `user-patterns-source-mac`, `user-patterns-source-gene` and
   `user-patterns-source-beast`. A source namespace is host-qualified to avoid
   key collisions and to preserve provenance.
5. Verify every admitted record with native list comparison and exact
   `memory_retrieve` readback. Repeat runs skip unchanged records and do not
   copy database files.
6. Pace native MCP requests at least 550 ms apart per owner client. This keeps
   the manual run below the installed HTTP owner's 120-request/minute boundary
   without changing the owner service or retrying an uncertain write.

The sync is deliberately manual. No timer or background writer is installed by
this ADR. A future schedule requires its own measured authorization and must
retain the same native owner boundary.

## Consumer integration

Existing projects keep their current `ruflo_user` registration and read user
memory with `memory_search` and exact `memory_retrieve`. They may search their
local `user-patterns` source plus the host-qualified `user-patterns-source-*`
namespaces explicitly. The sync does not redirect project memory, change owner
bindings, merge AgentDB, or create a second memory server.

## Execution record

The runner uses the native MCP SDK and each host's loopback owner token without
printing credentials. Remote transport is SSH only for invoking the same
runner. An initial burst attempt on 2026-12-25 stopped during the first Mac
owner read with a native `Rate limit exceeded` response. No `memory_store`
request was dispatched, and its empty receipt is preserved as a failed attempt.
The runner was then paced at 550 ms between requests per owner and completed a
full run at 21:21:54.522Z. The successful receipt is
`/Users/henrik/Library/Caches/project-scratch/ruflo-user-memory-sync-20261225T211109Z/receipt.json`
with SHA256
`4a16d901000cbb71d5bf4d9bea4a8b796ecff5c7be30e7140f0462dff7b2bce5`.
It selected 57 Mac records, 141 Gene records and 15 Beast records. Gene's
local target stored 27 changed records and verified all 141. Beast stored 15
and verified all 15. Both replicas received and verified all three
host-qualified snapshots through native list and exact retrieve checks.
The pacing boundary has a regression suite in
`test/ruflo-user-memory-sync.mjs`, which uses a fake native owner to prove that
successive calls on one client are separated by the configured interval.

The live `rupro agent hooks status --json` error is independent. Mac, Gene and
Beast all run RuPro/Orca 1.4.214, whose bundled `orcad/out/cli/index.js`
requires `./impl/format` while the bundle ships no such module. This repository
does not patch RuPro vendor files. The supported repair is a RuPro-compatible
vendor runtime update, and this ADR does not claim that update.

The three-host check on 2026-12-25 reproduced the same failure on each host.
The normal `rupro status --json` read remained healthy with the runtime ready
and reachable. Mac resolves the failing bundle under
`/Applications/RuPro.app/Contents/Resources/runtime/orcad`, while Gene and
Beast resolve it under `/usr/lib/RuFlo/runtime/orcad`. No source-patch target
owns those vendor paths, so no replacement or restart was attempted.

## Consequences

### Positive

- Native owners remain the only memory writers.
- WAL and AgentDB files are never copied or opened directly.
- Local source history remains intact and provenance is visible in namespaces.
- Repeated runs are idempotent and verify the consumer-facing read path.

### Limits

- The allow-list is conservative and does not make every local entry shared.
- Deletes and conflict arbitration are intentionally absent. A source correction
  requires an explicit upsert and verification.
- Search ranking and embedding parity across hosts are not guaranteed by a
  logical copy. Exact retrieval is the acceptance proof.
- Manual execution means a host can become stale between runs.
- The first burst attempt was rate-limited and produced no writes. The paced
  run is verified by the retained receipt and live Mac consumer readbacks.
- A broken RuPro vendor diagnostic does not prevent this sync, but it remains an
  open installation defect until the vendor supplies a compatible bundle.
