// Exact shipped manifests with Claude-only modules observed in Codex; Ruflo #3688.
export const MANIFESTS = {
  "agentic-qe-fleet": "{\n  \"description\": \"agentic-qe as a mod (aqe-mod, ADR-446 minimum): a tighten-only tool.call guard, on by default, that refuses rm/mv/truncate/overwrite of .agentic-qe learning databases and destructive SQL against them; `/aqe-mod` (status, check, fleet, gate); and .claude-flow/aqe-mod/status.json for the ruflo console. No network, no process.\",\n  \"modules\": [\n    \"./register.ts\"\n  ]\n}\n",
  "ruflo-adr": "{\n  \"description\": \"ADR as a mod (ADR-445 pattern): a tighten-only guard on ADR writes (`agentdb_hierarchical-store`, `agentdb_causal-edge`, `memory_store` into an `adr*` namespace), /adr-mod, and a status file the console reads.\",\n  \"modules\": [\n    \"./register.ts\"\n  ]\n}\n",
  "ruflo-agent": "{\n  \"description\": \"Agent as a mod (ADR-445 pattern): a tighten-only guard on text sent into an agent runtime (`wasm_agent_prompt`, `wasm_agent_tool`, `wasm_agent_create`, `wasm_gallery_create`, `managed_agent_create`, `managed_agent_prompt`), /agent-mod, and a status file the console reads.\",\n  \"modules\": [\n    \"./register.ts\"\n  ]\n}\n",
  "ruflo-agentdb": "{\n  \"description\": \"AgentDB as a mod (ADR-445): opt-in safe recall into the prompt (per-prompt context, deadline-bounded, screened as untrusted data), a write guard that keeps secrets out of memory, /agentdb, and a status file the console reads.\",\n  \"modules\": [\"./register.ts\"]\n}\n",
  "ruflo-aidefence": "{\n  \"description\": \"AIDefence as a mod (ADR-445 pattern): a tighten-only guard on what `aidefence_learn` teaches the detector (patterns persist and are shown back later), /aidefence-mod, and a status file the console reads.\",\n  \"modules\": [\n    \"./register.ts\"\n  ]\n}\n",
  "ruflo-autopilot": "{\n  \"description\": \"Autopilot as a mod (ADR-445 pattern): a tighten-only guard on the autopilot log and learned patterns (`autopilot_log`, `autopilot_learn`) and a runaway loop limit on `autopilot_config` (`maxIterations` over the cap), /autopilot-mod, and a status file the console reads.\",\n  \"modules\": [\n    \"./register.ts\"\n  ]\n}\n",
  "ruflo-browser": "{\n  \"description\": \"Browser automation as a mod (ADR-445 pattern): a tighten-only guard on browser_* (no cookie/storage exfiltration, no file/javascript/metadata URLs, no unsafe Chrome flags), /browser-mod, and a status file the console reads.\",\n  \"modules\": [\"./register.ts\"]\n}\n",
  "ruflo-daa": "{\n  \"description\": \"DAA as a mod: a guard that keeps secrets out of daa_* tool calls, /daa-mod, and a status file.\",\n  \"modules\": [\"./register.ts\"]\n}\n",
  "ruflo-ddd": "{\n  \"description\": \"DDD as a mod: a guard that keeps secrets out of DDD model memory writes, /ddd-mod (bounded-context listing), and a status file.\",\n  \"modules\": [\"./register.ts\"]\n}\n",
  "ruflo-docs": "{\n  \"description\": \"Docs as a mod: a guard that keeps secrets out of docs memory writes and the document worker, /docs-mod, and a status file.\",\n  \"modules\": [\"./register.ts\"]\n}\n",
  "ruflo-federation": "{\n  \"description\": \"Federation as a mod: a guard that keeps secrets and obvious PII out of federation publishes and sends, /federation-mod, and a status file.\",\n  \"modules\": [\"./register.ts\"]\n}\n",
  "ruflo-goals": "{\n  \"description\": \"Goals as a mod: a tighten-only guard on the plugin's own tools (default on), /goals-mod (local, no model call), and a status file the console reads.\",\n  \"modules\": [\"./register.ts\"]\n}\n",
  "ruflo-graph-intelligence": "{\n  \"description\": \"Graph intelligence as a mod: a tighten-only guard on the plugin's own tools (default on), /graph-mod (local, no model call), and a status file the console reads.\",\n  \"modules\": [\"./register.ts\"]\n}\n",
  "ruflo-intelligence": "{\n  \"description\": \"Intelligence as a mod: a tighten-only guard on the plugin's own tools (default on), /intelligence-mod (local, no model call), and a status file the console reads.\",\n  \"modules\": [\"./register.ts\"]\n}\n",
  "ruflo-jujutsu": "{\n  \"description\": \"Jujutsu as a mod (ADR-445): a tighten-only guard on the diff and PR tools (no secrets in public PR text, merge and close need an explicit confirm), a status file the console reads, and /jujutsu-mod.\",\n  \"modules\": [\"./register.ts\"]\n}\n",
  "ruflo-knowledge-graph": "{\n  \"description\": \"Knowledge graph as a mod (ADR-445): a tighten-only guard on graph writes (no secrets into the graph, graph deletes need an explicit confirm), a status file the console reads, and /kg-mod.\",\n  \"modules\": [\"./register.ts\"]\n}\n",
  "ruflo-loop-workers": "{\n  \"description\": \"Loop workers as a mod (ADR-445): a tighten-only guard on worker dispatch (no secrets in worker context, a per-session dispatch cap), a status file the console reads, and /loop-mod.\",\n  \"modules\": [\"./register.ts\"]\n}\n",
  "ruflo-metaharness": "{\n  \"description\": \"MetaHarness as a mod (ADR-445): a tighten-only guard on the metaharness tools (promotion needs an explicit confirm, no secrets in inputs), a status file the console reads, and /metaharness-mod.\",\n  \"modules\": [\"./register.ts\"]\n}\n",
  "ruflo-observability": "{\n  \"description\": \"ruflo-observability as a mod (ADR-445 pattern): a tighten-only guard on this plugin's own tools, /observe-mod, and a status file the console reads.\",\n  \"modules\": [\n    \"./register.ts\"\n  ]\n}\n",
  "ruflo-rag-memory": "{\n  \"description\": \"ruflo-rag-memory as a mod (ADR-445): a tighten-only guard that keeps secrets out of its write tools, /rag-mod, and a status file the console reads.\",\n  \"modules\": [\"./register.ts\"]\n}\n",
  "ruflo-ruvector": "{\n  \"description\": \"ruflo-ruvector as a mod (ADR-445): a tighten-only guard that keeps secrets out of its write tools, /ruvector-mod, and a status file the console reads.\",\n  \"modules\": [\"./register.ts\"]\n}\n",
  "ruflo-ruvllm": "{\n  \"description\": \"ruflo-ruvllm as a mod (ADR-445): a tighten-only guard that keeps secrets out of its write tools, /ruvllm-mod, and a status file the console reads.\",\n  \"modules\": [\"./register.ts\"]\n}\n",
  "ruflo-rvf": "{\n  \"description\": \"ruflo-rvf as a mod (ADR-445): a tighten-only guard that keeps secrets out of its write tools, /rvf-mod, and a status file the console reads.\",\n  \"modules\": [\"./register.ts\"]\n}\n",
  "ruflo-security-audit": "{\n  \"description\": \"Security audit as a mod (ADR-445 pattern): a guard that keeps secrets out of memory written to security, audit and CVE namespaces (findings quote what they found), `/secaudit-mod`, and a status file the console reads.\",\n  \"modules\": [\n    \"./register.ts\"\n  ]\n}\n",
  "ruflo-sparc": "{\n  \"description\": \"SPARC as a mod (ADR-445 pattern): a guard that keeps secrets out of specs and phase artifacts stored in sparc memory namespaces, `/sparc-mod`, and a status file the console reads.\",\n  \"modules\": [\n    \"./register.ts\"\n  ]\n}\n",
  "ruflo-testgen": "{\n  \"description\": \"Test generation as a mod (ADR-445 pattern): a status file and `/testgen-mod` that count the worker dispatches and coverage calls this session. Observe-only: testgen has no harmful input in its domain, so there is no guard and nothing to configure.\",\n  \"modules\": [\n    \"./register.ts\"\n  ]\n}\n",
  "ruflo-workflows": "{\n  \"description\": \"Workflows as a mod (ADR-445 pattern): a guard that keeps secrets out of workflow definitions and GAIA run records, and refuses a workflow delete that names no single workflow, `/wf-mod`, and a status file the console reads.\",\n  \"modules\": [\n    \"./register.ts\"\n  ]\n}\n"
};

// Ruflo 658f0e33 / ADR-506 added a command hook; retain the older module-only rendition above.
export const METAHARNESS_040_MANIFEST = `{
  "description": "MetaHarness as a mod (ADR-445): a tighten-only guard on the metaharness tools (promotion needs an explicit confirm, no secrets in inputs), a status file the console reads, and /metaharness-mod. The classic SessionStart hook hands the sensitive option openrouterApiKey to the Bash tool as OPENROUTER_API_KEY through CLAUDE_ENV_FILE, only when that variable is not already set, so a redblue run started from a skill can use a key kept in the credential store (scripts/_secret-env.cjs, ADR-506).",
  "hooks": {
    "SessionStart": [
      {
        "hooks": [
          {
            "type": "command",
            "command": "node -e \\"require(require('path').join(process.env.CLAUDE_PLUGIN_ROOT,'scripts','_secret-env.cjs')).bridge({openrouterApiKey:'OPENROUTER_API_KEY'})\\""
          }
        ]
      }
    ]
  },
  "modules": [
    "./register.ts"
  ]
}
`;
