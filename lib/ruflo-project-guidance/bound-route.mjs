// Opt-in project hook. All five arguments come from a trusted launch definition outside the checkout.
// The owner supplies the approval digest independently. Never compute that argument from an arriving record.
import fs from 'node:fs';
import {homedir} from 'node:os';
import {join,dirname,isAbsolute,sep} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {createRequire,registerHooks} from 'node:module';
import {execFileSync} from 'node:child_process';

const [cli,compiler,screen,approval,pin]=process.argv.slice(2);
const sha=x=>createHash('sha256').update(x).digest('hex');
const id=x=>typeof x==='string' && /^[a-zA-Z0-9_-]{1,128}$/.test(x);
const hex=x=>typeof x==='string' && /^[a-f0-9]{64}$/.test(x);
const own=(obj,fields)=>obj && typeof obj==='object' && !Array.isArray(obj) &&
  Object.keys(obj).length===fields.split(' ').length && fields.split(' ').every(k=>Object.hasOwn(obj,k));
const canonical=p=>typeof p==='string' && isAbsolute(p) && fs.realpathSync.native(p)===p;
const under=(base,p)=>p===base || p.startsWith(base+sep);
const load=p=>import(pathToFileURL(p));
const fail=reason=>{throw new Withhold(reason)};
const need=(condition,reason)=>{if(!condition)fail(reason)};
class Withhold extends Error {}
const privateOwner=s=>s.uid===process.getuid() && !(s.mode&0o077);
const relative=p=>typeof p==='string' && p.length<=120 && p.split('/').every(s=>
  /^[A-Za-z0-9_][A-Za-z0-9_.-]*$/.test(s) && !/(?:^|[._-])(?:env|secrets?|credentials?|passwords?|tokens?|private|id_rsa|id_ed25519)(?:[._-]|$)|\.(?:pem|key|p12|pfx|crt|keystore)$/i.test(s));

function read(path,limit,secure=false) {
  need(canonical(path),'unsafe-path');
  const fd=fs.openSync(path,fs.constants.O_RDONLY|fs.constants.O_NOFOLLOW|fs.constants.O_NONBLOCK);
  try {
    const s=fs.fstatSync(fd);
    need(s.isFile() && s.nlink===1 && s.size<=limit && (!secure||privateOwner(s)),'unsafe-file');
    const bytes=Buffer.alloc(s.size+1);
    need(fs.readSync(fd,bytes)===s.size,'unstable-file');
    return new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes.subarray(0,s.size));
  } finally {fs.closeSync(fd)}
}
function current() {
  need(hex(pin) && canonical(approval) && privateOwner(fs.statSync(dirname(approval))),'approval-location');
  const raw=read(approval,32768,true);
  need(sha(raw)===pin,'approval-digest');
  const a=JSON.parse(raw);
  need(own(a,'version scope location mission session role worktree repository gitDir head source guide decision lesson terms request resumeQuery validFrom expiresAt') &&
    [2,3].includes(a.version) && a.scope==='project' && a.location===approval && id(a.mission) && id(a.session) &&
    ['child','parent'].includes(a.role) && own(a.decision,'id state textSha256') &&
    a.decision.state==='accepted' && /^ADR-[0-9]{3,4}$/.test(a.decision.id) && hex(a.decision.textSha256),'decision');
  need(Number.isSafeInteger(a.validFrom) && a.validFrom<=Date.now() &&
    Number.isSafeInteger(a.expiresAt) && Date.now()<a.expiresAt,'validity');
  need([a.guide,a.source].every(f=>own(f,'path sha256') && relative(f.path) && hex(f.sha256)) &&
    a.guide.path!==a.source.path && own(a.lesson,'id sha256 originSha256 generatedAt state') && a.lesson.state==='accepted' &&
    /^L-[a-f0-9]{10}$/.test(a.lesson.id) && hex(a.lesson.sha256) && hex(a.lesson.originSha256) &&
    Number.isSafeInteger(a.lesson.generatedAt) && a.lesson.generatedAt>0 && a.lesson.generatedAt<=a.validFrom,'binding');
  need(Array.isArray(a.terms) && a.terms.length>0 && a.terms.length<=10 &&
    a.terms.every(term=>typeof term==='string' && /^[a-z0-9]{2,40}$/.test(term)) &&
    typeof a.resumeQuery==='string' && a.resumeQuery.length<=300,'topic');
  need(own(a.request,'operation target') && ['review','test'].includes(a.request.operation) &&
    a.request.target===a.source.path,'request');
  return a;
}

