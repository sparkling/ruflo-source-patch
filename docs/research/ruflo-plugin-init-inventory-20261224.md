# Ruflo plugin and initialization inventory

**Audit date** 2026-12-24
**Marketplace source** `.claude-plugin/marketplace.json`
**Ruflo source revision** `497369ce8b090225285708bc6aaa2e2f89926465`

This inventory closes the plugin gap in the Claude and Codex initialization
reports. It enumerates every marketplace entry, its source, manifest and hook
surfaces, MCP declaration, packaged component counts and plugin-specific
init-like entrypoints.

The marketplace contains 49 entries. 46 are in the Ruflo checkout. Three are
external Git subdirectory plugins and were inspected at the marketplace
declared revisions.

Counts are source file counts. They show package contents, not installation,
trust or runtime activation.

## Marketplace inventory

| Plugin | Source | Claude manifest | Codex manifest | Claude hooks | Codex hooks | MCP | Commands | Agents | Skills | Hook files | Scripts |
| --- | --- | --- | --- | --- | --- | --- | ---: | ---: | ---: | ---: | ---: |
| `ruflo-core` | `./plugins/ruflo-core` | yes | no | yes | none | yes | 2 | 4 | 5 | 1 | 24 |
| `ruflo-ai-team` | `./plugins/ruflo-ai-team/directory` | yes | no | no | none | yes | 6 | 4 | 6 | 0 | 0 |
| `ruflo-x-gateway` | `./plugins/ruflo-x-gateway/directory` | yes | no | no | none | yes | 0 | 0 | 0 | 0 | 0 |
| `ruflo-deepseek-harness` | `./plugins/ruflo-deepseek-harness` | yes | yes | yes | empty | no | 1 | 1 | 2 | 8 | 4 |
| `ruflo-swarm` | `./plugins/ruflo-swarm` | yes | yes | yes | empty | no | 2 | 2 | 2 | 20 | 3 |
| `ruflo-loop-workers` | `./plugins/ruflo-loop-workers` | yes | yes | yes | empty | no | 2 | 1 | 2 | 6 | 1 |
| `ruflo-security-audit` | `./plugins/ruflo-security-audit` | yes | yes | yes | empty | no | 1 | 1 | 2 | 8 | 1 |
| `ruflo-rag-memory` | `./plugins/ruflo-rag-memory` | yes | yes | yes | empty | no | 2 | 1 | 2 | 9 | 1 |
| `ruflo-testgen` | `./plugins/ruflo-testgen` | yes | yes | yes | empty | no | 1 | 1 | 3 | 7 | 3 |
| `agentic-qe-fleet` | [agentic-qe](https://github.com/proffesor-for-testing/agentic-qe) `v3.15.17` `b177b2315521376b83f2eed40e4994fd7581d067` | yes | no | yes | none | yes | 9 | 11 | 40 | 21 | 2 |
| `agentdb` | [agentdb](https://github.com/ruvnet/agentdb) `main` `27678c302e6c70d6db800c9ad1259b41800f420e` | yes | no | yes | none | yes | 1 | 1 | 3 | 6 | 2 |
| `agentic-flow` | [agentic-flow](https://github.com/ruvnet/agentic-flow) `main` `d19737b8574c956d17d695f09113e8b445d965b0` | yes | no | yes | none | yes | 1 | 2 | 4 | 5 | 2 |
| `ruflo-docs` | `./plugins/ruflo-docs` | yes | yes | yes | empty | no | 1 | 1 | 2 | 8 | 1 |
| `ruflo-autopilot` | `./plugins/ruflo-autopilot` | yes | yes | yes | empty | no | 2 | 1 | 2 | 8 | 1 |
| `ruflo-intelligence` | `./plugins/ruflo-intelligence` | yes | yes | yes | empty | no | 2 | 1 | 3 | 9 | 1 |
| `ruflo-agentdb` | `./plugins/ruflo-agentdb` | yes | yes | yes | empty | no | 2 | 1 | 2 | 13 | 2 |
| `ruflo-aidefence` | `./plugins/ruflo-aidefence` | yes | yes | yes | empty | no | 1 | 1 | 2 | 8 | 1 |
| `ruflo-protector` | `./plugins/ruflo-protector` | yes | yes | yes | empty | no | 0 | 0 | 0 | 14 | 2 |
| `ruflo-browser` | `./plugins/ruflo-browser` | yes | yes | yes | empty | no | 1 | 1 | 10 | 8 | 3 |
| `ruflo-jujutsu` | `./plugins/ruflo-jujutsu` | yes | yes | yes | empty | no | 1 | 1 | 2 | 6 | 1 |
| `ruflo-agent` | `./plugins/ruflo-agent` | yes | yes | yes | empty | no | 2 | 9 | 5 | 9 | 1 |
| `ruflo-workflows` | `./plugins/ruflo-workflows` | yes | yes | yes | empty | no | 8 | 3 | 5 | 8 | 14 |
| `ruflo-daa` | `./plugins/ruflo-daa` | yes | yes | yes | empty | no | 1 | 1 | 2 | 8 | 1 |
| `ruflo-ruvllm` | `./plugins/ruflo-ruvllm` | yes | yes | yes | empty | no | 1 | 1 | 3 | 9 | 1 |
| `ruflo-rvf` | `./plugins/ruflo-rvf` | yes | yes | yes | empty | no | 1 | 1 | 2 | 9 | 1 |
| `ruflo-plugin-creator` | `./plugins/ruflo-plugin-creator` | yes | yes | yes | empty | no | 1 | 1 | 3 | 5 | 3 |
| `ruflo-goals` | `./plugins/ruflo-goals` | yes | yes | yes | empty | no | 1 | 4 | 5 | 9 | 6 |
| `ruflo-adr` | `./plugins/ruflo-adr` | yes | yes | yes | yes | no | 1 | 1 | 5 | 10 | 17 |
| `ruflo-cost-tracker` | `./plugins/ruflo-cost-tracker` | yes | no | yes | none | no | 1 | 1 | 24 | 1 | 47 |
| `ruflo-ddd` | `./plugins/ruflo-ddd` | yes | yes | yes | yes | no | 1 | 1 | 3 | 10 | 1 |
| `ruflo-federation` | `./plugins/ruflo-federation` | yes | yes | yes | empty | no | 1 | 1 | 3 | 8 | 1 |
| `ruflo-graph-intelligence` | `./plugins/ruflo-graph-intelligence` | yes | yes | yes | empty | no | 0 | 0 | 1 | 10 | 1 |
| `ruflo-iot-cognitum` | `./plugins/ruflo-iot-cognitum` | yes | yes | yes | empty | no | 1 | 4 | 5 | 9 | 1 |
| `ruflo-knowledge-graph` | `./plugins/ruflo-knowledge-graph` | yes | yes | yes | empty | no | 1 | 1 | 2 | 6 | 1 |
| `ruflo-market-data` | `./plugins/ruflo-market-data` | yes | yes | yes | empty | no | 1 | 1 | 2 | 6 | 1 |
| `ruflo-migrations` | `./plugins/ruflo-migrations` | yes | yes | yes | empty | no | 1 | 1 | 2 | 8 | 1 |
| `ruflo-neural-trader` | `./plugins/ruflo-neural-trader` | yes | yes | yes | empty | no | 1 | 4 | 9 | 8 | 2 |
| `ruflo-observability` | `./plugins/ruflo-observability` | yes | yes | yes | empty | no | 1 | 1 | 2 | 8 | 1 |
| `ruflo-ruvector` | `./plugins/ruflo-ruvector` | yes | yes | yes | empty | no | 1 | 1 | 4 | 9 | 1 |
| `ruflo-sparc` | `./plugins/ruflo-sparc` | yes | yes | yes | yes | no | 1 | 1 | 3 | 10 | 1 |
| `ruflo-metaharness` | `./plugins/ruflo-metaharness` | yes | yes | yes | empty | no | 1 | 1 | 13 | 6 | 40 |
| `ruflo-arena` | `./plugins/ruflo-arena` | yes | yes | yes | empty | no | 1 | 0 | 0 | 7 | 1 |
| `ruflo-agntcy` | `./plugins/ruflo-agntcy` | yes | yes | yes | empty | no | 0 | 0 | 1 | 7 | 1 |
| `ruflo-bbs-federation` | `./plugins/ruflo-bbs-federation` | yes | yes | yes | empty | no | 0 | 0 | 1 | 8 | 1 |
| `ruflo-business-pods` | `./plugins/ruflo-business-pods` | yes | yes | yes | empty | no | 0 | 0 | 1 | 8 | 3 |
| `ruflo-music` | `./plugins/ruflo-music` | yes | yes | yes | empty | no | 1 | 2 | 7 | 8 | 1 |
| `ruflo-mods` | `./plugins/ruflo-mods` | yes | yes | yes | empty | no | 0 | 0 | 0 | 73 | 4 |
| `ruflo-ruos` | `./plugins/ruflo-ruos` | yes | yes | yes | empty | no | 4 | 1 | 1 | 4 | 12 |
| `ruflo-console` | `./plugins/ruflo-console` | yes | yes | yes | empty | no | 0 | 0 | 3 | 379 | 24 |

`empty` means a Codex hook manifest exists with no hook definitions. `none`
means the plugin has no Codex hook manifest in the inspected source.

## Plugin-specific initialization surfaces

The shared marketplace and host initializers load most plugins. Only these
plugin-local paths have an `init`, `setup`, `migrate` or equivalent name in the
inspected package paths.

- `ruflo-core`
  - `skills/init-project/SKILL.md`
  - `skills/ruflo-doctor/SKILL.md`
  - `scripts/witness/init.mjs`
- `ruflo-swarm`
  - `skills/swarm-init/SKILL.md`
- `agentdb`
  - `skills/agentdb-setup-diagnostics/SKILL.md`
- `ruflo-federation`
  - `skills/federation-init/SKILL.md`
- `ruflo-migrations`
  - `commands/migrate.md`
  - `skills/migrate-create/SKILL.md`
  - `skills/migrate-validate/SKILL.md`
- `ruflo-ruvector`
  - `skills/vector-setup/SKILL.md`

The `ruflo-adr` and `ruflo-console` matches are test fixtures or test names,
not user-facing plugin initialization entrypoints. The remaining marketplace
plugins have no plugin-local path with these initialization names. Their setup
comes from the marketplace loader, manifests, hooks, skills, commands, agents,
MCP declaration and any documented command-specific configuration.

## What this inventory proves

- Every entry currently listed by the inspected marketplace file is present in
  the table.
- External plugins are explicitly identified instead of being silently omitted.
- Manifest, MCP and hook declarations are distinguished.
- Codex hook declarations are distinguished from Claude hook declarations.
- Plugin-local initialization names are separated from test-only names.

## Activation limits

This is still a source inventory. It does not prove that a plugin is enabled,
trusted, cloned into the local cache, reachable through MCP or active in a
current Claude or Codex session. External plugins were inspected at the
marketplace-declared Git revisions. The RuvNet Brain corpus is older than this
checkout, so the live marketplace file and source revision are the authority
for this inventory.
