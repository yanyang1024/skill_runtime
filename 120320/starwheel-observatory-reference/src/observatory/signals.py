"""Pure signal evaluation functions with explicit unknown-label handling."""

from typing import Callable, Iterable


def _ratio(numerator: int, denominator: int) -> float | None:
    return round(numerator / denominator, 4) if denominator else None


def evaluate_binary(rows: Iterable[dict], predicate: Callable[[dict], bool], truth: Callable[[dict], object]) -> dict:
    rows = list(rows)
    judged = []
    unjudged = 0
    for row in rows:
        value = truth(row)
        if value is None or value == "unknown":
            unjudged += 1
        else:
            judged.append((bool(predicate(row)), bool(value)))
    tp = sum(hit and actual for hit, actual in judged)
    fp = sum(hit and not actual for hit, actual in judged)
    fn = sum(not hit and actual for hit, actual in judged)
    tn = sum(not hit and not actual for hit, actual in judged)
    selected = tp + fp
    positives = tp + fn
    precision = _ratio(tp, selected)
    base_rate = _ratio(positives, len(judged))
    return {
        "n": len(rows), "judged": len(judged), "unjudged": unjudged,
        "selected": selected, "tp": tp, "fp": fp, "fn": fn, "tn": tn,
        "precision": precision, "recall": _ratio(tp, positives),
        "coverage": _ratio(selected, len(rows)),
        "lift": round(precision / base_rate, 4) if precision is not None and base_rate else None,
        "actionable_yield": _ratio(tp, len(rows)),
    }


def replay_threshold(rows: Iterable[dict], field: str, truth: Callable[[dict], object], thresholds: Iterable[float]) -> list[dict]:
    rows = list(rows)
    results = []
    for threshold in sorted(set(thresholds)):
        result = evaluate_binary(rows, lambda row, t=threshold: row.get(field, 0) >= t, truth)
        results.append({"field": field, "threshold": threshold, **result})
    return results