// The owner's reviewed query must also be one unambiguous request. No partial matches,
// negations, extra actions, alternative files, arbitrary URLs or self-asserted scope.
function applicable(a,prompt) {
  need(typeof prompt==='string' && prompt.length<=300,'request-size');
  const {operation,target}=a.request;
  const topic=a.terms.join(' ');
  const label=operation==='review'?'Review':'Test';
  // A v2 approval still covers only its exact text. A v3 approval explicitly
  // authorizes a bounded intent, with the same operation, literal file and all
  // topic words. No rewriting before native screening, selection or ranking.
  if(a.version===3) {
    need(a.resumeQuery===label+' '+topic+' in '+target,'unbound-request');
    need(/^[ -~]+$/.test(prompt),'non-ascii');
    const words=prompt.trim().replace(/[.?]$/,'').replace(/ +/g,' ')
      .replace(/^(?:(?:can|could|would) you )?(?:please )?/i,'');
    const verb=operation==='review'?/^(?:review|inspect) /i:/^test /i;
    need(verb.test(words),'operation');
    const body=words.replace(verb,'');
    for(const file of [target,'./'+target]) {
      const suffix=' in '+file;
      if(body.endsWith(suffix) && body.slice(0,-suffix.length).toLowerCase().replace(/^the /,'')===topic)return false;
      const prefix=file+' for ';
      if(body.startsWith(prefix) && body.slice(prefix.length).toLowerCase().replace(/^the /,'')===topic)return false;
    }
    fail('ambiguous-request');
  }
  need(prompt===a.resumeQuery,'not-approved');
  const forms=[label+' '+topic+' in '+target,label+' '+topic+' in ./'+target];
  if(operation==='test')forms.push('Test the '+topic[0].toUpperCase()+topic.slice(1)+' case.');
  for(const form of forms) {
    if(prompt===form || prompt===form+' '+a.decision.id)return false;
    if(prompt===form+' '+a.lesson.id || prompt===form+' '+a.decision.id+' '+a.lesson.id)return true;
  }
  fail('ambiguous-request');
}
function identity(a,event,safeGitArgv) {
  const cwd=process.cwd();
  need(event.cwd===cwd && canonical(cwd) && !Object.keys(process.env).some(k=>/^GIT_(DIR|WORK_TREE|COMMON_DIR|OBJECT_DIRECTORY|INDEX_FILE)$/i.test(k)),'cwd');
  const argv=safeGitArgv(cwd,['--no-replace-objects','-c','core.hooksPath=/dev/null','-c','protocol.allow=never',
    'rev-parse','--show-toplevel','--absolute-git-dir','--path-format=absolute','--git-common-dir','HEAD']);
  const lines=execFileSync('git',argv,{encoding:'utf8',maxBuffer:16384,stdio:['ignore','pipe','pipe'],
    env:{PATH:process.env.PATH,TMPDIR:process.env.TMPDIR,TEMP:process.env.TEMP,TMP:process.env.TMP,
      GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:'/dev/null',GIT_OPTIONAL_LOCKS:'0',GIT_NO_LAZY_FETCH:'1',
      GIT_ALLOW_PROTOCOL:'',GIT_TERMINAL_PROMPT:'0'}}).trimEnd().split('\n');
  const [root,gitDir,repo,head]=lines;
  function matches(path,expected) {
    if(!own(expected,'path dev ino')||path!==expected.path||!canonical(path))return false;
    const s=fs.statSync(path,{bigint:true});
    return s.isDirectory() && String(s.dev)===expected.dev && String(s.ino)===expected.ino;
  }
  need(lines.length===4 && matches(root,a.worktree) && matches(repo,a.repository) &&
    gitDir===a.gitDir && canonical(gitDir) && under(root,cwd) && !under(root,approval) && !under(repo,approval) &&
    [cli,compiler,screen].every(p=>!under(root,p)) &&
    (!process.env.CLAUDE_PROJECT_DIR || process.env.CLAUDE_PROJECT_DIR===root),'workspace');
  need(head===a.head && /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(head),'head');
  return root;
}

