/* IRIS integrated tool orchestrator — five coordinated lanes over injected capabilities. */
(function(root,factory){
  if(typeof module==="object"&&module.exports) module.exports=factory();
  else root.IRISIntegratedOrchestrator=factory();
})(typeof globalThis!=="undefined"?globalThis:this,function(){
  "use strict";
  const LANES=Object.freeze([
    {id:"context-source",purpose:"Reconstruct task context and identify authoritative source records",input:"user intent and known references",output:"scoped context with source references"},
    {id:"discovery-analysis",purpose:"Discover capabilities and analyze tool contracts and dependencies",input:"scoped context",output:"capability candidates and dependency map"},
    {id:"architecture-planning",purpose:"Compose the execution route, interfaces, ordering and guards",input:"context and discovery results",output:"execution plan with scope and acceptance criteria"},
    {id:"execution-coordination",purpose:"Invoke authorized capabilities and coordinate their results",input:"approved execution plan",output:"operation results and evidence references"},
    {id:"evidence-verification",purpose:"Read results back and validate outcomes against acceptance criteria",input:"all prior lane outputs",output:"verification result and evidence"}
  ]);
  const clone=value=>JSON.parse(JSON.stringify(value));
  const isObject=value=>value!==null&&typeof value==="object"&&!Array.isArray(value);
  class OrchestrationError extends Error{
    constructor(code,message,details){super(message);this.name="OrchestrationError";this.code=code;this.details=details||null;}
  }
  function create(options={}){
    const IRIS=options.IRIS;
    const registry=options.registry;
    const handlers=options.handlers||{};
    if(!IRIS||typeof IRIS.createMission!=="function") throw new OrchestrationError("IRIS_RUNTIME_REQUIRED","A compatible IRIS runtime is required");
    if(!registry||typeof registry.invoke!=="function"||typeof registry.discover!=="function") throw new OrchestrationError("CAPABILITY_REGISTRY_REQUIRED","A capability registry is required");
    for(const lane of LANES) if(typeof handlers[lane.id]!=="function") throw new OrchestrationError("LANE_HANDLER_REQUIRED","Missing lane handler: "+lane.id);
    async function run(input={},authorization={}){
      if(!isObject(input)||typeof input.target!=="string"||!input.target.trim()) throw new OrchestrationError("INVALID_INPUT","Mission target is required");
      if(authorization.approved!==true) throw new OrchestrationError("AUTHORIZATION_REQUIRED","Explicit authorization is required before execution");
      const requestedScope=input.scope||"repository";
      const authorizedScopes=new Set(authorization.scopes||[]);
      if(!authorizedScopes.has("*")&&!authorizedScopes.has(requestedScope)) throw new OrchestrationError("AUTHORIZATION_SCOPE_MISMATCH","Authorization does not include mission scope: "+requestedScope);
      const mission=IRIS.createMission({target:input.target,owner:input.owner||"USER",authority:authorization.actor||"USER",source:"USER_INITIATED",scope:requestedScope});
      for(const lane of LANES) mission.registerModule({id:lane.id,contract:{purpose:lane.purpose,input:lane.input,output:lane.output,version:"1.0.0",owner:"IRIS_ORCHESTRATION"}});
      for(const state of ["INITIALIZED","ASSESSED","PLANNED","AUTHORIZED","EXECUTING"]) mission.transition(state,{reason:"integrated orchestration lifecycle"});
      const outputs={};
      const evidenceRefs=[];
      for(const lane of LANES){
        let result;
        try{
          result=await handlers[lane.id]({
            lane:clone(lane),
            input:clone(input),
            priorOutputs:clone(outputs),
            registry,
            authorization:clone(authorization),
            mission:{id:mission.id,version:mission.version,generation:mission.generation}
          });
        }catch(error){
          const failure={id:"failure-"+lane.id,kind:"LANE_HANDLER_ERROR",lane_id:lane.id,message:String(error&&error.message||error)};
          mission.fail({failure_point:lane.id,action:"execute lane handler",actual_result:failure.message,cause_status:"OBSERVED",impact:"HIGH",evidence_refs:[]});
          return {status:"BLOCKED",mission:mission.snapshot(),failed_lane:lane.id,failure};
        }
        if(!isObject(result)||!["PASS","GAP","CONFLICT","UNKNOWN","BLOCKED"].includes(result.status)){
          result={status:"UNKNOWN",reason:"Lane returned an invalid result envelope",evidence:[]};
        }
        const evidence=Array.isArray(result.evidence)?result.evidence:[];
        for(const item of evidence){
          if(!item||typeof item.id!=="string"||!item.id.trim()){
            result={status:"UNKNOWN",reason:"Evidence item is missing a stable id",evidence:[]};
            break;
          }
          mission.addEvidence({...clone(item),lane_id:lane.id});
          evidenceRefs.push(item.id);
        }
        outputs[lane.id]=clone(result);
        if(result.status!=="PASS"||evidence.length===0){
          const terminal=result.status==="UNKNOWN"?"UNKNOWN":result.status==="CONFLICT"?"CONFLICT":"BLOCKED";
          if(mission.state==="EXECUTING") mission.transition(terminal,{reason:result.reason||("Lane did not pass: "+lane.id),evidence_refs:evidenceRefs});
          if(terminal!=="CANCELLED") mission.reconcile({result:result.status,evidence_refs:evidenceRefs,strategy:"STOP_AND_RECONCILE"});
          return {status:result.status==="PASS"?"UNKNOWN":result.status,mission:mission.snapshot(),failed_lane:lane.id,outputs:clone(outputs)};
        }
      }
      mission.transition("CAPTURED",{evidence_refs:evidenceRefs});
      mission.transition("VERIFIED",{evidence_refs:evidenceRefs});
      mission.decide({decision_type:"CONTINUE",rationale:"All five orchestration lanes returned PASS with evidence",evidence_refs:evidenceRefs});
      mission.transition("DECIDED",{evidence_refs:evidenceRefs});
      mission.transition("TRANSITIONED",{evidence_refs:evidenceRefs});
      mission.reconcile({result:"PASS",evidence_refs:evidenceRefs,strategy:"FIVE_LANE_RECONCILIATION"});
      mission.transition("TERMINAL_CHECKED",{evidence_refs:evidenceRefs});
      mission.transition("AUDITED",{evidence_refs:evidenceRefs});
      mission.complete({target_match:true,final_verification_pass:true,evidence_valid:true,decision_valid:true,audit_complete:true});
      return {status:"COMPLETE",mission:mission.snapshot(),outputs:clone(outputs),evidence_refs:evidenceRefs};
    }
    return Object.freeze({version:"1.0.0",lanes:LANES,run});
  }
  return Object.freeze({version:"1.0.0",LANES,OrchestrationError,create});
});
