# Harness coverage of the Ruflo Codex parity gap

**Audit date** 2026-12-24
**Parent assessment** [ruflo-codex-implementation-coverage-20261224.md](ruflo-codex-implementation-coverage-20261224.md)
**Unknowns register** [ruflo-codex-unknown-implementation-list-20261224.md](ruflo-codex-unknown-implementation-list-20261224.md)
**Architecture** [ADR-044](../adr/ADR-044-codex-parity-architecture.md)
**Deep research** [ruflo-codex-harness-deep-research-20261224.md](ruflo-codex-harness-deep-research-20261224.md)

## Current assessment before deep research

A harness can mitigate the operational impact of every listed strict-parity
gap at a system boundary. Six of the seven gaps have a useful bounded strategy.
Tool-description hints work only for tools the harness owns or wraps. None of
the seven becomes strict Codex-native parity through a harness.

| Gap | Harness strategy | Boundary that remains |
| --- | --- | --- |
| Live budget hard stop | Reserve budget before dispatch, track spend, stop new work and cancel at task boundaries | No guarantee of an exact live cost threshold |
| Peer and session screening | Route Run handoffs through a screening broker and quarantine unsafe deliveries | Direct Codex delivery outside the broker bypasses it |
| Tool-description hints | Wrap harness-owned tools with richer descriptions and task context | Native Codex tool descriptions remain unchanged |
| Agent-list trimming | Maintain an approved roster and refuse dispatch to excluded agents | Codex's own visible agent list remains unchanged |
| Guidance-context mutation | Build per-task context envelopes and inject them at launch or prompt time | Full Claude guidance-object precedence remains unavailable |
| Claude UI surfaces | Provide status and warnings through RuPro, a TUI or a dashboard | The views do not appear inside Codex |
| Claude function hooks | Run shared policy through lifecycle wrappers and command hooks | Process, timing and trust semantics differ from Claude's in-process callbacks |

## Coverage statement

- Seven of seven gaps have a possible harness-level mitigation.
- Six of seven have meaningful bounded system behavior.
- Tool hints are partial and apply only to harness-owned tools.
- Zero of seven become strict Codex-native parity.

This document records the assessment only. It does not authorize a harness
implementation, client configuration change or deployment. The completed
[deep-research report](ruflo-codex-harness-deep-research-20261224.md) verifies
the host adapter, broker, budget, delivery, roster, context and UI claims
against upstream code and current local sources. It preserves the distinction
between a bounded system mitigation and strict Codex-native parity.
