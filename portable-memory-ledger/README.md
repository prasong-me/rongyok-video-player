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
GitHub Actions runs the Python test suite when ledger files change on this experiment branch or in a pull request. Tests cover JSON/JSONL parsing, JSON Schema validation (including date-time formats), event ordering and unique IDs, current-state sequence/event ID and ledger status against event history, relationship endpoints, checkpoint sequence/event ID pairs against the event log, and export/import round-trip. Regression tests exercise rejected invalid timestamps, checkpoint mismatches, and inconsistent status, as well as valid timestamps and historical checkpoints.

The status replay check is limited to this fixture's ledger entity and status-bearing events; it is not a general-purpose projection engine. Checkpoint validation checks metadata references, not content hashes or disaster recovery.

Run the checks locally from this directory in an isolated Python environment:

```sh
python -m pip install jsonschema==4.26.0 rfc3339-validator==0.1.4
python -m unittest discover -s tests -v
```

## Boundaries
This is a file-format prototype, not a deployed storage service. No database, object-storage bucket, server, scheduler, production backup, or paid resource has been provisioned. The checkpoint is demonstration metadata, not a disaster-recovery backup.
