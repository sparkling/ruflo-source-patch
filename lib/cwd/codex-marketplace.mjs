// A shared plugin cache must not follow a moving Git ref at session startup.
// Only manage the known Ruflo registration. Never change plugin/hook consent.
import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { requireIdle } from './codex-bundle-guard.mjs';
import { prepare } from '../ruflo-codex-mod-exports/patcher.mjs';
import { patchSource as logHooks } from '../hook-failure-log/patcher.mjs';
import { HOME_BASE, STABLE_DIR } from './paths.mjs';

const accounts = path.join(HOME_BASE, process.platform === 'darwin'
  ? 'Library/Application Support' : '.local/share', 'ai.ruflo.desktop/runtime/profile/codex-accounts');
const canonical = 'https://github.com/ruvnet/ruflo.git';
const header = '[marketplaces.ruflo]';
const floating = /^(?:last_updated = "[0-9TZ:+.-]+"\n)?(?:last_revision = "[a-f0-9]{40}"\n)?source_type = "git"\nsource = "([^"\n]+)"\nref = "(?:HEAD|main)"\nsparse_paths = \["\.claude-plugin", "plugins"\]$/;
const local = /^source_type = "local"\nsource = (".*")$/;
const sha = /^[a-f0-9]{40}$/;

export function marketplaceHead() {
  const line = execFileSync('git',['ls-remote',canonical,'HEAD'],{
    encoding:'utf8', timeout:15000, stdio:['ignore','pipe','ignore'],
    env:{...process.env, GIT_TERMINAL_PROMPT:'0'},
  }).trim();
  if (!/^[a-f0-9]{40}\tHEAD$/.test(line)) throw Error('Invalid Ruflo marketplace HEAD');
  return line.split('\t')[0];
}

function directory(dir) {
  const s = fs.lstatSync(dir);
  if (!s.isDirectory() || s.uid !== process.getuid() || s.mode & 0o022 || fs.realpathSync(dir) !== dir)
    throw Error('Unsafe Codex directory ' + dir);
  return s;
}

// Digest all regular files, including executable bits, with unambiguous framing.
export function catalogDigest(root) {
  return treeDigest(root, false);
}

function treeDigest(root, installed, originals) {
  const hash = createHash('sha256');
  function visit(dir) {
    if (!installed) directory(dir);
    else {
      const st = fs.lstatSync(dir);
      if (!st.isDirectory() || st.uid !== process.getuid() || fs.realpathSync(dir) !== dir)
        throw Error('Unsafe installed bundle directory ' + dir);
      hash.update(JSON.stringify([path.relative(root,dir)]) + '\n');
    }
    for (const name of fs.readdirSync(dir).sort()) {
      const file = path.join(dir, name), st = fs.lstatSync(file);
      if (installed && (/^(?:\.swarm|\.claude-flow|\.env(?:\..*)?|auth\.json|credentials(?:\..*)?)$/i.test(name)
          || /\.(?:sqlite3?|db|rvf)(?:[-.]|$)/i.test(name))) throw Error('Unexpected state in bundle ' + file);
      if (st.isDirectory()) { visit(file); continue; }
      if (!st.isFile() || st.nlink !== 1 || st.uid !== process.getuid() || st.mode & (installed ? 0o002 : 0o022))
        throw Error('Unsafe catalog file ' + file);
      if (originals?.has(file) && st.mode & 0o111) throw Error('Unexpected executable in first hook install');
      if (originals?.get(file) === null) continue;
      const data = originals?.get(file) ?? fs.readFileSync(file);
      hash.update(JSON.stringify([path.relative(root,file), !!(st.mode & 0o111), data.length]) + '\n');
      hash.update(data);
    }
  }
  visit(root);
  return hash.digest('hex');
}

