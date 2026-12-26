/**
 * @module build-sentence-text
 * @description The one Build a Sentence tokenisation and duplicate-key rule. The
 * duplicate check endpoint, the generation tool, the post-generation check and
 * the batch save all use it, so they cannot disagree about what a duplicate is.
 * @usedBy ContentService, BuildSentenceGenerationService
 */

const TRAILING_PUNCTUATION = /[.,!?;:]+$/;

/**
 * Splits a sentence into Build a Sentence words: on whitespace, with trailing
 * `.,!?;:` removed from each token and empty tokens dropped.
 * @param text - A Croatian sentence as typed or generated
 * @returns The words in order
 */
export function tokenizeBuildSentence(text: string): string[] {
  return text
    .split(/\s+/)
    .map((token) => token.replace(TRAILING_PUNCTUATION, ''))
    .filter((token) => token.length > 0);
}

/**
 * Returns the duplicate key of a sentence: its words joined by single spaces,
 * trimmed and lowercased. Two sentences of a topic are duplicates when their
 * keys are equal.
 * @param textOrWords - A sentence, or its stored words in position order
 * @returns The key; an empty string for a sentence without words
 */
export function buildSentenceKey(textOrWords: string | string[]): string {
  const tokens = Array.isArray(textOrWords)
    ? textOrWords.flatMap(tokenizeBuildSentence)
    : tokenizeBuildSentence(textOrWords);
  return tokens.join(' ').trim().toLowerCase();
}
