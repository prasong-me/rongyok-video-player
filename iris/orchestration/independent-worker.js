/* IRIS independent worker — isolated identity, state, event stream and adapter registry. */
(function(root,factory){
  if(typeof module==="object"&&module.exports) module.exports=factory();
  else root.IRISIndependentWorker=factory();
})(typeof globalThis!=="undefined"?globalThis:this,function(){
  "use strict";
  const STATES=Object.freeze(["CREATED","READY","RUNNING","COMPLETED","FAILED","BLOCKED"]);
  const TERMINAL=new Set(["COMPLETED","FAILED","BLOCKED"]);
  const clone=value=>value===undefined?undefined:JSON.parse(JSON.stringify(value));
  const uid=prefix=>prefix+"-"+Date.now().toString(36)+"-"+Math.random().toString(36).slice(2,10);
  class WorkerError extends Error{
    constructor(code,message){super(message);this.name="WorkerError";this.code=code;}
  }
  class IndependentWorker{
    constructor(definition={}){
      if(typeof definition.id!=="string"||!definition.id.trim()) throw new WorkerError("WORKER_ID_REQUIRED","Worker requires a stable id");
      if(typeof definition.handler!=="function") throw new WorkerError("WORKER_HANDLER_REQUIRED","Worker requires its own handler");
      this.id=definition.id;
      this.version=definition.version||"1.0.0";
      this.owner=definition.owner||definition.id;
      this.registry=definition.registry||null;
      this.storage=definition.storage||null;
      this.handler=definition.handler;
      this.state="CREATED";
      this.executionId=null;
      this.events=[];
      this.result=null;
    }
    _event(type,data={},publish){
      const event={event_id:uid("event"),worker_id:this.id,worker_version:this.version,execution_id:this.executionId,mission_id:this.missionId,correlation_id:this.correlationId,type,state:this.state,timestamp:new Date().toISOString(),data:clone(data)};
      this.events.push(event);
      if(typeof publish==="function") publish(clone(event));
      return event;
    }
    _transition(next,data,publish){
      if(TERMINAL.has(this.state)) throw new WorkerError("WORKER_TERMINAL_LOCKED","Worker terminal state is immutable");
      if(!STATES.includes(next)) throw new WorkerError("INVALID_WORKER_STATE","Unsupported worker state: "+next);
      const allowed={CREATED:["READY","BLOCKED"],READY:["RUNNING","BLOCKED"],RUNNING:["COMPLETED","FAILED","BLOCKED"],COMPLETED:[],FAILED:[],BLOCKED:[]};
      if(!allowed[this.state].includes(next)) throw new WorkerError("INVALID_WORKER_TRANSITION",this.state+" -> "+next);
      const previous=this.state;
      this.state=next;
      this._event("WORKER_STATE_CHANGED",{from:previous,to:next,...(data||{})},publish);
    }
    async run(task={},context={}){
      if(this.state!=="CREATED") throw new WorkerError("WORKER_ALREADY_USED","Create a new worker instance for each execution");
      this.executionId=uid("execution");
      this.missionId=context.mission_id||null;
      this.correlationId=context.correlation_id||this.missionId||this.executionId;
      this._transition("READY",{},context.publish);
      this._transition("RUNNING",{},context.publish);
      this._event("WORKER_STARTED",{task_id:task.task_id||null},context.publish);
      try{
        const output=await this.handler({
          worker:{id:this.id,version:this.version,owner:this.owner,execution_id:this.executionId,mission_id:this.missionId,correlation_id:this.correlationId},
          task:clone(task),
          context:clone(context.sharedContext||{}),
          registry:this.registry,
          authorization:clone(context.authorization||{}),
          emit:(type,data)=>this._event(type,data,context.publish)
        });
        const valid=output&&typeof output==="object"&&!Array.isArray(output)&&["PASS","GAP","CONFLICT","UNKNOWN","BLOCKED"].includes(output.status);
        if(!valid){
          this._transition("BLOCKED",{reason:"Worker returned an invalid result envelope"},context.publish);
          this.result={status:"UNKNOWN",reason:"Invalid worker result envelope",evidence:[]};
        }else{
          this.result=clone(output);
          const next=output.status==="PASS"?"COMPLETED":output.status==="BLOCKED"||output.status==="GAP"?"BLOCKED":"FAILED";
          this._transition(next,{result_status:output.status},context.publish);
        }
        this._event("WORKER_FINISHED",{result_status:this.result.status},context.publish);
      }catch(error){
        this.result={status:"BLOCKED",reason:String(error&&error.message||error),evidence:[],error_code:error&&error.code||"WORKER_ERROR"};
        this._transition("FAILED",{error_code:this.result.error_code,message:this.result.reason},context.publish);
        this._event("WORKER_FINISHED",{result_status:"BLOCKED"},context.publish);
      }
      if(this.storage&&typeof this.storage.append==="function"){
        await this.storage.append({worker_id:this.id,execution_id:this.executionId,mission_id:this.missionId,events:clone(this.events),result:clone(this.result)});
      }
      return this.snapshot();
    }
    snapshot(){
      return clone({id:this.id,version:this.version,owner:this.owner,state:this.state,execution_id:this.executionId,mission_id:this.missionId,correlation_id:this.correlationId,events:this.events,result:this.result});
    }
  }
  return Object.freeze({version:"1.0.0",STATES,IndependentWorker,WorkerError});
});
