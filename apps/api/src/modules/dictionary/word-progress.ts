/**
 * @module word-progress
 * @description The one definition of a word's overall percent and learned state, built from its
 * four exercise percents. My Dictionary and the practice finish response both use it, so they
 * always agree.
 * @usedBy DictionaryService, DictionaryPracticeService
 */
import { Prisma } from '@prisma/client';

/** Prisma select of the four exercise percents `summarizeWordProgress` needs. */
export const WORD_PERCENTS_SELECT = {
  wordToTranslatePercent: true,
  translateToWordPercent: true,
  letterPickPercent: true,
  matchingPercent: true,
} as const satisfies Prisma.DictionaryWordProgressSelect;

type WordPercents = Prisma.DictionaryWordProgressGetPayload<{
  select: typeof WORD_PERCENTS_SELECT;
}>;

/**
 * Summarizes the progress of one word.
 * @param progress - The word's progress row, or null when it has never been practised
 * @returns The four percents (0 without a row), their rounded average, and `isLearned`, which is
 *   true only when all four are 100: a percent that merely rounds to 100 is not enough
 */
export function summarizeWordProgress(progress: WordPercents | null) {
  const percents: WordPercents = {
    wordToTranslatePercent: progress?.wordToTranslatePercent ?? 0,
    translateToWordPercent: progress?.translateToWordPercent ?? 0,
    letterPickPercent: progress?.letterPickPercent ?? 0,
    matchingPercent: progress?.matchingPercent ?? 0,
  };
  const values = Object.values(percents);

  return {
    ...percents,
    progressPercent: Math.round(values.reduce((sum, value) => sum + value, 0) / values.length),
    isLearned: values.every((value) => value === 100),
  };
}
