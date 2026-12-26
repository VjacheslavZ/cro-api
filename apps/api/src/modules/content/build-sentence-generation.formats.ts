import { StructuredOutputFormat } from '../../llm/llm.service';

/** Output tokens of a sentence round: base plus a share per requested sentence. */
export const BATCH_BASE_OUTPUT_TOKENS = 600;
export const BATCH_TOKENS_PER_SENTENCE = 200;
export const BATCH_MAX_OUTPUT_TOKENS = 5000;

/** LLM suggestions asked for per word that still needs distractors. */
export const DISTRACTOR_SUGGESTIONS_PER_WORD = 8;

/**
 * Final answer of a sentence round: sentences with translations and the
 * collection words each one uses (dictionary form and the form used).
 */
export const BUILD_SENTENCE_BATCH_FORMAT: StructuredOutputFormat = {
  name: 'build_sentence_batch',
  schema: {
    type: 'object',
    properties: {
      items: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            sentenceHr: { type: 'string' },
            translationRu: { type: 'string' },
            translationUk: { type: 'string' },
            translationEn: { type: 'string' },
            collectionWords: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  wordHr: { type: 'string' },
                  usedAs: { type: 'string' },
                },
                required: ['wordHr', 'usedAs'],
                additionalProperties: false,
              },
            },
          },
          required: [
            'sentenceHr',
            'translationRu',
            'translationUk',
            'translationEn',
            'collectionWords',
          ],
          additionalProperties: false,
        },
      },
    },
    required: ['items'],
    additionalProperties: false,
  },
  maxOutputTokens: BATCH_BASE_OUTPUT_TOKENS,
};

/** Distractor suggestions for several words of one sentence, by word position. */
export const BUILD_SENTENCE_DISTRACTORS_FORMAT: StructuredOutputFormat = {
  name: 'build_sentence_distractors',
  schema: {
    type: 'object',
    properties: {
      words: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            position: { type: 'integer' },
            distractors: { type: 'array', items: { type: 'string' } },
          },
          required: ['position', 'distractors'],
          additionalProperties: false,
        },
      },
    },
    required: ['words'],
    additionalProperties: false,
  },
  maxOutputTokens: 800,
};

/** Name of the duplicate check function tool. */
export const CHECK_SENTENCE_EXISTS_TOOL = 'check_sentence_exists';

/** Strict parameters of the `check_sentence_exists` function tool. */
export const CHECK_SENTENCE_EXISTS_PARAMETERS: Record<string, unknown> = {
  type: 'object',
  properties: {
    sentence: { type: 'string', description: 'The candidate Croatian sentence' },
  },
  required: ['sentence'],
  additionalProperties: false,
};

/**
 * Output token limit of a sentence round that asks for `missing` sentences.
 * @param missing - Sentences asked for in the round
 * @returns `600 + 200 × missing`, at most 5000
 */
export function batchMaxOutputTokens(missing: number): number {
  return Math.min(
    BATCH_BASE_OUTPUT_TOKENS + BATCH_TOKENS_PER_SENTENCE * missing,
    BATCH_MAX_OUTPUT_TOKENS,
  );
}

/**
 * Builds the server instructions of a sentence round. The admin prompt is
 * sent separately as the user message and never mixed into these rules.
 * @param params.missing - The exact number of sentences to return
 * @param params.avoid - Sentences that must not be returned (already accepted or listed)
 * @param params.vocabulary - Dictionary words to use; empty when no collection was selected
 * @returns The instructions text
 */
export function buildSentenceInstructions(params: {
  missing: number;
  avoid: string[];
  vocabulary: string[];
}): string {
  const { missing, avoid, vocabulary } = params;
  const lines = [
    'You write example sentences for a Croatian grammar exercise called "Build a Sentence".',
    'The learner sees the sentence translation and builds the Croatian sentence word by word.',
    'Follow the topic and wishes in the user message; these rules always take priority.',
    '',
    'Rules:',
    `- Return exactly ${missing} item(s) in "items".`,
    '- Each sentenceHr is one natural, grammatically correct Croatian sentence for A1–B1 learners, 3–10 words, in Latin script with Croatian diacritics.',
    '- Every sentence must be different from all others.',
    '- translationRu, translationUk and translationEn are accurate translations into Russian, Ukrainian and English.',
    `- Before answering, call the ${CHECK_SENTENCE_EXISTS_TOOL} tool for every candidate sentence, all in one turn. Replace each candidate for which it returns {"exists": true}.`,
  ];
  if (vocabulary.length > 0) {
    lines.push(
      '- Each sentence uses at least one word from the vocabulary below, in any grammatical form.',
      '- In collectionWords list every vocabulary word you used: wordHr is the word exactly as written in the vocabulary, usedAs is the form exactly as it appears in your sentence.',
      '',
      'Vocabulary:',
      vocabulary.join(', '),
    );
  } else {
    lines.push('- collectionWords is always an empty array.');
  }
  if (avoid.length > 0) {
    lines.push('', 'Do not return any of these sentences:', ...avoid.map((s) => `- ${s}`));
  }
  return lines.join('\n');
}

/**
 * Builds the prompt for distractor suggestions for the words of one sentence.
 * @param sentence - The Croatian sentence
 * @param words - The words that need suggestions, with their positions
 * @returns The prompt for the `build_sentence_distractors` format
 */
export function distractorPrompt(
  sentence: string,
  words: { position: number; wordHr: string }[],
): string {
  return [
    'Build a Sentence exercise: a learner picks the right Croatian word for each slot among wrong options (distractors).',
    `Sentence: "${sentence}"`,
    `For each word below give ${DISTRACTOR_SUGGESTIONS_PER_WORD} distractors: real, correctly spelled Croatian words that are plausible but wrong in that slot (for example other forms of the same word, other persons, cases or tenses, or similar words of the same part of speech).`,
    'A distractor must not be the word itself in any letter case and must not repeat. One word per distractor, no punctuation.',
    'Answer with one entry per position listed below.',
    '',
    'Words:',
    ...words.map((w) => `- position ${w.position}: "${w.wordHr}"`),
  ].join('\n');
}

/**
 * Builds the prompt of the one extra `distractor_words` call for a word that
 * still has too few distractors.
 * @param sentence - The Croatian sentence
 * @param wordHr - The word that needs more distractors
 * @param exclude - Distractors it already has; they must not be repeated
 * @returns The prompt for the `distractor_words` format
 */
export function singleWordDistractorPrompt(
  sentence: string,
  wordHr: string,
  exclude: string[],
): string {
  const lines = [
    `String: "${wordHr}"`,
    '',
    `Give ${DISTRACTOR_SUGGESTIONS_PER_WORD} Croatian distractor words for the word above in the sentence "${sentence}": real, correctly spelled words that are plausible but wrong in its place.`,
    'Not the word itself in any letter case, no repeats, one word each, no punctuation.',
  ];
  if (exclude.length > 0) lines.push(`Do not use: ${exclude.join(', ')}`);
  return lines.join('\n');
}
