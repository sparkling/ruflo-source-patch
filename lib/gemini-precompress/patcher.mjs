// google-gemini/gemini-cli#18083: emit the native event only before summarization.
import fs from 'node:fs';
import { withdrawDescriptor } from '../ruflo-memory-entries-only/transform.mjs';
import path from 'node:path';
import { GLOBAL_ROOTS } from '../cwd/paths.mjs';
export const NAME = 'gemini-precompress';
export const MARKER = 'ruflo-source-patch (google-gemini/gemini-cli#18083)';
export const EARLY = `    const trigger = force ? PreCompressTrigger.Manual : PreCompressTrigger.Auto;
    await config2.getHookSystem()?.firePreCompressEvent(trigger);
    const lastPromptTokenCount = chat.getLastPromptTokenCount();`;
export const REMOVED = `    // ${MARKER}: NOOP checks precede the checkpoint event.
    const lastPromptTokenCount = chat.getLastPromptTokenCount();`;
export const READY = '    const originalHistoryToCompress = curatedHistory.slice(0, splitPoint);';
export const MOVED = `    const trigger = force ? PreCompressTrigger.Manual : PreCompressTrigger.Auto;
    await config2.getHookSystem()?.firePreCompressEvent(trigger);
${READY}`;
// The published bundle also contains an equivalent inlined-enum build.
const inline = text => text.replace('PreCompressTrigger.Manual : PreCompressTrigger.Auto',
  '"manual" /* Manual */ : "auto" /* Auto */');
const variants = [[EARLY, MOVED], [inline(EARLY), inline(MOVED)]];
const count = (source, text) => source.split(text).length - 1;
export const hasPatch = source => source.includes(MARKER);
export const historicalIsPatched = source => count(source, REMOVED) === 1
  && variants.filter(([early, moved]) => count(source, moved) === 1 && count(source, early) === 0).length === 1;
export function historicalPatchSource(source) {
  if (historicalIsPatched(source)) return { next: source, applied: [], missing: [] };
  const matching = variants.filter(([early]) => count(source, early) === 1);
  if (hasPatch(source) || count(source, 'var ChatCompressionService = class {') !== 1
    || matching.length !== 1 || count(source, READY) !== 1)
    return { next: source, applied: [], missing: ['reviewed native compression boundaries'] };
  return { next: source.replace(matching[0][0], REMOVED).replace(READY, matching[0][1]), applied: [NAME], missing: [] };
}
export const reverse = source => variants.reduce((text, [early, moved]) => text.includes(moved)
  ? text.replace(moved, READY).replace(REMOVED, early) : text, source);
export function discover() {
  const files = new Set();
  for (const root of GLOBAL_ROOTS) {
    const pkg = path.join(root, '@google/gemini-cli');
    try {
      if (JSON.parse(fs.readFileSync(path.join(pkg, 'package.json'), 'utf8')).name !== '@google/gemini-cli') continue;
      const bundle = fs.realpathSync(path.join(pkg, 'bundle'));
      for (const name of fs.readdirSync(bundle)) {
        if (!/^chunk-[A-Z0-9]+\.js$/.test(name)) continue;
        const file = path.join(bundle, name), stat = fs.lstatSync(file);
        if (stat.isFile() && !stat.isSymbolicLink()
          && fs.readFileSync(file, 'utf8').includes('var ChatCompressionService = class {')) files.add(file);
      }
    } catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
  return [...files];
}
// Owner withdrawal: keep the exact historical transform only for provenance and removal.
// A new install must preserve native client behavior, never reintroduce this overlay.
export const isPatched = source => !hasPatch(source) && historicalPatchSource(source).missing.length === 0;
export const patchSource = source => descriptor.patchSource(source);
export const descriptor = { ...withdrawDescriptor({ name: NAME, atomic: true, missingIsIncomplete: true,
  discover, patchSource: historicalPatchSource, hasPatch, isPatched: historicalIsPatched, reverse }, isPatched),
  restorationOnly: true };
