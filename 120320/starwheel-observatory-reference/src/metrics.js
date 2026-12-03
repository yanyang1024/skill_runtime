export function ratio(numerator, denominator) {
  return denominator ? Number((numerator / denominator).toFixed(4)) : null;
}

export function evaluateBinary(rows, predicate, truth) {
  let tp = 0, fp = 0, fn = 0, tn = 0, unjudged = 0, selected = 0;
  rows.forEach((row) => {
    const actual = truth(row);
    if (actual === 'unknown' || actual === null || actual === undefined) {
      unjudged += 1;
      return;
    }
    const hit = Boolean(predicate(row));
    if (hit) selected += 1;
    if (hit && actual) tp += 1;
    if (hit && !actual) fp += 1;
    if (!hit && actual) fn += 1;
    if (!hit && !actual) tn += 1;
  });
  const judged = tp + fp + fn + tn;
  const precision = ratio(tp, tp + fp);
  const baseRate = ratio(tp + fn, judged);
  return {
    n: rows.length, judged, unjudged, selected, tp, fp, fn, tn,
    precision,
    recall: ratio(tp, tp + fn),
    coverage: ratio(selected, rows.length),
    lift: precision !== null && baseRate ? Number((precision / baseRate).toFixed(4)) : null,
    actionable_yield: ratio(tp, rows.length),
  };
}

export function signalPredicate(id, row, threshold = 2) {
  if (id === 'high_error_rate') return row.tool_calls > 0 && row.tool_errors / row.tool_calls >= 0.2;
  if (id === 'clarify_ge_2') return row.clarify_count >= threshold;
  if (id === 'repeated_intent') return row.repeated_intent;
  if (id === 'explicit_preference') return row.explicit_preference;
  return false;
}

export function truthForSignal(id, row) {
  const labels = row.human_labels;
  if (id === 'high_error_rate') return labels.attribution === 'ambiguous' ? 'unknown' : labels.attribution === 'skill';
  if (id === 'clarify_ge_2') return labels.friction === 'unknown' ? 'unknown' : labels.friction !== 'none';
  if (id === 'repeated_intent') return labels.friction === 'unknown' ? 'unknown' : labels.friction === 'rework';
  if (id === 'explicit_preference') return labels.preference_type === 'unknown' ? 'unknown' : labels.preference_type === 'long_term';
  return 'unknown';
}

export const signalNames = {
  high_error_rate: '高工具错误率 → Skill 归因',
  clarify_ge_2: '澄清次数 → 交互摩擦',
  repeated_intent: '重复同一意图 → 返工',
  explicit_preference: '显式偏好 → 长期偏好',
};
