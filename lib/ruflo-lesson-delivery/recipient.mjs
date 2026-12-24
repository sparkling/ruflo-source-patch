// Only the external owner projects verified host observations into a pinned ticket.
// The hook accepts no lifecycle event, child assertion or completion flag from stdin.
// An absent or incomplete handoff cannot authorize restoration or a child delivery.
import {isDeepStrictEqual} from 'node:util';
import {authority,check,hex,id,mark,need,sha} from './authority.mjs';

function exact(row,names) {
  return row && Object.getPrototypeOf(row)===Object.prototype &&
    isDeepStrictEqual(Object.keys(row).sort(),names.split(' ').sort());
}

// "spawn" and "child" refer to owner-verified projections of a completed
// collabAgentToolCall and the actual addressed thread, never the spawn request.
function childRecipient(t,x) {
  const {spawn,child}=x;
  need(exact(x,'kind spawn child') && t.role==='child' &&
    exact(spawn,'id tool status senderThreadId receiverThreadIds') &&
    id(spawn.id) && spawn.tool==='spawnAgent' && spawn.status==='completed' &&
    id(spawn.senderThreadId) && spawn.senderThreadId!==t.session &&
    Array.isArray(spawn.receiverThreadIds) && spawn.receiverThreadIds.every(id) &&
    new Set(spawn.receiverThreadIds).size===spawn.receiverThreadIds.length &&
    spawn.receiverThreadIds.includes(t.session) && exact(child,'id parentThreadId') &&
    child.id===t.session && child.parentThreadId===spawn.senderThreadId);
}

function sameLesson(prior,{t,a}) {
  need(prior.t.role==='parent' && prior.t.id!==t.id &&
    isDeepStrictEqual(prior.t.store,t.store) && isDeepStrictEqual(prior.t.gitDir,t.gitDir) &&
    typeof a.resumeQuery==='string' && a.resumeQuery.length>0 && a.resumeQuery.length<=300 &&
    a.resumeQuery===prior.a.resumeQuery &&
    ['version','mission','worktree','repository','head','source','guide','lesson','decision','request','terms']
      .every(k=>isDeepStrictEqual(prior.a[k],a[k])));
}

// A nested Codex agent can share its parent's session but refuse direct input.
// Only the owner can bind both real activity items to an explicit parent handoff.
// This transition is never accepted as a UserPromptSubmit event by recipient().
export function handoffSource(r,{t,a}) {
  const x=t.transition,{child,started,completed,settled,previous}=x;
  need(a.version===3 && t.role==='child' && x.kind==='handoff' &&
    exact(x,'kind started completed settled child previous') &&
    exact(child,'id parentThreadId sessionId canAcceptDirectInput') &&
    child.id===t.session && child.id!==child.parentThreadId && child.canAcceptDirectInput===false &&
    child.sessionId===child.parentThreadId && exact(settled,'id threadId status') &&
    id(settled.id) && settled.status==='completed' && settled.threadId===child.parentThreadId);
  for(const [item,kind] of [[started,'started'],[completed,'completed']]) {
    need(exact(item,'id type kind agentThreadId threadId turnId') && id(item.id) &&
      item.type==='subAgentActivity' && item.kind===kind && item.agentThreadId===child.id &&
      item.threadId===settled.threadId && item.turnId===settled.id);
  }
  need(started.id!==completed.id && exact(previous,'ticket pin turn frame') &&
    id(previous.turn) && previous.turn!==settled.id && hex(previous.frame));
  const runtime={...r,role:'parent',ticket:previous.ticket,pin:previous.pin};
  const binding=authority(runtime);
  sameLesson(binding,{t,a});
  recipient(runtime,binding,child.parentThreadId,previous.turn);
  for(const key of ['sent-','observed-'])check(binding.t,key+binding.t.id,previous.frame);
  return {runtime,binding};
}

// The owner must witness item/completed and turn/completed, the next turn and
// actual reload. A new independent grant is required even in the same session.
function afterCompaction(r,{a,t},turn,x,bind=false) {
  const {item,settled,previous}=x;
  need(a.version===3 && exact(x,'kind item settled nextTurn previous') &&
    x.kind==='afterCompaction' && t.role==='parent' &&
    exact(item,'id type threadId turnId') && id(item.id) && item.type==='contextCompaction' &&
    item.threadId===t.session && id(item.turnId) && exact(settled,'id status threadId') &&
    settled.id===item.turnId && settled.threadId===t.session && settled.status==='completed' &&
    id(turn) && turn!==item.turnId && exact(previous,'ticket pin frame') &&
    hex(previous.frame) && previous.pin!==r.pin);
  const prior=authority({...r,ticket:previous.ticket,pin:previous.pin});
  need(prior.t.session===t.session && prior.t.transition.kind==='prompt');
  sameLesson(prior,{t,a});
  for(const prefix of ['sent-','observed-'])check(prior.t,prefix+prior.t.id,previous.frame);
  if(exact(x.nextTurn,'source') && x.nextTurn.source==='turn/started') {
    const digest=sha(JSON.stringify([r.pin,t.session,item.id,turn]));
    (bind?mark:check)(t,'resume-'+t.id,digest);
  } else need(!bind && x.nextTurn===turn);
}

// Only the supervising owner sees the independent turn/started notification.
// Codex allocates its ID after hook registration. Never guess an ID, wait in
// the hook or let the prompt event bind itself. Missing proof withholds advice.
export function bindNextTurn(r,event) {
  const binding=authority(r);
  const {threadId,turn}=event.params;
  need(event.method==='turn/started' && threadId===binding.t.session && turn.status==='inProgress');
  afterCompaction(r,binding,turn.id,binding.t.transition,true);
}

export function recipient(r,binding,session,turn,expected) {
  const {a,t}=binding,x=t.transition;
  need(t.session===session && id(turn));
  if(expected)need(expected.role===t.role && (a.version===2?
    expected.transition==='prompt':isDeepStrictEqual(expected.transition,x)));
  if(x.kind==='prompt') {
    need(exact(x,'kind') && t.role==='parent');
  } else {
    need(a.version===3);
    if(x.kind==='child')childRecipient(t,x);
    else afterCompaction(r,binding,turn,x);
  }
}
