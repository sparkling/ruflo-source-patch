# ADR-046 New harnesses apply the Codex/Ruflo compensation pattern

- **Status**: Accepted
- **Date**: 2026-12-25
- **Updated**: 2026-12-26. Implemented the focused conformance check while retaining
  the structure-neutral decision. The check lives in
  `scripts/codex-parity-check.mjs` and validates the six saved controls without
  requiring a new project manifest or RuPro entity layout. A harness supplies its
  existing structure through `--harness-spec`, then runs the existing consumer
  check separately. This ADR adds no schema, control plane, timer or new gate
  family.
- **Deciders**: Henrik Pettersen
- **Implementation owner**: ruflo-source-patch
- **Tags**: harness, codex, ruflo, rupro, delivery
- **Related**: [ADR-029](ADR-029-metaharness-codex-project-hooks.md),
  [ADR-042](ADR-042-ruflo-execution-in-codex.md),
  [ADR-043](ADR-043-ruflo-in-codex-claude-code-and-rupro.md),
  [ADR-044](ADR-044-codex-parity-architecture.md)

## Context

The Codex integration uses a harness to compensate for host-boundary gaps in
the Ruflo Claude integration. The saved pattern covers context delivery,
admission, output screening, handoff receipts, bounded budget accounting and
consumer readback. New harnesses must apply the relevant controls instead of
merely referring to them, while remaining delivery tools instead of becoming a
second planning or reporting system.

The existing pattern already provides the delivery rules. Each project keeps
its own supported RuPro structure and native ownership model. The harness must
bind to that structure rather than assume that a Mission, Workflow, Team,
Kanban, Run or any particular record layout exists.

## Decision

New harnesses MUST apply that existing compensation pattern within the existing
delivery structure.

- Discover the host, checkout, project owner and the project's existing RuPro
  structure. Reuse its native owner, plan, assignments, gates and records.
  Create only what that structure requires after verifying absence.
- Preserve the structure's native ownership model and choose one execution
  owner and one delivery path. Do not add a second lead, duplicate runner or
  parallel control plane.
- Map preflight, owned dispatch, gates, review, exact readback, release and
  learning to the structure's native equivalents. Scale the checks to the
  outcome.
- For Codex, use the native plugin manifest and supported command hooks first.
  Reuse shared policy bodies. Add runtime code only for a verified host
  interface difference that configuration cannot express.
- Apply the relevant saved harness controls at the harness boundary. These are
  context delivery, admission, output screening, handoff receipts, bounded
  budget accounting and consumer readback. If a control is out of scope, record
  that in the existing plan or review rather than inventing a new schema.
- Mark direct or unsupported paths as `bypassed`, `unknown` or
  `upstream-blocked`. Never report them as Claude parity.
- Keep the machinery proportional. Do not add a universal manifest,
  capability taxonomy, extra workflow, timer or reporting database solely for
  this ADR.

## Enforcement

The harness review checklist MUST reject a harness that bypasses the project's
native RuPro ownership or coordination, hard-codes optional RuPro entities,
creates a duplicate execution engine, replaces native client hooks or tools,
omits an applicable saved compensation control, omits consumer verification,
or adds machinery without a delivery need.

The conformance check is one focused review of the generated harness and one
harmless consumer run using the project’s existing tests and gates. The
executable contract is `validateHarnessConformance` with the six
`COMPENSATION_CONTROLS` exported by `scripts/codex-parity-check.mjs`.
Each harness invokes:

`node scripts/codex-parity-check.mjs --phase conformance --harness-spec
<existing-structure-spec> --receipt-root <disk-backed-evidence>`

before the existing consumer check. The spec records the native owner,
delivery path, applied controls, consumer-check presence and any explicitly
unsupported capability. It is an invocation input, not a required project
file or a second control plane. The
structure-neutral live check is
`node scripts/codex-parity-check.mjs --phase live-consumer --project-root
<checkout> --receipt-root <disk-backed-evidence>`. A hook exit code, ready flag
or submitted receipt alone cannot close the check.

## Consequences

### Positive

- New harnesses follow the delivery pattern already used by the projects.
- Codex gaps receive bounded compensation without pretending to be native
  Claude behavior.
- One native owner and one delivery path keep ownership and evidence clear.
- The harness remains focused on verified delivery.

### Negative

- Unsupported host behavior remains an explicit limitation.
- Brokered checks apply only to work that passes through the harness.
- Independent review and exact readback remain release steps.

### Neutral

- This ADR does not change Ruflo, Codex or Claude clients.
- It does not require a new schema, plugin, timer or background service.
- Capability matrices remain optional project planning material under ADR-044.

## Verification and retirement

Verify the pattern with one generated harness that discovers and reuses an
existing RuPro structure, completes a harmless task through that structure,
records the consumer result, passes independent review and performs exact
readback. The live check must report the observed Codex lifecycle and the
native surfaces it found without requiring a particular RuPro entity layout.
Advisory Codex warning items remain evidence and do not fail acceptance, while
failed tool or turn items do.

Revise this ADR when the delivery guide or supported host contract changes.

## Links

- [ADR-016](ADR-016-tests-are-behavioural-and-mutation-tested.md)
- [ADR-020](ADR-020-plugin-targets-compose.md)
- [ADR-029](ADR-029-metaharness-codex-project-hooks.md)
- [ADR-044](ADR-044-codex-parity-architecture.md)
- [Delivery guide](../../.config/ruflo/delivery-guide.md)
- [Ruflo native Codex hook example](https://github.com/ruvnet/ruflo/blob/v3.88.0/plugins/ruflo-sparc/hooks/codex-hooks.json)
