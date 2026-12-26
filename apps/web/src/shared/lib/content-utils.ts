/**
 * @module content-utils
 * @description Helpers for localized content (names, translations, rules, lesson texts) and
 * typed-answer checking. Answers are compared after normalizeAnswer (trim + lowercase + NFC);
 * word exercises can opt in to accepting any one translation variant (split on `,` `;` `/`).
 * @usedBy TextInputExercise, TypeTheAnswerExercise, FillInBlankExercise, BuildSentenceExercise,
 * FlashcardExercise, ExercisesPage, TopicExercisesPage, LessonsPage, DictionaryPracticePage,
 * LearnWordsSessionPage
 */
interface LocalizedItem {
  nameHr: string;
  nameRu: string;
  nameUk: string;
  nameEn: string;
}

/**
 * Returns the topic/category name in the user's native language.
 * @param item - Entity with names in all supported languages
 * @param lang - The user's native language (`RU`, `UK`, `EN`); anything else falls back to English
 * @returns The localized name
 */
export function getLocalizedName(item: LocalizedItem, lang: string | null): string {
  switch (lang) {
    case 'RU':
      return item.nameRu;
    case 'UK':
      return item.nameUk;
    default:
      return item.nameEn;
  }
}

interface TranslatableItem {
  translationRu: string;
  translationUk: string;
  translationEn: string;
}

/**
 * Returns the item's translation in the user's native language.
 * @param item - Entity with translations in all supported languages
 * @param lang - The user's native language (`RU`, `UK`, `EN`); anything else falls back to English
 * @returns The localized translation
 */
export function getTranslation(item: TranslatableItem, lang: string | null): string {
  switch (lang) {
    case 'RU':
      return item.translationRu;
    case 'UK':
      return item.translationUk;
    default:
      return item.translationEn;
  }
}

interface RulesItem {
  rulesHtmlHr: string | null;
  rulesHtmlRu: string | null;
  rulesHtmlUk: string | null;
  rulesHtmlEn: string | null;
}

/**
 * Returns the rules HTML in the user's native language, falling back to the Croatian version.
 * @param item - Entity with rules HTML per language
 * @param lang - The user's native language (`RU`, `UK`, `EN`); anything else falls back to English
 * @returns The localized rules HTML, or null when no version exists
 */
export function getRulesHtml(item: RulesItem, lang: string | null): string | null {
  switch (lang) {
    case 'RU':
      return item.rulesHtmlRu ?? item.rulesHtmlHr ?? null;
    case 'UK':
      return item.rulesHtmlUk ?? item.rulesHtmlHr ?? null;
    default:
      return item.rulesHtmlEn ?? item.rulesHtmlHr ?? null;
  }
}

/**
 * Normalizes a typed answer for comparison.
 * @param input - Raw text typed by the student or the stored correct answer
 * @returns The text trimmed, lowercased and in Unicode NFC form
 */
export function normalizeAnswer(input: string): string {
  return input.trim().toLowerCase().normalize('NFC');
}

/** Separators between translation variants inside one answer string. */
const ANSWER_VARIANT_SEPARATOR = /[,;/]/;

/**
 * Splits an answer string into its variants, for example «в настоящее время, сейчас».
 * @param answer - The stored answer; variants are separated by `,`, `;` or `/`
 * @returns The trimmed non-empty variants in their original order; a string without separators
 * gives a single variant
 */
export function splitAnswerVariants(answer: string): string[] {
  return answer
    .split(ANSWER_VARIANT_SEPARATOR)
    .map((variant) => variant.trim())
    .filter((variant) => variant.length > 0);
}

/**
 * Checks a typed answer against the correct answer after normalizeAnswer.
 * @param input - Text typed by the student
 * @param correctAnswer - The stored correct answer
 * @param acceptVariants - When true, any one variant from splitAnswerVariants also counts
 * @returns True when the input equals the whole answer or, with acceptVariants, one variant;
 * an empty or blank input never matches a variant
 */
export function isAnswerAccepted(
  input: string,
  correctAnswer: string,
  acceptVariants: boolean,
): boolean {
  const normalizedInput = normalizeAnswer(input);
  if (normalizedInput === normalizeAnswer(correctAnswer)) return true;
  if (!acceptVariants) return false;
  return splitAnswerVariants(correctAnswer).some(
    (variant) => normalizeAnswer(variant) === normalizedInput,
  );
}

const normalizeHintChar = (char: string) => char.normalize('NFC').toLowerCase();

/**
 * Computes the input after one hint step: the typed text extended by one character of a target.
 * @param input - Text typed by the student so far
 * @param targets - Hint targets (the whole answer, or its variants); must not be empty
 * @returns The prefix of the target with the longest case-insensitive matching prefix, one
 * character longer (the earlier target wins a tie, so the first target is used when nothing
 * matches), or null when that target is already fully typed
 */
export function getHintInput(input: string, targets: string[]): string | null {
  let bestTarget = targets[0];
  let bestPrefixLen = -1;

  for (const target of targets) {
    let prefixLen = 0;
    while (
      prefixLen < input.length &&
      prefixLen < target.length &&
      normalizeHintChar(input[prefixLen]) === normalizeHintChar(target[prefixLen])
    ) {
      prefixLen += 1;
    }
    if (prefixLen > bestPrefixLen) {
      bestTarget = target;
      bestPrefixLen = prefixLen;
    }
  }

  if (bestTarget === undefined || bestPrefixLen >= bestTarget.length) return null;
  return bestTarget.slice(0, bestPrefixLen + 1);
}

interface LessonLike {
  titleHr: string;
  titleRu: string;
  titleUk: string;
  titleEn: string;
  descriptionHr: string | null;
  descriptionRu: string | null;
  descriptionUk: string | null;
  descriptionEn: string | null;
}

/**
 * Returns the lesson title in the user's native language, falling back to English.
 * @param lesson - Lesson with titles and descriptions per language
 * @param lang - The user's native language (`RU`, `UK`, `EN`); anything else uses English, then Croatian
 * @returns The localized title
 */
export function getLessonTitle(lesson: LessonLike, lang: string | null): string {
  switch (lang) {
    case 'RU':
      return lesson.titleRu || lesson.titleEn;
    case 'UK':
      return lesson.titleUk || lesson.titleEn;
    default:
      return lesson.titleEn || lesson.titleHr;
  }
}

/**
 * Returns the lesson description in the user's native language, falling back to English.
 * @param lesson - Lesson with titles and descriptions per language
 * @param lang - The user's native language (`RU`, `UK`, `EN`); anything else uses English, then Croatian
 * @returns The localized description, or null when none is set
 */
export function getLessonDescription(lesson: LessonLike, lang: string | null): string | null {
  switch (lang) {
    case 'RU':
      return lesson.descriptionRu ?? lesson.descriptionEn;
    case 'UK':
      return lesson.descriptionUk ?? lesson.descriptionEn;
    default:
      return lesson.descriptionEn ?? lesson.descriptionHr;
  }
}
