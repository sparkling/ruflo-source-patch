# ADR-021: The monitor survives interpreter drift and self-recovers from the prompt hook

**Status**: accepted
**Date**: 2026-07-15
**Updated**: 2026-11-30: Linux prefers a dedicated timer in an existing systemd user manager. Cron registration is no longer proof of execution. Service masks, unrelated jobs and the July test-isolation correction remain preserved.
**Deciders**: Henrik Pettersen

**Tags**: monitor, runtime, safety

## Context

The whole tool depends on the monitor to keep the patches live between sessions, and the monitor is a
launchd (macOS) or scheduled Linux job. That job can silently DROP, and once dropped it cannot bring itself
back, because a dead tick never runs. Two ways this happens routinely, and both were observed:

1. **The interpreter vanishes.** The plist/cron entry recorded `process.execPath`, which under a version
   manager is a per-version path: mise `.../mise/installs/node/24.14.1/bin/node`, asdf, volta, nvm. The
   next `node` upgrade or GC deletes that exact path, and the scheduler is left invoking a program that no
   longer exists. A huge fraction of Node developers use a version manager, so this is not an edge case.
2. **The agent gets unloaded** by a logout, a sleep, or a launchd quirk. On this machine the launchd agent
   dropped twice in one session with no reboot and nothing in the tool unloading it.

Recovery was fragile: the only path back was `healMonitor()` on SessionStart, whose failure was swallowed,
and which no-ops while launchd still reports the job "scheduled" (so it misses a throttled/zombie job whose
heartbeat has gone stale). Between sessions, a dropped monitor stayed dead and INVISIBLE, and the plist
captured no stderr, so a crash-on-launch left no trace. "A dead watchdog that certifies its own health" is
the exact failure this package exists to hunt, and it was happening to the watchdog itself. That does not
work for a user base.

## Decision

Keep registration, source ownership and observed execution distinct, and recover only through the
installation's supported scheduler.

1. **Register against a VERSION-STABLE node.** `resolveStableNode()` maps a manager-pinned interpreter to
   the manager's stable launcher, whose path never changes (mise/asdf `<root>/shims/node`, volta
   `<home>/.volta/bin/node`), and uses it for the plist/cron entry AND the recorded meta, but ONLY when
   that launcher exists and actually runs (`node --version`); otherwise it keeps `process.execPath`, and
   the existing "interpreter GONE" heal still covers it. nvm has no standalone shim, so it falls back.

2. **The prompt hook recovers a down monitor, and the heartbeat is a GATE, not the verdict.** The
   UserPromptSubmit hook checks liveness cheaply (path checks plus a heartbeat mtime, no subprocess).
   The heartbeat alone cannot tell a DROPPED job from an idle/slept one (both stop it), so the old design
   guessed with a 30-minute threshold and still false-alarmed after a lunch break. Now: a fresh heartbeat
   is definitely alive (do nothing); a heartbeat older than `2 × interval` (two consecutive missed ticks,
   one interval of margin over normal jitter, since the hook only runs while you are ACTIVE and ticks are
   firing) triggers a scheduler probe, run only here, never on a healthy prompt. Explicit status/check
   also probes the scheduler, so a fresh manually invoked tick cannot hide a disabled timer or daemon.
   On macOS this uses `launchctl list`; Linux verifies its selected user timer or both the saved crontab
   and the cron daemon's active state and PID.
   A recoverable registration or interpreter failure is repaired (`recoverMonitor()`) and announced from the
   live Claude Code process (never the launchd job, so not a self-bootout). On macOS a loaded-but-stale
   job (slept) is silent and is never auto-kicked. Linux reports stale execution even with a running
   daemon, without rewriting a valid registration on every prompt. Linux also reports
   unavailable daemon evidence as unknown. Re-registering a crontab cannot recover a masked or stopped
   daemon: installation reports that boundary and never unmasks or starts system services.

3. **Instrument the failure.** The plist redirects the job's stderr+stdout to `monitor-stderr.log`, so a
   crash before `monitor-run.mjs`'s try/catch is CAPTURED. Recovery and session-start heal outcomes
   (`RECOVERED` / `RECOVER-FAILED` / `HEALED` / `HEAL-FAILED`) are logged, the captured crash is surfaced
   on recovery, and `healMonitor`'s error is no longer swallowed.

