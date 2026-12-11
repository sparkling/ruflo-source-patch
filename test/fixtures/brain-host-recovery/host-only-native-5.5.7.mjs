function wirePlugin({ expectedVersion = PACKAGE_VERSION, requireManaged = false } = {}) {
  step(
    'Wiring the Claude Code plugin',
    `this registers search_ruvnet, native skills, slash commands, and the allowlisted lifecycle hooks (${shippedHookHandlerCounts().claude ?? 'unknown number of'} handlers)`,
  );
  const marketplaceSource = process.env.RUVNET_CLAUDE_MARKETPLACE_SOURCE || 'stuinfla/ruvnet-brain';
  const manualMarketplace = `claude plugin marketplace add ${marketplaceSource}`;
  const manualInstall = 'claude plugin install ruvnet-brain@ruvnet-brain --scope user';

  const claudeCli = waitForHostCli('claude');
  if (!claudeCli.present) {
    if (claudeCli.message) warn(claudeCli.message);
    warn(`I couldn't run the \`claude\` command from this shell.`);
    info(`That's normal if you use Claude Code as the ${c.bold('VS Code extension')} or ${c.bold('desktop app')} — the`);
    info(`command just isn't on your terminal's PATH. ${c.green('The brain itself is fully downloaded.')}`);
    info(`Finish wiring in ~20s — paste these two into ${c.bold("Claude Code's integrated terminal")} (or any shell with \`claude\`):`);
    info(`  ${c.bold(manualMarketplace)}`);
    info(`  ${c.bold(manualInstall)}`);
    info(`Then reopen Claude Code once. ${c.dim('Or simply open Claude Code and ask: “finish setting up the RuvNet Brain.”')}`);
    return { host: false, wired: false, manualMarketplace, manualInstall };
  }

  const before = claudePluginStatus();
  if (requireManaged && !before.managed) return { host: false, wired: false, action: 'unmanaged' };
  const shellBoundary = before.installed
    ? inspectPluginShellBoundary(before.installPath)
    : { known: true, changed: false, paths: [], restartRequired: false, reason: 'new host installation' };
  const addedMarket = before.managed
    ? tryHostCli('claude', ['plugin', 'marketplace', 'update', 'ruvnet-brain'])
    : tryHostCli('claude', ['plugin', 'marketplace', 'add', marketplaceSource]);
  // Deliberately NOT reassuring here. This used to say "it may already be added — that's fine",
  // which is a GUESS about someone else's machine, and when it was wrong the user finished the
  // install with a working search_ruvnet, no slash commands, and a message telling them all was
  // well. The real state is checked below; nothing is declared fine until it has been looked at.
  if (!addedMarket) info(`marketplace add didn't report success — checking what actually landed…`);

  tryHostCli('claude', before.installed
    ? ['plugin', 'update', 'ruvnet-brain@ruvnet-brain', '--scope', 'user']
    : ['plugin', 'install', 'ruvnet-brain@ruvnet-brain', '--scope', 'user']);

  // NEVER take "installed" on faith — same discipline verifyInstall() applies to the KB. An exit
  // code says the command ran, not that the plugin is usable; the commands either exist on disk or
  // they do not. This is the difference between `/rvbc` working and "Unknown command: /rvbc".
  const installed = claudePluginStatus();
  const installedHookRetirement = claudeInstalledHookRetirementStatus({ plugin: installed });
  if (installed.installed && versionSatisfies(installed.version, expectedVersion) && installedHookRetirement.ok) {
    ok(`plugin installed at user scope (global, alongside Ruflo / RuVector) — exact version ${installed.version}`);
    if (shellBoundary.restartRequired && shellBoundary.known) {
      info(`  boot-level plugin declarations changed (${shellBoundary.paths.join(', ')}): new Claude Code sessions load them; already-open windows keep the old hook definitions until they are reopened.`);
    } else if (shellBoundary.restartRequired) {
      warn(`could not verify the plugin's boot-level declarations (${shellBoundary.reason}); restart Claude Code once to be sure they are loaded.`);
    } else if (before.installed && before.version !== installed.version) {
      info('  body-only update: the Stable Spine is live on the next hook/MCP call; no restart is required.');
    }
    info(`  commands available${shellBoundary.restartRequired ? ' in new sessions' : ' immediately'}: ${c.bold('/rnbc')} (also /rnb, /rvbc), ${c.bold('/ruvnet-brain:configure')}`);
    // #420 item 4: the user row moved; per-project rows did not. Name each lagging one with its own command (never run here).
    const projectsBehind = claudeProjectInstalls({ referenceVersion: installed.version }).filter((p) => p.behind);
    for (const p of projectsBehind) {
      warn(`per-project install still on ${p.version || 'an unknown version'} (${p.scope} scope, ${p.projectPath}); --update moves only the user install. To update it: ${c.bold(p.command)}`);
    }
    return {
      host: true, wired: true, version: installed.version, manualMarketplace, manualInstall,
      shellChanged: shellBoundary.changed, shellChangedPaths: shellBoundary.paths,
      restartRequired: shellBoundary.restartRequired,
      // 'open-sessions': the new declarations are installed and PROVEN changed — only sessions already
      // open booted the old ones. 'unproven': the boot surface could not be compared at all.
      ...(shellBoundary.restartRequired ? { sessionSafety: 'restart-required', sessionSafetyReason: shellBoundary.reason,
        restartScope: shellBoundary.known ? 'open-sessions' : 'unproven' } : {}),
    };
  }

  // The honest failure. The brain still WORKS — this is the difference between a broken install and
  // a partial one, and the user is told exactly which they have instead of being congratulated.
  const mismatch = installed.installed && !versionSatisfies(installed.version, expectedVersion);
  const staleHooks = installed.installed && !installedHookRetirement.ok;
  warn(staleHooks
    ? `Claude installed the plugin with ${installedHookRetirement.registrations.length} retired lifecycle registration(s); refusing to call this host converged.`
    : mismatch
      ? `Claude installed ${installed.version || 'an unknown version'}, not required ${expectedVersion}; refusing to call this host converged.`
      : `the plugin did NOT land — so slash commands like ${c.bold('/rnbc')} will not exist yet.`);
  info(`${c.green('Your brain still works')}: search_ruvnet is wired and Claude will ground answers with it.`);
  info(`Only the plugin extras (slash commands, the Console, skills, and MCP declaration) are missing.`);
  info(`Run these two yourself to finish:`);
  info(`  ${c.bold(manualMarketplace)}`);
  info(`  ${c.bold(manualInstall)}`);
  return {
    host: true,
    wired: false,
    action: staleHooks ? 'unexpected-runtime-hooks' : mismatch ? 'verification-failed' : 'install-failed',
    expectedVersion,
    version: installed.version,
    manualMarketplace,
    manualInstall,
  };
}

