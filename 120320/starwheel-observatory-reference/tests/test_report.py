import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from observatory.mock_data import build_mock_sessions
from observatory.report import build_report


class ReportTests(unittest.TestCase):
    def test_report_contains_ui_sections_and_separate_judgements(self):
        report = build_report(build_mock_sessions())
        self.assertEqual(set(report), {"meta", "sessions", "signal_results", "threshold_replay", "classifier_comparison"})
        self.assertTrue(report["meta"]["mock"])
        self.assertGreaterEqual(len(report["signal_results"]), 3)
        self.assertTrue(report["threshold_replay"])
        self.assertTrue(report["classifier_comparison"])
        first = report["sessions"][0]
        self.assertIn("human_labels", first)
        self.assertIn("model_annotation", first)
        self.assertNotIn("human_labels", first["model_annotation"])

    def test_report_is_deterministic(self):
        sessions = build_mock_sessions()
        self.assertEqual(build_report(sessions), build_report(sessions))


if __name__ == "__main__":
    unittest.main()
