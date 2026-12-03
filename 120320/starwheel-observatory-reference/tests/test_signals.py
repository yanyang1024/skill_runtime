import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from observatory.signals import evaluate_binary, replay_threshold


class SignalEvaluationTests(unittest.TestCase):
    def test_known_confusion_matrix(self):
        rows = [
            {"hit": True, "truth": True},
            {"hit": True, "truth": False},
            {"hit": False, "truth": True},
            {"hit": False, "truth": False},
        ]
        result = evaluate_binary(rows, lambda row: row["hit"], lambda row: row["truth"])
        self.assertEqual((result["tp"], result["fp"], result["fn"], result["tn"]), (1, 1, 1, 1))
        self.assertEqual(result["precision"], 0.5)
        self.assertEqual(result["recall"], 0.5)
        self.assertEqual(result["coverage"], 0.5)
        self.assertEqual(result["lift"], 1.0)

    def test_zero_denominators_return_none(self):
        result = evaluate_binary([{"x": 1}], lambda row: False, lambda row: False)
        self.assertIsNone(result["precision"])
        self.assertIsNone(result["recall"])
        self.assertIsNone(result["lift"])

    def test_unknown_truth_is_not_a_negative(self):
        rows = [{"x": 1, "truth": "unknown"}, {"x": 2, "truth": False}]
        result = evaluate_binary(rows, lambda row: True, lambda row: row["truth"])
        self.assertEqual(result["unjudged"], 1)
        self.assertEqual(result["fp"], 1)
        self.assertEqual(result["tn"], 0)

    def test_threshold_replay_is_ordered_and_uses_greater_or_equal(self):
        rows = [{"value": 1, "truth": False}, {"value": 3, "truth": True}]
        results = replay_threshold(rows, "value", lambda row: row["truth"], [3, 1, 2])
        self.assertEqual([row["threshold"] for row in results], [1, 2, 3])
        self.assertEqual(results[0]["selected"], 2)
        self.assertEqual(results[-1]["selected"], 1)


if __name__ == "__main__":
    unittest.main()
