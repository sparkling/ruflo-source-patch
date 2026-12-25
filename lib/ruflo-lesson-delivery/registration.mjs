// Pure registration proposal. No filesystem mutation, hook trust or client settings.
// The owner supplies one frozen runtime and an independently checked list of other commands.
import {fileURLToPath} from 'node:url';
import {isAbsolute,resolve} from 'node:path';
import {authority,decode,need} from './authority.mjs';
import {projectGit} from '../ruflo-edit-consumer/snapshot.mjs';

const quote=x=>"'"+x.replaceAll("'","'\\''")+"'";
const handler=fileURLToPath(new URL('./hook.mjs',import.meta.url));
const render=argv=>argv.map(quote).join(' ');
const commandGroup=command=>({hooks:[{type:'command',command}]});
const canonical=p=>typeof p==='string' && isAbsolute(p) && p===resolve(p) &&
  p!=='/' && !/[\0\r\n]/.test(p);

export {lessonProjection as macLessonProjection};
export function lessonProjection({root,home,scratch,runtime:r}) {
  const {a}=authority(r);
  const node=process.execPath;
  need(a.version===3 && a.worktree.path===root && r.git===projectGit());
  const imports=[handler,r.route,r.cli,r.compiler,r.screen,r.git,r.ticket];
  for(const p of [node,home,scratch,...imports])need(canonical(p) && p!==root && !p.startsWith(root+'/'));
  // HOME is scoped to this command so the native lesson origin is isolated. Preserve
  // opt-outs. Never infer approval, run a verifier or select an import from stdin.
  const argv=['/usr/bin/env','HOME='+home,'TMPDIR='+scratch,'TEMP='+scratch,'TMP='+scratch,
    node,...imports,r.pin,r.role];
  const promptGroup=commandGroup(render(argv));

  function compose(before,external,edit) {
    need((before===null || typeof before==='string') && Array.isArray(external));
    const doc=before===null?{hooks:{}}:decode(Buffer.from(before));
    need(doc?.hooks && Object.getPrototypeOf(doc.hooks)===Object.prototype);
    const prior=doc.hooks.UserPromptSubmit??[];
    need(Array.isArray(prior));
    const occupied=[...external,...prior.flatMap(group=>group.hooks.map(h=>h.command))];
    for(const command of occupied) {
      need(typeof command==='string' && !/(?:ruflo-lesson-delivery\/hook|rci-lesson-prompt)\.mjs/.test(command));
      if(edit)need(!/(?:ruflo-edit-consumer\/hook|rci-edit-prompt)\.mjs/.test(command));
    }
    if(edit) {
      // Accept only the independently projected edit group. No edit command discovery,
      // environment changes or second writer. Its private runtime belongs to the owner.
      const {promptArgs:args,promptGroup:group}=edit;
      need(Array.isArray(args) && args.length===6 && args.slice(0,5).every(canonical) &&
        args[0].endsWith('/ruflo-edit-consumer/hook.mjs') && args[1]===root && args[3]===r.git &&
        args[4].endsWith('/dist/src/mcp-client.js') && /^[a-f0-9]{64}$/.test(args[5]) &&
        JSON.stringify(group)===JSON.stringify(commandGroup(render([node,...args]))));
      prior.push(group);
    }
    doc.hooks.UserPromptSubmit=[...prior,promptGroup];
    const proposed=JSON.stringify(doc,null,2)+'\n';
    return {
      proposed,
      apply:bytes=>{need(bytes===before || bytes===proposed);return proposed},
      reverse:bytes=>{need(bytes===proposed || bytes===before);return before}
    };
  }
  return {
    argv,promptGroup,
    alone:(before,external)=>compose(before,external),
    paired:(before,external,p)=>{need(p?.promptGroup);return compose(before,external,p)}
  };
}
