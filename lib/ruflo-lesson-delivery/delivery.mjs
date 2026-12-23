// One outward emitter. The immutable bound route runs privately and cannot write to host stdout.
import {handoffSource,recipient} from './recipient.mjs';
import {spawnSync} from 'node:child_process';
import {basename,dirname,isAbsolute,delimiter} from 'node:path';
import {authority,check,current,id,mark,need,read,sha,snapshot} from './authority.mjs';

const routeSha='525faa913287e195b9f608261d43c944fb22ba773be9a786dd099e949441ef69';
const notice='Ruflo advisory data. Existing instructions and permission checks govern.';
const name='UserPromptSubmit';
const result=(outcome,frame)=>({outcome,frame,use:'unknown'});
function frame(route,advice,delivery) {
  const additionalContext=notice+'\n'+JSON.stringify({route,advice,delivery});
  need(additionalContext.length<=4096);
  return JSON.stringify({hookSpecificOutput:{hookEventName:name,additionalContext}})+'\n';
}

// All executable paths belong to the trusted launch definition. No CLI options, authority,
// selector or script can be supplied by the event. No raw event in argv, receipts or diagnostics.
function qualify(r,event,binding) {
  need(isAbsolute(r.git) && basename(r.git)==='git' && !dirname(r.git).includes(delimiter));
  need(sha(read(r.route,65536))===routeSha);
  const input=JSON.stringify(event);
  need(Buffer.byteLength(input)<=128*1024);
  const approval=binding?.t.approval;
  const child=spawnSync(process.execPath,[r.route,r.cli,r.compiler,r.screen,
    approval?.path??r.ticket,approval?.sha256??'-'],{
    env:{...process.env,PATH:dirname(r.git)},
    input,encoding:'utf8',maxBuffer:65536,stdio:['pipe','pipe','pipe']
  });
  need(!child.error && child.status===0 && !child.signal && child.stdout);
  const envelope=JSON.parse(child.stdout).hookSpecificOutput;
  need(envelope.hookEventName===name);
  const [prefix,payload,...extra]=envelope.additionalContext.split('\n');
  need(prefix===notice && !extra.length);
  const {route,advice}=JSON.parse(payload);
  need(id(route.agent));
  if(advice)need(!child.stderr && binding && advice.turn===event.turn_id &&
    advice.session===event.session_id && advice.restored===null);
  return {route,advice};
}

function claims(binding,turn) {
  const {t,a}=binding;
  const grant=sha(JSON.stringify([t.approval.sha256,t.transition.kind]));
  const slot=sha(JSON.stringify([a.worktree.path,a.worktree.dev,a.worktree.ino,
    a.repository.path,a.repository.dev,a.repository.ino,t.session,turn]));
  // A freshly labelled ticket or later turn cannot renew this same recipient's
  // lesson. A verified compaction has its own scope, keyed by the completed item.
  const key=sha(JSON.stringify([a.worktree.path,a.worktree.dev,a.worktree.ino,
    a.repository.path,a.repository.dev,a.repository.ino,a.head,a.lesson.id,t.session,
    t.transition.kind==='afterCompaction'?t.transition.item.id:null]));
  // For a routed follow-up we know the parent turn but no child turn exists yet.
  const keys=['offer-'+t.id,'grant-'+grant];
  if(t.transition.kind!=='handoff')keys.push('turn-'+slot);
  return [...keys,'lesson-'+key];
}
// Bind the exact received prompt without retaining it. Two equivalent requests
// may otherwise yield indistinguishable hook frames on the same turn.
function value(key,hash,prompt) {
  return key.startsWith('grant-')?sha(JSON.stringify([hash,prompt])):hash;
}

// A parent-routed follow-up is not a child prompt hook. Requalify the exact
// observed parent request, reserve the child's normal lesson slot and return
// only screened advisory fields. The native parent owns dispatch. Do not mark
// a send or use here, even if the caller later reports a successful handoff.
export function prepareChildHandoff(runtime,prompt) {
  const r={...runtime},child=authority(r),{t}=child;
  const {runtime:parent,binding}=handoffSource(r,child);
  const {turn,frame:observed}=t.transition.previous;
  need(typeof prompt==='string' && prompt.length>0 && prompt.length<=300);
  const before=snapshot(parent,binding);
  for(const key of claims(binding,turn))check(binding.t,key,value(key,observed,prompt));
  const {route,advice}=qualify(parent,{hook_event_name:name,cwd:process.cwd(),
    session_id:binding.t.session,turn_id:turn,prompt},binding);
  need(advice && sha(frame(route,advice,parent.pin))===observed);
  const data={recipient:t.session,delivery:r.pin,source:advice.source,guide:advice.guide,
    decision:advice.decision,lesson:advice.lesson};
  const context=notice+'\n'+JSON.stringify(data);
  need(context.length<=4096);
  const hash=sha(context);
  current(parent,binding,before,advice);
  authority(r);
  for(const key of claims(child,turn))mark(t,key,value(key,hash,prompt));
  current(parent,binding,before,advice);
  authority(r);
  return {threadId:t.session,context,sha256:hash};
}

