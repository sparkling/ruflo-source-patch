# Ruflo Codex implementation coverage

**Audit date** 2026-12-24
**Source baseline** upstream Ruflo main `497369ce8b090225285708bc6aaa2e2f89926465`
**Local architecture** [ADR-044](../adr/ADR-044-codex-parity-architecture.md)
**Accepted delivery decision** [ADR-043](../adr/ADR-043-ruflo-in-codex-claude-code-and-rupro.md)
**Plugin inventory** [ruflo-plugin-init-inventory-20261224.md](ruflo-plugin-init-inventory-20261224.md)

## Answer

We know how to design the shared policy core and a thin Codex command-hook
adapter for every missing policy family. We do not have live proof that every
current Codex event can carry out the required behavior, and several Claude
capabilities have no strict Codex equivalent.

The upstream reference is
[ADR-491](https://github.com/ruvnet/ruflo/blob/v3.88.0/v3/docs/adr/ADR-491-ruflo-mods-host-integration-claude-and-codex.md).
It records measured evidence, but its adapter and `--host` support remain
unbuilt in that source revision.

## Coverage by policy family

The ten rows below are the grouped policy rows from ADR-491. A row marked
`proven` has a live assertion in the cited upstream matrix. `Seam identified`
means the Codex event or native surface is known, but the required behavior has
not been proved on the current client route. `Different semantics` means Codex
has a related mechanism that cannot be counted as Claude parity. `No equivalent`
means no supported Codex mechanism was identified.

| Policy family | Codex surface | Status | What we know how to implement |
| --- | --- | --- | --- |
| Routing context | `UserPromptSubmit` with `additionalContext` | Proven | Normalize route and memory data, call shared policy code and return native context. |
| Tool checks | `PreToolUse` permission decision | Proven for Bash only | Reuse the shared deny-only policy. MCP and edit-tool behavior still need live tests. |
| Edit learning | `PostToolUse` | Seam identified | Normalize the event and write through the existing Ruflo owner after the complete payload is understood. |
| Budget ladder | `Stop` and `SessionEnd`, plus post-hoc rollout accounting | Partial | Implement advisory accounting and receipts. A live per-turn budget signal is not established. |
| Subagent hard stop | `SubagentStart` and `SubagentStop` | Seam identified | Test whether `SubagentStart` can deny. Until then, only an external pre-dispatch cap is honest. |
| Compaction carry | `PreCompact` and `PostCompact` | Seam identified | Build the carry payload and test whether Codex accepts and consumes it on the next turn. |
| Trust | Codex hook review and trusted hashes | Different semantics | Report installation and trust separately. The adapter cannot auto-trust hooks. |
| Delivery screen, tool hints, agent trimming and guidance mutation | No matching Codex API found | No equivalent | Provide explicit handoff checks or prompt context only as bounded alternatives. |
| Claude UI surfaces | No Codex UI extension surface | No equivalent | Keep status and panels in RuPro or a separate supported surface. |
| Observability | `Stop`, `SessionEnd` and the Ruflo ledger | Seam identified | Emit a versioned event envelope and verify one durable receipt per event. |

## Practical implementation split

### Implementable through supported Codex surfaces

- Shared, host-neutral policy functions that accept plain data.
- A Codex adapter that reads hook JSON, normalizes it and emits native output.
- Routing context injection through `UserPromptSubmit`.
- Deny-only tool controls where the current Codex event supports them.
- Native Ruflo persistence, exact readback and event deduplication.
- Packaging, manifest validation, hook trust reporting and fresh-session checks.
- Skills, MCP tools, commands and agents exposed through the native plugin
  installation path.
- Explicit handoff screening performed by the lead or worker coordinator.

### Implementable as bounded behavior, after proof

- Post-tool edit learning once the full `apply_patch`, MCP and failure payloads
  are captured.
- Advisory budget warnings and pre-dispatch caps when live cost is unavailable.
- Prompt-level guidance context instead of mutation of the complete Claude
  guidance object.
- External delivery screening at explicit Run handoff boundaries.
- Lifecycle observability through the Codex ledger rather than Claude's
  in-process callbacks.

These are bounded equivalents. They must not be reported as strict parity.

### Not implementable as strict parity by Ruflo alone today

- A guaranteed live cost hard stop based on `session.measure`-style data.
- Interception and screening of arbitrary peer or session delivery inside Codex.
- Mutation of tool descriptions through `toolHints`.
- Mutation of the visible agent list through `agentTrim`.
- Full mutation of Claude's `guidanceContext` object.
- Claude status lines, panes, toasts, segments and `/ruflo-mods` UI.
- Claude's in-process function-hook registration model.

The last item can be approximated with command hooks for supported events, but
that is a different execution model with process-spawn latency and different
trust semantics.

## What the plugin inventory changes

The marketplace has 49 entries. The source inventory has 46 local entries and
three external entries. It finds 43 in-tree Codex hook manifests, of which only
three contain hook definitions in this snapshot. The remaining packages can
still expose skills, MCP tools, commands and agents. Empty Codex hook manifests
do not prove that the plugin is absent, and plugin presence does not prove
Claude lifecycle behavior is active in Codex.

## Evidence links

- [ADR-404, Claude function hooks](https://github.com/ruvnet/ruflo/blob/v3.88.0/v3/docs/adr/ADR-404-claude-code-mods-function-hooks.md)
- [ADR-491, host-neutral core and Codex adapter](https://github.com/ruvnet/ruflo/blob/v3.88.0/v3/docs/adr/ADR-491-ruflo-mods-host-integration-claude-and-codex.md)
- [PR 3755, initial Codex guard contribution](https://github.com/ruvnet/ruflo/pull/3755)
- [PR 3917, merged Codex guard logic](https://github.com/ruvnet/ruflo/pull/3917)
- [PR 4050, Swarm Codex hook rationale](https://github.com/ruvnet/ruflo/pull/4050)
- [PR 5206, compatible empty Codex manifests](https://github.com/ruvnet/ruflo/pull/5206)
- [Issue 2801, Codex lifecycle plugin installation](https://github.com/ruvnet/ruflo/issues/2801)
- [Issue 2854, dual-host plugin alignment](https://github.com/ruvnet/ruflo/issues/2854)
- [Issue 2855, strict Codex hook manifest schema](https://github.com/ruvnet/ruflo/issues/2855)
- [Issue 2721, cross-platform Codex hook execution](https://github.com/ruvnet/ruflo/issues/2721)
- [Issue 2640, duplicate init and plugin hooks](https://github.com/ruvnet/ruflo/issues/2640)
- [Issue 3981, Console session and agent-list limits](https://github.com/ruvnet/ruflo/issues/3981)

## Limits

This is an architecture and evidence assessment. It does not authorize
implementation, client configuration or deployment. The local Brain corpus is
older than the checked-out source, so the live source revision and installed
client behavior remain authoritative. ADR-044 is Proposed and ADR-043 is
Accepted with implementation held behind its native consumer gates.
