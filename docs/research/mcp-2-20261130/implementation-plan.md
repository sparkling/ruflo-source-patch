# MCP adoption implementation plan

Prepared 30 November 2026 from the [research report](report.md). This is a reviewable production adoption proposal, not an executed migration. The owner subsequently commissioned the isolated [compatibility lab](compatibility-results.md), which is implemented and tested. Owner acceptance still precedes retained learning. No product route, service, persistent client configuration or managed store was changed.

The intended first outcome is **one existing read-only knowledge skill available through its existing shared MCP facade, with unchanged retrieval semantics and a verified native client**. Modern protocol and durable Tasks work should follow demonstrated requirements, not a blanket “MCP 2.0 upgrade.”

## Ownership and invariants

| Responsibility | Existing owner or boundary | Required invariant |
| --- | --- | --- |
| Shared local knowledge transport | Semantic Product shared facade on HZ, laptop consumers | One authenticated source owner; lightweight client transports; no copied per-project implementations |
| Source-specific content | AI-BA, BA, EA research, SA, Product | Fixed canonical source, exact evidence and read-only admission rules |
| Project and user memory | Native Ruflo project owner and separate `ruflo_user` | Same stores and permissions; no migration, second driver or raw database access |
| AWS knowledge publication | EA research HTTP/MCP runtime and existing OAuth owner | Separate authenticated publication; retain snapshot age and provenance |
| Installed Ruflo/Brain defect repairs | Existing dedicated source-patch repair agent | One writer per affected file; issue-backed patches only for evidenced shared defects |
| Vendor applications | Official Claude, Codex, Gemini and Antigravity | Supported MCP configuration, plugins, hooks and skills; no client-source patch or replacement adapter |

Work directly in each owner's existing `main` checkout. Preserve concurrent edits. Agree the integration order with the existing repair owner before overlapping changes; do not start an additional worker for this proposal by default. Keep the five shared knowledge connections at user level on each host. Keep EA operational memory excluded.

## First slice

### Establish the exact baseline

The source owners should record the exact package lock, resolved server SDK, executable hashes, source bindings and supported client versions before changing code. Separate current source, published package, installed bytes and exercised behavior. Static observations in the report are a starting point, not release evidence.

Inventory the already existing vendor-client modifications and launch adapters. Disclose any modified client; do not call it stock. Reconcile only through authorized supported integration points, preserving live conversation custody and held authors. A dependency upgrade does not authorize restarting unrelated sessions or replaying pending calls.

Capture a bounded existing read-only workflow for one source: search, exact document/readback, provenance and an empty search. Use synthetic records for protocol fixtures. Avoid broad live recall sweeps or production write probes. Record representative latency and process/resource use so a protocol change cannot silently add a heavy owner per client.

### Choose the smallest server change

Owner files to inspect and change only when necessary:

- Semantic Product `package.json` and its lockfile for the chosen official SDK dependencies.
- `scripts/knowledge-local-client.mjs` for the existing stdio facade's capability and method projection.
- `scripts/knowledge-local-service.mjs` for the existing authenticated HTTP service boundary.
- The existing shared source facade and skill source, with source-specific configuration supplied by each knowledge owner.

The current facade forwards tools only. The pilot must carry skill and resource methods across every actual hop; exposing them on an inner server is insufficient. Prefer the SDK's existing Skills loader and attachment facilities. Preserve native transport negotiation rather than creating a generic compatibility framework. The SDK release documents support for both protocol eras, so a skill pilot need not force every consumer onto 2026-07-28. [Official SDK release](https://github.com/modelcontextprotocol/typescript-sdk/releases/tag/v2.4.0).

Qualify package exports and their supported runtime before committing a dependency change. The migration guide could not be fully acquired in this run, and the helper attachment API is experimental. Confirm those details from the exact package and current official guide during implementation. No manual Brain upgrade is part of this slice.

### Serve one existing skill

Select one approved retrieval skill and reuse its source text. Keep the initial bundle to instructions and references required for a bounded read-only workflow. Exclude execution scripts, broad filesystem exposure and any account material. Retain local/plugin packaging for clients without remote Skills support.