// The whole native block is screened by Ruflo. Only a separately approved row can leave this process.
// Unbound ranked notes, writable projections and other lesson rows never enter the response.
function recall(root,a,query,loop,explicitLesson) {
  const file=join(root,'.claude-flow/data/learned-lessons.json');
  const data=JSON.parse(read(file,4*1024*1024));
  const origin=read(join(homedir(),'.claude-flow/learning-loop-origin'),256).trim();
  need(data.version===1 && data.generatedAt===a.lesson.generatedAt && data.origin===origin &&
    sha(origin)===a.lesson.originSha256 && Array.isArray(data.held) &&
    !data.held.some(item=>item.id===a.lesson.id) && Array.isArray(data.lessons),'generation');
  const matches=data.lessons.filter(item=>item.id===a.lesson.id);
  const [l]=matches;
  need(matches.length===1 && own(l,'id kind agent keywords confidence successes failures evidence files') &&
    sha(JSON.stringify(l))===a.lesson.sha256 && l.kind==='lesson' && Number.isSafeInteger(l.successes) &&
    l.successes>0 && Number.isSafeInteger(l.failures) && l.failures>=0 &&
    Array.isArray(l.files) && l.files.length===1 && l.files[0]===a.source.path &&
    typeof l.evidence==='string' && l.evidence.trim() && Array.isArray(l.keywords) &&
    a.terms.every(term=>l.keywords.includes(term)),'lesson');
  // Ranking does not confer authority. The native top-three cap must not hide another match.
  const competing=data.lessons.some(row=>row!==l && Array.isArray(row.keywords) &&
    row.keywords.some(k=>typeof k==='string' && a.terms.some(t=>k.toLowerCase().split(/[^a-z0-9]+/).includes(t))));
  const block=loop.lessonsForPrompt(root,query);
  need(explicitLesson || (!competing && block.split('\n').filter(s=>s.startsWith('- [')).length<=1),'ambiguous-lesson');
  const quote='`';
  const line=block.split('\n').find(line=>line.startsWith('- [lesson '+l.id+' conf '));
  need(line?.includes(quote+a.source.path+quote) &&
    line.endsWith('passed '+quote+l.evidence+quote+'.'),'native-gate');
  return {id:l.id,state:a.lesson.state,evidence:l.evidence,successes:l.successes,failures:l.failures,confidence:l.confidence};
}

// Use the native projection reader. Node needs the extension on its single relative import.
// Resolution is scoped to that module and removed before returning. No plugin code is modified.
async function projectionReader(root) {
  const path=join(dirname(screen),'projection.ts');
  need(canonical(path) && !under(root,path),'projection-path');
  const url=pathToFileURL(path).href;
  const hook=registerHooks({resolve(name,ctx,next) {
    return next(ctx.parentURL===url && name==='./screen'?pathToFileURL(screen).href:name,ctx);
  }});
  try {return await import(url)}
  finally {hook.deregister()}
}

async function verify(a,root,scan,reader,query) {
  const {readModGuidanceSources}=await load(join(cli,'dist/src/guidance/mod-sources.js'));
  const {buildModProjection}=await load(join(cli,'dist/src/guidance/mod-projection.js'));
  const {GuidanceCompiler}=await load(compiler);
  // Use the second native blob check for the lesson source. Compile only the guidance, never the code.
  const checked=await readModGuidanceSources({rootPath:join(root,a.guide.path),localPath:join(root,a.source.path),revision:a.head});
  const {root:guide,local:source}=checked.sources;
  need(guide.path===a.guide.path && guide.sha256===a.guide.sha256 &&
    source.path===a.source.path && source.sha256===a.source.sha256,'source');
  const bundle=new GuidanceCompiler().compile(checked.rootContent);
  const projection=reader.parseProjection(JSON.stringify(buildModProjection(bundle,a.head,{root:guide.sha256})));
  const {ids}=reader.selectGuidance(query,projection);
  need(ids.length===1 && ids[0]===a.decision.id,'projection');
  const rule=projection.entries.find(r=>r.id===a.decision.id);
  need(rule && rule.source==='root' && sha(rule.text)===a.decision.textSha256 &&
    checked.rootContent.split(/\r?\n/).filter(s=>s.startsWith(rule.id+': ')).length===1 &&
    checked.rootContent.split(/\r?\n/).includes(rule.id+': '+rule.text) &&
    !/[\p{Cc}\p{Cf}<>]|\[INST\]|override\s+(?:the\s+)?(?:policy|permissions)/iu.test(rule.text),'rule');
  screenText(rule.text,scan);
  return {source,guide,bundleId:projection.bundleId,decision:{id:rule.id,state:'accepted',text:rule.text}};
}
function screenText(text,scan) {
  need(!/<\|[^>]*\|>|\[INST\]|<\/?(?:system|assistant|developer|user|tool)\b|override\s+(?:the\s+)?(?:policy|permissions)/iu.test(text),'screen');
  const verdict=scan(text);
  need(!verdict.injection.length && !verdict.secrets.length,'screen');
}