4. **Do not advertise the watchdog as throttleable.** The plist was `ProcessType=Background` +
   `LowPriorityIO`, which opts the job into macOS's most aggressive power management (App Nap, timer
   coalescing, deferral). After ruling out crash, logout, reboot and full sleep, that configuration is the
   one factor the drop evidence points at: the agent was unloaded during an idle low-power window on a job
   flagged as deferrable. It is now `ProcessType=Standard` with no `LowPriorityIO`. The tick is a few
   stats per interval, so normal scheduling costs nothing, and a watchdog that must fire on time should
   not be telling the OS it is fine to defer. This reduces drop FREQUENCY; recovery (2) still covers
   whatever slips through. The exact launchd bootout is not recorded in any accessible log, so this is a
   measurement-backed mitigation, not a proven root-cause fix. (Point 5 is the proven cause.)

5. **The tests must never touch real launchd/cron.** This is the ACTUAL cause of the recurring drops, and
   the wrong lead was worth catching: the launchd `MONITOR_LABEL` is a module constant, NOT sandboxed by
   `HOME_BASE`, so a test that sandboxes `HOME` and calls `uninstallMonitor()` (MI4 does) or
   `installMonitor()` still runs `launchctl bootout gui/$UID/<real label>` and boots out the DEVELOPER'S
   real monitor agent, or a user's if they run `npm test` from a clone. Reproduced: agent loaded, run the
   sandboxed suite, agent gone. Every crash-hunt symptom fit (unloaded, not crashed, no logout/sleep)
   because it WAS booted out, by our own tests. `RSP_NO_LAUNCHCTL=1` (set by run-tests.sh and at the top of
   the suite) no-ops every mutating launchctl/crontab call; the plist/meta/heartbeat FILE logic still runs,
   so coverage is unchanged. This is a re-assertion of ADR-016's sandbox rule for the one piece of state
   that is not addressed by `HOME`: the launchd label is machine-global. MI6 guards it.

6. **Saved cron entries are not execution evidence.** The November survey found guest boot units
   explicitly masking `cron.service`, while monitor entries and old heartbeats remained on disk.
   `crontab -l` alone had incorrectly certified them as loaded. The read-only health check now reports
   masked/stopped or unknown daemon state, and `monitor check` fails on that condition. Restoring an
   installation's scheduler must respect its owner and other jobs; it is not permission to restart
   unrelated services or a native Brain updater. See
   [framework #14](https://github.com/sparkling/ruflo-source-patch/issues/14).

7. **Use an existing Linux user manager for the monitor alone.** The surveyed guests already run
   systemd user managers while deliberately masking system cron. Installation creates an owned
   oneshot service and periodic user timer, verifies their loaded source and active timer, records the
   selected scheduler atomically, then removes only the old source-patch cron line. It never enables
   linger, creates a user manager, unmasks cron or launches unrelated jobs. Foreign units, masks and
   drop-ins refuse mutation. Timer removal prevents later ticks without signalling a running service.
   Cron remains the fallback when no user manager exists. An inactive owned user timer is currently
   report-only during prompt health checks; SessionStart or explicit installation can repair it.

## Consequences

### Positive

- A version-manager node upgrade no longer kills the monitor: the shim path survives it.
- A recoverable registration drop is detected within `2 × interval` plus one prompt and can recover.
  A masked/stopped Linux daemon or an unavailable scheduler remains an explicit operational boundary.
- On macOS a slept-but-loaded monitor remains silent. Linux reports missing execution without assuming
  a saved registration or a running daemon proves that the specific job executes.
- A crash-on-launch is recorded rather than vanishing, so a real user report is diagnosable.

### Negative

- Recovery is auto but not instant: a genuine drop is caught within `2 × interval` (10 min at the default)
  plus one prompt, since the cheap heartbeat gate has to go stale before the authoritative probe runs.
  Vastly better than "never, until a session restart".
- The prompt hook now touches launchd on the down path, a heavier but rare branch; the common (healthy)
  path stays free.
- The shim resolves the manager's GLOBAL node, which may differ from the version originally pinned. Any
  recent node runs the tick, so this is acceptable, and it is verified to launch before being adopted.

### Neutral

- This revises ADR-002's "the notifier only reports; repair is the monitor's job": the one thing the
  monitor cannot repair is its own death, so the live prompt hook is now the recovery path for exactly
  that case. Everything else the notifier still only reports.

## Links

- [ADR-002](ADR-002-monitor-and-hooks-not-a-daemon.md), [ADR-003](ADR-003-the-stable-copy-is-the-executable.md)
- `lib/cwd/monitor.mjs` (`resolveStableNode`, `recoverMonitor`, `readMonitorStderr`), `lib/cwd/notify.mjs`, `lib/cwd/commands.mjs`, `lib/cwd/health.mjs`
- `lib/cwd/user-monitor.mjs`, `lib/cwd/cron-health.mjs`
- [systemd timer semantics](https://www.freedesktop.org/software/systemd/man/latest/systemd.timer.html)
