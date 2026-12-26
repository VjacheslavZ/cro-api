/**
 * @module build-sentence-distractors
 * @description Pure distractor helpers for Build a Sentence generation: Distractor
 * Set matching (case-insensitive, first matching set, as in `llmGenerate`),
 * cleaning of candidate words and the final set-first assignment of exactly
 * `DISTRACTORS_PER_WORD` distractors.
 * @usedBy BuildSentenceGenerationService
 */
import { shuffleArray } from './shuffle';

/** Distractors stored per word: the student sees the word plus at most 5 options. */
export const DISTRACTORS_PER_WORD = 5;

/** Longest accepted distractor, the same limit as the batch save. */
export const MAX_DISTRACTOR_LENGTH = 50;

/** A Distractor Set as read from the database. */
export interface DistractorSetLike {
  name: string;
  words: string[];
}

/** The set a word belongs to, with its other (cleaned) words. */
export interface MatchedDistractorSet {
  name: string;
  others: string[];
}

/** The distractors of one generated word. */
export interface AssignedDistractors {
  distractors: string[];
  distractorOptions: string[];
  distractorSetName: string | null;
}

/**
 * Finds the first Distractor Set that contains the word, case-insensitive.
 * @param sets - All Distractor Sets
 * @param word - The sentence word
 * @returns The set name and its other words, cleaned; null when no set contains the word
 */
export function findDistractorSet(
  sets: DistractorSetLike[],
  word: string,
): MatchedDistractorSet | null {
  const key = word.trim().toLowerCase();
  const set = sets.find((s) => s.words.some((w) => w.trim().toLowerCase() === key));
  if (!set) return null;
  return { name: set.name, others: cleanDistractors(word, set.words) };
}

/**
 * Cleans candidate distractors: trimmed, non-empty strings of at most 50
 * characters, not the word itself and not already present (both
 * case-insensitive), without repeats.
 * @param word - The sentence word
 * @param candidates - Raw candidates, for example from the LLM
 * @param already - Distractors the word already has; they are not returned again
 * @returns The new valid candidates in their original order
 */
export function cleanDistractors(
  word: string,
  candidates: unknown[],
  already: string[] = [],
): string[] {
  const seen = new Set([word.trim().toLowerCase(), ...already.map((a) => a.trim().toLowerCase())]);
  const result: string[] = [];
  for (const candidate of candidates) {
    if (typeof candidate !== 'string') continue;
    const trimmed = candidate.trim();
    const key = trimmed.toLowerCase();
    if (!trimmed || trimmed.length > MAX_DISTRACTOR_LENGTH || seen.has(key)) continue;
    seen.add(key);
    result.push(trimmed);
  }
  return result;
}

/**
 * Assigns a word's distractors: the set's other words first, in random order,
 * then LLM suggestions, up to `DISTRACTORS_PER_WORD`. Fewer are returned only
 * when not enough valid candidates exist.
 * @param word - The sentence word
 * @param set - The word's Distractor Set, or null
 * @param llmSuggestions - LLM suggestions for the word (cleaned here again)
 * @returns `distractors`, `distractorOptions` (set words plus every valid
 *   suggestion, a superset of `distractors`) and `distractorSetName`
 */
export function assignDistractors(
  word: string,
  set: MatchedDistractorSet | null,
  llmSuggestions: unknown[],
): AssignedDistractors {
  const setWords = shuffleArray(cleanDistractors(word, set?.others ?? []));
  const suggestions = cleanDistractors(word, llmSuggestions, setWords);
  const distractorOptions = [...setWords, ...suggestions];
  return {
    distractors: distractorOptions.slice(0, DISTRACTORS_PER_WORD),
    distractorOptions,
    distractorSetName: set?.name ?? null,
  };
}
