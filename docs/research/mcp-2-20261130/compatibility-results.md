# Disposable MCP compatibility lab

Checked 30 November 2026 on the laptop. This owner-commissioned implementation supplements the [research report](report.md) and [adoption plan](implementation-plan.md). It is an isolated synthetic fixture, not a production migration or published MCP. No production server, memory store, client registration, trust setting or authentication was changed.

**Result:** the official SDK passes both protocol eras over HTTP and stdio. Claude Code exercised modern discovery and subscription setup; Codex exercised legacy initialization and tool discovery. Neither native model probe completed a tool call: Claude authentication expired, and Codex's native tool host timed out. Google and hosted-client acceptance remain unexercised for the specific boundaries below.

## Run the fixture

From the existing repository root:

```sh
npm --prefix scripts/mcp2-test-server ci --ignore-scripts --no-audit --no-fund --registry=https://registry.npmjs.org
npm --prefix scripts/mcp2-test-server test
node scripts/mcp2-test-server/server.mjs
```

The final command serves stdio until EOF. For loopback HTTP instead:

```sh
node scripts/mcp2-test-server/server.mjs --http --port 0
```

Read the actual allocated URL from the JSON readiness line on stderr. The sole route is `/mcp`, bound to `127.0.0.1`. Stop an owned HTTP process with SIGINT or SIGTERM. Optional `--trace /absolute/private/path.jsonl` records fixture-side protocol messages, capped at 2 MiB; use synthetic inputs only. No Authorization header is logged. This diagnostic does not replace any client transport or lifecycle implementation.

The isolated [package](../../../scripts/mcp2-test-server/package.json), [lockfile](../../../scripts/mcp2-test-server/package-lock.json), [server](../../../scripts/mcp2-test-server/server.mjs) and [tests](../../../test/mcp2-test-server.mjs) do not modify root dependencies. The fixture exposes `fixture_echo`, harmless form elicitation through `fixture_confirm`, one text resource, one prompt and one [synthetic skill](../../../scripts/mcp2-test-server/skills/lab-proof/SKILL.md). It never calls an LLM, a production source or a database.

## Exact dependency and implementation boundary

| Component | Qualified version | Responsibility exercised |
| --- | --- | --- |
| Official `@modelcontextprotocol/server`, `client`, `core` | 2.4.0 each | Dual-era serving, native protocol negotiation, tools/resources/prompts, MRTR elicitation, subscriptions, Skills manifest/resource/integrity handling |
| Official `@modelcontextprotocol/node` | 2.1.2 | Node HTTP adapter and localhost Host/Origin validation |
| Official `@modelcontextprotocol/ext-tasks` | 0.2.3 | Bounded **legacy client-side sampling receiver**, with a synthetic callback |
| Node | 24.22.0 | Local runtime |
| Zod | Direct 4.2.0; Tasks package resolves 4.6.7 | Native schemas, pinned in isolated lockfile |

