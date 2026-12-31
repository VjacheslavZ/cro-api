/**
 * @module speed-quiz
 * @description Speed Quiz limits and the random selection of its words and wrong options.
 * Pure functions: the input arrays are never modified.
 * @usedBy DictionaryPracticeService
 */
import { normalizeAnswer } from '@cro/shared';

import { shuffleArray } from '../content/shuffle';

/** Learned words a student needs in total, passed ones included, to start a Speed Quiz. */
export const SPEED_QUIZ_MIN_LEARNED_WORDS = 12;
/** Most words served in one quiz. */
export const SPEED_QUIZ_MAX_WORDS = 30;
/** Most translations sent to the client as candidates for wrong options. */
export const SPEED_QUIZ_MAX_DISTRACTORS = 30;

/**
 * Picks the words of one quiz at random.
 * @param unpassed - Learned words not passed in the current cycle
 * @returns Up to SPEED_QUIZ_MAX_WORDS words in random order
 */
export function pickQuizWords<T>(unpassed: T[]): T[] {
  return shuffleArray([...unpassed]).slice(0, SPEED_QUIZ_MAX_WORDS);
}

/**
 * Builds the pool of translations the client takes wrong options from. Translations that
 * differ only in case, surrounding spaces or Unicode form count as one.
 * @param learnedWords - All learned words of the student, passed ones included
 * @returns Up to SPEED_QUIZ_MAX_DISTRACTORS different translations in random order
 */
export function buildDistractorPool(learnedWords: { translation: string }[]): string[] {
  const unique = new Map(
    learnedWords.map(({ translation }) => [normalizeAnswer(translation), translation]),
  );
  return shuffleArray([...unique.values()]).slice(0, SPEED_QUIZ_MAX_DISTRACTORS);
}
