import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from observatory.io import read_jsonl, write_jsonl
from observatory.mock_data import build_mock_sessions


class MockDataTests(unittest.TestCase):
    def test_generation_is_deterministic_and_covers_cohorts(self):
        first = build_mock_sessions()
        second = build_mock_sessions()
        self.assertEqual(first, second)
        self.assertGreaterEqual(len(first), 12)
        self.assertEqual(len({row["session_id"] for row in first}), len(first))
        self.assertIn("low_activity", {row["cohort"] for row in first})
        self.assertIn("random", {row["cohort"] for row in first})
        self.assertIn("high_signal", {row["cohort"] for row in first})

    def test_labels_and_evidence_are_valid(self):
        allowed_outcomes = {"success", "partial", "failed", "abandoned", "unknown"}
        for row in build_mock_sessions():
            self.assertIn(row["human_labels"]["task_outcome"], allowed_outcomes)
            event_ids = [event["event_id"] for event in row["events"]]
            self.assertEqual(len(event_ids), len(set(event_ids)))
            self.assertTrue(row["events"])
            if row["explicit_preference"]:
                self.assertTrue(any(event["kind"] == "preference" for event in row["events"]))

    def test_jsonl_round_trip(self):
        rows = build_mock_sessions()[:2]
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "sessions.jsonl"
            write_jsonl(path, rows)
            self.assertEqual(read_jsonl(path), rows)


if __name__ == "__main__":
    unittest.main()
