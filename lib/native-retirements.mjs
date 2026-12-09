// Retire only a target's already-native installed claimants. A no-op on a
// staged upgrade is not proof that an older runnable copy can lose its repair.
import fs from 'node:fs';
import path from 'node:path';
import { ENTRIES, filesForEntry } from './cwd/patch-library.mjs';
import { nativeInitSatisfied } from './cwd/native-init-contract.mjs';
import { nativeFunction, nativeHash } from './cwd/native-root-contract.mjs';
import * as pii from './ruflo-pii-policy/patcher.mjs';
import * as aidefenceConfig from './ruflo-aidefence-config/patcher.mjs';
import * as aidefenceSchema from './ruflo-aidefence-schema/patcher.mjs';
import * as hookIds from './ruflo-hook-id-schema/patcher.mjs';
import * as subscriptions from './ruflo-mcp-subscriptions/patcher.mjs';
import * as tierValue from './ruflo-tier-value-schema/patcher.mjs';
import * as workflowStatus from './ruflo-workflow-status/patcher.mjs';
import * as atomicWrite from './ruflo-atomic-write/patcher.mjs';
import * as selectiveLearning from './ruflo-selective-learning/patcher.mjs';
import * as inventory from './ruflo-controller-inventory/patcher.mjs';
import { nativeInventory } from './ruflo-controller-inventory/native.mjs';
import * as serialization from './ruflo-policy-serialization/patcher.mjs';
import * as ledger from './ruflo-policy-ledger/patcher.mjs';
import { nativePolicyRuntimeSatisfied, nativePolicyEngineSatisfied } from './policy-native-proof.mjs';
import * as recall from './brain-recall-runtime/patcher.mjs';
import * as learningOwner from './brain-learning-native-owner/patcher.mjs';
import * as envelope from './brain-adr-envelope/patcher.mjs';
import * as policyInput from './brain-policy-input/patcher.mjs';
import * as codexInput from './brain-codex-input/patcher.mjs';
import * as captureBudget from './brain-capture-budget/patcher.mjs';
import { probeNativeGuidance } from './ruflo-context-guidance/patcher.mjs';
import * as release from './brain-release-lockstep/patcher.mjs';
import { nativeCandidate, proveNativeDoctor } from './brain-release-lockstep/native.mjs';
import { discover as discoverConsole } from './brain-console-lifecycle/discovery.mjs';
import { discover as discoverBrainShells } from './brain-gemini-transcript/patcher.mjs';
import { fullSurface } from './brain-managed-memory-boundary/discovery.mjs';

const issue = (repo, number) => `https://github.com/${repo}/issues/${number}`;
const ruflo = number => issue('ruvnet/ruflo', number);
const brain = number => issue('stuinfla/ruvnet-brain', number);

// These checks only admit already-native files with no owned contribution.
// Re-running every sibling transform would create unrelated mutations, and an
// orphan restoration could discard an unknown historical backup. The shared
// retirement framework rechecks the proof before recording terminal state.
export const preserveNativeSources = () => ({ errors: 0,
  log: ['Already-native source and all historical backups preserved; no owned edit to restore.'] });

// A registered native hook shell may be newer than active.json. Reuse the
// existing shell/owned-generation discovery, without widening patch application.
export function brainRetirementFiles(module, relatives) {
  const files = new Set(module.discover());
  for (const shim of discoverBrainShells().filter(file => file.endsWith('/scripts/hook-shim.mjs'))) {
    const root = path.dirname(path.dirname(shim));
    const shell = fullSurface(root, null, 'retirement hook shell', relatives);
    if (!shell) throw Error(`Incomplete registered Brain retirement surface: ${root}`);
    for (const relative of relatives) files.add(path.join(shell.root, relative));
  }
  return [...files];
}
const brainDiscovery = (module, relatives) => ({ discover: () => brainRetirementFiles(module, relatives) });

// These predicates reuse the exact native boundaries and dependency proofs
// already used by the patchers and their behavioral regression suites.
// Crucially, isPatched alone is insufficient: an owned compatibility edit
// must never pass as a native replacement, even if application is idempotent.
export function checkNativeFiles({ name, discover, native, hasPatch = () => false,
  preflight, files = discover() }) {
  try {
    if (!files.length) return { state: 'unknown', evidence: `${name}: no installed claimants` };
    const ready = preflight?.(files);
    if (ready && !ready.ok) return { state: 'unknown', evidence: ready.errors.join('; ') };
    const seen = new Set();
    for (const file of files) {
      const before = fs.lstatSync(file, { bigint: true });
      if (!before.isFile() || before.isSymbolicLink() || !before.size)
        throw Error(`${file}: source is not a nonempty regular file`);
      const source = fs.readFileSync(file, 'utf8');
      if (hasPatch(source)) return { state: 'live', evidence: `${file}: compatibility repair still present` };
      if (!native(source, file)) return { state: 'live', evidence: `${file}: native replacement not proven` };
      const after = fs.lstatSync(file, { bigint: true });
      if (['dev', 'ino', 'size', 'mtimeNs', 'ctimeNs'].some(key => before[key] !== after[key]))
        throw Error(`${file}: source changed during qualification`);
      seen.add(fs.realpathSync.native(file));
    }
    return { state: 'superseded', evidence: `${seen.size} physical ${name} claimants pass the reviewed native boundary/dependency proof; no target-owned source edit remains` };
  } catch (error) { return { state: 'unknown', evidence: error.message }; }
}

function nativePlugin(module, upstream, replacement, native = module.nativeSatisfied,
  options = {}) {
  const name = module.NAME || module.descriptor.name;
  return {
    issue: upstream, replacement,
    check: () => checkNativeFiles({ name, discover: module.discover,
      hasPatch: module.hasPatch, preflight: module.preflight, native, ...options }),
    retire: preserveNativeSources,
  };
}

