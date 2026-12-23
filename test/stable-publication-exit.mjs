// A thrown exception still runs publishSource's finally. Exit a disposable
// publisher instead, then recover with a separate process and the same source.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const helper = fileURLToPath(import.meta.url);
if (process.argv[1] && fs.realpathSync(process.argv[1]) === helper) {
  throw new Error('This helper needs the publication fixtures. Run npm test -- --suite stable-generation-publication');
}

const publish = String.raw`
  import fs from 'node:fs';
  import {syncLibFrom, publishedLibRoot} from './lib/cwd/stable.mjs';
  const [lib, target, side] = process.argv.slice(1);
  const rename = fs.renameSync;
  if (side) fs.renameSync = (from, to) => {
    if (to !== target) return rename(from, to);
    if (side === 'after') rename(from, to);
    process.exit(79);
  };
  syncLibFrom(lib);
  publishedLibRoot();
`;

export function checkPublicationExit({check, fixture, retainedLayout, legacy, repo, stamp, readManifest,
  write, preload, oldBody, currentBody, upgrade, native}) {
  const control = path.dirname(legacy);
  check('selecting the exit helper alone cannot report a passing suite', () => {
    const result = spawnSync(process.execPath, [helper], { cwd: repo, encoding: 'utf8' });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /Run npm test -- --suite stable-generation-publication/);
  });
  const names = [...native.STABLE_ENTRYPOINTS];
  if (upgrade) names.push(preload);
  for (const name of names) for (const side of ['before', 'after']) {
    check(`publisher exit ${side} ${name} rename preserves recovery and custody`, () => {
      const {lib} = fixture('exit-' + side + '-' + path.basename(name));
      const file = path.join(legacy, name);
      if (name === preload) write(path.join(lib, preload), currentBody);
      retainedLayout(lib);
      if (name === preload) fs.writeFileSync(file, oldBody);
      const original = stamp(file);
      const run = (...args) => spawnSync(process.execPath, ['--input-type=module', '-e', publish, lib, ...args],
        { cwd: repo, encoding: 'utf8' });
      const exited = run(file, side);
      assert.equal(exited.status, 79, exited.stderr);
      const pending = readManifest();
      assert.equal(pending.phase, 'prepared');
      assert.throws(native.publishedLibRoot, /incomplete/);
      const stages = () => fs.readdirSync(control).filter(f => f.startsWith('.' + path.basename(file) + '.rsp-tmp-'));
      const leftovers = stages().map(f => path.join(control, f));
      const held = leftovers.map(f => stamp(f));
      if (side === 'before') assert.deepEqual(stamp(file), original);
      else assert.notEqual(stamp(file).ino, original.ino);
      const resumed = run();
      assert.equal(resumed.status, 0, resumed.stderr);
      assert.equal(readManifest().phase, 'complete');
      assert.deepEqual(native.stableLibDrift(), []);
      assert.equal(held.length, side === 'before' ? 1 : 0);
      assert.deepEqual(leftovers.map(f => stamp(f)), held);
      assert.deepEqual(stages(), leftovers.map(f => path.basename(f)));
      if (name === preload) {
        assert.equal(pending.preloadStage.ino, side === 'before' ? held[0].ino : stamp(file).ino);
        assert.deepEqual(fs.readFileSync(file), currentBody);
      }
      // A lookalike inside the retained library must still invalidate the proof.
      const extra = path.join(path.dirname(file), '.' + path.basename(file) + '.rsp-tmp-1-unknown');
      fs.copyFileSync(file, extra);
      const evidence = stamp(extra);
      assert.throws(() => native.syncLibFrom(lib), /retained legacy graph changed/);
      assert.deepEqual(stamp(extra), evidence);
    });
  }
}
