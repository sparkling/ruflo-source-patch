# MCP 2.0 applicability research

Checked 30 November 2026. Author: dedicated native Astra research worker, assigned max effort. Status: research candidate awaiting coordinator review and owner acceptance. Production, persistent client configuration, services and managed memory were not changed. This is a local working report, not published product documentation. The subsequent owner-commissioned [compatibility lab](compatibility-results.md) now supplies runnable fixtures, SDK results and bounded native-client observations.

The useful opportunity is to evolve the existing shared MCP server interfaces, starting with one read-only skill and compatibility tests. A simultaneous client, memory and transport replacement is unnecessary. Claude currently provides the strongest published support for remote Skills and Tasks; support differs materially across ChatGPT, Codex and Google products.

## What was released

The current formal protocol is **2026-07-28**, a dated identifier. “MCP 2.0 HTTP” is also genuine vendor terminology: OpenAI explicitly uses it for that protocol in its Events guide. It is not the identifier to put into `protocolVersion`, and TypeScript SDK 2.x is a separate package version. [Protocol versioning](https://modelcontextprotocol.io/docs/2026-07-28/learn/versioning), [OpenAI Events](https://developers.openai.com/plugins/build/mcp-events).

| Evidence | Publication or effective date | Meaning on the checked date |
| --- | --- | --- |
| [Claude protocol release](https://claude.com/resources/articles/bringing-mcp-2026-07-28-to-claude) | 28 July 2026 | Fifth dated protocol release, already shipped before the November announcement |
| [Owner's starting article](https://claude.com/resources/articles/skills-over-mcp-tasks-and-more) | 24 November 2026 | Skills over MCP public beta; Tasks and Elicitation GA in specified Claude surfaces/plans; File Uploads coming soon |
| [MCP second anniversary](https://blog.modelcontextprotocol.io/posts/mcp-turns-two/) | 24 November 2026 | Reviews July core changes, October Skills beta and November Events beta; next specification planned for March 2027 |
| [TypeScript SDK release](https://github.com/modelcontextprotocol/typescript-sdk/releases/tag/v2.4.0) | 23 October 2026 | Modular SDK packages at 2.4.0; native Skills helpers; package numbers do not identify protocol revisions |
| [Tasks repository](https://github.com/modelcontextprotocol/ext-tasks) | Stable schema dated 2026-07-28 | Official extension; its draft schema is a separate development target |
| [Google CLI release](https://github.com/google-gemini/gemini-cli/releases/tag/v0.71.1) | 24 November 2026 | Newer than the “latest” documentation page still showing 0.64.0 from October |

The November announcement is consequently a combination of extension availability and client product releases, not evidence that every MCP server must switch to a newly numbered universal “2.0” feature set.

## Research questions

| Question | Finding |
| --- | --- |
| What is formally stable, proposed or in beta? | Dated core 2026-07-28; separately versioned extensions and SDKs; client rollout must be checked independently. |
| What changes on the wire? | Modern requests carry capabilities and version individually; discovery, subscriptions and multi-round-trip interaction replace legacy session assumptions. |
| How are Skills delivered safely? | Discover manifests, fetch through resources, validate complete bundles and let the native host approve and activate them. |
| Which work benefits from Tasks? | Existing durable, long-running jobs; ordinary knowledge searches do not require conversion. |
| What can each client use now? | Native MCP connectivity is widespread, but remote Skills and Tasks support is uneven and sometimes explicitly limited by execution surface. |
| Which existing components need work? | Shared Product facade and separate AWS protocol boundary; source stores and retrieval algorithms can remain unchanged. |
| How should we introduce it? | Compatibility fixtures, one skill, native client acceptance, then separately justified Tasks and AWS rollout. |

## Protocol implications

Modern MCP removes the `initialize` handshake and protocol sessions. Each request includes protocol version and client capabilities in `_meta`; servers implement `server/discover`. Results distinguish completion, required input and Tasks. Change notifications use `subscriptions/listen`, while progress remains attached to its originating request. Multi-round-trip results replace independent server-to-client RPC requests. The redesigned Tasks extension differs from the old experimental API, including removal of `tasks/result` and `tasks/list`. [Core changelog](https://modelcontextprotocol.io/specification/2026-07-28/changelog).

HTTP still uses POST with JSON or request-scoped SSE responses. Modern requests require matching body metadata and headers, including `Mcp-Method` and relevant `Mcp-Name`. Invalid `Origin` must be rejected. Closing a request's SSE stream cancels that request; it does not provide exactly-once delivery or undo effects. Legacy GET streams, session headers and resumable SSE belong to older revisions. [Modern HTTP binding](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/streamable-http).

Both eras may coexist on one server. Legacy handshake/session behavior must remain isolated from modern requests; a modern error must not automatically be treated as an instruction to downgrade. Native SDK and client negotiation should own this behavior. “Stateless protocol” does not mean disposable databases, stateless business jobs or one new storage owner per request. [Version compatibility](https://modelcontextprotocol.io/specification/2026-07-28/basic/versioning), [Transport overview](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports).

Authentication remains separate from capability advertisement. The current authorization specification recommends OAuth client metadata documents and deprecates DCR while retaining compatibility; it does not make DCR disappear from existing clients. HTTP authorization and local stdio credential handling also differ. Preserve issuer, audience, scopes, source boundaries and user consent. [Authorization specification](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization).

## Skills

Skills over MCP use `io.modelcontextprotocol/skills`, `skills/list`, `skills/get` and `resources/read`. A manifest describes the skill's files, sizes and digests; cache behavior and skill identity are explicit. A skill name alone is not a global identity. Fetching `SKILL.md` does not activate it: the host's skill loader applies validation and consent. File hashes establish consistency, not trust in the instructions or scripts. Optional directory access should remain unadvertised unless implemented. [Skills extension](https://modelcontextprotocol.io/extensions/skills/overview).

The TypeScript SDK already supplies `loadSkills(folder)`, `skills.attach(server)` and `SkillsClient`, covering both 2025-11-25 and 2026-07-28. Its attachment API is marked experimental. Reuse these helpers after package qualification; do not implement a second skill protocol or patch client loaders. Existing approved skill text can be packaged locally and served remotely from the same source. [SDK 2.4.0 release](https://github.com/modelcontextprotocol/typescript-sdk/releases/tag/v2.4.0).

The first useful pilot is a small source-retrieval skill that teaches native search, exact readback and citation for one of the existing knowledge sources. It should have no execution scripts, no credentials, no extra permissions and no new database. Source-specific parameters belong in existing shared configuration. This is a proposed application of the evidence, not a tested feature.

## Tasks and Events

The Tasks extension represents durable execution with a handle, status, eventual result and cancellation. Both sides must advertise support before a task response is used. `tasks/get` provides state and results; `tasks/update` supplies requested input. A receiver must establish the task before returning its handle. Retention, caller authorization and job recovery remain implementation responsibilities. [Tasks extension](https://modelcontextprotocol.io/extensions/tasks/overview).

The official TypeScript extension package documents generation-neutral requester support and a **2025-11-25 sampling/elicitation receiver**. That is not proof of a complete modern server-side durable job implementation. Qualify the actual server API and existing job owner before selecting dependencies. [Tasks TypeScript API](https://modelcontextprotocol.github.io/ext-tasks/typescript/).

Use Tasks only for an already authorized operation that can last beyond a connection, such as a report export owned by an existing durable service. Do not manufacture Tasks around fast knowledge reads or use them to bypass a paused author, approval, client timeout or unknown write outcome. A task handle is not permission to replay an operation after a disconnect.

Events are a different extension. OpenAI currently documents webhook delivery in Work chats on the web, desktop with Cloud selected, and dots; polling and streaming delivery are not supported by that integration. This is evidence for a particular hosted Events capability, not proof that all Codex MCP connections support Tasks. No Events retrofit is justified for these read-only sources yet. [OpenAI Events](https://developers.openai.com/plugins/build/mcp-events).

File Uploads remain a future/experimental capability in the checked announcement and [experimental repository](https://github.com/modelcontextprotocol/experimental-ext-file-uploads). Wait for a released contract and relevant native client support.

## Client support

“Published” below means official documentation, not an exercised account or authenticated end-to-end test. This table records the initial research phase. The later [lab results](compatibility-results.md) distinguish actual Claude/Codex initialization from blocked tool use; no client was reauthenticated. “Not established” means the checked sources do not prove support; it does not assert impossibility.

| Surface | Current connection route | Remote Skills and Tasks evidence | Practical decision |
| --- | --- | --- | --- |
| ChatGPT web | Remote MCP through plugins | Remote Skills not established; Tasks not established. Hosted Events explicitly documented. | Retain plugin-packaged skills and existing remote tools. |
| ChatGPT desktop using a local Codex host | User MCP configuration, stdio or Streamable HTTP | Do not transfer cloud-plugin Events claims to local connections. Remote Skills/Tasks not established. | Preserve user-level registrations; verify each host separately. |
| Codex CLI and IDE | Native stdio/HTTP MCP; configuration shared with the same Codex host | Local/plugin skills are supported; remote Skills currently have conflicting evidence described below. | Use supported native MCP and packaged skills. |
| Claude web and desktop product | Native remote connectors; desktop also has local integrations | November article announces Skills beta and Tasks/Elicitation GA in specified plans; plan/admin rollout differs. | Suitable remote pilot after account and surface verification. |
| Claude Code interactive CLI | Native MCP v2 runtime | Tasks from 2.1.304; Skills beta from 2.1.331. Feature flags, plans and connectors matter. | Strongest documented pilot target. |
| Claude Code one-shot `claude -p` | Native headless MCP | One-shot print mode does not receive MCP Tasks; streaming/headless input and elicitation have separate restrictions. | Do not infer swarm-worker support from interactive support. |
| Claude Code desktop/VS Code surfaces | Surface-specific native connections | Additional 2.1.331 requirements and exclusions; some connector/local-desktop routes do not support Tasks. | Qualify exact route, not just executable version. |
| Gemini web/mobile | Custom remote apps for eligible accounts | Current official custom-app support; no verified remote Skills or Tasks extension support. | Separate eligibility/auth/publication work; do not assume UK or work-account availability. |
| Gemini CLI | Native stdio, SSE and Streamable HTTP MCP | No verified remote Skills/Tasks extension support in checked docs. | Keep existing native tools and local skills. |
| Antigravity CLI/App | Native MCP configuration and native plugin skills | No verified remote Skills/Tasks extension support. App version does not prove CLI capability. | Use official client interfaces; test separately later. |

OpenAI's current [MCP connection guide](https://learn.chatgpt.com/docs/extend/mcp) distinguishes hosted ChatGPT from a local Codex host and documents native MCP configuration. Web does not read local Codex configuration. Its [skills and plugins guide](https://learn.chatgpt.com/docs/skills-and-plugins) documents packaged skills. Neither claim proves the remote Skills extension.

There is direct counterevidence to assuming ChatGPT support: the [extension implementation register](https://github.com/modelcontextprotocol/ext-skills/blob/main/docs/implementations.md) marks ChatGPT/Codex planned and says submission-time skill import was rolled back in November 2026 pending support across both. The [community support matrix](https://modelcontextprotocol.io/extensions/client-matrix) still shows Partial. The register is a maintainer/community statement rather than an OpenAI release commitment; the current [OpenAI MCP server guide](https://developers.openai.com/plugins/build/mcp-server) does not resolve the extension rollout. Plan remote Skills as unverified until official release evidence and native acceptance agree.

Claude's [dated announcement](https://claude.com/resources/articles/skills-over-mcp-tasks-and-more) lists Pro/Max/Ultra, Team administration and staged Enterprise availability. The current [Claude Code MCP documentation](https://code.claude.com/docs/en/mcp) gives the more precise execution-mode and minimum-version restrictions above. An interactive background operation is not automatically an MCP Task. Remote jobs can survive a CLI exit only if their underlying owner remains alive.

Google's current [custom-app help](https://support.google.com/gemini/answer/17209137?hl=en-12) allows web setup and web/mobile use for US adults with personal accounts, English and History enabled. This supersedes older cached Spark-only text and community answers denying consumer MCP. The [Connected Apps platform](https://developers.google.com/connected-apps) remains a preview publishing route; its [MCP guide](https://developers.google.com/connected-apps/mcp), updated 27 October 2026, describes remote HTTPS integration. No account eligibility or live endpoint was tested here.

The [Google OAuth guide](https://developers.google.com/connected-apps/mcp/oauth), updated 14 September 2026, still documents DCR or manually configured client credentials. It does not establish CIMD-only interoperability and contains inconsistent wording about whether a registration endpoint is always required. Preserve the current grants; resolve this in a bounded native acceptance trial before changing auth. Do not broaden callback rules from an example.

The [Gemini CLI MCP guide](https://geminicli.com/docs/tools/mcp-server/) and [Antigravity MCP guide](https://antigravity.google/docs/mcp) establish MCP connectivity, while [Antigravity plugins](https://antigravity.google/docs/plugins) establish packaged skills. These are distinct from remotely delivered Skills. The [Gemini latest changelog page](https://geminicli.com/docs/changelogs/latest/) lags the release cited above. [Antigravity's changelog](https://antigravity.google/docs/changelog) lists App 2.36.0 on 27 November; no CLI version equivalence is inferred.

The current [Antigravity headless documentation](https://antigravity.google/docs/cli/headless/) permits direct scripting and CI. Its [FAQ](https://antigravity.google/docs/faq/) says consumer-plan wrapping by third-party coding agents and account rotation are unsupported. The owner's native `agy -p` route remains the required interface; this research does not claim Google sanctions a consumer swarm, and ACP does not settle that policy question.

## Existing implementation

These are static source observations made on 30 November, supplemented by successful bounded recall. They are not live service conformance tests. Private full receipts and source hashes are retained separately.

| Component | Observed boundary | Required work if adopted |
| --- | --- | --- |
| Semantic Product `package.json` on laptop and HZ | SDK `@modelcontextprotocol/sdk` 1.32.1 | Qualify supported SDK composition; do not change dependencies merely to obtain a “2.0” label. |
| Product `scripts/knowledge-local-service.mjs` | One authenticated loopback owner with SDK transport/proxies and per-session protocol state | Preserve heavy-owner reuse; support the selected protocol eras through the shared owner. |
| Product `scripts/knowledge-local-client.mjs` | Stdio facade advertises tools only and forwards tools/list/call | Remote skill/resource methods must be deliberately exposed here. Backend support alone is insufficient. |
| Product source facade and AI-BA `scripts/knowledge/local.mjs` | Shared read-only implementation; fixed canonical source owner | Add one shared skill projection if approved; avoid five copied implementations. |
| Five user-level knowledge registrations | AI-BA, BA, EA research, SA and Product remain distinct | Preserve names, authenticated owners and research-only EA scope. No project duplicates. |
| Project Ruflo and `ruflo_user` | Separate writable project memory and shared user memory | No store migration, raw SQL, sidecar operations or alternative drivers. |
| AWS EA `site/research/knowledge-mcp.mjs` | Tools-only SDK server, no generated session ID, JSON response, per-request closure | Existing no-session transport is not proof of the 2026 protocol. Qualify wire behavior separately. |
| AWS EA `site/research/http-server.mjs` | Explicit incoming header allowlist; forwards old protocol/session headers | Add only required modern MCP header handling under the existing origin/auth boundary; test end-to-end. |
| AWS request/response path | MCP handler consumes `response.text()`; outer server propagates disconnect | Streaming/subscriptions need proof through the entire path; changing one SDK import is insufficient. |
| AWS knowledge runtime | Explicit source snapshots and publication metadata | Preserve dated-backup provenance; never relabel AWS as the live local store. |

The AWS handler uses an application server version string `2.0.0`; this is not MCP protocol-version evidence. Static source also includes website model-runtime adapters outside this MCP scope. They were not executed, approved as native clients, or proposed as part of this plan.

In this repository, `lib/ruflo-mcp-subscriptions/patcher.mjs` already handles a modern capability mismatch: advertising tool-list changes without a usable subscriptions listener. The target recognizes qualified native CLI 3.80.12 behavior, with [upstream issue 5145](https://github.com/ruvnet/ruflo/issues/5145) and [upstream correction 5146](https://github.com/ruvnet/ruflo/pull/5146). Existing installed composition must be checked before describing the target as active or retired. No new patch is justified merely by this research.

The separate `lib/ruflo-http-sessions/patcher.mjs` protects legacy request/session identity. Keep that guard while legacy traffic remains. The current README also records historical Google routing/launch adapters and withdrawn client modifications. This is not an inventory proving installed vendor clients are stock. Any future activation must inventory the actual executable and supported integration points; vendor client patches are excluded.

No change to RuVector algorithms, embeddings, indexes, corpus formats or retrieval ranking follows from these protocol findings. Brain recall supplied context, not evidence that current native Skills or Tasks are implemented; the returned corpus age was approximately 0.7 days and its own answer qualified shipped-state claims. Do not manually upgrade Brain.

## Recommendation

| Priority | Recommendation |
| --- | --- |
| Adopt now as a design decision | Retain current tools and packaged skills, fixed sources and storage owners. Prepare shared compatibility fixtures and exact capability inventories. |
| First implementation candidate | One read-only remote skill through the shared Product facade, using official SDK helpers and a verified native Claude surface. |
| Prepare separately | Modern protocol compatibility and AWS header/stream handling, preserving all authorization and legacy consumers. |
| Conditional | Tasks for one already durable and authorized long-running operation, only after native server API and client-mode verification. |
| Wait | ChatGPT/Codex remote Skills, unproved Google extensions, File Uploads and unrelated event/UI features. Reopen when dated release evidence changes. |

The [implementation plan](implementation-plan.md) identifies ownership, dependencies, verification and rollback. Nothing in this recommendation releases held workers, repeats uncertain writes, publishes a private MCP, changes a client model route or authorizes vendor-source modifications.

## Evidence limits

The installed Ruflo deep-research workflow was applied at depth deep: seven questions, repository and separate user recall, five local knowledge searches, Brain lookup, original-source acquisition, screening and cross-reference. The coordinator's independent review is pending. No durable research/pattern consolidation occurred before acceptance; scanner false-positive feedback was the separately required native safety operation.

All acquired web/tool-document text was screened in chunks of at most 9,000 UTF-16 code units. Contextual findings concerned documentation terms such as Developer Mode, system-prompt references, Markdown tables and Base64 header encoding. Exact context was reviewed, unchanged originals retained, and native threat-feedback responses verified. No PII-only feedback was submitted. Verdicts and admission decisions remain separate; no detector durability is claimed.

The USD 2 research ceiling was configured, but this host supplied no authoritative per-run dollar meter. Actual spend is unknown; no assertion that it stayed below the ceiling is made. The initial research launched no additional model. The separately commissioned lab records its two bounded native-client probe attempts and one actual model turn in its own results.

Operational limitations: OpenAI's requested changelog document returned an MCP `404 Not Found`; its working MCP/Events guides were used instead. A large private receipt patch was refused by a bounded PreToolUse inspection, then safely completed in smaller batches after proving no partial write. A hook warned that project lessons were incomplete. These incidents were reported to the coordinator with original evidence; no backend cause or repair was inferred. A restricted GitHub raw link and unavailable documentation URLs were retained as acquisition gaps; accessible official HTML supplied the cited evidence. Production deployment and account eligibility remain untested; bounded local interoperability is now documented separately in the lab.
