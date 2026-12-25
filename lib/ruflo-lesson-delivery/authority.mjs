// A trusted launcher supplies these paths and the delivery digest. The project cannot mint a ticket.
import fs from 'node:fs';
import {homedir} from 'node:os';
import {dirname,isAbsolute,join,sep} from 'node:path';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';

export const sha=data=>createHash('sha256').update(data).digest('hex');
export const id=x=>typeof x==='string' && /^[A-Za-z0-9_-]{1,128}$/.test(x);
export const hex=x=>typeof x==='string' && /^[0-9a-f]{64}$/.test(x);
export const need=ok=>{if(!ok)throw new Error('unverified')};
const exact=(x,keys)=>x && typeof x==='object' && !Array.isArray(x) &&
  Object.keys(x).length===keys.length && keys.every(k=>Object.hasOwn(x,k));
const inside=(root,p)=>p===root || p.startsWith(root+sep);
const owner=s=>s.uid===process.getuid() && !(s.mode&0o077);
const canonical=p=>isAbsolute(p) && fs.realpathSync.native(p)===p;

export function read(path,limit,privateFile=false) {
  need(canonical(path));
  const fd=fs.openSync(path,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK);
  try {
    const s=fs.fstatSync(fd);
    need(s.isFile() && s.nlink===1 && s.size<=limit && (!privateFile || owner(s)));
    const buf=Buffer.alloc(s.size+1);
    need(fs.readSync(fd,buf)===s.size);
    return buf.subarray(0,s.size);
  } finally {fs.closeSync(fd)}
}
// JSON.parse keeps the last spelling of duplicate keys. Count member separators outside
// strings before and after parsing to detect lost keys, including Unicode-escaped aliases.
export function decode(bytes) {
  const text=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes);
  const object=JSON.parse(text);
  const count=s=>s.replace(/"(?:[^"\\]|\\.)*"/g,'').split(':').length;
  need(count(text)===count(JSON.stringify(object)));
  return object;
}
function pinned(path,pin) {
  need(hex(pin));
  const bytes=read(path,32768,true);
  need(sha(bytes)===pin);
  return decode(bytes);
}
function physical(path,expected) {
  need(exact(expected,['path','dev','ino']) && path===expected.path && canonical(path));
  const s=fs.statSync(path,{bigint:true});
  need(s.isDirectory() && String(s.dev)===expected.dev && String(s.ino)===expected.ino);
}
function store(t) {
  physical(t.store.path,t.store);
  need(owner(fs.statSync(t.store.path)));
  return t.store.path;
}

// The owner approval binds the operation, decision and lesson to a project. The independent
// ticket binds that approval to a single delivery, physical Git directory and recipient.
export function authority(r) {
  const t=pinned(r.ticket,r.pin);
  need(exact(t,['version','state','id','store','gitDir','approval','role','session','transition']) &&
    t.version===1 && t.state==='accepted' && hex(t.id) && id(t.session) &&
    ['parent','child'].includes(t.role) && t.role===r.role &&
    exact(t.approval,['path','sha256']) && dirname(r.ticket)===store(t) &&
    dirname(t.approval.path)===t.store.path && t.approval.path!==r.ticket);
  const a=pinned(t.approval.path,t.approval.sha256);
  need([2,3].includes(a.version) && a.scope==='project' && a.location===t.approval.path &&
    a.role===t.role && a.session===t.session && a.gitDir===t.gitDir.path &&
    a.decision.state==='accepted' && a.lesson.state==='accepted' &&
    Number.isSafeInteger(a.validFrom) && Number.isSafeInteger(a.expiresAt) &&
    a.validFrom<=Date.now() && Date.now()<a.expiresAt);
  for(const dir of [a.worktree.path,a.repository.path,a.gitDir])need(!inside(dir,t.store.path));
  return {t,a};
}

