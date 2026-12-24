// Exercise the entire pinned Core script including main, native claims, wrapper
// selection and slot admission. Every OS boundary below is synthetic. No child,
// host FS, command execution, actual clock, or global package can participate.
import assert from 'node:assert/strict';
import { Script } from 'node:vm';
import { createHash } from 'node:crypto';
import { posix as path } from 'node:path';

export const project = '/synthetic/root';
const node = '/runtime/bin/node';
const hook = '/plugin/scripts/ruflo-hook.cjs';
const bin = '/tools/bin/ruflo';
const root = '/tools/lib/node_modules/@claude-flow/cli';
const older = '/runtime/lib/node_modules/@claude-flow/cli';
const beta = '/plugin/node_modules/@claude-flow/cli';
const entry = root + '/bin/cli.js';
const fixedTime = 1700000000000;
const error = code => Object.assign(new Error(code), { code });

export function handler(source, composed) {
  const script = new Script(source, { filename: 'synthetic-ruflo-hook.cjs' });
  let events = 0, requests = 0;
  function session() {
    const files = new Map();
    const claims = new Set();
    return function deliver(input, { env = {}, command = 'post-edit', readError = false, broken = false,
      dedupUnavailable = false, beginEdit } = {}) {
      const bytes = Buffer.isBuffer(input) ? input : Buffer.from(typeof input === 'string' ? input : JSON.stringify(input));
      const calls = [], diagnostics = [], unexpected = [], attempted = [];
      const fds = new Map(), opened = new Map();
      let fd = 3, offset = 0, exits = 0, pid = 27;
      const bad = value => { unexpected.push(value); throw new Error(String(value)); };
      const dirs = new Map([[root, '3.88.0'], [older, '3.87.0'], [beta, '3.89.0-rc.1']]);
      const present = name => [bin, node, hook, project].includes(name) ||
        [...dirs.keys()].some(dir => [dir + '/package.json', dir + '/bin/cli.js'].includes(name));
      const stat = name => {
        if (!present(name)) throw error('ENOENT');
        return { isDirectory: () => name === project, isFile: () => name !== project && !(broken && name === entry) };
      };
      const fs = {
        constants: { X_OK: 1 }, statSync: stat, lstatSync: stat, accessSync: stat,
        realpathSync(name) {
          if (dirs.has(name) || present(name)) return name;
          throw error('ENOENT');
        },
        readSync(id, buffer, start, length) {
          if (id !== 0) bad(id);
          if (readError && offset === bytes.length) throw error('EIO');
          const count = bytes.copy(buffer, start, offset, offset + length);
          offset += count;
          return count;
        },
        mkdirSync() {},
        openSync(name, flags, mode) {
          if (flags === 'wx') {
            if (mode !== 0o600) bad(mode);
            if (name.startsWith('/virtual/ruflo-hook-dedup-v1/')) {
              attempted.push(path.basename(name));
              if (dedupUnavailable) throw error('EACCES');
            } else if (!name.startsWith('/virtual/ruflo-hook-slots-v1/')) bad(name);
            if (files.has(name)) throw error('EEXIST');
            files.set(name, '');
            if (name.includes('dedup-v1/')) claims.add(path.basename(name));
          } else if (flags !== 'r' || !files.has(name)) bad(name);
          // An unlinked ticket remains readable on the inherited open descriptor.
          if (flags === 'r') opened.set(fd, files.get(name));
          fds.set(fd, name);
          return fd++;
        },
        closeSync(id) { if (!fds.delete(id)) bad(id); },
        writeSync(id, value) {
          if (id === 2) diagnostics.push(value);
          else if (fds.has(id)) files.set(fds.get(id), value);
          else bad(id);
        },
        writeFileSync(target, value, options) {
          const name = fds.get(target) || target;
          if (typeof name !== 'string' || !name.startsWith('/virtual/')) bad(name);
          if (typeof target === 'string' && options?.mode !== 0o600) bad(options);
          files.set(name, value);
        },
        readFileSync(name) {
          if (files.has(name)) return files.get(name);
          for (const [dir, version] of dirs) if (name === dir + '/package.json') {
            return JSON.stringify({ name: '@claude-flow/cli', type: 'module', version, bin: { 'claude-flow': 'bin/cli.js' } });
          }
          return bad(name);
        },
        unlinkSync(name) { if (!files.delete(name)) bad(name); },
      };
      const child = {
        spawnSync: () => bad('sync spawn'),
        spawn(exe, args, options) {
          const stdin = opened.get(options.stdio[0]);
          calls.push({ exe, argv: Array.from(args), stdin, detached: options.detached, shell: options.shell });
          return { pid: pid++, on() {}, unref() {} };
        },
      };
      const fake = {
        fs, path, child_process: child,
        os: { userInfo: () => ({ homedir: '/home' }), homedir: () => '/home', tmpdir: () => '/virtual' },
        crypto: { createHash, randomBytes: n => Buffer.alloc(n, pid) },
      };
      const end = Symbol('exit');
      const context = {
        Buffer, TextDecoder, __filename: hook, Date: { now: () => fixedTime },
        require(name) {
          if (beginEdit && name === '/consumer/index.mjs') return { beginEdit };
          const k = name.replace(/^node:/, '');
          return Object.hasOwn(fake, k) ? fake[k] : bad(name);
        },
        process: {
          argv: [node, hook, command], platform: 'darwin', execPath: node, cwd: () => project,
          env: { PATH: '/tools/bin', RUFLO_HOOK_SKIP_NPX: '1', ...env },
          kill(_pid, signal) { if (signal !== 0) bad(signal); return true; },
          exit(code) { if (code !== 0) bad(code); exits++; throw end; },
        },
      };
      // Do not sweep old files. Each session owns an isolated, synthetic map.
      new Script('Math.random = () => 0.5').runInNewContext(context);
      try { script.runInContext(context); } catch (e) { if (e !== end) throw e; }
      assert.deepEqual(unexpected, []);
      assert.equal(exits, 1);
      assert.equal(fds.size, 0);
      assert.ok(![...files.keys()].some(name => name.includes('stdin-v1/')));
      for (const call of calls) {
        assert.equal(call.exe, composed ? node : bin);
        if (composed) assert.equal(call.argv.shift(), entry);
        assert.deepEqual(call.argv.slice(0, 2), ['hooks', command]);
        assert.equal(call.detached, true);
        assert.equal(call.shell, false);
        assert.equal(typeof call.stdin, 'string');
      }
      events++;
      requests += calls.length;
      return { calls, diagnostics, attempted, claims: [...claims], read: offset };
    };
  }
  return { session, once: (...args) => session()(...args), counts: () => ({ events, requests }) };
}