Package tarballs came from the official npm registry with install scripts disabled. Exact integrity digests are in the lockfile. SDK server 2.4.0 tarball SHA-1 is `282a61ccbdc531361f03525a33e33283534d6fc7`; its SHA-512 integrity begins `rgR9yxSaAJ+bcsi/` and is retained in full in the lockfile. Installed source and test hashes are bound in the private artifact manifest. [SDK release](https://github.com/modelcontextprotocol/typescript-sdk/releases/tag/v2.4.0), [Tasks API](https://modelcontextprotocol.github.io/ext-tasks/typescript/).

The server uses native `serveStdio`, `createMcpHandler`, `loadSkills`/`attach`, `inputRequired` and `acceptedContent`. There is no custom protocol adapter. The official Tasks package's receiver is tested separately; **the fixture does not advertise a modern Tasks server**. No supported modern durable server implementation was established from these package exports. Old `tasks/result` in the receiver test must not be described as the modern Tasks API.

## Exercised SDK behavior

| Test | Observed outcome |
| --- | --- |
| HTTP and stdio, pinned 2026-07-28 | Tools, resource, prompt, Skills listing/get/read and native digest verification pass. |
| HTTP and stdio, legacy 2025-11-25 | Same basic exchanges and Skills verification pass. Compatibility does not require every consumer to speak modern MCP. |
| Modern subscriptions | Native listener acknowledged, tools-list notification delivered, listener closed. Maximum concurrent subscriptions configured to two. |
| Elicitation | Modern HTTP and stdio pass; legacy stateful stdio passes through the SDK's compatibility behavior. |
| Legacy stateless HTTP elicitation | Native guard returns a tool error because this per-request connection has no reverse request channel/client capability state. This is an intentional mode limitation. |
| Skills negative cases | Forged manifest digest, missing resource, encoded parent traversal and an undeclared directory URI are refused. The one-file skill contains no declared directory resource; directory listing success is not claimed. |
| Protocol negative cases | Header/body method mismatch, unsupported version, missing client capabilities, unknown method and unadvertised Tasks are refused. Untrusted HTTP Origin returns 403. Invalid tool input returns `isError`. |
| Official legacy Tasks receiver | Initial `input_required`, completion, status lookup, result retrieval, cancellation, unknown ID refusal and TTL expiry pass. Four retained tasks maximum, 1-second TTL, 40-ms synthetic callback; no LLM calls. |
| Lifecycle | HTTP servers close in `finally`; both SDK stdio children settle. Native-client fixture children emitted `closed`. No owned test server remains active. |

Task state is disposable process memory. These tests prove no persistence across restart, production authorization, durable job recovery, billing behavior or exactly-once execution. HTTP authentication is deliberately absent on this loopback-only synthetic fixture; production auth is neither exercised nor weakened.

## Native-client evidence

“Documented” means current official material. “Advertised” means actual wire capability metadata. “Exercised” requires a recorded exchange. A connected status or published feature does not prove skill activation, task completion or tool execution.

| Surface and observed version | Wire/transport exercised | Skills | Tasks and elicitation | Subscription/event evidence | Outcome and limit |
| --- | --- | --- | --- | --- | --- |
| Claude Code 2.1.332, one-shot print | Stdio `server/discover`, **2026-07-28**, tools/prompts/resources lists | Skill resource listed; no `skills/get`, body fetch or activation | Client advertised Tasks extension and form/URL elicitation; neither executed | `subscriptions/listen` acknowledged and closed; no change notification delivery to this native client was tested | Native selected `claude-opus-5-5` through official `opus` alias, requested max. Saved login expired before inference; no tool call. |
| Codex CLI 0.172.0 | Stdio initialize requested 2025-06-18, server returned **2025-11-25**, client then sent initialized and tools/list | Server advertised Skills; no native skill request observed | Client advertised form/URL elicitation, no Tasks extension; neither executed | No listener/event request observed | Assigned `gpt-6-astra`, max, saved ChatGPT auth. Native code-mode host timed out before tools/call; exit 0 was not acceptance. |
| ChatGPT desktop / IDE with local host | No distinct UI session tested | Published local/plugin skills; remote Skills remains unproved | Not exercised | Do not transfer hosted Events to local connections | CLI evidence above does not certify desktop/IDE UI behavior. |
| ChatGPT hosted web / cloud-selected desktop | No public endpoint deployed | Current remote Skills rollout evidence remains conflicting | Tasks not established | Hosted Events documented separately | Loopback fixture was not exposed or registered remotely. |
| Antigravity CLI 1.5.20 | Version/help and official configuration schema inspected; no fixture connection | Native packaged skills documented; remote Skills unproved | Not exercised | Not exercised | `--settings` is session-only settings.json; MCP registration uses separate files. No documented invocation-only MCP override found. Persistent registration was outside scope. |
| Gemini CLI 0.71.1 | Version/help only; no fixture or model call | Remote Skills unproved | Not exercised | Not exercised | PATH resolves to an existing 9router Python launcher, not stock CLI execution. It was excluded from model probes. The separate native executable was identified but not substituted for the required AGY route. |
| Claude web / desktop product | No separate connector or GUI test | November rollout documented | November Tasks/Elicitation rollout documented | Not exercised | Plan, account and surface requirements remain separate from Code CLI. |
| Gemini web/mobile | No account or public-app action | Remote Skills unproved | Tasks unproved | Not exercised | Current eligible-account custom-app route is documented; localhost reachability/eligibility not exercised. |

Claude's current [MCP support guide](https://code.claude.com/docs/en/mcp) limits Tasks by execution mode. The observed one-shot capability advertisement **does not overturn** its one-shot restriction or prove a task can run. [Claude CLI flags](https://code.claude.com/docs/en/cli-reference) provide the supported temporary MCP setup used here.

Codex's [configuration reference](https://developers.openai.com/codex/config-reference) and local `exec --help` supplied invocation overrides. `--ignore-user-config` preserved saved auth; `forced_login_method="chatgpt"` prevented API-key fallback. Ephemeral/read-only execution retained native permissions. Custom hooks/plugins were isolated for this synthetic invocation so they could not start production memory workflows; no persistent configuration or vendor source changed. The existing trust state was not weakened.

Google's [CLI MCP guide](https://antigravity.google/docs/cli/mcp/) separates MCP registration from [session settings](https://antigravity.google/schemas/v1/settings.json). Absence of a found override is a scope boundary, not proof Google lacks MCP. The required future model route remains official `agy -p`, Carbon/high, canonical root, existing direct subscription; no 9router substitution or new login. The [FAQ](https://antigravity.google/docs/faq/) still does not establish consumer swarms as sanctioned or ban-free.

## Ruflo evidence

Installed `@claude-flow/cli` **3.80.12** exposes a shared `mcp-protocol.js`. Importing that dependency-light module, without starting a production MCP process, passed modern discovery, legacy initialize, missing-capability and unsupported-version checks. Its modern discovery returns tools/resources, omits `listChanged`, and advertises no Skills or Tasks extension. The module SHA-256 is `e92147caf2d5f7997d616c846a00fedb8a82ee049c2da5b66fb52bbbbe214131`.

The three installed stdio dispatchers use that module. This supports core dual-era compatibility, not complete extension conformance. Modern notification support is deliberately not claimed. Existing issue [5145](https://github.com/ruvnet/ruflo/issues/5145) and its correction remain the relevant capability-truth history; no new shared patch is proposed.

Brain `search_ruvnet` returned ADR-524, “MCP 2026-07-28 dual-era stdio,” Accepted Phase 1 shipped / Phase 2 open, dated 5 November. Corpus age was 0.8 days, and the result itself warned that built/shipped claims were not live proof. Live `guidance_brain` reported 401 registered/classified tools; configuration, reachability, health and authorization remained unknown per domain. These registration counts do not prove wire extensions.

Ruflo's application `task_*` tools are not MCP Tasks. Its installed `callMCPTool` dispatches its own registry and includes the existing patched memory-owner forwarding path; it is not an exposed generic fixture-client API. That owner path uses the legacy SDK. It was read only, never redirected to the fixture, and is not described as pristine upstream or modern-client tested.

## Receipts, failures and next step

Private receipts are under `/Users/henrik/.ruflo-source-patch/research/mcp2-lab-20261130-astra-max/`: exact native argv/results, bounded wire traces, custody, SDK results, Ruflo module test, package/source hashes, source acquisition, screening and incident records. Native binary SHA-256 identifiers:

| Entry point | SHA-256 |
| --- | --- |
| Claude native 2.1.332 | `5b8214f8f082f3187420b27b4063b9b4f4d9412cd66ea436d6d1966ad582700f` |
| Codex native 0.172.0 | `f30a99714dc984876864239ef60563949b1e21421a7c9180422f51fd39186bc6` |
| AGY native 1.5.20 | `5928eb6cde4b8d0bdf40808e5b9ced4769ed1ca3ca9d95e2344678ef0bebbf14` |
| Existing Gemini launcher | `2a77ac872758bff809ed5b4865f4f8ff13fbe453b1471b63c41468201765f095` |

These identify observed bytes; they are not a vendor signature verification. No client source was changed by this lab. Claude's terminal error was `authentication_failed` before inference, despite prior auth-status reporting logged in. Codex's terminal turn reported `gRPC code-mode host timed out waiting for session opening response`; it also warned of oversized combined instructions and skipped untrusted project configuration. No tool call reached the fixture and no uncertain call was retried. The coordinator received these failures and the lab's caller/schema mistakes; no shared backend cause was inferred.

One actual native model turn ran in Codex: 59,197 input tokens, 36,480 cached input tokens and 372 output tokens. Claude reported zero API duration, tokens and cost. The USD 2 workflow ceiling had no authoritative dollar meter; total spend is unknown, and compliance with that ceiling is not claimed. New web/doc material was screened; contextual documentation false positives were reviewed with verified native feedback. No research/pattern memory was consolidated.

The smallest next step is a single successful native Claude skill-use trial after its existing login is restored through the owner's normal process, followed by the shared-facade skill pilot. Resolve the Codex native tool-host failure through its existing owner before another model trial. Google needs a supported scoped registration route or separately authorized temporary registration; browser-hosted products need their existing authenticated publication path. Modern durable Tasks and production rollout remain deferred.