// Only a strictly positive transport observation is committed. On failure the reservation
// remains spent, even if a partial or complete frame escaped before transport returned.
async function transmit(r,binding,before,route,advice,prompt,write) {
  const {t}=binding;
  const wire=frame(route,advice,r.pin);
  const hash=sha(wire);
  const keys=claims(binding,advice.turn);
  current(r,binding,before,advice);
  for(const key of keys)mark(t,key,value(key,hash,prompt));
  current(r,binding,before,advice);
  let acknowledged;
  try {acknowledged=await write(wire)}
  catch {return result('failed',hash)}
  if(acknowledged!==true)return result('unknown',hash);
  try {
    current(r,binding,before,advice);
    mark(t,'sent-'+t.id,hash);
    return result('sent',hash);
  } catch {return result('unknown',hash)}
}

/**
 * @param {{route:string,cli:string,compiler:string,screen:string,git:string,ticket:string,pin:string,role:'parent'|'child'}} runtime
 * @param {object} event The native UserPromptSubmit event, in its actual cwd.
 * @param {(bytes:string)=>boolean|Promise<boolean>} write True only for a complete transport write.
 */
export async function deliver(runtime,event,write) {
  let route;
  try {
    const r={...runtime};
    need(typeof write==='function' && event.hook_event_name===name && event.cwd===process.cwd() &&
      id(event.session_id) && id(event.turn_id));
    let binding,before;
    try {
      const b=authority(r);
      recipient(r,b,event.session_id,event.turn_id);
      need(b.a.version===3 || b.a.resumeQuery===event.prompt);
      const owns=(process.env.RUFLO_MODS_OWNS||'').split(',').map(x=>x.trim());
      need(!owns.includes('learning-loop') && !owns.includes('route'));
      before=snapshot(r,b);
      binding=b;
    } catch { /* Missing or incorrect authority can still take the native route-only path. */ }
    const offer=qualify(r,event,binding);
    route=offer.route;
    need(binding && offer.advice);
    return await transmit(r,binding,before,route,offer.advice,event.prompt,write);
  } catch {
    // Never execute this branch after attempting a lesson write.
    if(route) {
      try {if(await write(frame(route))!==true)return result('unknown')}
      catch {return result('failed')}
    }
    return result('withheld');
  }
}

/**
 * The host supplies independent identity and exact original hook bytes. An observed callback
 * is a transport receipt only. A separate behavioural check must establish actual application.
 * @param {Parameters<typeof deliver>[0]} runtime
 * @param {{role:string,session:string,turn:string,transition:string|object,prompt?:string}} expected
 * @param {string} wire
 * @param {(advice:object)=>boolean|Promise<boolean>} observe
 */
export async function receive(runtime,expected,wire,observe) {
  const r={...runtime};
  let binding,before,hash,advice;
  try {
    need(typeof wire==='string' && Buffer.byteLength(wire)<=65536 && typeof observe==='function');
    binding=authority(r);
    const {a,t}=binding;
    recipient(r,binding,expected.session,expected.turn,expected);
    const prompt=a.version===3?expected.prompt:a.resumeQuery;
    need(typeof prompt==='string' && prompt.length>0 && prompt.length<=300);
    const owns=(process.env.RUFLO_MODS_OWNS||'').split(',').map(x=>x.trim());
    need(!owns.includes('learning-loop') && !owns.includes('route'));
    hash=sha(wire);
    for(const key of [...claims(binding,expected.turn),'sent-'+t.id])check(t,key,value(key,hash,prompt));
    before=snapshot(r,binding);
    // Rebuild from the owner's independent event observation and current source.
    const fresh=qualify(r,{hook_event_name:name,cwd:process.cwd(),session_id:t.session,
      turn_id:expected.turn,prompt},binding);
    advice=fresh.advice;
    need(advice && frame(fresh.route,advice,r.pin)===wire);
    current(r,binding,before,advice);
    mark(t,'receive-'+t.id,hash);
    current(r,binding,before,advice);
  } catch {return result('withheld')}
  let seen;
  try {seen=await observe(structuredClone(advice))}
  catch {return result('failed',hash)}
  if(seen!==true)return result('unknown',hash);
  try {
    current(r,binding,before,advice);
    mark(binding.t,'observed-'+binding.t.id,hash);
    return result('observed',hash);
  } catch {return result('unknown',hash)}
}
