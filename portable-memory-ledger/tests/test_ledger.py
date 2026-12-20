import json
import tempfile
import unittest
from copy import deepcopy
from pathlib import Path

from jsonschema import Draft202012Validator, FormatChecker

ROOT = Path(__file__).resolve().parents[1]


def read_json(path):
    return json.loads(path.read_text(encoding="utf-8"))


def read_jsonl(path):
    return [json.loads(line) for line in path.read_text(encoding="utf-8").splitlines() if line.strip()]


class LedgerTests(unittest.TestCase):
    def setUp(self):
        self.manifest = read_json(ROOT / "manifest.json")
        self.state = read_json(ROOT / "current_state.json")
        self.events = read_jsonl(ROOT / "events.jsonl")
        self.relationships = read_jsonl(ROOT / "relationships.jsonl")
        self.schema = read_json(ROOT / "schemas" / "event.schema.json")

    def event_validator(self):
        Draft202012Validator.check_schema(self.schema)
        # Require the date-time backend explicitly: a plain FormatChecker can
        # silently skip formats whose optional dependencies are missing.
        return Draft202012Validator(
            self.schema, format_checker=FormatChecker(formats=["date-time"])
        )

    def assert_checkpoint_matches_event_log(self, checkpoint, events):
        sequence = checkpoint["last_included_sequence"]
        self.assertIs(type(sequence), int, "checkpoint sequence must be an integer")
        matches = [event for event in events if event["sequence"] == sequence]
        self.assertEqual(len(matches), 1, "checkpoint sequence must identify one event")
        self.assertEqual(
            checkpoint["last_included_event_id"], matches[0]["event_id"],
            "checkpoint ID must identify the event at its recorded sequence",
        )

    def assert_state_matches_event_log(self, state, events):
        ordered = sorted(events, key=lambda event: event["sequence"])
        self.assertTrue(ordered, "projection requires event history")
        last = ordered[-1]
        self.assertEqual(state["last_sequence"], last["sequence"])
        self.assertEqual(state["last_applied_event_id"], last["event_id"])

        # This scaffold only defines the ledger's status projection. Replay
        # status-bearing events for the initialized ledger, not other entities.
        initializations = [
            event for event in ordered if event["event_type"] == "ledger.initialized"
        ]
        self.assertEqual(len(initializations), 1, "expected one ledger initialization")
        ledger_entity = initializations[0]["entity_id"]
        statuses = [
            event["payload"]["status"]
            for event in ordered
            if event.get("entity_id") == ledger_entity and "status" in event["payload"]
        ]
        self.assertTrue(statuses, "ledger history must provide status")
        self.assertEqual(state["status"], statuses[-1], "projected status differs from event history")

    def test_package_manifest_and_schema_parse(self):
        self.assertEqual(self.manifest["format"], "portable-memory-ledger")
        self.assertEqual(self.manifest["format_version"], "0.1.0")
        self.assertEqual(self.schema["type"], "object")

    def test_events_validate_against_json_schema(self):
        validator = self.event_validator()
        for event in self.events:
            errors = list(validator.iter_errors(event))
            self.assertEqual(errors, [], msg=[e.message for e in errors])

    def test_invalid_event_timestamps_are_rejected(self):
        validator = self.event_validator()
        invalid = (
            "not-a-timestamp", "2026-02-30T12:00:00Z", "2026-12-06T25:00:00Z",
            "2026-12-06T12:00:00", "2026-12-06T12:00:00+24:00", "",
        )
        for field in ("occurred_at", "recorded_at"):
            for timestamp in invalid:
                with self.subTest(field=field, timestamp=timestamp):
                    event = deepcopy(self.events[0])
                    event[field] = timestamp
                    errors = list(validator.iter_errors(event))
                    self.assertTrue(
                        any(error.validator == "format" and list(error.path) == [field]
                            for error in errors),
                        f"invalid {field} accepted: {timestamp!r}",
                    )

    def test_valid_event_timestamps_are_accepted(self):
        validator = self.event_validator()
        for timestamp in ("2026-12-06T00:00:00Z", "2024-02-29T12:34:56.123+07:00",
                          "2026-12-06T12:00:00-05:30"):
            with self.subTest(timestamp=timestamp):
                event = deepcopy(self.events[0])
                event["occurred_at"] = event["recorded_at"] = timestamp
                self.assertEqual(list(validator.iter_errors(event)), [])

    def test_event_order_and_unique_ids(self):
        sequences = [event["sequence"] for event in self.events]
        ids = [event["event_id"] for event in self.events]
        self.assertEqual(sequences, sorted(sequences))
        self.assertEqual(len(ids), len(set(ids)))
        self.assertEqual(len(sequences), len(set(sequences)))

    def test_current_state_matches_rebuilt_projection(self):
        self.assert_state_matches_event_log(self.state, self.events)

    def test_current_state_rejects_wrong_status(self):
        state = deepcopy(self.state)
        state["status"] = "__regression_wrong_status__"
        with self.assertRaisesRegex(AssertionError, "projected status differs"):
            self.assert_state_matches_event_log(state, self.events)

    def test_current_state_replays_ledger_status(self):
        # Synthetic history: a later event without status and a status for
        # another entity must not overwrite the ledger's most recent status.
        events = [deepcopy(self.events[0])]
        events[0]["payload"]["status"] = "initial"
        for sequence, entity, payload in (
            (2, events[0]["entity_id"], {"status": "updated"}),
            (3, events[0]["entity_id"], {"note": "no state change"}),
            (4, "ent_other", {"status": "unrelated"}),
        ):
            event = deepcopy(events[0])
            event.update(sequence=sequence, event_id=f"evt_regression_{sequence}",
                         entity_id=entity, event_type="test.synthetic", payload=payload)
            events.append(event)
        state = dict(self.state, status="updated", last_sequence=4,
                     last_applied_event_id="evt_regression_4")
        self.assert_state_matches_event_log(state, events)
        state["status"] = events[0]["payload"]["status"]
        with self.assertRaisesRegex(AssertionError, "projected status differs"):
            self.assert_state_matches_event_log(state, events)

    def test_checkpoint_matches_event_log(self):
        checkpoints = sorted((ROOT / "snapshots").glob("checkpoint-*.json"))
        self.assertTrue(checkpoints, "no checkpoint metadata found")
        for path in checkpoints:
            with self.subTest(checkpoint=path.name):
                self.assert_checkpoint_matches_event_log(read_json(path), self.events)

    def test_checkpoint_rejects_mismatched_sequence_or_id(self):
        first = self.events[0]
        later = dict(first, sequence=first["sequence"] + 1, event_id="evt_regression_later")
        events = [first, later]
        for sequence, event_id in (
            (first["sequence"], "evt_nonexistent"),
            (first["sequence"] + 2, first["event_id"]),
            (later["sequence"], first["event_id"]),
            (True, first["event_id"]),
        ):
            with self.subTest(sequence=sequence, event_id=event_id):
                checkpoint = {"last_included_sequence": sequence,
                              "last_included_event_id": event_id}
                with self.assertRaises(AssertionError):
                    self.assert_checkpoint_matches_event_log(checkpoint, events)

    def test_checkpoint_can_reference_historical_event(self):
        first = self.events[0]
        later = dict(first, sequence=first["sequence"] + 1, event_id="evt_regression_later")
        checkpoint = {"last_included_sequence": first["sequence"],
                      "last_included_event_id": first["event_id"]}
        self.assert_checkpoint_matches_event_log(checkpoint, [first, later])

    def test_relationship_endpoints_exist(self):
        known = {event["event_id"] for event in self.events}
        known.add("ent_demo_ledger")
        for rel in self.relationships:
            self.assertIn(rel["from_id"], known)
            self.assertIn(rel["to_id"], known)
            self.assertIn(rel["created_by_event_id"], known)

    def test_export_import_round_trip(self):
        # Portable package round-trip: serialize then parse every canonical data file.
        files = ["manifest.json", "current_state.json", "events.jsonl", "relationships.jsonl"]
        with tempfile.TemporaryDirectory() as tmp:
            target = Path(tmp)
            for name in files:
                source = ROOT / name
                (target / name).write_bytes(source.read_bytes())
            self.assertEqual(read_json(target / "manifest.json"), self.manifest)
            self.assertEqual(read_json(target / "current_state.json"), self.state)
            self.assertEqual(read_jsonl(target / "events.jsonl"), self.events)
            self.assertEqual(read_jsonl(target / "relationships.jsonl"), self.relationships)

    def test_event_log_is_not_rewritten_by_projection(self):
        before = (ROOT / "events.jsonl").read_bytes()
        # Rebuilding a projection is read-only; this fixture must remain unchanged.
        rebuilt = max(self.events, key=lambda event: event["sequence"])
        self.assertEqual(rebuilt["event_id"], self.state["last_applied_event_id"])
        self.assertEqual((ROOT / "events.jsonl").read_bytes(), before)


if __name__ == "__main__":
    unittest.main()
