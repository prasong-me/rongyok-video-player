/* IRIS capability registry — host-injected tool adapters, exact capability matching. */
(function(root,factory){
  if(typeof module==="object"&&module.exports) module.exports=factory();
  else root.IRISCapabilityRegistry=factory();
})(typeof globalThis!=="undefined"?globalThis:this,function(){
  "use strict";
  const STATES=new Set(["ACTIVE","DECLARED","BLOCKED","REVOKED"]);
  const EFFECTS=new Set(["READ","WRITE","EXECUTE"]);
  class CapabilityError extends Error{
    constructor(code,message){super(message);this.name="CapabilityError";this.code=code;}
  }
  const cleanArray=(value,label)=>{
    if(!Array.isArray(value)||value.some(x=>typeof x!=="string"||!x.trim())) throw new CapabilityError("INVALID_CAPABILITY",label+" must be a non-empty string array");
    return Array.from(new Set(value));
  };
  class CapabilityRegistry{
    constructor(){this._items=new Map();}
    register(definition){
      if(!definition||typeof definition!=="object") throw new CapabilityError("INVALID_CAPABILITY","Capability definition is required");
      const {id,version,owner,adapter}=definition;
      if(typeof id!=="string"||!id.trim()||typeof version!=="string"||!version.trim()||typeof owner!=="string"||!owner.trim()||typeof adapter!=="function")
        throw new CapabilityError("INVALID_CAPABILITY","Capability requires id, version, owner and adapter");
      const state=definition.state||"DECLARED";
      if(!STATES.has(state)) throw new CapabilityError("INVALID_STATE","Unsupported capability state");
      const effects=cleanArray(definition.effects||["READ"],"effects");
      if(effects.some(x=>!EFFECTS.has(x))) throw new CapabilityError("INVALID_EFFECT","Unsupported capability effect");
      const item=Object.freeze({
        id,version,owner,state,
        description:definition.description||"",
        tags:cleanArray(definition.tags||["unspecified"],"tags"),
        operations:cleanArray(definition.operations||["invoke"],"operations"),
        scopes:cleanArray(definition.scopes||["unspecified"],"scopes"),
        effects,
        adapter
      });
      if(this._items.has(id)) throw new CapabilityError("CAPABILITY_EXISTS","Capability id is already registered: "+id);
      this._items.set(id,item);
      return this.describe(id);
    }
    describe(id){
      const item=this._items.get(id);
      if(!item) throw new CapabilityError("CAPABILITY_NOT_FOUND","Unknown capability: "+id);
      const {adapter,...metadata}=item;
      return JSON.parse(JSON.stringify(metadata));
    }
    list(){
      return Array.from(this._items.keys()).sort().map(id=>this.describe(id));
    }
    discover(requirements={}){
      const tags=new Set(requirements.tags||[]);
      const operation=requirements.operation||null;
      const scope=requirements.scope||null;
      return this.list().filter(item=>
        item.state==="ACTIVE" &&
        (!operation||item.operations.includes(operation)) &&
        (!scope||item.scopes.includes(scope)||item.scopes.includes("*")) &&
        (!tags.size||Array.from(tags).every(tag=>item.tags.includes(tag)))
      );
    }
    async invoke(id,request={},context={}){
      const item=this._items.get(id);
      if(!item) throw new CapabilityError("CAPABILITY_NOT_FOUND","Unknown capability: "+id);
      if(item.state!=="ACTIVE") throw new CapabilityError("CAPABILITY_NOT_ACTIVE","Capability is not ACTIVE: "+id);
      const operation=request.operation||"invoke";
      if(!item.operations.includes(operation)) throw new CapabilityError("OPERATION_NOT_ALLOWED","Operation is not declared for "+id+": "+operation);
      const requiredScope=request.scope||null;
      if(requiredScope&&!item.scopes.includes(requiredScope)&&!item.scopes.includes("*"))
        throw new CapabilityError("SCOPE_MISMATCH","Capability does not declare scope: "+requiredScope);
      const mutating=item.effects.some(effect=>effect==="WRITE"||effect==="EXECUTE");
      const authorization=context.authorization||{};
      if(mutating){
        if(authorization.approved!==true) throw new CapabilityError("AUTHORIZATION_REQUIRED","Mutation requires explicit authorization");
        const allowed=new Set(authorization.scopes||[]);
        if(!allowed.has("*")&&!item.scopes.every(scope=>allowed.has(scope)))
          throw new CapabilityError("AUTHORIZATION_SCOPE_MISMATCH","Authorization does not cover capability scopes");
      }
      return item.adapter(request,context);
    }
  }
  return Object.freeze({version:"1.0.0",CapabilityRegistry,CapabilityError});
});
