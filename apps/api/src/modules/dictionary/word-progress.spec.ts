import { describe, it } from 'node:test';
import * as assert from 'node:assert/strict';

import { summarizeWordProgress } from './word-progress';

function percents(
  wordToTranslatePercent: number,
  translateToWordPercent: number,
  letterPickPercent: number,
  matchingPercent: number,
) {
  return {
    wordToTranslatePercent,
    translateToWordPercent,
    letterPickPercent,
    matchingPercent,
  };
}

describe('summarizeWordProgress', () => {
  it('gives 0% and not learned for a word without a progress row', () => {
    assert.deepEqual(summarizeWordProgress(null), {
      ...percents(0, 0, 0, 0),
      progressPercent: 0,
      isLearned: false,
    });
  });

  for (const [title, progress, progressPercent, isLearned] of [
    ['no exercise passed', percents(0, 0, 0, 0), 0, false],
    ['two exercises passed', percents(100, 0, 100, 0), 50, false],
    ['three exercises passed', percents(100, 100, 100, 0), 75, false],
    ['all exercises passed', percents(100, 100, 100, 100), 100, true],
    ['an average that only rounds to 100', percents(100, 100, 100, 99), 100, false],
  ] as const) {
    it(`gives ${progressPercent}% and isLearned ${isLearned} for ${title}`, () => {
      assert.deepEqual(summarizeWordProgress(progress), {
        ...progress,
        progressPercent,
        isLearned,
      });
    });
  }

  it('returns only the percents of a wider progress row', () => {
    const row = { ...percents(100, 0, 0, 0), totalAttempts: 3, correctAttempts: 1 };

    assert.deepEqual(summarizeWordProgress(row), {
      ...percents(100, 0, 0, 0),
      progressPercent: 25,
      isLearned: false,
    });
  });
});
