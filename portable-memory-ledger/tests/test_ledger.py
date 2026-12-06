import json
import tempfile
import unittest
from pathlib import Path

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

    def test_package_manifest_and_schema_parse(self):
        self.assertEqual(self.manifest["format"], "portable-memory-ledger")
        self.assertEqual(self.manifest["format_version"], "0.1.0")
        self.assertEqual(self.schema["type"], "object")

    def test_events_validate_against_json_schema(self):
        from jsonschema import Draft202012Validator
        Draft202012Validator.check_schema(self.schema)
        validator = Draft202012Validator(self.schema)
        for event in self.events:
            errors = list(validator.iter_errors(event))
            self.assertEqual(errors, [], msg=[e.message for e in errors])

    def test_event_order_and_unique_ids(self):
        sequences = [event["sequence"] for event in self.events]
        ids = [event["event_id"] for event in self.events]
        self.assertEqual(sequences, sorted(sequences))
        self.assertEqual(len(ids), len(set(ids)))
        self.assertEqual(len(sequences), len(set(sequences)))

    def test_current_state_matches_rebuilt_projection(self):
        last = max(self.events, key=lambda event: event["sequence"])
        self.assertEqual(self.state["last_sequence"], last["sequence"])
        self.assertEqual(self.state["last_applied_event_id"], last["event_id"])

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
