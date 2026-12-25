#!/usr/bin/env bash
# The suites are independent: each takes its own `mktemp -d` sandbox and stubs HOME, the npx root and the
# global npm root into it. Independent fuzz sequences share the same queue as the shorter suites.
#
# Output is buffered per suite and printed in a fixed order, so a parallel run reads exactly like a serial
# one. A suite that fails still fails the whole run: every exit code is collected, none are swallowed.
set -uo pipefail
cd "$(dirname "$0")/.."

# The scheduled Codex trust reconciler is a Python entry point. Keep its
# unchanged-inventory write boundary in the same regression run as the Node
# suites, so a no-op cannot silently become a user-config reload again.
python3 test/auto-approve-authorized-hooks.py || exit 1

# The edit loop uses the same runner and protections as release. Select it
# explicitly so the default suite and the scheduled job retain their coverage.
codex_check=0
if [ "${1:-}" = --codex ]; then
  [ "$#" -eq 1 ] || { echo "usage: scripts/run-tests.sh --codex" >&2; exit 2; }
  codex_check=1
  set -- --suite ruflo-core-codex-edit --suite ruflo-post-edit-status --suite ruflo-edit-consumer \
    --suite ruflo-lesson-delivery \
    --suite ruflo-codex-hooks --suite brain-codex-input
  umask 077
  case "$(uname -s)" in
    Darwin) scratch="$HOME/Library/Caches/project-scratch" ;;
    *) scratch="$HOME/.rsp" ;;
  esac
  case "$scratch/" in /tmp/*|/private/tmp/*) echo 'Use private disk scratch' >&2; exit 2 ;; esac
  mkdir -p "$scratch" || exit 1
  scratch=$(cd "$scratch" && pwd -P) || exit 1
  case "$scratch/" in /tmp/*|/private/tmp/*) echo 'Use private disk scratch' >&2; exit 2 ;; esac
  [ -O "$scratch" ] && df -P "$scratch" | grep -q '^/dev/' ||
    { echo 'Use an owned disk scratch directory' >&2; exit 2; }
  export TMPDIR="$scratch"
fi

# Own physical fixture roots: macOS /var is an alias of /private/var. Preserve
# production alias refusals; tests create their writable homes beneath the
# canonical temporary base, including suites that allocate via os.tmpdir().
test_tmp_base=$(cd "${TMPDIR:-/tmp}" && pwd -P) || exit 1
export TMPDIR="$test_tmp_base"

# NO TEST MAY SELF-UPDATE THIS MACHINE. Several suites spawn `monitor run`, whose tick now ends by
# checking GitHub for a newer TAG and, if it finds one, really running `npx github:...#vX monitor install`.
# Unguarded, running the test suite would reach the network and reinstall the developer's own tool from
# whatever is published. The self-update tests lift this locally and put it back.
export RSP_NO_SELF_UPDATE=1
# The UserPromptSubmit hook (notify.mjs) now RE-BOOTSTRAPS a monitor it finds dead (ADR-021). That touches
# launchctl, which is machine-global and NOT sandboxed by HOME — a test driving the hook with a "down"
# monitor would register a real launchd job pointing at a sandbox path. This keeps the hook a pure reporter
# in tests; recovery itself is proven end-to-end and by recoverMonitor's unit test (RC1).
export RSP_NO_MONITOR_RECOVER=1
# NO TEST MAY TOUCH REAL launchd/cron. The launchd LABEL is a constant, not sandboxed by HOME, so a
# sandboxed uninstallMonitor()/installMonitor() would bootout the developer's (or a `npm test` user's) REAL
# monitor agent — the actual cause of the drops this project hunted. This no-ops the mutating launchctl/
# crontab calls; the plist/meta/heartbeat FILE logic still runs, so coverage is unchanged.
export RSP_NO_LAUNCHCTL=1
# Suites run in PARALLEL. The monitor tick now auto-restarts stale memory writers (ADR-023) by
# scanning the whole machine, so a tick-exercising suite would SIGTERM another suite's fake
# writers. Disable the kill globally; the stale-writer suite deletes this in-process and supplies an
# explicit PID allowlist to exercise the real kill against only its OWN fakes. Same discipline as
# RSP_NO_LAUNCHCTL above.
export RSP_NO_STALE_WRITER_KILL=1
# Installing the plugin-hosts target now updates real Claude/Codex plugin registries by default.
# Every suite except plugin-hosts is a patch-engine fixture, so it must never reach those user-global
# registries; plugin-hosts overrides this with its fake host CLIs and exercises the automatic path.
export RSP_NO_HOST_AUTO_UPDATE=1
# A mistaken early import can freeze discovery before a suite sets its sandbox.
# Keep a second boundary in every Node child so such mistakes cannot restore,
# rebaseline or patch the developer's actual installed runtime.
export NODE_OPTIONS="${NODE_OPTIONS:-} --import=$PWD/test/guard-real-runtime.mjs"

SUITES=(ruflo-wrapper-guard sequence-fuzz plugin-notify reporting hooks-migration untested concurrency memory-bridge-paths cwd-current daemon-native cleanup-procs stale-writer monitor-internals dual-host mcp-prefix adr-template-retirement adr-index-retirement adr-io-safety adr-reindex-native design-wall flywheel-daily codex-hooks codex-hooks-native codex-skills ruflo-codex-hooks codex-switch plugin-hosts-discovery plugin-hosts-codex-init plugin-hosts brain-release-lockstep brain-console-lifecycle brain-console-provider-keys brain-memory-doctor-roots brain-native-retirement brain-managed-memory-boundary brain-search-safety brain-dual-host-receipt brain-dual-host-stdin metaharness-codex-hooks ruflo-instruction-contract ruflo-instruction-migration ruflo-model-contract ruflo-learning-stats ruflo-learning-counter-writer current-compatibility)
SUITES+=(ruflo-memory-stats)
SUITES+=(ruflo-user-memory-sync)
SUITES+=(all-mode-adoption)
SUITES+=(stable-generation-publication stable-generation-imports)
SUITES+=(incremental-composition)
SUITES+=(incremental-health)
SUITES+=(composition-inputs-boundaries)
SUITES+=(installed-health-scoping)
SUITES+=(incremental-entrypoints structured-startup)
SUITES+=(incremental-native-probes)
SUITES+=(incremental-maintenance-retry)
SUITES+=(incremental-capacity)
SUITES+=(protected-source-maintenance protected-source-maintenance-continuation)
SUITES+=(protected-native-corrections)
SUITES+=(retirement-regression)
SUITES+=(cron-health)
SUITES+=(user-monitor)
SUITES+=(ruflo-memory-search-report)
SUITES+=(ruflo-memory-list-pagination)
SUITES+=(ruflo-context-contract)
SUITES+=(ruflo-context-guidance)
SUITES+=(graph-withdrawal)
SUITES+=(ruflo-wrapper-runtime)
SUITES+=(ruflo-mcp-registration)
SUITES+=(memory-mcp-path memory-auxiliary-path)
SUITES+=(memory-graph-path)
SUITES+=(memory-native-backup)
SUITES+=(brain-grounding-evidence brain-codex-completion)
SUITES+=(brain-grounding-code brain-grounding-identifiers)
SUITES+=(brain-native-4510)
SUITES+=(brain-doctor-native brain-gate-retirement)
SUITES+=(brain-router-imports)
SUITES+=(path-containment)
SUITES+=(package-discovery)
SUITES+=(memory-lock-termination)
SUITES+=(memory-lock-recovery)
SUITES+=(memory-fence-recovery memory-owned-fence memory-fence-autorecovery)
SUITES+=(ruflo-swarm-codex-hooks)
SUITES+=(brain-transition-notice)
SUITES+=(brain-transition-validation)
SUITES+=(ruflo-pattern-receipt)
SUITES+=(ruflo-learning-persistence ruflo-learning-persistence-composition)
SUITES+=(ruflo-pattern-search-result)
SUITES+=(ruflo-aidefence-config)
SUITES+=(ruflo-aidefence-schema)
SUITES+=(ruflo-hook-id-schema)
SUITES+=(ruflo-tier-value-schema)
SUITES+=(ruflo-post-edit-status ruflo-core-codex-edit ruflo-edit-consumer ruflo-lesson-delivery)
SUITES+=(ruflo-mcp-subscriptions)
SUITES+=(ruflo-mcp-notifications ruflo-swarm-lifetime)
SUITES+=(ruflo-workflow-status ruflo-workflow-status-composition)
SUITES+=(ruflo-atomic-write)
SUITES+=(ruflo-pii-policy)
SUITES+=(ruflo-pii-cli)
SUITES+=(brain-turn-status)
SUITES+=(ruflo-worktree-memory)
SUITES+=(ruflo-tier-consolidation)
SUITES+=(ruflo-selective-learning)
SUITES+=(ruflo-pattern-withdrawal)
SUITES+=(ruflo-controller-inventory ruflo-controller-inventory-native native-root-init plugin-hosts-native)
SUITES+=(tier-inventory)
SUITES+=(ruflo-policy-serialization)
SUITES+=(ruflo-policy-ledger)
SUITES+=(ruflo-flywheel-evidence)
SUITES+=(ruflo-champion-authority)
SUITES+=(brain-managed-cli-diagnostics)
SUITES+=(ruflo-memory-entries-only ruflo-memory-entries-scoped brain-learning-native-owner brain-capture-budget brain-recall-runtime brain-adr-envelope brain-adr-diagnostics)
SUITES+=(brain-user-learning-root brain-learning-receipts brain-scratch-preservation)
SUITES+=(brain-restore-diagnostics brain-restore-failures brain-capture-diagnostics brain-capture-launch brain-capture-idempotency brain-capture-native-pair brain-capture-handoff brain-capture-backpressure brain-capture-read-first brain-recall-owner-reuse)
SUITES+=(brain-learning-read-reuse)
SUITES+=(brain-lesson-read-diagnostics brain-lesson-producer-diagnostics brain-lesson-input)
SUITES+=(brain-hook-timeouts)
SUITES+=(brain-capture-launch-ownership brain-capture-launch-races)
SUITES+=(brain-outbox-streaming brain-forge-jsonl)
SUITES+=(brain-continuity-summary)
SUITES+=(brain-host-recovery brain-host-recovery-native brain-wrapper-ownership)
SUITES+=(brain-codex-input)
SUITES+=(brain-policy-input)
SUITES+=(brain-progression-suspension)
SUITES+=(ruflo-sqlite-owner)
SUITES+=(native-retirements)
SUITES+=(graph-header-locks)
SUITES+=(brain-managed-cli-capture)
SUITES+=(brain-managed-cli-generation)
SUITES+=(cross-engine-composition)
SUITES+=(brain-progression-collision)
SUITES+=(hook-failure-log)
SUITES+=(brain-progression-suspension-native)
SUITES+=(adr-edge-contract)
SUITES+=(tiered-memory-coherence)
SUITES+=(package-maintenance codex-marketplace)
SUITES+=(cwd-session-current)
SUITES+=(ruflo-hooks-schema codex-skills-registry)
SUITES+=(ruflo-memory-owner ruflo-memory-owner-retirement ruflo-owner-policy ruflo-policy-anchor-copy brain-capture-timing)
SUITES+=(ruflo-owner-npx-bundle)
SUITES+=(ruflo-policy-anchor-layout-io)
SUITES+=(ruflo-policy-anchor-layout-codec ruflo-policy-anchor-layout-history ruflo-policy-anchor-layout-mutable)
SUITES+=(ruflo-policy-anchor-layout-protocol ruflo-policy-anchor-layout-native ruflo-policy-anchor-layout-lifecycle)
SUITES+=(ruflo-policy-anchor-layout-framework ruflo-policy-anchor-layout-maintenance)
SUITES+=(ruflo-operation-diagnostics)
SUITES+=(hourly-regression)
SUITES+=(ruflo-gemini brain-gemini-transcript brain-gemini-generations ruflo-gemini-outcomes gemini-precompress gemini-mcp-diagnostics gemini-session-retention vendor-client-withdrawal)
SUITES+=(brain-plugin-lease-identity)
SUITES+=(brain-plugin-path)
SUITES+=(brain-decision-mcp brain-decision-mcp-integration brain-decision-mcp-generation)
SUITES+=(brain-decision-mcp-publisher)
SUITES+=(brain-antigravity-hook-contract brain-antigravity-lifecycle brain-antigravity-distillation brain-antigravity-stop-order brain-antigravity-long-turn)
SUITES+=(ruflo-codex-mod-exports ruflo-codex-mod-packaging)
SUITES+=(release)
SUITES+=(codex-parity-harness)
# Explicit focused suites reuse every protection above; names cannot escape test/.
if [ "$#" -gt 0 ]; then
  SUITES=()
  while [ "$#" -gt 0 ]; do
    if [ "$1" != "--suite" ] || [ "$#" -lt 2 ] || ! [[ "$2" =~ ^[a-z0-9-]+$ ]] || [ ! -f "test/$2.mjs" ]; then
      echo "usage: scripts/run-tests.sh [--suite existing-suite-name]..." >&2
      exit 2
    fi
    SUITES+=("$2")
    shift 2
  done
fi
# Bound suite fan-out: each suite may itself launch native child processes.
jobs=${RSP_TEST_JOBS:-4}
if ! [[ "$jobs" =~ ^[1-9][0-9]*$ ]] || [ "$jobs" -gt 16 ]; then
  echo "RSP_TEST_JOBS must be an integer from 1 to 16" >&2
  exit 2
fi
# macOS mktemp without a template can ignore the selected fixture root.
# Keep work and logs under one private directory for the existing cleanup.
tmp=$(mktemp -d "$test_tmp_base/r.XXXXXXXX") || exit 1
tmp=$(cd "$tmp" && pwd -P) || exit 1
if [ "$codex_check" = 1 ]; then
  export TMPDIR="$tmp" TEMP="$tmp" TMP="$tmp"
  echo "Codex development checks on $(node --version). Live delivery and release require separate evidence."
fi
# Parse the entire run before starting children. If an editor changes the
# suite list in place during a wait, Bash must never seek into a shifted
# script to collect results or clean up. Exit inside the parsed function.
run_selected_suites() {
  fail=0
  # Split only at freshSandbox() boundaries. Limit each invocation in a
  # mixed run and keep single-slot invocations exactly as before.
  local parts=$jobs part s
  local -a queue=()
  if [ "${#SUITES[@]}" -gt 1 ] && [ "$parts" -gt 1 ]; then parts=$((parts - 1)); fi
  if [ "$parts" -gt 4 ]; then parts=4; fi
  for s in "${SUITES[@]}"; do
    if [ "$s" = sequence-fuzz ] && [ "$parts" -gt 1 ]; then
      for ((part=1; part<=parts; part++)); do queue+=("$s:$part/$parts"); done
    else
      queue+=("$s")
    fi
  done
  local worker='
    tmp=$1; index=$2; s=${3%%:*}
    if [[ "$3" == *:* ]]; then set -- "${3#*:}"; else set --; fi
    {
      if [ "${RSP_HOURLY_FIXTURES:-}" = 1 ]; then
        # Bash counts KiB. Only the large executable proof needs a 257 MiB sparse file.
        blocks=32768
        if [ "$s" = brain-host-recovery ]; then blocks=$((257 * 1024)); fi
        ulimit -f "$blocks" || exit 1
      fi
      test_sandbox=$(mktemp -d "$tmp/s.XXXXXXXX") &&
      test_sandbox=$(cd "$test_sandbox" && pwd -P) &&
      node "test/$s.mjs" "$test_sandbox" "$@"
      echo $? >"$tmp/$index.code"
    } >"$tmp/$index.out" 2>&1
  '
  # The concurrency suite races three real installers under the production
  # lock deadline. Drain unrelated publishers first. Keep serial runs in
  # request order and always report by original index, including duplicates.
  local -a parallel=() races=()
  for i in "${!queue[@]}"; do
    if [ "$jobs" -gt 1 ] && [ "${queue[$i]}" = concurrency ]; then
      races+=("$i")
    else
      parallel+=("$i" "${queue[$i]}")
    fi
  done
  # macOS Bash 3 lacks wait -n. Let xargs reuse any available slot.
  if [ "${#parallel[@]}" -gt 0 ]; then
    printf '%s\0' "${parallel[@]}" |
      /usr/bin/xargs -0 -n 2 -P "$jobs" /bin/bash -uc "$worker" suite "$tmp" || fail=1
  fi
  if [ "${#races[@]}" -gt 0 ]; then
    for i in "${races[@]}"; do
      /bin/bash -uc "$worker" suite "$tmp" "$i" "${queue[$i]}" </dev/null || fail=1
    done
  fi

  for i in "${!queue[@]}"; do
    s=${queue[$i]%%:*}
    label="test/$s.mjs"
    if [[ "${queue[$i]}" == *:* ]]; then label="$label group ${queue[$i]#*:}"; fi
    cat "$tmp/$i.out" || fail=1
    [ "$(cat "$tmp/$i.code" 2>/dev/null || echo 1)" = "0" ] || { fail=1; echo "✘ $label FAILED"; }
    if LC_ALL=C grep -Fq 'RSP_TEST_PROTECTED_RUNTIME' "$tmp/$i.out"; then
      fail=1; echo "✘ $label attempted a real runtime mutation"
    elif [ "$?" -ne 1 ]; then
      fail=1; echo "✘ $label guard scan failed"
    fi
  done

  node scripts/md-lint.mjs || fail=1
  rm -rf "$tmp" || fail=1
  exit $fail
}
run_selected_suites
