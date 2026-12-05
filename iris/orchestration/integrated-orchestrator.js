/* IRIS independent five-worker orchestrator — parallel workers, routed events, correlated evidence. */
(function(root,factory){
  if(typeof module==="object"&&module.exports) module.exports=factory();
  else root.IRISIntegratedOrchestrator=factory();
})(typeof globalThis!=="undefined"?globalThis:this,function(){
  "use strict";
  const WORKERS=Object.freeze([
    {id:"context-source",purpose:"Reconstruct task context and identify authoritative source records",input:"user intent, scope and source references",output:"context findings and source references"},
    {id:"discovery-analysis",purpose:"Discover capabilities and analyze tool contracts and dependencies",input:"mission brief and tool inventory",output:"capability map, contracts and dependency findings"},
    {id:"architecture-planning",purpose:"Compose architecture, interfaces, execution route and acceptance criteria",input:"mission brief and declared requirements",output:"architecture proposal and execution plan"},
    {id:"execution-coordination",purpose:"Execute its assigned work package through its own authorized tool adapters",input:"explicitly assigned and authorized work package",output:"operation results and execution evidence"},
    {id:"evidence-verification",purpose:"Independently inspect read-back evidence and verify acceptance criteria",input:"mission baseline and available source/result references",output:"verification findings and evidence"}
  ]);
  const clone=value=>value===undefined?undefined:JSON.parse(JSON.stringify(value));
  const isObject=value=>value!==null&&typeof value==="object"&&!Array.isArray(value);
  class OrchestrationError extends Error{
    constructor(code,message,details){super(message);this.name="OrchestrationError";this.code=code;this.details=details||null;}
  }
  function create(options={}){
    const IRIS=options.IRIS;
    const WorkerRuntime=options.WorkerRuntime;
    const registries=options.registries||{};
    const handlers=options.handlers||{};
    const storages=options.storages||{};
    if(!IRIS||typeof IRIS.createMission!=="function") throw new OrchestrationError("IRIS_RUNTIME_REQUIRED","A compatible IRIS runtime is required");
    if(!WorkerRuntime||typeof WorkerRuntime.IndependentWorker!=="function") throw new OrchestrationError("WORKER_RUNTIME_REQUIRED","Independent worker runtime is required");
    for(const worker of WORKERS) if(typeof handlers[worker.id]!=="function") throw new OrchestrationError("WORKER_HANDLER_REQUIRED","Missing independent worker handler: "+worker.id);
    const subscribers=new Set();
    function publish(event){for(const subscriber of subscribers) subscriber(clone(event));}
    function subscribe(callback){
      if(typeof callback!=="function") throw new OrchestrationError("INVALID_SUBSCRIBER","Subscriber must be a function");
      subscribers.add(callback);
      return ()=>subscribers.delete(callback);
    }
    async function run(input={},authorization={}){
      if(!isObject(input)||typeof input.target!=="string"||!input.target.trim()) throw new OrchestrationError("INVALID_INPUT","Mission target is required");
      if(authorization.approved!==true) throw new OrchestrationError("AUTHORIZATION_REQUIRED","Explicit authorization is required before execution");
      const requestedScope=input.scope||"repository";
      const authorizedScopes=new Set(authorization.scopes||[]);
      if(!authorizedScopes.has("*")&&!authorizedScopes.has(requestedScope)) throw new OrchestrationError("AUTHORIZATION_SCOPE_MISMATCH","Authorization does not include mission scope: "+requestedScope);
      const mission=IRIS.createMission({target:input.target,owner:input.owner||"USER",authority:authorization.actor||"USER",source:"USER_INITIATED",scope:requestedScope});
      for(const worker of WORKERS) mission.registerModule({id:worker.id,contract:{purpose:worker.purpose,input:worker.input,output:worker.output,version:"1.0.0",owner:worker.id,execution_model:"INDEPENDENT_PARALLEL_WORKER"}});
      for(const state of ["INITIALIZED","ASSESSED","PLANNED","AUTHORIZED","EXECUTING"]) mission.transition(state,{reason:"dispatch five independent workers"});
      const correlationId=mission.id;
      const sharedContext=Object.freeze({
        target:input.target,
        scope:requestedScope,
        source_refs:clone(input.source_refs||[]),
        requirements:clone(input.requirements||[]),
        baseline:clone(input.baseline||null),
        work_packages:clone(input.work_packages||{})
      });
      const workers=WORKERS.map(definition=>new WorkerRuntime.IndependentWorker({
        id:definition.id,
        version:"1.0.0",
        owner:definition.id,
        registry:registries[definition.id]||null,
        storage:storages[definition.id]||null,
        handler:handlers[definition.id]
      }));
      const dispatches=workers.map(worker=>{
        const definition=WORKERS.find(item=>item.id===worker.id);
        const task=(input.tasks&&input.tasks[worker.id])||{task_id:worker.id,purpose:definition.purpose,expected_output:definition.output,work_package:sharedContext.work_packages[worker.id]||null};
        return worker.run(task,{
          mission_id:mission.id,
          correlation_id:correlationId,
          sharedContext,
          authorization:clone(authorization),
          publish
        });
      });
      const settled=await Promise.allSettled(dispatches);
      const snapshots=settled.map((item,index)=>{
        if(item.status==="fulfilled") return item.value;
        const definition=WORKERS[index];
        return {id:definition.id,state:"FAILED",mission_id:mission.id,result:{status:"BLOCKED",reason:String(item.reason&&item.reason.message||item.reason),evidence:[]},events:[]};
      });
      const outputs={};
      const evidenceRefs=[];
      const failures=[];
      for(const snapshot of snapshots){
        outputs[snapshot.id]=clone(snapshot.result);
        if(!snapshot.result||snapshot.result.status!=="PASS") failures.push({worker_id:snapshot.id,status:snapshot.result&&snapshot.result.status||"UNKNOWN",reason:snapshot.result&&snapshot.result.reason||"Worker did not return PASS"});
        const evidence=Array.isArray(snapshot.result&&snapshot.result.evidence)?snapshot.result.evidence:[];
        for(const item of evidence){
          if(!item||typeof item.id!=="string"||!item.id.trim()){
            failures.push({worker_id:snapshot.id,status:"UNKNOWN",reason:"Evidence item is missing a stable id"});
            continue;
          }
          mission.addEvidence({...clone(item),worker_id:snapshot.id,execution_id:snapshot.execution_id});
          evidenceRefs.push(item.id);
        }
      }
      if(failures.length){
        const statuses=new Set(failures.map(item=>item.status));
        const terminal=statuses.has("CONFLICT")?"CONFLICT":statuses.has("BLOCKED")||statuses.has("GAP")?"BLOCKED":"UNKNOWN";
        mission.transition(terminal,{reason:"One or more independent workers did not pass",evidence_refs:evidenceRefs});
        mission.reconcile({result:terminal,evidence_refs:evidenceRefs,strategy:"PARALLEL_WORKER_RECONCILIATION"});
        return {status:terminal,mission:mission.snapshot(),workers:snapshots,outputs,failures,events:snapshots.flatMap(item=>item.events||[])};
      }
      mission.transition("CAPTURED",{evidence_refs:evidenceRefs});
      mission.transition("VERIFIED",{evidence_refs:evidenceRefs});
      mission.decide({decision_type:"CONTINUE",rationale:"All five independent workers returned PASS with evidence",evidence_refs:evidenceRefs});
      mission.transition("DECIDED",{evidence_refs:evidenceRefs});
      mission.transition("TRANSITIONED",{evidence_refs:evidenceRefs});
      mission.reconcile({result:"PASS",evidence_refs:evidenceRefs,strategy:"FIVE_WORKER_PARALLEL_RECONCILIATION"});
      mission.transition("TERMINAL_CHECKED",{evidence_refs:evidenceRefs});
      mission.transition("AUDITED",{evidence_refs:evidenceRefs});
      mission.complete({target_match:true,final_verification_pass:true,evidence_valid:true,decision_valid:true,audit_complete:true});
      return {status:"COMPLETE",mission:mission.snapshot(),workers:snapshots,outputs,evidence_refs:evidenceRefs,events:snapshots.flatMap(item=>item.events||[])};
    }
    return Object.freeze({version:"2.0.0",workers:WORKERS,run,subscribe});
  }
  return Object.freeze({version:"2.0.0",WORKERS,OrchestrationError,create});
});