function checkNativeInit() {
  const entries = ENTRIES.filter(entry => entry.target === 'init');
  const files = [...new Set(entries.flatMap(entry => filesForEntry(entry.id)))];
  const legacySkill = entries.find(entry => entry.id === 'init/no-skills-sh');
  return checkNativeFiles({ name: 'init', files, hasPatch: source => source.includes('ruflo-source-patch(init)'),
    native: (source, file) => path.basename(file) === 'init.js'
      ? !source.includes(legacySkill.appliesWhen)
        && nativeHash(nativeFunction(source, 'maybeInstallSkillsSh')) ===
          '2ae435535c27bd1d1d4dd35aaf01e2832106eb313413ecf3a138c9c8e70414d7'
      : nativeInitSatisfied(source, file) });
}

export const nativeTargetSupersessions = {
  init: {
    issue: ruflo(2640), replacement: 'native plugin-aware initialization without an external skills installer',
    check: checkNativeInit,
    retire: preserveNativeSources,
  },
  'ruflo-pii-policy': nativePlugin(pii, ruflo(4861),
    'owner-withdrawn detector override; native guards and native piiGuard configuration', pii.descriptor.isPatched),
  'ruflo-aidefence-config': nativePlugin(aidefenceConfig, ruflo(4785), 'native validated AIDefence pack configuration'),
  'ruflo-aidefence-schema': nativePlugin(aidefenceSchema, ruflo(4886), 'native scan schema and matching UTF-16 validator'),
  'ruflo-hook-id-schema': nativePlugin(hookIds, ruflo(4887), 'native hook identifier schemas and unchanged runtime validation'),
  'ruflo-mcp-subscriptions': nativePlugin(subscriptions, ruflo(5145), 'native protocol-aware capability advertisement'),
  'ruflo-tier-value-schema': nativePlugin(tierValue, ruflo(4892), 'native tier value schema and matching runtime bound'),
  'ruflo-workflow-status': nativePlugin(workflowStatus, ruflo(5303),
    'native workflow inspection and CLI preserve execution history separately from lookup failures'),
  'ruflo-atomic-write': nativePlugin(atomicWrite, ruflo(4888), 'native complete atomic writes before publication'),
  'ruflo-selective-learning': nativePlugin(selectiveLearning, ruflo(4693),
    'native exact selection refusal before learning; withdrawn direct-controller adapter', selectiveLearning.isPatched),
  'ruflo-controller-inventory': nativePlugin(inventory, ruflo(4707),
    'native controller and persisted-tier inventories with their native cursor contracts', nativeInventory),
  'ruflo-policy-serialization': nativePlugin(serialization, ruflo(3164),
    'reviewed native bounded policy runtime with authenticated full-history audit', nativePolicyRuntimeSatisfied),
  // Only already-native sources retire here. We do not remove a segmented
  // reader, migrate any policy state, or infer native support for the old format.
  'ruflo-policy-ledger': nativePlugin(ledger, ruflo(3164),
    'already-native bounded policy runtime and engine; historical archives remain untouched',
    source => nativePolicyRuntimeSatisfied(source) || nativePolicyEngineSatisfied(source)),
  'brain-recall-runtime': nativePlugin(recall, brain(514),
    'owner-withdrawn recall runtime adapter; native recall process', recall.descriptor.isPatched,
    brainDiscovery(recall, ['scripts/agentdb-recall-reader.mjs', 'scripts/agentdb-recall-process.mjs', 'scripts/agentdb-recall.mjs'])),
  'brain-learning-native-owner': nativePlugin(learningOwner, ruflo(4666),
    'owner-withdrawn learning owner adapter; native learning owner', learningOwner.descriptor.isPatched,
    brainDiscovery(learningOwner, ['scripts/learning-store.mjs', 'scripts/ruflo-memory-hooks.mjs'])),
  'brain-adr-envelope': nativePlugin(envelope, brain(515), 'native bounded complete decision envelopes',
    (source, file) => envelope.nativeSatisfied(source, `scripts/${path.basename(file)}`),
    brainDiscovery(envelope, envelope.SPECS.map(spec => spec.relative))),
  'brain-policy-input': nativePlugin(policyInput, brain(526), 'native bounded shell input with unchanged inspection policy',
    policyInput.nativeSatisfied, brainDiscovery(policyInput, policyInput.SPECS.map(spec => spec.relative))),
  'brain-codex-input': nativePlugin(codexInput, brain(525), 'native single-consumer bounded Codex hook input',
    codexInput.nativeSatisfied, brainDiscovery(codexInput, ['scripts/codex-hook-wrapper.mjs'])),
  'brain-capture-budget': nativePlugin(captureBudget, brain(513),
    'native capture budgets in every selected shipped and stable Codex wrapper',
    captureBudget.nativeSatisfied, brainDiscovery(captureBudget, ['hooks/codex-hooks.json'])),
  'brain-release-lockstep': nativePlugin(release, brain(77),
    'native structured identity and host-convergence doctor verdicts',
    (source, file) => nativeCandidate(source) && proveNativeDoctor(source, file).ok,
    { discover: () => discoverConsole({ allInstallerVersions: true }).filter(file => file.endsWith(path.join('bin', 'install.mjs'))) }),
  'ruflo-context-guidance': {
    issue: ruflo(4691), replacement: 'native exact-source research guidance and separate validated episode synthesis',
    check: () => { const result = probeNativeGuidance(); return result.state === 'fixed'
      ? { ...result, state: 'superseded' } : result; },
    retire: preserveNativeSources,
  },
};