// Operator readback after native plugin/install only. Reconstruct the entire
// previous tree from the two exact originals. Any other difference, including
// a previously loaded hook or executable, invalidates the comparison.
function firstHookInstall(root, before, after, receipt) {
  if (!after || receipt?.from !== before || receipt?.to !== after) return false;
  try {
    const owner = path.dirname(root), plugin = path.basename(owner), version = path.basename(root);
    const { artifacts } = prepare({ root, owner, plugin, version });
    const originals = new Map();
    for (const item of artifacts) {
      if (item.upgrade || item.absent || item.needsBackup) return false;
      if (item.relative === 'hooks/codex-hook.cjs') {
        if (item.current !== item.body) return false;
        originals.set(item.file, null);
        continue;
      }
      if (!item.pristine || item.current !== logHooks(item.body).next) return false;
      const old = JSON.parse(item.pristine);
      if (item.relative === 'hooks/codex-hooks.json') {
        if (JSON.stringify(old.hooks) !== '{}') return false;
      } else {
        const next = JSON.parse(item.body);
        delete old.description; delete next.description;
        if (JSON.stringify(old) !== JSON.stringify(next)) return false;
      }
      originals.set(item.file, Buffer.from(item.pristine));
      originals.set(item.file + '.rsp-backup', null);
    }
    return originals.size === 5 && treeDigest(root, true, originals) === before &&
      treeDigest(root, true) === after;
  } catch { return false; }
}

// A change detector only. These digests never supply or authorize native trust.
export function observeBundles(homes, previous, problems, firstInstalls) {
  const current = {}, seen = new Set();
  for (const home of homes) {
    const cache = path.join(home,'plugins/cache/ruflo');
    if (!fs.existsSync(cache)) continue;
    const root = fs.realpathSync(cache);
    if (root !== cache && root !== path.join(HOME_BASE,'.codex/plugins/cache/ruflo'))
      throw Error('Unknown Codex plugin cache alias');
    if (seen.has(root)) continue;
    seen.add(root);
    for (const name of fs.readdirSync(root)) {
      if (!/^ruflo-[a-z0-9_-]+$/.test(name)) continue;
      const dir = path.join(root,name);
      if (fs.realpathSync(dir) !== dir) throw Error('Unexpected bundle alias ' + dir);
      for (const version of fs.readdirSync(dir)) {
        if (!/^\d+\.\d+\.\d+(?:[-+][\w.-]+)?$/.test(version)) continue;
        const bundle = path.join(dir,version);
        current[bundle] = treeDigest(bundle,true);
      }
    }
  }
  const drift = Object.keys(previous).filter(key => current[key] !== previous[key]);
  if (drift.length) {
    try { requireIdle(); }
    catch (err) {
      for (const key of drift) {
        if (err.code === 'RSP_CODEX_BUSY' && firstInstalls instanceof Map &&
            firstHookInstall(key, previous[key], current[key], firstInstalls.get(key))) continue;
        problems.push('Codex bundle ' + (current[key] ? 'changed ' : 'missing ') + key + ' — ' + err.message);
        current[key] = previous[key];
      }
    }
  }
  return current;
}

