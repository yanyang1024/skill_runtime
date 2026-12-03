"""Deterministic synthetic sessions. No real user or production data is used."""

from copy import deepcopy


RECIPES = [
    ("high_signal", "failed", "skill", "none", "none", 40, 12, 3, 0, False, False),
    ("high_signal", "failed", "environment", "none", "none", 35, 10, 0, 0, False, False),
    ("random", "success", "none", "none", "none", 12, 0, 0, 2, False, False),
    ("high_signal", "partial", "agent", "unnecessary_clarification", "none", 22, 1, 0, 3, False, False),
    ("high_signal", "failed", "agent_routing", "rework", "none", 28, 2, 1, 0, True, False),
    ("high_signal", "success", "none", "none", "long_term", 8, 0, 0, 0, False, True),
    ("random", "success", "none", "none", "temporary", 6, 0, 0, 0, False, True),
    ("low_activity", "success", "none", "none", "none", 3, 0, 0, 0, False, False),
    ("low_activity", "failed", "ambiguous", "rework", "none", 5, 0, 0, 0, True, False),
    ("random", "success", "none", "none", "none", 18, 1, 0, 0, False, False),
    ("high_signal", "failed", "agent_routing", "rework", "none", 30, 1, 0, 0, True, False),
    ("random", "abandoned", "user_abort", "none", "none", 14, 0, 0, 0, False, False),
    ("random", "success", "none", "none", "none", 10, 0, 0, 0, False, False),
    ("random", "unknown", "ambiguous", "unknown", "unknown", 4, 0, 0, 0, False, False),
    ("high_signal", "success", "none", "none", "long_term", 16, 0, 0, 0, False, True),
    ("high_signal", "failed", "input", "none", "none", 26, 8, 2, 0, False, False),
    ("random", "success", "none", "none", "none", 65, 2, 0, 1, False, False),
    ("high_signal", "partial", "skill", "rework", "none", 32, 4, 2, 2, True, False),
]


def _events(index: int, outcome: str, friction: str, preference: str, repeated: bool, clarify: int) -> list[dict]:
    events = [{"event_id": f"e{index:02d}_intent", "kind": "intent", "text": f"合成任务 {index}：完成一份分析并交付结果。"}]
    if clarify:
        events.append({"event_id": f"e{index:02d}_clarify", "kind": "clarification", "text": f"进行了 {clarify} 次澄清；此文本仅用于演示分类。"})
    if repeated:
        events.append({"event_id": f"e{index:02d}_retry", "kind": "user_retry", "text": "用户再次描述同一需求，并要求重新处理。"})
    if preference != "none":
        text = "以后默认先给结论，再列证据。" if preference == "long_term" else "这次先按简版输出。"
        events.append({"event_id": f"e{index:02d}_preference", "kind": "preference", "text": text})
    if outcome in {"failed", "partial"}:
        events.append({"event_id": f"e{index:02d}_failure", "kind": "failure", "text": "合成结果未完全满足任务目标，需要人工判断原因。"})
    if outcome == "success":
        events.append({"event_id": f"e{index:02d}_done", "kind": "completion", "text": "合成产物已完成，未观察到后续返工。"})
    if outcome == "unknown":
        events.append({"event_id": f"e{index:02d}_unknown", "kind": "note", "text": "证据不足，无法判断任务结果。"})
    if friction == "unnecessary_clarification":
        events.append({"event_id": f"e{index:02d}_friction", "kind": "user_correction", "text": "用户指出部分问题此前已经回答过。"})
    return events


def build_mock_sessions() -> list[dict]:
    sessions = []
    for offset, recipe in enumerate(RECIPES, start=1):
        cohort, outcome, attribution, friction, preference, calls, errors, unfixed, clarify, repeated, explicit = recipe
        sessions.append({
            "session_id": f"ses_mock_{offset:03d}",
            "user_id": f"user_{(offset - 1) % 8 + 1:02d}",
            "cohort": cohort,
            "agent": ["general", "research", "data-service"][offset % 3],
            "skill": [None, "common-data-query", "pdf-ocr-parse", "kms-knowledgecard"][offset % 4],
            "skill_version": f"sha{offset:05d}",
            "started_at": f"2026-11-{10 + offset:02d}T08:00:00+08:00",
            "task_type": ["analysis", "document", "data_query"][offset % 3],
            "tool_calls": calls,
            "tool_errors": errors,
            "unfixed_errors": unfixed,
            "clarify_count": clarify,
            "tokens_in": calls * 730 + offset * 100,
            "tokens_out": calls * 95,
            "artifacts": int(outcome == "success"),
            "repeated_intent": repeated,
            "explicit_preference": explicit,
            "loaded_not_called": offset == 13,
            "user_agent_edit": offset == 15,
            "existing_rule_hit": calls > 20 or clarify >= 2 or explicit,
            "events": _events(offset, outcome, friction, preference, repeated, clarify),
            "human_labels": {
                "task_outcome": outcome,
                "friction": friction,
                "attribution": attribution,
                "preference_type": preference,
                "actionable": attribution == "skill" or friction in {"rework", "unnecessary_clarification"} or preference == "long_term",
            },
        })
    return deepcopy(sessions)
