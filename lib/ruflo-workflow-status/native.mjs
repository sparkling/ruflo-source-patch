// Execute only the exact native inspection/display boundaries with inert inputs.
// No workflow store, executor, client, filesystem or network module is imported.
import vm from 'node:vm';
import { createHash } from 'node:crypto';

export const nativeProfiles = [
  { member: 'mcp-tools/workflow-tools.js', sha256: '2410327ae0f89503b614cc0a6d883e53bc6b2350aad4508b2a4fa937840b7a18' },
  { member: 'commands/workflow.js', sha256: '399fdbb916c8925b9083eff9ffe1de49df00224c1410c8f2ac29400c5821b8f2' },
];
const between = (source, begin, end) => {
  const start = source.indexOf(begin), stop = source.indexOf(end, start + begin.length);
  if (start < 0 || stop < start || source.indexOf(begin, start + begin.length) >= 0)
    throw Error('ambiguous native workflow boundary');
  return source.slice(start, stop);
};

export function proveNativeWorkflowMember(source, member) {
  const context = vm.createContext({}, { microtaskMode: 'afterEvaluate' });
  const run = code => vm.runInContext('"use strict";\n' + code, context, { timeout: 1000 });
  run(`
    const check = (value, label) => { if (!value) throw Error(label); };
    const freeze = value => { if (value && typeof value === 'object') {
      Object.values(value).forEach(freeze); Object.freeze(value); } return value; };
    const saved = { workflowId:'fixture', name:'retained failure', description:'complete history',
      status:'failed', currentStep:0, variables:{ nested:{ keep:true } },
      createdAt:'2026-01-01T00:00:00Z', startedAt:'2026-01-01T00:00:01Z', completedAt:'2026-01-01T00:00:02Z',
      steps:[{stepId:'s1',name:'step',type:'task',status:'failed',startedAt:'start',completedAt:'end'}],
      error:'retained execution failure' };
    let completed = false, failure;
  `);
  if (member === nativeProfiles[0].member) {
    const definition = between(source, "    {\n        name: 'workflow_status',", "    {\n        name: 'workflow_list',")
      .trim().replace(/,$/, '');
    run(`
      let reads=0, record=saved, readFailure=false;
      const validateIdentifier = id => ({ valid:id!=='invalid/', error:'invalid identifier' });
      const loadWorkflowStore = () => { reads++; if(readFailure) throw Error('store unreadable');
        return {workflows:{fixture:record}}; };
      const tool=${definition};
      (async () => {
        for(const status of ['failed','completed','running','paused'])
          for(const error of ['old failure','',undefined,null,9,false,{code:'old'},['old']]) {
            record=freeze({...saved,status,error}); const before=JSON.stringify(record);
            const result=await tool.handler({workflowId:'fixture',verbose:true});
            check(!Object.hasOwn(result,'error') && !Object.hasOwn(result,'success'),'historical failure classification');
            check(result.status===status && result.totalSteps===1 && result.completedSteps===0 && result.progress===0,'status preservation');
            check(result.startedAt===record.startedAt && result.completedAt===record.completedAt,'time preservation');
            check(JSON.stringify(result.executionError)===JSON.stringify(error),'historical value preservation');
            check(Object.hasOwn(result,'executionError')===(error!==undefined),'absent optional diagnostic');
            check(JSON.stringify(result.variables)===JSON.stringify(record.variables),'complete variables');
            check(JSON.stringify(result.steps)===JSON.stringify(record.steps),'complete step history');
            const compact=await tool.handler({workflowId:'fixture',verbose:false});
            check(!Object.hasOwn(compact,'error') && !Object.hasOwn(compact,'executionError') && !Object.hasOwn(compact,'steps'),'compact projection');
            check(compact.status===status && compact.completedSteps===0,'compact status');
            check(JSON.stringify(record)===before,'no history mutation');
          }
        const before=reads;
        const invalid=await tool.handler({workflowId:'invalid/',verbose:true});
        check(invalid.success===false && invalid.error==='invalid identifier' && reads===before,'validation before read');
        const absent=await tool.handler({workflowId:'missing',verbose:true});
        check(absent.error==='Workflow not found','missing workflow remains error');
        readFailure=true;
        try { await tool.handler({workflowId:'fixture',verbose:true}); throw Error('read failure lost'); }
        catch(error) { check(error.message==='store unreadable','read error propagation'); }
        completed=true;
      })().catch(error=>{failure=error.message;});
    `);
  } else if (member === nativeProfiles[1].member) {
    const command = between(source, 'const statusCommand = {', '// Stop subcommand');
    const helpers = between(source, 'function toolError(result) {', 'function getTemplateStages(template) {');
    run(`
      let mode='ok', events=[];
      class MCPClientError extends Error {}
      const output=Object.fromEntries(['writeln','printError','printJson','printBox','printTable']
        .map(name=>[name,(...values)=>events.push({name,values})]));
      for(const name of ['bold','success','highlight','dim','error']) output[name]=value=>String(value);
      const result=freeze({...saved,executionError:saved.error,totalSteps:1,completedSteps:0,progress:0});
      const {error:historyError,...projection}=result;
      const callMCPTool=async(name,args)=>{
        check(name==='workflow_status' && args.workflowId==='fixture' && args.verbose===true,'native status call');
        if(mode==='throw') throw new MCPClientError('store unreadable');
        if(mode==='error') return {error:'Workflow not found'};
        if(mode==='missing') return undefined;
        return projection;
      };
      ${command}
      ${helpers}
      (async()=>{
        for(const format of ['text','json']) {
          events=[];
          const status=await statusCommand.action({args:['fixture'],flags:{format}});
          check(status.success===true && status.data.status==='failed','failed workflow is successful inspection');
          check(status.data.executionError===saved.error && !events.some(e=>e.name==='printError'),'retained diagnostic');
          check(format==='json' ? events.some(e=>e.name==='printJson' && e.values[0]===projection)
            : events.some(e=>e.name==='printBox' && e.values[0].includes(saved.error)),'native display preserves diagnostic');
        }
        for(mode of ['error','missing','throw']) {
          events=[];
          const status=await statusCommand.action({args:['fixture'],flags:{}});
          check(status.success===false && status.exitCode===1 && events.some(e=>e.name==='printError'),'actual command failure');
          check(!events.some(e=>e.name==='printBox'),'no successful display after refusal');
        }
        completed=true;
      })().catch(error=>{failure=error.message;});
    `);
  } else throw Error('Unknown native workflow member');
  if (run('failure') || !run('completed')) throw Error(run('failure') || 'Unsettled inert native proof');
  return true;
}

const proven = new Set();
export function nativeWorkflowProfile(source) {
  const sha256 = createHash('sha256').update(source).digest('hex');
  const profile = nativeProfiles.find(item => item.sha256 === sha256);
  if (!profile) return null;
  try {
    if (!proven.has(sha256)) {
      proveNativeWorkflowMember(source, profile.member);
      proven.add(sha256);
    }
    return profile;
  } catch { return null; }
}
