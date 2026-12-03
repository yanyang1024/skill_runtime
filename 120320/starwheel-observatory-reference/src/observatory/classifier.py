"""Evidence-bound classifiers. The offline mock is deterministic and makes no network calls."""

import json
import os
import re
import urllib.request
from pathlib import Path


ROOT = Path(__file__).resolve().parents[2]
TAXONOMY = json.loads((ROOT / "config" / "taxonomy.json").read_text(encoding="utf-8"))


def parse_model_json(text: str) -> dict:
    fenced = re.fullmatch(r"```(?:json)?\s*(.*?)\s*```", text.strip(), re.DOTALL)
    payload = fenced.group(1) if fenced else text.strip()
    try:
        value = json.loads(payload)
    except json.JSONDecodeError as exc:
        raise ValueError("model output is not valid JSON") from exc
    if not isinstance(value, dict):
        raise ValueError("model output must be a JSON object")
    return value


def validate_annotation(annotation: dict, evidence_ids: set[str]) -> list[str]:
    errors = []
    if annotation.get("label") not in TAXONOMY["labels"]:
        errors.append("unsupported_label")
    if annotation.get("subtype") not in TAXONOMY["subtypes"]:
        errors.append("unsupported_subtype")
    if annotation.get("target") not in TAXONOMY["targets"]:
        errors.append("unsupported_target")
    if annotation.get("scope") not in TAXONOMY["scopes"]:
        errors.append("unsupported_scope")
    refs = annotation.get("evidence_refs", [])
    if not annotation.get("abstain") and not refs:
        errors.append("evidence_required")
    for ref in refs:
        if ref.get("event_id") not in evidence_ids:
            errors.append(f"unknown_evidence:{ref.get('event_id')}")
    confidence = annotation.get("confidence")
    if not isinstance(confidence, (int, float)) or not 0 <= confidence <= 1:
        errors.append("invalid_confidence")
    return errors


def _annotation(label: str, subtype: str, target: str, event: dict | None, confidence: float, scope: str = "this_task", abstain: bool = False) -> dict:
    return {
        "label": label, "subtype": subtype, "target": target,
        "evidence_refs": [] if event is None else [{"event_id": event["event_id"], "excerpt": event["text"]}],
        "confidence": confidence, "scope": scope, "observed": not abstain,
        "abstain": abstain, "reason_code": "insufficient_evidence" if abstain else subtype,
        "prompt_version": "mock-v1", "model": "deterministic-mock",
        "taxonomy_version": TAXONOMY["version"],
    }


class HeuristicMockClassifier:
    """A deliberately imperfect mock used to demonstrate evaluation and disagreement."""

    def classify(self, session: dict) -> dict:
        events = session["events"]
        by_kind = {event["kind"]: event for event in events}
        if "preference" in by_kind:
            text = by_kind["preference"]["text"]
            long_term = "以后" in text or "默认" in text
            return _annotation("preference", "long_term" if long_term else "temporary", "user", by_kind["preference"], 0.92, "long_term" if long_term else "this_task")
        if "user_retry" in by_kind:
            return _annotation("interaction_friction", "rework", "agent", by_kind["user_retry"], 0.86)
        if "user_correction" in by_kind:
            return _annotation("interaction_friction", "unnecessary_clarification", "agent", by_kind["user_correction"], 0.8)
        # Deliberately imperfect: repeated clarification alone can be a false positive.
        if "clarification" in by_kind and session["clarify_count"] >= 2:
            return _annotation("interaction_friction", "unnecessary_clarification", "agent", by_kind["clarification"], 0.58)
        if "completion" in by_kind:
            return _annotation("task_outcome", "success", "none", by_kind["completion"], 0.9)
        if "failure" in by_kind and session["unfixed_errors"]:
            return _annotation("error_attribution", "skill", "skill", by_kind["failure"], 0.61)
        return _annotation("unknown", "insufficient_evidence", "none", None, 0.0, "unknown", True)


class OpenAICompatibleClassifier:
    """Optional reference adapter. Configure explicitly; never used by the default build."""

    def __init__(self, endpoint: str, model: str, api_key: str | None = None, prompt_version: str = "observatory-v1"):
        self.endpoint = endpoint
        self.model = model
        self.api_key = api_key or os.environ.get("STARWHEEL_LLM_API_KEY")
        self.prompt_version = prompt_version

    def classify(self, session: dict) -> dict:
        if not self.api_key:
            raise ValueError("STARWHEEL_LLM_API_KEY is required for remote classification")
        safe_session = {key: value for key, value in session.items() if key not in {"human_labels", "model_annotation"}}
        prompt = "只依据证据分类。允许拒判。输出单个 JSON 对象，不得编造 event_id。\n" + json.dumps({"taxonomy": TAXONOMY, "session": safe_session}, ensure_ascii=False)
        request = urllib.request.Request(
            self.endpoint,
            data=json.dumps({"model": self.model, "messages": [{"role": "user", "content": prompt}], "response_format": {"type": "json_object"}}).encode("utf-8"),
            headers={"Authorization": f"Bearer {self.api_key}", "Content-Type": "application/json"},
            method="POST",
        )
        with urllib.request.urlopen(request, timeout=60) as response:
            payload = json.loads(response.read().decode("utf-8"))
        result = parse_model_json(payload["choices"][0]["message"]["content"])
        result.update({"prompt_version": self.prompt_version, "model": self.model, "taxonomy_version": TAXONOMY["version"]})
        evidence_ids = {event["event_id"] for event in session["events"]}
        errors = validate_annotation(result, evidence_ids)
        if errors:
            raise ValueError("invalid model annotation: " + ", ".join(errors))
        return result
