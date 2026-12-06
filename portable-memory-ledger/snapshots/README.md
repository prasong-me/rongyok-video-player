# Snapshots

A snapshot is a recovery checkpoint, not a replacement for the append-only event stream.

Record the snapshot ID, creation time, last included event sequence/ID, schema version, content hash, and restore-test result. A rollback must be represented by a new restore/compensation event; never erase historical events.
