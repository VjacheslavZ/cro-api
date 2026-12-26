/**
 * @module tokenize
 * @description Splits a Build a Sentence sentence into word slots: on whitespace, with
 * trailing `.,!?;:` removed and empty tokens dropped. Matches the API's
 * `tokenizeBuildSentence`, so preview words and saved words agree.
 * @usedBy previewModel, schema
 */

/**
 * Splits a Croatian sentence into words.
 * @param text - The sentence as typed
 * @returns The words in order, without trailing punctuation
 */
export function tokenizeSentence(text: string): string[] {
  return text
    .split(/\s+/)
    .map((token) => token.replace(/[.,!?;:]+$/, ''))
    .filter((token) => token.length > 0);
}

/**
 * Returns the duplicate key of a list of words: joined by single spaces, lowercased
 * (the same rule as the API).
 * @param words - The words of a sentence
 * @returns The key used to find repeated sentences
 */
export function sentenceKey(words: string[]): string {
  return words.join(' ').trim().toLowerCase();
}