// ── step: wire the Codex host

export function syncHostsAfterUpdate(cacheDir = resolvedKbDir(), {
  sourceRoot = REPO_ROOT,
  brainHome = process.env.RUVNET_BRAIN_HOME || path.join(os.homedir(), '.cache', 'ruvnet-brain'),
  consoleReceiptDir = path.join(brainHome, 'console-instances'),
  wireClaude = wirePlugin,
  wireCodexHost: detectCodexHost = wireCodexHost,
  wireCodexPlugin: installCodexPlugin = wireCodexPlugin,
  hostLockPath = path.join(brainHome, 'host-convergence.lock'),
  replaceConsoles = null, // test seam; production runs replaceStaleConsoles
  runStableSpine = (apply) => spawnSync(
    process.execPath,
    [apply, '--auto', '--expected-version', PACKAGE_VERSION],
    { stdio: 'inherit', env: process.env },
  ),
} = {}) {
  const results = {};
  const hostLock = acquireHostConvergenceLock(hostLockPath);
  if (!hostLock.acquired) return { ok: false, results, error: `host synchronization lock unavailable: ${hostLock.error}` };
  let runtimeTransaction;
  try {
    runtimeTransaction = beginConsoleRuntimeTransaction(cacheDir, sourceRoot);
  } catch (error) {
    hostLock.release();
    return { ok: false, results, error: `Console runtime staging failed: ${error.message}` };
  }
  const fail = (detail = {}) => {
    runtimeTransaction.rollback();
    hostLock.release();
    // Three paths below returned no error at all, so the refresh receipt recorded `state: null, error: null` and the
    // failure could not be diagnosed afterwards (2026-10-23 7:21 p.m. ET). Every failure now carries its reason.
    return { ok: false, results, ...detail, error: detail.error || hostFailureReason(results) };
  };

  // ONE HOST CANNOT HOLD THE OTHERS BACK (2026-10-30). A Codex failure used to return before the Stable Spine and the
  // convergence receipt, so a single `codex plugin list` timeout left Claude Code on the new plugin, the runtime and
  // Codex on the old one, and no receipt saying so (owner's Mac, 4.7.21 -> 4.7.24, three nights). Each host is now
  // attempted on its own, the runtime is activated regardless, and a failed host is RECORDED as `failed` with its
  // reason: the run still ends not-ok, so the night still fails and pages, but nothing is left half-updated.
  const failedHosts = new Set();
  const hostError = (error) => error?.message || String(error);
  try {
    if (wireClaude === wirePlugin) results.hookRetirement = retireManagedHookRegistrations();
    results.claude = wireClaude === wirePlugin
      ? wirePlugin({ expectedVersion: PACKAGE_VERSION, requireManaged: true })
      : wireClaude({ expectedVersion: PACKAGE_VERSION, requireManaged: true });
    if (results.claude.host && !results.claude.wired) failedHosts.add('claude');
  } catch (error) {
    results.claude = { host: true, wired: false, action: 'failed', error: hostError(error) };
    failedHosts.add('claude');
  }
  try {
    results.codexHost = detectCodexHost();
    if (results.codexHost.host) {
      if (!['added', 'rewritten', 'unchanged', 'user-owned'].includes(results.codexHost.action)) {
        results.codexHostError = `Codex host convergence failed: ${results.codexHost.action || 'unknown action'}`;
        failedHosts.add('codex');
      } else {
        results.codex = installCodexPlugin({ expectedVersion: PACKAGE_VERSION });
        // ~/.codex exists but no `codex` binary is on PATH (an uninstalled CLI, or a desktop-only setup whose shell
        // cannot see it): there is no Codex host to converge here, which is absence, not a failed update (4.7.21,
        // audit C-opus #6). Any other unavailability (the binary ran and failed) still fails.
        if (results.codex.action === 'codex-unavailable' && results.codex.missingBinary === true) {
          results.codexAbsent = true;
        } else if (!['unchanged', 'installed', 'updated', 'disabled'].includes(results.codex.action)) {
          failedHosts.add('codex');
        }
      }
    }
  } catch (error) {
    results.codex = { action: 'failed', error: hostError(error) };
    failedHosts.add('codex');
  }

  const apply = path.join(sourceRoot, 'plugin', 'scripts', 'update-apply.mjs');
  if (!fs.existsSync(apply)) return fail({ error: 'Stable Spine updater missing from package' });
  const applied = runStableSpine(apply);
  const okApplied = !applied.error && applied.status === 0;
  const codexReceipt = failedHosts.has('codex')
    ? { state: 'failed', version: results.codex?.version || null, error: hostFailureReason({ codex: results.codex, codexHostError: results.codexHostError }) }
    : {
      state: results.codex?.action === 'disabled' ? 'disabled' : (results.codexHost?.host && !results.codexAbsent ? 'ready' : 'absent'),
      version: results.codex?.version || null,
    };
  if (!failedHosts.has('codex') && results.codex?.restartRequired === true) {
    codexReceipt.restartRequired = true;
    codexReceipt.sessionSafety = results.codex.sessionSafety || null;
    codexReceipt.sessionSafetyReason = results.codex.sessionSafetyReason || null;
    codexReceipt.restartScope = results.codex.restartScope || 'unproven';
  }
  const claudeReceipt = failedHosts.has('claude')
    ? { state: 'failed', version: results.claude.version || null, error: hostFailureReason({ claude: results.claude }) }
    : { state: results.claude.host ? 'ready' : 'absent', version: results.claude.version || null };
  if (!failedHosts.has('claude') && results.claude?.restartRequired === true) {
    claudeReceipt.restartRequired = true;
    claudeReceipt.sessionSafety = results.claude.sessionSafety || null;
    claudeReceipt.sessionSafetyReason = results.claude.sessionSafetyReason || null;
    claudeReceipt.restartScope = results.claude.restartScope || 'unproven';
  }
  if (okApplied) {
    // ISSUE #153 — a running host may freeze an old plugin root. Reclaim only generations whose
    // modern leases prove no live consumer; legacy roots without that proof stay on disk.
    try {
      const gens = prunePluginGenerations({ apply: true });
      if (gens.retired?.length) {
        ok(`retired ${gens.retired.length} stale plugin generation(s) to compatibility shells: ${gens.retired.join(', ')}`);
      }
      if (gens.removed.length) {
        ok(`pruned ${gens.removed.length} stale plugin generation(s), freed ${(gens.bytes / 1048576).toFixed(1)} MB: ${gens.removed.join(', ')}`);
      }
      if (gens.cleanupBlocked?.length) {
        warn(`plugin cleanup blocked for ${gens.cleanupBlocked.length} generation(s): ${gens.cleanupBlocked.map((item) => `${item.version} (${item.reason})`).join(', ')}`);
      } else if (!gens.removed.length && !gens.retired?.length && gens.why) {
        info(`plugin generation reconciliation: ${gens.why}`);
      }
    } catch (e) {
      warn(`stale plugin generations were not pruned (${e.message}); nothing was removed`);
    }
    const receiptPath = path.join(brainHome, 'host-convergence.json');
    const writeConvergenceReceipt = () => {
      fs.mkdirSync(brainHome, { recursive: true });
      const tmp = `${receiptPath}.tmp-${process.pid}`;
      fs.writeFileSync(tmp, JSON.stringify({
        desiredVersion: PACKAGE_VERSION,
        verifiedAt: new Date().toISOString(),
        hosts: {
          claude: claudeReceipt,
          codex: codexReceipt,
        },
        consoleRuntime: results.consoleRuntime,
      }, null, 2));
      fs.renameSync(tmp, receiptPath);
    };
    try {
      runtimeTransaction.activate();
      results.consoleRuntime = {
        ...runtimeTransaction.identity,
        ...consoleRestartState(runtimeTransaction.identity, { receiptDir: consoleReceiptDir }),
      };
      writeConvergenceReceipt();
      runtimeTransaction.commit();
    } catch (error) {
      return fail({ applyStatus: applied.status, error: `Console runtime convergence failed: ${error.message}` });
    }
    // A Console still serving the previous runtime is replaced here, by the activated runtime's own
    // launcher (the 'stale-running' path of scripts/onboarding-console.mjs, without --open), so an
    // update never ends with "restart Console". Anything it could not replace is recorded with why.
    if (results.consoleRuntime.state === 'pending-console-restart') {
      try {
        const replaceArgs = { entry: runtimeTransaction.entry, identity: runtimeTransaction.identity, receiptDir: consoleReceiptDir };
        results.consoleReplacement = replaceConsoles ? replaceConsoles(replaceArgs) : replaceStaleConsoles(replaceArgs);
        const failures = results.consoleReplacement.filter((item) => !item.replaced);
        for (const item of results.consoleReplacement) {
          if (item.replaced) ok(`Console on port ${item.port} replaced with the current runtime (pid ${item.newPid})`);
        }
        results.consoleRuntime = {
          ...runtimeTransaction.identity,
          ...consoleRestartState(runtimeTransaction.identity, { receiptDir: consoleReceiptDir }),
          ...(failures.length ? { replacementFailures: failures.map((item) => `port ${item.port ?? '?'}: ${item.reason}`) } : {}),
        };
        writeConvergenceReceipt();
      } catch (error) {
        warn(`could not replace the running Console automatically (${error.message})`);
      }
    }
  }
  // update-apply exits 75 when another live run holds the spine lock: nothing was applied, so it is not success.
  if (!okApplied) return fail({ applyStatus: applied.status, error: applied.error?.message || (applied.status === 75
    ? 'Stable Spine is busy (another update holds its lock); nothing was applied — re-run when it finishes'
    : 'Stable Spine activation failed') });
  const convergedReceipt = {
    desiredVersion: PACKAGE_VERSION,
    hosts: {
      claude: claudeReceipt,
      codex: codexReceipt,
    },
    consoleRuntime: results.consoleRuntime,
  };
  const convergence = classifyHostConvergence(convergedReceipt);
  hostLock.release();
  if (failedHosts.size) {
    // The runtime and every other host converged; the failed host is the night's failure, with its own reason.
    return { ok: false, convergence, results, applyStatus: applied.status, failedHosts: [...failedHosts],
      error: `${hostFailureReason(results)}; runtime ${PACKAGE_VERSION} and the other hosts converged` };
  }
  return { ok: convergence.healthy === true, convergence, results, applyStatus: applied.status,
    ...(convergence.healthy !== true && hostRestartIsOnlyGap(convergedReceipt) ? { restartOnly: true } : {}),
    error: convergence.healthy === true ? null : `host convergence is ${convergence.state}: ${convergence.action}` };
}

