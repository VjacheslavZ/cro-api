import { describe, it } from 'node:test';
import * as assert from 'node:assert/strict';

import { ExerciseType } from '@cro/shared';

import { buildTopicProgress, progressPercent } from './grammar-progress';

describe('progressPercent', () => {
  it('floors the percent so 100 appears only when done = total', () => {
    assert.equal(progressPercent(199, 200), 99);
    assert.equal(progressPercent(200, 200), 100);
    assert.equal(progressPercent(50, 100), 50);
  });

  it('returns 0 when total is 0', () => {
    assert.equal(progressPercent(0, 0), 0);
  });
});

describe('buildTopicProgress', () => {
  it('aggregates over types with items and keeps the empty type in exerciseTypes', () => {
    const result = buildTopicProgress('t1', [
      { exerciseType: ExerciseType.TYPE_THE_ANSWER, done: 30, total: 40 },
      { exerciseType: ExerciseType.FILL_IN_BLANK, done: 0, total: 60 },
      { exerciseType: ExerciseType.FLASHCARDS, done: 0, total: 0 },
    ]);

    assert.equal(result.topicId, 't1');
    assert.equal(result.done, 30);
    assert.equal(result.total, 100);
    assert.equal(result.percent, 30);
    assert.deepEqual(
      result.exerciseTypes.find((e) => e.exerciseType === ExerciseType.FLASHCARDS),
      { exerciseType: ExerciseType.FLASHCARDS, done: 0, total: 0, percent: 0 },
    );
    assert.deepEqual(
      result.exerciseTypes.find((e) => e.exerciseType === ExerciseType.TYPE_THE_ANSWER),
      { exerciseType: ExerciseType.TYPE_THE_ANSWER, done: 30, total: 40, percent: 75 },
    );
  });

  it('gives 50% for 50 of 100', () => {
    const result = buildTopicProgress('t1', [
      { exerciseType: ExerciseType.FLASHCARDS, done: 50, total: 100 },
    ]);

    assert.equal(result.exerciseTypes[0].percent, 50);
    assert.equal(result.percent, 50);
  });

  it('gives 99% for 199 of 200', () => {
    const result = buildTopicProgress('t1', [
      { exerciseType: ExerciseType.FLASHCARDS, done: 199, total: 200 },
    ]);

    assert.equal(result.exerciseTypes[0].percent, 99);
    assert.equal(result.percent, 99);
  });

  it('returns total 0 and no exercise types when there are no rows', () => {
    assert.deepEqual(buildTopicProgress('t1', []), {
      topicId: 't1',
      done: 0,
      total: 0,
      percent: 0,
      exerciseTypes: [],
    });
  });

  it('clamps done to total', () => {
    const result = buildTopicProgress('t1', [
      { exerciseType: ExerciseType.FLASHCARDS, done: 12, total: 10 },
    ]);

    assert.equal(result.exerciseTypes[0].done, 10);
    assert.equal(result.exerciseTypes[0].percent, 100);
    assert.equal(result.done, 10);
    assert.equal(result.total, 10);
  });

  it('weights the aggregate by items instead of averaging per-type percents', () => {
    const result = buildTopicProgress('t1', [
      { exerciseType: ExerciseType.FLASHCARDS, done: 1, total: 1 },
      { exerciseType: ExerciseType.TYPE_THE_ANSWER, done: 0, total: 99 },
    ]);

    assert.equal(result.done, 1);
    assert.equal(result.total, 100);
    assert.equal(result.percent, 1);
  });
});
