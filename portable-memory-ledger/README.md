# Portable Memory Ledger (PML) — Test Scaffold

This isolated prototype tests a portable, provider-neutral memory ledger. It does not modify the video-player application.

## Design rules
- The ledger is the source of truth; AI providers are replaceable clients.
- Preserve source records and provenance.
- `events.jsonl` is append-only; corrections must be new events.
- `current_state.json` is a rebuildable projection, not the audit log.
- Relationships use stable IDs across projects and record types.
- Snapshots accelerate recovery but do not replace event history.
- Never place secrets, credentials, personal data, or production records in this public test fixture.

## Package layout
- `manifest.json`: package identity, format version, capabilities.
- `current_state.json`: latest materialized state.
- `events.jsonl`: append-only event stream.
- `relationships.jsonl`: links among entities and records.
- `knowledge/`: reusable knowledge notes.
- `processes/`: execution state, acceptance criteria, handoffs.
- `snapshots/`: checkpoint metadata.
- `schemas/`: JSON Schema contracts.
- `tests/`: validation, consistency, and export/import tests.

## Automated validation
GitHub Actions runs the Python test suite when ledger files change on this experiment branch or in a pull request. Tests cover JSON/JSONL parsing, JSON Schema validation, event ordering and unique IDs, current-state projection consistency, relationship endpoints, checkpoint consistency, and export/import round-trip.

Latest observed workflow run: **success**. The workflow is configured to run again after subsequent commits.

## Boundaries
This is a file-format prototype, not a deployed storage service. No database, object-storage bucket, server, scheduler, production backup, or paid resource has been provisioned. The checkpoint is demonstration metadata, not a disaster-recovery backup.