Use the native SDK manifest, digest and resource handling. Preserve identity by server plus skill URI, stable bundle contents and private cache scope where access differs. Validate requested resource paths against the selected bundle; do not expose arbitrary local files or turn a memory key into a filesystem path. Leave optional directory and notification capabilities absent unless fully implemented. [Skills contract](https://modelcontextprotocol.io/extensions/skills/overview).

Acceptance: the chosen native Claude surface discovers the skill, fetches the complete approved bundle, follows its source-bound workflow and returns the same exact evidence as the baseline. Its native approval/activation behavior must remain observable. A manually pasted instruction or a successful tools/list call is not remote-skill acceptance.

## Compatibility qualification

Run the owner repository's existing tests and build, adding focused regressions only for changed behavior. The isolated SDK fixture now passes both eras, Skills integrity, subscriptions, elicitation and bounded legacy Tasks lifecycle checks. Native Claude/Codex discovery was exercised, but tool-use acceptance remains blocked by the exact client failures recorded in the [lab results](compatibility-results.md). Production acceptance is still required.

| Check | Required proof |
| --- | --- |
| Legacy consumer | Existing initialize/tool workflow still succeeds; legacy session/source identity and permission guards remain effective. |
| Modern consumer | Native per-request discovery/capability negotiation behaves correctly; unsupported versions/methods and malformed metadata return honest errors. |
| Capability truth | Every advertised method works; unimplemented Skills, resources, subscriptions or Tasks remain absent. |
| Shared facade | All required methods and errors cross the stdio/HTTP boundary without creating another corpus owner. |
| Bundle integrity | Missing file, digest mismatch, unauthorized URI, traversal and cross-source read are refused; same-name skills from different servers remain distinct. |
| Retrieval preservation | Tool schemas, exact readback, provenance, archive visibility and successful empty search preserve their meanings. |
| Cancellation and EOF | Client shutdown settles owned transports and work; other clients and shared owners remain available; no write is automatically replayed. |
| Client authorization | Read-only source restrictions and native client consent remain effective regardless of descriptive tool hints or skill instructions. |
| Resource use | A bounded multi-client trial retains the existing heavy-owner count and shows no continuing work after owned shutdown. |

Protocol fixtures must exercise both JSON and supported streaming responses, request metadata validation, notification handling and the chosen backward-compatibility path. Use the official transport implementation for protocol mechanics. Do not remove legacy isolation merely because the modern protocol no longer assigns sessions. [Compatibility rules](https://modelcontextprotocol.io/specification/2026-07-28/basic/versioning).

### Native client acceptance record

For each trial, record product/surface, exact version, plan or entitlement when relevant, transport, actual negotiated protocol, declared extensions, server artifact, outcome and remaining limitation. Redact account and token data. A success on one surface is not inherited by another.

| Trial order | Scope |
| --- | --- |
| 1 | Documented Claude Code interactive surface with Skills support, at least 2.1.331 and applicable plan/feature configuration. |
| 2 | Existing Claude connector surface, with its own admin and entitlement checks. |
| 3 | Existing local Codex/ChatGPT desktop and native Gemini/Antigravity consumers as compatibility regressions for current tools. |
| Later | Remote Skills or Tasks on other clients only after current official release evidence and observed support. |

One-shot Claude print mode is excluded from Tasks acceptance. Its streaming and GUI modes have different restrictions; use the exact [Claude Code support documentation](https://code.claude.com/docs/en/mcp), not a version-only rule. Do not patch clients to make an unsupported mode pass.

## Separate AWS slice

The published knowledge endpoints are not the same deployment as the HZ/laptop connections. Continue using the existing authenticated publication owner. Do not expose local loopback services or register a new public app merely to complete a local protocol pilot.

Specific existing files to qualify:

- EA `site/research/knowledge-mcp.mjs`: server capabilities, SDK transport and the current buffered response conversion.
- `site/research/http-server.mjs`: required MCP header propagation through the existing origin-protected HTTP boundary.
- `site/research/knowledge-mcp-runtime.mjs`: existing shared source owners, readiness and snapshot provenance.
- Existing OAuth/metadata owner: compatibility with each supported remote client's registration and resource requirements.

Modern HTTP requires matching metadata and mirrored headers. The current gateway does not forward the newly required method/name headers. Update its existing allowlist carefully and test case handling, encoded names, mismatch rejection, unsupported versions and source authorization through the real deployment stack. Do not interpret client-supplied headers as permission. [HTTP specification](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/streamable-http).

If subscriptions or progress streaming are required, prove streaming through the MCP handler, outer HTTP service and deployed proxy/CDN. The current `response.text()` buffering must be considered before enabling a listener. Do not add streaming infrastructure when the selected tools and skill bundle are adequately served by finite JSON requests.

Retain bearer authorization, exact resource audience, existing scopes, issuer checks, origin protection and canonical source selection. Missing bearer credentials must not gain access through website cookies. Ensure AWS results continue to identify dated source snapshots and never imply live access to the local research store.

For ChatGPT, use the existing supported remote plugin route and packaged skills until remote Skills support is established. For Gemini, first verify eligibility and current Google requirements; the current docs describe a preview platform and account/region restrictions. Google still documents DCR or preconfigured clients, so CIMD-only changes cannot be assumed compatible. Do not weaken the existing authorization service to match a broad example. [Google OAuth guide](https://developers.google.com/connected-apps/mcp/oauth).

AWS acceptance requires authenticated positive reads and negative audience/scope/source tests, exact snapshot provenance, existing-client compatibility and the actual deployed artifact identity. Static source review and a healthy endpoint alone are insufficient.

## Conditional Tasks slice

This slice is unnecessary unless a real user workflow has a long-running operation with an existing durable owner. Identify that owner and its supported API first. Native Tasks requester helpers and an old-generation sampling receiver are not proof of a modern task-serving job system. [Native Tasks package guide](https://modelcontextprotocol.github.io/ext-tasks/typescript/).

For a justified operation, map its existing identity, status, result, authorization and cancellation to the official Tasks contract. Reuse its current durable storage and execution service. Do not build a new queue, client lifecycle manager or replacement model adapter. If no suitable owner exists, return a concrete design gap and defer this slice.

Acceptance must cover:

- A durable task exists before its handle is returned, and the same authorized caller can retrieve its outcome after connection loss.
- Unsupported clients receive the existing supported behavior, without an unnegotiated task response.
- Pending, completed, failed, cancelled and input-required states retain their precise meanings; terminal errors never look like success.
- Cancellation is cooperative and reports already completed effects honestly. Client disconnect and application cancellation are not conflated.
- Cross-user/source access, expiry, malformed input, restart and unknown outcome preserve authorization and custody.
- Repeated calls cannot accidentally repeat a non-idempotent effect; reuse the operation's existing receipt or reconciliation mechanism.

The existing paused author and historical unknown outcomes remain held. A new Tasks capability provides no authority to resume them. No task should be added merely to avoid the native permissions or completion behavior of `agy`, Claude or Codex.

## Release and rollback

Release each coherent slice from its owning repository using existing scoped validation and release conventions. For this repository, any actual patch follows main-only immutable semantic-version tags; do not apply Brain release-proof here. Preserve unrelated edits and commit only the selected slice.

Before replacing a live Ruflo owner, qualify published bytes against every physical patch claimant, including Brain's resolved CLI. Complete one owner's dependency checks, immediate patch reapplication and installed-composition proof before replacing another. Refresh actual clients only with their owned live-call custody established. No manual Brain upgrade, client-source edit or hidden provider/model mapping is authorized.

Rollout sequence: one isolated fixture composition, one approved native client, one source owner on HZ, its laptop consumers, then the remaining shared-facade consumers. AWS publication is a separate release. Do not run simultaneous owner replacements. Record candidate, published, installed and native-verified status separately.

Rollback restores the previous verified server artifact and supported configuration. Preserve all source stores, grants, task receipts, active handles and unknown outcomes. Drain or explicitly hold in-flight work before switching; never clear memory, erase sidecars or replay uncertain writes to make rollback appear clean. If a task format cannot be read by the old artifact, keep its owner available until those tasks settle instead of discarding their state.

Existing `ruflo-mcp-subscriptions` retirement requires its established native behavior proof; the legacy HTTP-session target requires its own isolation proof. A protocol announcement is not a retirement condition. Any newly evidenced shared defect must first be matched to an upstream issue, with self-contained reproduction and public evidence. Update the existing issue and README when correcting our own patch; do not invent a new upstream defect.

## Completion evidence

The first slice is complete only when the shared facade serves the one approved skill through a supported native client, existing tool semantics and source boundaries are unchanged, relevant regressions pass, the exact released artifact is installed and the actual client outcome is recorded. Tasks, other-client extension support and AWS rollout may remain separately deferred with explicit reasons.

After coordinator review and owner acceptance, consolidate only validated reusable process lessons through the correct native memory connection with exact readback. Keep repository-specific paths and findings in the repository's own context; do not promote private implementation details to user-patterns. No research or pattern write has been made by this run.
