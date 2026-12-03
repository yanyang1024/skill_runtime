"""Build the read-only dashboard contract from observation rows."""

from .classifier import HeuristicMockClassifier
from .signals import evaluate_binary, replay_threshold


def _truth_attribution(row: dict):
    value = row["human_labels"]["attribution"]
    return "unknown" if value == "ambiguous" else value == "skill"


def _truth_friction(row: dict):
    value = row["human_labels"]["friction"]
    return "unknown" if value == "unknown" else value != "none"


def _truth_rework(row: dict):
    value = row["human_labels"]["friction"]
    return "unknown" if value == "unknown" else value == "rework"


def _truth_long_preference(row: dict):
    value = row["human_labels"]["preference_type"]
    return "unknown" if value == "unknown" else value == "long_term"


def build_report(sessions: list[dict]) -> dict:
    classifier = HeuristicMockClassifier()
    enriched = []
    for source in sessions:
        row = dict(source)
        row["model_annotation"] = classifier.classify(source)
        enriched.append(row)
    definitions = [
        ("high_error_rate", "高工具错误率 → Skill 归因", lambda row: row["tool_calls"] > 0 and row["tool_errors"] / row["tool_calls"] >= 0.2, _truth_attribution),
        ("clarify_ge_2", "澄清至少 2 次 → 交互摩擦", lambda row: row["clarify_count"] >= 2, _truth_friction),
        ("repeated_intent", "重复同一意图 → 返工", lambda row: row["repeated_intent"], _truth_rework),
        ("explicit_preference", "显式偏好 → 长期偏好", lambda row: row["explicit_preference"], _truth_long_preference),
    ]
    signal_results = []
    for signal_id, name, predicate, truth in definitions:
        signal_results.append({"signal_id": signal_id, "name": name, **evaluate_binary(enriched, predicate, truth)})
    replay = replay_threshold(enriched, "clarify_count", _truth_friction, [1, 2, 3, 4])
    model_comparison = evaluate_binary(
        enriched,
        lambda row: row["model_annotation"]["label"] == "interaction_friction",
        _truth_friction,
    )
    model_comparison.update({"name": "deterministic-mock / mock-v1", "target": "交互摩擦", "prompt_version": "mock-v1"})
    return {
        "meta": {"mock": True, "schema_version": "observatory-v1", "generated_at": "2026-12-03T00:00:00+08:00", "session_count": len(enriched)},
        "sessions": enriched,
        "signal_results": signal_results,
        "threshold_replay": replay,
        "classifier_comparison": [model_comparison],
    }
