# IRIS Independent Five-Worker Orchestration

## Purpose

This module runs five independent workers as concurrent executions under one mission correlation ID. It is not a single handler walking through five sequential stages.

All five worker instances are created and dispatched in the same orchestration call using concurrent promises. Each worker has its own:

- stable worker identity, owner and version
- execution identity for each mission
- lifecycle state and append-only event stream
- task envelope and isolated handler invocation
- capability registry / tool-adapter namespace
- optional worker-owned persistence adapter

The coordinator is limited to mission creation, dispatch, event routing, result correlation, evidence aggregation and the shared IRIS terminal lifecycle. It does not perform the five workers' tasks on their behalf.

## Five independent workers

1. **Context & Source** (`context-source`) — reconstructs the user's intent, scope, source records and references.
2. **Discovery & Analysis** (`discovery-analysis`) — inventories available capabilities and analyzes tool contracts, effects, scopes and dependencies.
3. **Architecture & Planning** (`architecture-planning`) — develops architecture, interfaces, work packages, execution route and acceptance criteria.
4. **Execution & Coordination** (`execution-coordination`) — executes only its explicitly assigned work package through its own authorized adapters.
5. **Evidence & Verification** (`evidence-verification`) — independently reads source/result references and evaluates the stated acceptance criteria.

The five workers are dispatched together. Their responsibilities and outputs remain separate; they do not share a mutable worker state. The common mission context is an immutable input snapshot. Correlation and coordination occur through mission IDs and routed events.

## Files

- `capability-registry.js`: capability registry implementation. Instantiate a separate registry for each worker.
- `independent-worker.js`: isolated worker identity, execution lifecycle, events and optional worker-owned persistence.
- `integrated-orchestrator.js`: concurrent dispatcher, event router, result collector and IRIS mission coordinator.
- `README.md`: architecture and host integration contract.

## Capability ownership

Register adapters into the registry owned by the worker that is permitted to use them. Pass those registries through the `registries` map, keyed by worker ID. Do not pass one global registry to all workers unless shared ownership is an explicit host decision.

A capability declaration includes:

- stable `id`, `version`, `owner`
- `state`: ACTIVE, DECLARED, BLOCKED or REVOKED
- exact `tags`, `operations`, `scopes` and `effects` (READ, WRITE, EXECUTE)
- an injected `adapter(request, context)` implementation

Discovery is exact-match only. WRITE and EXECUTE capabilities require explicit authorization and matching scopes at invocation time. A host must not register a capability as ACTIVE until its adapter and authorization boundary are genuinely available.

## Worker result contract

Each independent handler returns:

```js
{
  status: "PASS" | "GAP" | "CONFLICT" | "UNKNOWN" | "BLOCKED",
  evidence: [{ id: "stable-reference", kind: "source-or-result", ... }],
  output: { /* worker-specific structured output */ }
}
```

PASS requires at least one evidence item with a stable `id`. Missing evidence, invalid envelopes, UNKNOWN, GAP, CONFLICT or BLOCKED prevent mission completion. Worker failures are retained in that worker's event stream and correlated into the mission result.

## Host integration

Load the modules in this order:

1. `iris-runtime.js`
2. `orchestration/capability-registry.js`
3. `orchestration/independent-worker.js`
4. `orchestration/integrated-orchestrator.js`

Example:

```js
const IRIS = require("../iris-runtime.js");
const Registry = require("./capability-registry.js");
const WorkerRuntime = require("./independent-worker.js");
const Integrated = require("./integrated-orchestrator.js");

const registries = {
  "context-source": new Registry.CapabilityRegistry(),
  "discovery-analysis": new Registry.CapabilityRegistry(),
  "architecture-planning": new Registry.CapabilityRegistry(),
  "execution-coordination": new Registry.CapabilityRegistry(),
  "evidence-verification": new Registry.CapabilityRegistry()
};

const orchestrator = Integrated.create({
  IRIS,
  WorkerRuntime,
  registries,
  handlers: {
    "context-source": async context => contextWorker(context),
    "discovery-analysis": async context => discoveryWorker(context),
    "architecture-planning": async context => planningWorker(context),
    "execution-coordination": async context => executionWorker(context),
    "evidence-verification": async context => verificationWorker(context)
  }
});

orchestrator.subscribe(event => eventRouter(event));

const result = await orchestrator.run(
  {
    target: "requested mission",
    scope: "repository",
    tasks: {
      "context-source": { task_id: "source", instruction: "..." },
      "discovery-analysis": { task_id: "discover", instruction: "..." },
      "architecture-planning": { task_id: "design", instruction: "..." },
      "execution-coordination": { task_id: "execute", instruction: "...", work_package: "..." },
      "evidence-verification": { task_id: "verify", instruction: "..." }
    }
  },
  { approved: true, actor: "USER", scopes: ["repository"] }
);
```

The five handlers are invoked concurrently. Each handler receives only its own worker identity, task, registry, authorization snapshot and immutable mission context. The execution worker must receive an explicitly assigned work package; it must not infer permission to mutate from the existence of a mission. Verification must independently inspect evidence rather than trusting another worker's PASS declaration.

## Event and state model

Every worker has its own `CREATED → READY → RUNNING → COMPLETED | FAILED | BLOCKED` lifecycle. Events carry worker ID, worker version, execution ID, mission ID, correlation ID, state and timestamp. The orchestrator routes events to subscribers and collects each worker's event stream without collapsing worker identities.

## Mission completion

The coordinator waits for all five concurrent worker executions to settle. It then correlates their results and evidence into the existing IRIS mission lifecycle. Any worker that does not return PASS with stable evidence prevents COMPLETE. UNKNOWN is never promoted to PASS.

## Separation boundary

- Existing `app/` player assets are untouched.
- Existing `iris/iris-runtime.js` is reused, not replaced.
- The five workers are independent execution instances, not five labels handled by one sequential callback.
- Actual adapters, worker handlers and persistence adapters are injected by the host that owns those resources.
- A repository commit does not activate host adapters or alter the player application's execution path.
