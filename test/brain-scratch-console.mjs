import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { contribute } from '../lib/composition-proof.mjs';

const fixture = name => JSON.parse(fs.readFileSync(new URL('./fixtures/' + name + '.json', import.meta.url)));
const owners = {
  'ruflo-memory-hooks': ['capture-diagnostics', 'restore-diagnostics', 'antigravity-hook-contract'],
  'learning-store': ['user-learning-root', 'capture-diagnostics', 'capture-launch', 'recall-owner-reuse'],
  'decision-record': ['decision-mcp'],
  'agentdb-recall': ['recall-owner-reuse', 'hook-timeouts', 'decision-mcp'],
  'agentdb-recall-process': ['recall-owner-reuse'],
};

export function checkConsoleCopies({ compose, activeRoot, consoleRoot, write }) {
  const scripts = { ...fixture('brain-native-5.4.1').sources, ...fixture('brain-native-5.5.2').sources };
  const decision = fixture('brain-decision-mcp/native-5.5.7').files;
  const descriptors = compose.compositionDescriptors();
  const scratch = descriptors.find(d => d.name === 'brain-scratch-preservation');
  for (const [name, siblings] of Object.entries(owners)) {
    const relative = 'scripts/' + name + '.mjs';
    const pristine = name === 'decision-record' ? decision[relative] : scripts[relative].source;
    const file = path.join(consoleRoot, relative), active = path.join(activeRoot, relative);
    const original = fs.readFileSync(file, 'utf8'), native = fs.readFileSync(active, 'utf8');
    const chain = descriptors.filter(d => d === scratch || siblings.some(s => d.name === 'brain-' + s));
    assert.equal(chain.length, siblings.length + 1);
    const target = chain.reduce((src, owner) => {
      const change = contribute(owner, src, active);
      assert.deepEqual(change.missing, [], owner.name);
      return change.out;
    }, pristine);
    const plain = contribute(scratch, pristine, active).out;
    assert.notEqual(target, plain);
    for (const member of [active, file]) {
      write(member, target);
      write(member + '.rsp-backup', pristine);
    }
    const verify = () => contribute(scratch, pristine, file).out === target;
    assert(verify(), name + ' must preserve the exact Console copy');
    assert.equal(contribute(scratch, pristine, active).out, plain);
    const result = compose.applyComposed([scratch.name], { files: [file] });
    assert.equal(result.incomplete + result.errors + result.patched, 0, result.log.join('\n'));
    assert.equal(fs.readFileSync(file, 'utf8'), target);
    fs.unlinkSync(file);
    fs.symlinkSync(active, file);
    assert(!verify(), 'a symlink cannot certify a separate copy');
    fs.unlinkSync(file);
    write(file, target + '// unproved change');
    write(active, target + '// unproved change');
    assert(!verify(), 'matching drift is not a forward proof');
    write(file, target);
    write(active, target);
    for (const member of [active, file, active + '.rsp-backup', file + '.rsp-backup']) {
      const previous = fs.readFileSync(member, 'utf8');
      write(member, previous + '// extra edit');
      assert(!verify(), member);
      fs.unlinkSync(member);
      assert(!verify(), member);
      write(member, previous);
    }
    write(file, target + '// other change');
    assert(compose.applyComposed([scratch.name], { files: [file] }).incomplete > 0);
    assert.equal(fs.readFileSync(file, 'utf8'), target + '// other change');
    for (const member of [active, file]) fs.unlinkSync(member + '.rsp-backup');
    write(active, native);
    write(file, original);
  }
}