/**
 * The ONE host-convergence entry */

async function nativeHostOnlyCliFixture() {
  if (FLAG_HOST_SYNC_ONLY) {
    info(c.dim('repairing host shells and managed model catalog without mutating KB bytes…\n'));
    const convergence = await convergeHostsAfterUpdate(kbDir);
    if (!convergence.ok) {
      warn(`host synchronization is incomplete${convergence.error ? ` (${convergence.error})` : ''}`);
      process.exitCode = 1;
      return;
    }
    if (convergence.convergence?.notice) info(convergence.convergence.notice);
    try {
      const managed = applyManagedCatalogUpdate({
        routerDir: path.join(os.homedir(), '.claude', 'model-router'),
        packageRoot: REPO_ROOT,
      });
      if (managed.action === 'merged' && managed.added.length) {
        ok(`model router: added ${managed.added.length} managed model(s) — ${managed.added.join(', ')} (your catalog edits were preserved)`);
      }
    } catch (error) {
      warn(`managed model additions were not merged (${error.message}); your catalog was left unchanged`);
    }
    refreshManagedRouterDefault();
    if (process.env.RUVNET_NIGHTLY !== '1') {
      const bannerVersion = PACKAGE_VERSION ? `v${PACKAGE_VERSION}` : 'this release';
      console.log(`\n  ${c.bold(`First step — open the RuvNet Brain Console (${bannerVersion}) with /rnbc:`)}`);
      console.log(`    ${c.cyan('1.')} Just say ${c.bold('"Open the RuvNet Brain Console"')} (or type ${c.bold('/rnbc')} / ${c.bold('/rvbc')} / ${c.bold('$rvbc')} — all open the same console)`);
      console.log(`       for the ${c.bold('4-Layer Living Atlas')}, ${c.bold('Ask & Stories')}, ${c.bold('15 Visual Guides')}, ${c.bold('MetaHarness 3×–5× Runway')} & ${c.bold('ruPro Companion')}.\n`);
      await offerLaunchConsole();
    }
    process.exitCode = 0;
    return;
  }
}
