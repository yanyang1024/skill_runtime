import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateBinary, signalPredicate, truthForSignal } from '../src/metrics.js';

test('binary metrics exclude unknown truth and calculate lift', () => {
  const rows = [
    { hit: true, truth: true },
    { hit: true, truth: false },
    { hit: false, truth: true },
    { hit: false, truth: 'unknown' },
  ];
  const result = evaluateBinary(rows, (row) => row.hit, (row) => row.truth);
  assert.equal(result.tp, 1);
  assert.equal(result.fp, 1);
  assert.equal(result.fn, 1);
  assert.equal(result.unjudged, 1);
  assert.equal(result.precision, 0.5);
  assert.equal(result.lift, 0.75);
});

test('signal predicates support live threshold replay', () => {
  const row = { clarify_count: 3, human_labels: { friction: 'rework' } };
  assert.equal(signalPredicate('clarify_ge_2', row, 4), false);
  assert.equal(signalPredicate('clarify_ge_2', row, 3), true);
  assert.equal(truthForSignal('clarify_ge_2', row), true);
});

test('zero denominators return null rather than infinity', () => {
  const result = evaluateBinary([], () => true, () => true);
  assert.equal(result.precision, null);
  assert.equal(result.coverage, null);
});
