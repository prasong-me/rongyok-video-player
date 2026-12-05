# IRIS Integrated Tool Orchestration

## Purpose

This module adds a coordinated five-lane orchestration layer alongside the existing standalone IRIS lifecycle runtime. It does not modify the Rongyok player application or activate itself merely by being committed.

The five lanes form one mission pipeline:

1. **Context & Source** — reconstruct the user's intent, scope, source records and references.
2. **Discovery & Analysis** — inspect available capability metadata, operations, scopes, effects and dependencies.
3. **Architecture & Planning** — compose the route, ordering, interfaces, guards and acceptance criteria.
4. **Execution & Coordination** — invoke only registered capabilities within the approved scope and coordinate their results.
5. **Evidence & Verification** — read results back and validate them against the acceptance criteria.

Each lane is an independent handler with a fixed contract. The coordinator owns ordering, mission identity, shared context, evidence collection, stop conditions and terminal lifecycle.

## Files

- `capability-registry.js`: host-injected capability adapters, exact discovery, operation/scope checks and mutation authorization.
- `integrated-orchestrator.js`: sequential five-lane coordinator integrated with `iris-runtime.js`.
- `README.md`: architecture and host integration contract.

## Capability contract

A host registers a capability with:

- stable `id`, `version`, `owner`
- `state`: ACTIVE, DECLARED, BLOCKED or REVOKED
- exact `tags`, `operations`, `scopes` and `effects` (READ, WRITE, EXECUTE)
- an injected `adapter(request, context)` implementation

Discovery is exact-match only. The registry does not infer that two differently named operations are equivalent. WRITE and EXECUTE capabilities require explicit authorization and matching scopes at invocation time. A host must not register a capability as ACTIVE until its adapter and authorization boundary are genuinely available.

## Lane result contract

Every lane handler returns:

```js
{
  status: "PASS" | "GAP" | "CONFLICT" | "UNKNOWN" | "BLOCKED",
  evidence: [{ id: "stable-reference", kind: "source-or-result", ... }],
  output: { /* lane-specific structured output */ }
}
```

PASS requires at least one evidence item with a stable `id`. An invalid result, missing evidence, UNKNOWN, GAP, CONFLICT or BLOCKED stops forward execution. The coordinator records the observed evidence and reconciles the mission; it does not silently retry or promote UNKNOWN to PASS.

## Host integration

Load `iris-runtime.js`, `orchestration/capability-registry.js` and `orchestration/integrated-orchestrator.js` in that order (or require them in CommonJS). The host supplies:

- one capability registry populated from its actual tool adapters
- one handler for each lane
- explicit authorization with `approved: true` and a scope covering the mission

Example:

```js
const IRIS = require("../iris-runtime.js");
const Registry = require("./capability-registry.js");
const Integrated = require("./integrated-orchestrator.js");

const registry = new Registry.CapabilityRegistry();
const orchestrator = Integrated.create({
  IRIS,
  registry,
  handlers: {
    "context-source": async context => contextAdapter(context),
    "discovery-analysis": async context => discoveryAdapter(context),
    "architecture-planning": async context => planningAdapter(context),
    "execution-coordination": async context => executionAdapter(context),
    "evidence-verification": async context => verificationAdapter(context)
  }
});

const result = await orchestrator.run(
  { target: "requested mission", scope: "repository" },
  { approved: true, actor: "USER", scopes: ["repository"] }
);
```

The adapters and handlers above are host-provided interfaces, not bundled live connections. The coordinator does not fabricate tools, credentials, evidence or successful outcomes.

## Lifecycle and completion

The coordinator advances the existing IRIS mission lifecycle. Completion is returned only after all five handlers return PASS with evidence and the IRIS terminal gate passes. A lane failure, missing evidence or unresolved status stops the mission and returns its current snapshot.

## Separation boundary

- Existing `app/` player assets are untouched.
- Existing `iris/iris-runtime.js` is reused, not replaced.
- This module is a reusable orchestration runtime; actual host adapters must be registered by the environment that owns the tools.
- A repository commit does not activate a deployed service or change the application's execution path.
