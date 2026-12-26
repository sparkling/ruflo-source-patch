# Ruflo Codex unknown implementation list

**Audit date** 2026-12-24
**Parent assessment** [ruflo-codex-implementation-coverage-20261224.md](ruflo-codex-implementation-coverage-20261224.md)
**Architecture** [ADR-044](../adr/ADR-044-codex-parity-architecture.md)
**Delivery decision** [ADR-043](../adr/ADR-043-ruflo-in-codex-claude-code-and-rupro.md)

This register lists what is still unknown before implementation can be called
complete. It distinguishes an unanswered Codex behavior from a capability that
has already been identified as unavailable.

**2026-12-26 follow-up.** The [live proof register](../plans/codex-parity-matrix.json)
and [ADR-044](../adr/ADR-044-codex-parity-architecture.md#beast-interactive-checks-on-2026-12-26)
record the Beast results. U-03 found that `SubagentStart` cannot stop a child.
The earlier `PreToolUse` event successfully denied a direct spawn. U-04 verified
manual carry through `SessionStart` after compaction. U-08 verified one project
refusal and one plugin observation for a single MCP request.

## Original proof questions on 2026-12-24

| ID | Unknown | Required proof | Upstream references |
| --- | --- | --- | --- |
| U-01 | Whether `PreToolUse` reaches MCP calls and edit tools with the same deny semantics already seen for Bash | Run harmless allow, deny, malformed and timeout cases for Bash, MCP and `apply_patch` on the current client and provider | [ADR-491](https://github.com/ruvnet/ruflo/blob/v3.88.0/v3/docs/adr/ADR-491-ruflo-mods-host-integration-claude-and-codex.md), [PR 3917](https://github.com/ruvnet/ruflo/pull/3917) |
| U-02 | The complete `PostToolUse` payload for successful and failed edits | Capture native envelopes for `apply_patch`, shell edits, MCP calls and failures, then verify the Ruflo reader accepts them | [ADR-512](https://github.com/ruvnet/ruflo/blob/v3.88.0/v3/docs/adr/ADR-512-learning-loop-on-classic-hooks.md), [Issue 3981](https://github.com/ruvnet/ruflo/issues/3981) |
| U-03 | Whether `SubagentStart` can deny a new child | Exercise an actual child launch and verify denial, child absence and parent receipt | [ADR-491](https://github.com/ruvnet/ruflo/blob/v3.88.0/v3/docs/adr/ADR-491-ruflo-mods-host-integration-claude-and-codex.md) |
| U-04 | Whether `PreCompact` can append carry instructions that the next turn consumes | Trigger a real compaction, record hook output, start the next turn and verify the marker reaches the model | [ADR-491](https://github.com/ruvnet/ruflo/blob/v3.88.0/v3/docs/adr/ADR-491-ruflo-mods-host-integration-claude-and-codex.md) |
| U-05 | Whether current Codex exposes live cost information usable by a hook | Compare hook-time data with the native rollout ledger and test missing, delayed and contradictory cost values | [ADR-491](https://github.com/ruvnet/ruflo/blob/v3.88.0/v3/docs/adr/ADR-491-ruflo-mods-host-integration-claude-and-codex.md), [ruflo cost tracker](https://github.com/ruvnet/ruflo/tree/v3.88.0/plugins/ruflo-cost-tracker) |
| U-06 | Whether installed plugin hooks are active on the current route after human trust review | Verify `codex plugin list`, `/hooks`, trusted hashes, a fresh session and one harmless invocation | [Issue 2801](https://github.com/ruvnet/ruflo/issues/2801), [Issue 2854](https://github.com/ruvnet/ruflo/issues/2854) |
| U-07 | Whether the current loader exposes the intended command and skill bindings for every installed plugin | Compare the 49-entry marketplace inventory with native plugin and skill discovery, preserving empty manifests as valid findings | [Issue 2854](https://github.com/ruvnet/ruflo/issues/2854), [marketplace](https://github.com/ruvnet/ruflo/blob/v3.88.0/.claude-plugin/marketplace.json) |
| U-08 | Whether Codex and Ruflo produce one effect when project and plugin hooks overlap | Run one event through both paths and prove one policy decision, one receipt and one persisted record | [Issue 2640](https://github.com/ruvnet/ruflo/issues/2640), [Issue 2721](https://github.com/ruvnet/ruflo/issues/2721) |
| U-09 | Whether command-hook process latency is acceptable on the supported host matrix | Measure cold and warm hooks, concurrent hooks, timeouts and detached evidence latency | [ADR-491](https://github.com/ruvnet/ruflo/blob/v3.88.0/v3/docs/adr/ADR-491-ruflo-mods-host-integration-claude-and-codex.md), [Issue 2721](https://github.com/ruvnet/ruflo/issues/2721) |
| U-10 | Whether the actual Ruflo learning consumer accepts Codex-shaped records and later retrieves them | Write one record through the real native owner, read it from a fresh process, and verify exact key, namespace and value | [ADR-043](../adr/ADR-043-ruflo-in-codex-claude-code-and-rupro.md), [ADR-512](https://github.com/ruvnet/ruflo/blob/v3.88.0/v3/docs/adr/ADR-512-learning-loop-on-classic-hooks.md) |

## Capabilities with no strict Codex implementation identified

These are not merely untested. The reviewed source and current Codex surface do
not expose an equivalent mechanism.

| ID | Claude capability | Why strict parity is currently unavailable | Relevant references |
| --- | --- | --- | --- |
| B-01 | Live budget measurement and guaranteed cost hard stop | Ruflo can account for rollout cost after the fact, but no live `session.measure`-style signal or guaranteed pre-subagent stop was identified | [ADR-491](https://github.com/ruvnet/ruflo/blob/v3.88.0/v3/docs/adr/ADR-491-ruflo-mods-host-integration-claude-and-codex.md) |
| B-02 | Delivery screening across peer and session delivery | Codex exposes tool and lifecycle hooks, but no peer/session delivery interception surface equivalent to the Claude function hook | [ADR-404](https://github.com/ruvnet/ruflo/blob/v3.88.0/v3/docs/adr/ADR-404-claude-code-mods-function-hooks.md), [ADR-491](https://github.com/ruvnet/ruflo/blob/v3.88.0/v3/docs/adr/ADR-491-ruflo-mods-host-integration-claude-and-codex.md) |
| B-03 | Tool-description hints | Codex hook output can deny or update a tool input in supported cases, but no supported mutation of the tool description was found | [ADR-491](https://github.com/ruvnet/ruflo/blob/v3.88.0/v3/docs/adr/ADR-491-ruflo-mods-host-integration-claude-and-codex.md), [MetaHarness host ADR](https://github.com/ruvnet/metaharness/blob/main/docs/adrs/ADR-004-host-integration-model.md) |
| B-04 | Agent-list trimming | No Codex hook or plugin API was found that changes the visible or available agent list for a turn | [ADR-491](https://github.com/ruvnet/ruflo/blob/v3.88.0/v3/docs/adr/ADR-491-ruflo-mods-host-integration-claude-and-codex.md), [Issue 3981](https://github.com/ruvnet/ruflo/issues/3981) |
| B-05 | Full guidance-context mutation | `additionalContext` can add text, but no equivalent object-level guidance mutation or ownership model was identified | [ADR-491](https://github.com/ruvnet/ruflo/blob/v3.88.0/v3/docs/adr/ADR-491-ruflo-mods-host-integration-claude-and-codex.md) |
| B-06 | Claude status lines, panes, toasts and `/ruflo-mods` UI | Codex does not expose a supported plugin UI extension surface for these Claude views | [ADR-491](https://github.com/ruvnet/ruflo/blob/v3.88.0/v3/docs/adr/ADR-491-ruflo-mods-host-integration-claude-and-codex.md) |
| B-07 | Claude in-process function-hook registration | Codex loads command hooks as processes and does not expose Claude's `modules` registration model | [ADR-404](https://github.com/ruvnet/ruflo/blob/v3.88.0/v3/docs/adr/ADR-404-claude-code-mods-function-hooks.md), [PR 4050](https://github.com/ruvnet/ruflo/pull/4050), [PR 5206](https://github.com/ruvnet/ruflo/pull/5206) |

## Impact of each strict-parity gap

| ID | Direct impact | Operational consequence |
| --- | --- | --- |
| B-01 | No proven live cost signal or exact budget stop | A subagent or long task can exceed its intended budget before post-hoc accounting detects it. |
| B-02 | No automatic interception point for every peer or session handoff | Unscreened instructions, secrets or prompt injection can cross a delivery path that does not pass through Ruflo. Explicit Run handoffs remain available, but they do not cover arbitrary client delivery. |
| B-03 | Tool descriptions cannot receive dynamic Ruflo hints | The model may miss context-specific constraints. Safety depends on prompt context and separate policy checks. |
| B-04 | The Codex-visible agent list cannot be narrowed dynamically | An unsuitable agent can remain visible and selectable. Coordinator-side dispatch restrictions can still prevent assignment. |
| B-05 | Only additive prompt context has a known route | Guidance can be stale, incomplete or lower priority than the full Claude guidance object. Routing quality and policy consistency can degrade. |
| B-06 | Ruflo state is absent from the Codex client UI | Operators need RuPro, the standalone TUI or another supported surface for status, warnings, budgets and lifecycle visibility. |
| B-07 | Hooks run as separate processes with a different trust and state boundary | Per-event overhead increases, callback state is narrower and Claude-specific in-process behavior cannot be reproduced byte-for-byte. |

## Known bounded alternatives

These alternatives are technically plausible, but none should be labelled
strict parity without the proof gates in ADR-044.

| Strict capability | Bounded alternative | Limitation |
| --- | --- | --- |
| Live budget hard stop | Post-hoc cost accounting plus a pre-dispatch cap | Cannot guarantee a stop at the exact budget boundary. |
| Peer/session delivery screening | Lead-owned screening at explicit Run handoffs | Does not intercept arbitrary client delivery. |
| Tool-description hints | `additionalContext` or a skill instruction | The model sees guidance, not a changed tool definition. |
| Agent-list trimming | Coordinator chooses an allowed worker set | The Codex client’s own list remains unchanged. |
| Full guidance mutation | Prompt-level context projection | Does not reproduce Claude’s guidance object semantics. |
| Function hooks | Native command-hook adapter over shared policy code | Adds process and trust boundaries and cannot provide Claude’s in-process ABI. |
| Claude UI | RuPro or standalone TUI status views | The view is outside the Codex client. |

## Release rule

Do not call the integration complete while any `U-*` item remains untested or
any `B-*` item is presented as native parity. ADR-044's native seam,
consumer, safety, persistence, deduplication, packaging, independent review and
parity gates remain the release criteria.
