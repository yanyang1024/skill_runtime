import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))

from observatory.classifier import HeuristicMockClassifier, parse_model_json, validate_annotation
from observatory.mock_data import build_mock_sessions


class ClassifierTests(unittest.TestCase):
    def test_parse_json_object_and_fence(self):
        self.assertEqual(parse_model_json('{"label":"unknown"}')["label"], "unknown")
        self.assertEqual(parse_model_json('```json\n{"label":"unknown"}\n```')["label"], "unknown")
        with self.assertRaises(ValueError):
            parse_model_json("not-json")
        with self.assertRaises(ValueError):
            parse_model_json('["unknown"]')

    def test_annotation_requires_supported_label_and_real_evidence(self):
        annotation = {
            "label": "interaction_friction",
            "subtype": "rework",
            "target": "agent",
            "evidence_refs": [{"event_id": "missing", "excerpt": "x"}],
            "confidence": 0.8,
            "scope": "this_task",
            "observed": True,
            "abstain": False,
            "reason_code": "test",
        }
        self.assertIn("unknown_evidence:missing", validate_annotation(annotation, {"e1"}))
        annotation["evidence_refs"] = []
        self.assertIn("evidence_required", validate_annotation(annotation, {"e1"}))
        annotation["label"] = "invented"
        self.assertIn("unsupported_label", validate_annotation(annotation, {"e1"}))

    def test_abstention_is_valid_without_evidence(self):
        annotation = {
            "label": "unknown",
            "subtype": "insufficient_evidence",
            "target": "none",
            "evidence_refs": [],
            "confidence": 0.0,
            "scope": "unknown",
            "observed": False,
            "abstain": True,
            "reason_code": "insufficient_evidence",
        }
        self.assertEqual(validate_annotation(annotation, set()), [])

    def test_mock_classifier_includes_provenance_and_valid_evidence(self):
        classifier = HeuristicMockClassifier()
        for session in build_mock_sessions():
            result = classifier.classify(session)
            self.assertEqual(result["prompt_version"], "mock-v1")
            self.assertEqual(result["model"], "deterministic-mock")
            evidence_ids = {event["event_id"] for event in session["events"]}
            self.assertEqual(validate_annotation(result, evidence_ids), [], result)

    def test_mock_classifier_contains_reviewable_disagreement(self):
        classifier = HeuristicMockClassifier()
        disagreements = 0
        for session in build_mock_sessions():
            predicted = classifier.classify(session)["label"] == "interaction_friction"
            actual = session["human_labels"]["friction"] not in {"none", "unknown"}
            disagreements += predicted != actual
        self.assertGreater(disagreements, 0)


if __name__ == "__main__":
    unittest.main()