function rewrite(text, catalog, previousRevision) {
  const sections = [...text.matchAll(/^\[marketplaces\.ruflo\]$/gm)];
  if (!sections.length && !text.includes('marketplaces.ruflo') && !text.includes('@ruflo')) return null;
  if (sections.length !== 1 || /"""|'''/.test(text.slice(0,sections[0].index)))
    throw Error('Ambiguous Ruflo registration');
  const first = sections[0].index + header.length + 1;
  const tail = text.slice(first);
  const block = tail.split(/^\[/m,1)[0].trimEnd();
  const next = 'source_type = "local"\nsource = ' + JSON.stringify(catalog);
  if (block === next) return text;
  const prior = local.exec(block);
  const previous = prior && JSON.parse(prior[1]);
  if (floating.exec(block)?.[1] !== canonical && !(previous && sha.test(previousRevision) &&
      previous === path.join(path.dirname(catalog),previousRevision)))
    throw Error('Unrecognized Ruflo registration');
  return text.slice(0,first) + next + tail.slice(block.length);
}

// Joining a running host is safe only when registration keeps the active versions.
function sameRelease(home, root, manifest) {
  const cache = path.join(home,'plugins/cache/ruflo');
  if (!fs.existsSync(cache)) return;
  const real = fs.realpathSync(cache);
  if (real !== cache && real !== path.join(HOME_BASE,'.codex/plugins/cache/ruflo'))
    throw Error('Unknown Codex plugin cache alias');
  for (const {name,source} of manifest.plugins) {
    if (!/^[a-z0-9_-]+$/.test(name)) throw Error('Invalid plugin name');
    const dir = path.join(cache,name);
    if (!fs.existsSync(dir)) continue;
    if (typeof source !== 'string') {
      if (!sha.test(source?.sha)) throw Error('Unpinned external plugin');
      continue;
    }
    if (!source.startsWith('./plugins/') || source.includes('..')) throw Error('Invalid plugin source');
    const file = ['.codex-plugin','.claude-plugin'].map(d => path.join(root,source,d,'plugin.json')).find(f=>fs.existsSync(f));
    const version = file && JSON.parse(fs.readFileSync(file,'utf8')).version;
    const versions = fs.readdirSync(dir).filter(v=>/^\d+\.\d+\.\d+$/.test(v)).sort((a,b)=>a.localeCompare(b,'en',{numeric:true}));
    if (!version || versions.at(-1) !== version || fs.existsSync(path.join(dir,'local')))
      throw Error('Enrollment would change '+name);
  }
}

function reconcile(dir, catalog, previousRevision, dryRun, manifest, promoting) {
  const parent = directory(dir);
  const file = path.join(dir,'config.toml');
  const st = fs.lstatSync(file,{bigint:true});
  // RuPro provisions group-writable templates inside private account homes.
  if (!st.isFile() || st.uid !== BigInt(process.getuid()) || st.nlink !== 1n ||
      st.size > 16n*1024n*1024n || st.mode & 0o002n || (st.mode & 0o020n && parent.mode & 0o077))
    throw Error('Unsafe Codex config');
  const before = fs.readFileSync(file);
  const text = before.toString('utf8');
  if (!before.equals(Buffer.from(text))) throw Error('Invalid config encoding');
  const next = rewrite(text, catalog, previousRevision);
  if (next === null) return 'skipped';
  if (next === text) return 'verified';
  if (!promoting) sameRelease(dir, catalog, manifest);
  if (dryRun) return 'pending';
  const tmp = file + '.' + randomUUID() + '.tmp';
  const fd = fs.openSync(tmp,'wx',0o600);
  try {
    try {
      fs.writeFileSync(fd,next);
      fs.fchmodSync(fd,Number(st.mode & 0o777n));
      fs.fsyncSync(fd);
    } finally { fs.closeSync(fd); }
    const current = fs.lstatSync(file,{bigint:true});
    if (directory(dir).ino !== parent.ino || current.ino !== st.ino || current.dev !== st.dev ||
        current.ctimeNs !== st.ctimeNs || !before.equals(fs.readFileSync(file)))
      throw Error('Codex settings changed during update');
    fs.renameSync(tmp,file);
    if (fs.readFileSync(file,'utf8') !== next) throw Error('Codex registration readback failed');
  } finally { fs.rmSync(tmp,{force:true}); }
  return 'repaired';
}

export function manageCodexMarketplace(pin, problems, profiles = accounts, {previousRevision, dryRun = false, promoting = false, observe} = {}) {
  if (!sha.test(pin?.revision) || !/^[a-f0-9]{64}$/.test(pin?.digest)) throw Error('Invalid Codex catalog pin');
  const base = path.join(STABLE_DIR,'codex-catalogs');
  const catalog = path.join(base,pin.revision);
  directory(base);
  if (catalogDigest(catalog) !== pin.digest) throw Error('Codex catalog digest mismatch');
  const manifest = JSON.parse(fs.readFileSync(path.join(catalog,'.claude-plugin/marketplace.json'),'utf8'));
  if (manifest.name !== 'ruflo' || !manifest.plugins?.some(p => p.name === 'ruflo-core'))
    throw Error('Missing Ruflo catalog');
  const dirs = [path.join(HOME_BASE,'.codex')];
  if (fs.existsSync(profiles)) {
    directory(profiles);
    for (const name of fs.readdirSync(profiles).sort()) {
      if (/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(name))
        dirs.push(path.join(profiles,name,'home'));
    }
  }
  const counts = { revision:pin.revision, verified:0, repaired:0, pending:0, skipped:0, failed:0 };
  if (observe) observe(dirs);
  for (const dir of dirs) {
    try { counts[reconcile(dir,catalog,previousRevision,dryRun,manifest,promoting)]++; }
    catch (err) {
      counts.failed++;
      problems.push('Codex marketplace ' + dir + ': ' + (err instanceof SyntaxError ? 'Invalid configuration' : err.message));
    }
  }
  return counts;
}
