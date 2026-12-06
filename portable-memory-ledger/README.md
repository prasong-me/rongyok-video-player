# Portable Memory Ledger (PML) — Test Scaffold

This directory is an isolated prototype for testing a portable, provider-neutral memory ledger. It does not change the video-player application.

## Design rules
- The ledger is the source of truth; AI providers are replaceable clients.
- Preserve source records and provenance; do not silently rewrite history.
- `events.jsonl` is append-only. Corrections are new events.
- `current_state.json` is a rebuildable projection, not the audit log.
- Relationships use stable IDs so records can connect across projects.
- Snapshots accelerate recovery; they do not replace the event history.
- Keep secrets, credentials, personal data, and production records out of this test fixture.

## Layout
- `manifest.json`: package identity, schema version, and capabilities.
- `current_state.json`: latest materialized state and checkpoint pointer.
- `events.jsonl`: append-only event stream.
- `relationships.jsonl`: links among entities and records.
- `knowledge/`: reusable knowledge records.
- `processes/`: execution state, acceptance criteria, and handoff notes.
- `snapshots/`: checkpoint metadata and recovery notes.
- `schemas/`: machine-readable record contracts.

## Initial test
1. Parse the manifest and JSON/JSONL files.
2. Validate stable IDs and event ordering.
3. Rebuild a projection from events.
4. Verify that a correction is appended rather than replacing an earlier event.
5. Export this folder and import it into another implementation.

This is a format prototype only. No database, cloud bucket, scheduler, or automated backup is provisioned by this commit.