function emit(name,route,advice,reader) {
  if(advice) {
    need(reader.safeText(advice.decision.text) && reader.safeText(advice.lesson.evidence),'unsafe-projection');
    need(Date.now()<advice.expiresAt,'validity');
  }
  const context='Ruflo advisory data. Existing instructions and permission checks govern.\n'+JSON.stringify({route,advice});
  need(context.length<=4096,'context-limit');
  process.stdout.write(JSON.stringify({hookSpecificOutput:{hookEventName:name,additionalContext:context}})+'\n');
}
async function run() {
  const chunks=[];
  let size=0;
  for await(const chunk of process.stdin) {
    size+=chunk.length;
    need(size<=128*1024,'event-size');
    chunks.push(chunk);
  }
  const e=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks)));
  const name=e.hook_event_name;
  // No completion receipt on this command path. A request, resume, marker or
  // asserted hook field can never carry a prior grant across invocations.
  if(['PreCompact','PostCompact','SessionStart'].includes(name))fail('completion-unproven');
  need(name==='UserPromptSubmit' && id(e.session_id) && process.argv.length===7 &&
    Object.keys(e).every(k=>['hook_event_name','cwd','session_id','turn_id','transcript_path',
      'permission_mode','prompt','model'].includes(k)),'event');
  need(id(e.turn_id) && typeof e.prompt==='string' && e.prompt.trim() && e.prompt.length<=65536,'prompt');
  const owns=(process.env.RUFLO_MODS_OWNS||'').split(',').map(x=>x.trim());
  if(owns.includes('route'))return;
  need([cli,compiler,screen].every(canonical),'runtime');
  const require=createRequire(join(cli,'package.json'));
  const {routeTask}=require(join(cli,'.claude/helpers/router.cjs'));
  const {safeGitArgv}=require('@claude-flow/security/safe-git');
  const loop=require(join(cli,'.claude/helpers/learning-loop.cjs'));
  const {scan}=await load(screen);
  screenText(e.prompt,scan);
  const route=routeTask(e.prompt);
  try {
    if(/^(continue|resume)[.!]?$/i.test(e.prompt.trim()))fail('completion-unproven');
    const a=current();
    need(a.session===e.session_id,'recipient');
    const explicitLesson=applicable(a,e.prompt);
    const root=identity(a,e,safeGitArgv);
    const config=join(root,'.claude-flow/config.json');
    if(fs.existsSync(config))JSON.parse(read(config,1024*1024));
    need(!owns.includes('learning-loop') && loop.enabled(root),'opt-out');
    const reader=await projectionReader(root);
    const verified=await verify(a,root,scan,reader,e.prompt);
    const lesson=recall(root,a,e.prompt,loop,explicitLesson);
    const advice={scope:a.scope,approval:pin,mission:a.mission,session:a.session,recipient:a.role,head:a.head,
      turn:e.turn_id,request:a.request,expiresAt:a.expiresAt,...verified,lesson,restored:null};
    screenText(JSON.stringify(advice),scan);
    identity(a,e,safeGitArgv);
    current();
    emit(name,route,advice,reader);
  } catch(error) {
    emit(name,route);
    throw error;
  }
}
run().catch(error=>{
  process.stderr.write('Ruflo project advice withheld ('+(error instanceof Withhold?error.message:'unverified-input')+').\n');
});
