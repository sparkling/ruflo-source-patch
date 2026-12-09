// ruflo#5303: historical workflow execution failure is status data, not a failed lookup.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { discover as discoverCli } from '../cwd/package-discovery.mjs';
import { nativeWorkflowProfile } from './native.mjs';

export const NAME = 'ruflo-workflow-status';
export const MARKER = 'ruflo-source-patch (ruflo#5303)';
export const RETIREMENT = 'Retire only after executable native status and CLI proof preserves historical execution diagnostics while lookup, validation and read failures still fail; unknown revisions remain unqualified.';
const digest = source => createHash('sha256').update(source).digest('hex');
const count = (source, text) => source.split(text).length - 1;
// Unmodified published CLI 3.80.12 and 3.85.0 have identical complete members.
// Full-source pins keep the producer and its only in-package consumer qualified.
export const profiles = [
  {
    member: 'mcp-tools/workflow-tools.js',
    sha256: '914b7a5f5f663b103c893c374e0a7971108cd3f86f1d957ee66ee8a43a672a98',
    from: '                    error: workflow.error,',
    to: `                    // ${MARKER}: saved execution failure; lookup errors keep top-level error.
                    executionError: workflow.error,`,
  },
  {
    member: 'commands/workflow.js',
    sha256: '565dca607c21a80d66d3cef4364a31450ef0567cb6972da1011d003334ba9e43',
    from: '                ...(result.error ? [`Error: ${result.error}`] : []),',
    to: `                // ${MARKER}: retain the historical diagnostic in human-readable status.
                ...(result.executionError ? [\`Execution error: \${result.executionError}\`] : []),`,
  },
];
export const MEMBERS = profiles.map(profile => profile.member);
export const hasPatch = source => source.includes(MARKER);
const pristineProfile = source => profiles.find(profile => digest(source) === profile.sha256
  && count(source, profile.from) === 1);
const patchedProfile = source => count(source, MARKER) === 1 && profiles.find(profile =>
  count(source, profile.to) === 1 && !source.includes(profile.from)
  && digest(source.replace(profile.to, profile.from)) === profile.sha256);
export const nativeSatisfied = source => Boolean(nativeWorkflowProfile(source));
export const isPatched = source => Boolean(patchedProfile(source)) || nativeSatisfied(source);
export function patchSource(source) {
  if (isPatched(source)) return { next: source, applied: [], missing: [] };
  const profile = pristineProfile(source);
  if (!profile || hasPatch(source)) return { next: source, applied: [], missing: ['qualified-workflow-status-member'] };
  return { next: source.replace(profile.from, profile.to), applied: [NAME], missing: [] };
}
export function reverse(source) {
  const profile = patchedProfile(source);
  return profile ? source.replace(profile.to, profile.from) : source;
}
export const discover = () => {
  const roots = new Set(MEMBERS.flatMap(member => discoverCli(['@claude-flow', 'cli', 'dist', 'src', ...member.split('/')]))
    .map(file => path.resolve(path.dirname(file), '../../..')));
  // Keep absent companions in the inventory so a partial package cannot pass.
  return [...roots].flatMap(root => MEMBERS.map(member => path.join(root, 'dist/src', member)));
};
export function bundles(files = discover()) {
  const packages = new Map(), refused = [];
  for (const file of files) try {
    const root = path.resolve(path.dirname(file), '../../..');
    if (!path.isAbsolute(file) || !MEMBERS.some(member => file === path.join(root, 'dist/src', member)))
      throw Error('source is outside the workflow status bundle');
    const physical = fs.realpathSync(root);
    if (!packages.has(physical)) packages.set(physical, { root, physical,
      files: MEMBERS.map(member => path.join(root, 'dist/src', member)) });
  } catch (error) { refused.push({ files: [file], error: `${file}: ${error.message}` }); }
  return [...packages.values(), ...refused];
}
export function preflight(files = discover()) {
  const errors = [], blockedFiles = [];
  for (const bundle of bundles(files)) {
    if (bundle.error) { errors.push(bundle.error); blockedFiles.push(...bundle.files); continue; }
    const failures = [], generations = new Set();
    try {
      const manifest = path.join(bundle.root, 'package.json'), stat = fs.lstatSync(manifest);
      if (!stat.isFile() || stat.isSymbolicLink() || JSON.parse(fs.readFileSync(manifest, 'utf8')).name !== '@claude-flow/cli')
        throw Error('unproved CLI package identity');
    } catch (error) { failures.push(`${bundle.root}: ${error.message}`); }
    for (const profile of profiles) {
      const file = path.join(bundle.root, 'dist/src', profile.member);
      try {
        const stat = fs.lstatSync(file);
        if (!stat.isFile() || stat.isSymbolicLink() || !stat.size
          || fs.realpathSync(file) !== path.join(bundle.physical, 'dist/src', profile.member)) throw Error('unsafe source');
        const source = fs.readFileSync(file, 'utf8');
        const native = nativeWorkflowProfile(source);
        if (native) {
          if (native.member !== profile.member) throw Error('wrong native workflow status member');
          generations.add('native-3.85.1');
        } else {
          if (digest(reverse(source)) !== profile.sha256 || patchSource(source).missing.length)
            throw Error('unqualified workflow status source');
          generations.add('compatibility');
        }
      } catch (error) { failures.push(`${file}: ${error.message}`); }
    }
    if (generations.size > 1) failures.push(`${bundle.root}: mixed workflow status generations`);
    if (failures.length) { errors.push(...failures); blockedFiles.push(...bundle.files); }
  }
  return { ok: !errors.length, errors, ...(errors.length ? { blockedFiles: [...new Set(blockedFiles)] } : {}) };
}
export const descriptor = { name: NAME, atomic: true, missingIsIncomplete: true,
  discover, preflight, preflightOnRemove: true, patchSource, hasPatch, isPatched, reverse };
