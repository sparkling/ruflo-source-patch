// Operator-only staging and admission for the opt-in host policy (ADR-002).
import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { HOME_BASE, STABLE_DIR } from './paths.mjs';
import { withPatchMutationLock } from './state.mjs';
import { readAnchorSource } from '../ruflo-policy-anchor-copy/layout-profile.mjs';
import { catalogDigest, manageCodexMarketplace } from './codex-marketplace.mjs';

const check = (ok, message) => { if (!ok) throw Error(message); };
const base = path.join(STABLE_DIR,'codex-catalogs');
const settings = path.join(STABLE_DIR,'package-maintenance.json');
const registered = path.join(HOME_BASE,'.codex/.tmp/marketplaces/ruflo');
const git = (repo, args, encoding = 'utf8') => execFileSync('git',['-C',repo,...args],{
  encoding, maxBuffer:64*1024*1024, env:{...process.env,GIT_NO_REPLACE_OBJECTS:'1',GIT_NO_LAZY_FETCH:'1'},
});

export function stage(repo, revision) {
  check(/^[a-f0-9]{40}$/.test(revision) && fs.realpathSync(repo) === repo,'Expected a physical checkout and full Git commit');
  check(git(repo,['config','--get','remote.origin.url']).trim() === 'https://github.com/ruvnet/ruflo.git',
    'Unexpected Ruflo repository');
  const selection = [revision,'--','.claude-plugin','plugins'];
  const files = git(repo,['ls-tree','-rz',...selection]).split('\0').filter(Boolean).map(row => {
    const match = /^(100644|100755) blob ([0-9a-f]{40})\t((?:plugins|\.claude-plugin)\/.+)$/.exec(row);
    check(match && !match[3].split('/').some(v => !v || v === '.' || v === '..'),'Unsafe marketplace tree');
    return match;
  });
  check(files.length && git(repo,['cat-file','-t',revision]).trim() === 'commit','Missing catalog commit');
  fs.mkdirSync(base,{recursive:true,mode:0o700});
  check(fs.realpathSync(base) === base && !(fs.statSync(base).mode & 0o022),'Unsafe catalog parent');
  const dest = path.join(base,revision);
  const tmp = fs.mkdtempSync(path.join(base,'.stage-'));
  try {
    // A path-filtered archive of the whole commit can still request absent
    // blobs outside a partial clone. Start at each selected tree instead.
    for (const dir of ['.claude-plugin','plugins']) {
      const archive = git(repo,['archive','--format=tar','--prefix='+dir+'/',revision+':'+dir],null);
      execFileSync('/usr/bin/tar',['-xf','-','-C',tmp],{input:archive});
    }
    const digest = catalogDigest(tmp);
    for (const [,mode,hash,name] of files) {
      const file = path.join(tmp,name);
      const bytes = fs.readFileSync(file);
      const actual = createHash('sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex');
      check(actual === hash && !!(fs.statSync(file).mode & 0o111) === (mode === '100755'),'Git member mismatch: '+name);
    }
    if (!fs.existsSync(dest)) fs.renameSync(tmp,dest);
    check(catalogDigest(dest) === digest,'Existing release differs from Git');
    return {revision,digest};
  } finally { fs.rmSync(tmp,{recursive:true,force:true}); }
}

export function requireIdle(processes) {
  check(processes.trim() && !processes.split('\n').some(line =>
    /(?:^|\/)codex(?:-app-server|-exec|-[a-z0-9_]+-.*)?$/i.test(line.trim())),
  'Codex still running. Keep the staged catalog pending until workflows have drained');
}

export function activate(pin, mode) {
  return withPatchMutationLock(() => {
    const before = readAnchorSource(settings);
    const config = JSON.parse(before.source);
    check(config.enabled && ['shared-only','shared-and-normal'].includes(config.runtimeMode),'Shared monitor required');
    const problems = [];
    const previousRevision = config.codexMarketplace?.revision;
    const options = {previousRevision, promoting:mode === '--promote'};
    const plan = manageCodexMarketplace(pin,problems,undefined,{...options,dryRun:true});
    check(!problems.length && plan.pending+plan.verified,JSON.stringify({plan,problems}));
    if (mode === '--enroll') {
      check(!config.codexMarketplace || config.codexMarketplace.revision === pin.revision,'Use --promote for upgrades');
      check(git(registered,['rev-parse','HEAD']).trim() === pin.revision,'Host checkout differs from enrollment revision');
    } else {
      check(mode === '--promote' && config.codexMarketplace,'Enroll the current release first');
      requireIdle(execFileSync('/bin/ps',['-U',String(process.getuid()),'-o','comm='],{encoding:'utf8'}));
    }
    const result = manageCodexMarketplace(pin,problems,undefined,options);
    check(!problems.length && result.repaired+result.verified,JSON.stringify({result,problems}));
    if (config.codexMarketplace?.digest === pin.digest && previousRevision === pin.revision) return result;
    const tmp = settings+'.'+randomUUID();
    const body = JSON.stringify({...config,codexMarketplace:pin},null,2)+'\n';
    fs.writeFileSync(tmp,body,{flag:'wx',mode:0o600});
    try {
      check(readAnchorSource(settings).identity === before.identity,'Monitor configuration changed');
      fs.renameSync(tmp,settings);
      check(readAnchorSource(settings).source === body,'Monitor pin readback failed');
    } finally { fs.rmSync(tmp,{force:true}); }
    return result;
  });
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const [mode,revision,repo = registered] = process.argv.slice(2);
  check(['--stage','--enroll','--promote'].includes(mode),'Use --stage, --enroll or --promote SHA [checkout]');
  process.umask(0o077);
  const pin = stage(repo,revision);
  console.log(JSON.stringify({pin,...(mode === '--stage' ? {} : {profiles:activate(pin,mode)})}));
}
