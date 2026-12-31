import { normalizeAnswer } from '@cro/shared';

import { shuffle } from '../LetterPickExercise/helpers';

const WRONG_OPTIONS = 2;

/**
 * Builds the answer options of one question. Translations that differ only in case or
 * surrounding spaces count as the same, so no option is repeated.
 * @param correct - The correct translation
 * @param pool - Translations to take wrong options from; may contain the correct one
 * @returns The correct translation and up to two different wrong ones, in random order
 */
export function buildOptions(correct: string, pool: string[]): string[] {
  const wrong = new Map(pool.map((translation) => [normalizeAnswer(translation), translation]));
  wrong.delete(normalizeAnswer(correct));
  return shuffle([correct, ...shuffle([...wrong.values()]).slice(0, WRONG_OPTIONS)]);
}