function workspace(r,{a,t}) {
  need(isAbsolute(r.git) && !Object.keys(process.env).some(k=>/^GIT_(DIR|WORK_TREE|COMMON_DIR|OBJECT_DIRECTORY|INDEX_FILE)$/i.test(k)));
  const cwd=process.cwd();
  const {safeGitArgv}=createRequire(join(r.cli,'package.json'))('@claude-flow/security/safe-git');
  const args=safeGitArgv(cwd,['--no-optional-locks','--no-replace-objects','-c','core.hooksPath=/dev/null',
    '-c','core.fsmonitor=false','-c','protocol.allow=never','rev-parse','--show-toplevel','--absolute-git-dir',
    '--path-format=absolute','--git-common-dir','HEAD']);
  const env={PATH:dirname(r.git),TMPDIR:process.env.TMPDIR,TMP:process.env.TMP,TEMP:process.env.TEMP,
    GIT_OPTIONAL_LOCKS:'0',GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:'/dev/null',GIT_NO_LAZY_FETCH:'1',
    GIT_ALLOW_PROTOCOL:'',GIT_TERMINAL_PROMPT:'0'};
  const lines=execFileSync(r.git,args,{encoding:'utf8',maxBuffer:16384,env,stdio:['ignore','pipe','pipe']}).split('\n');
  const [root,git,repo,head]=lines;
  need(lines.length===5 && lines[4]==='' && head===a.head && inside(root,cwd) && canonical(cwd));
  physical(root,a.worktree);
  physical(repo,a.repository);
  physical(git,t.gitDir);
  return root;
}

// Recheck mutable inputs around the native qualification and at the last synchronous
// boundary before each effect. The native helper owns screening, ranking and the top three.
export function snapshot(r,binding) {
  const root=workspace(r,binding);
  const config=join(root,'.claude-flow/config.json');
  const book=read(join(root,'.claude-flow/data/learned-lessons.json'),4*1024*1024);
  const origin=read(join(homedir(),'.claude-flow/learning-loop-origin'),256);
  return [sha(book),sha(origin),fs.existsSync(config)?sha(read(config,1024*1024)):'-'].join('.');
}

export function current(r,binding,before,advice) {
  const {a,t}=binding;
  need(advice.scope==='project' && advice.approval===t.approval.sha256 && advice.head===a.head &&
    advice.session===t.session && advice.recipient===t.role && advice.lesson.id===a.lesson.id &&
    advice.decision.id===a.decision.id && sha(advice.decision.text)===a.decision.textSha256);
  for(const key of ['source','guide']) {
    const {path,sha256,blobId,byteLength}=advice[key];
    // Paths already passed the sealed route's component and tracked-blob checks.
    need(path===a[key].path && sha256===a[key].sha256);
    const bytes=read(join(a.worktree.path,path),1024*1024);
    need(bytes.length===byteLength && sha(bytes)===sha256 &&
      createHash(a.head.length===64?'sha256':'sha1').update('blob '+bytes.length+'\0').update(bytes).digest('hex')===blobId);
  }
  need(before===snapshot(r,binding));
  authority(r);
}

// Immutable, content-free receipts. Even incomplete files consume their names.
// No stale-lock recovery, retries or automatic deletion on an ambiguous write.
function receipt(key,value) {
  need(/^(offer|grant|turn|lesson|sent|receive|observed|resume)-[a-f0-9]{64}$/.test(key) && hex(value));
}
export function mark(t,key,value) {
  receipt(key,value);
  const dir=store(t);
  const fd=fs.openSync(join(dir,key),'wx',0o600);
  try {
    fs.writeFileSync(fd,value);
    fs.fsyncSync(fd);
  } finally {fs.closeSync(fd)}
  const parent=fs.openSync(store(t),fs.constants.O_RDONLY|fs.constants.O_DIRECTORY|fs.constants.O_NOFOLLOW);
  try {fs.fsyncSync(parent)} finally {fs.closeSync(parent)}
  check(t,key,value);
}
export function check(t,key,value) {
  receipt(key,value);
  need(read(join(store(t),key),256,true).toString()===value);
}
