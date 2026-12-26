import { StructuredOutputFormat } from '../../llm/llm.service';

/** The fixed schemas the admin may request from POST /admin/llm/generate. */
export const LLM_PROXY_SCHEMA_NAMES = ['sentence_translation', 'distractor_words'] as const;

export type LlmProxySchemaName = (typeof LLM_PROXY_SCHEMA_NAMES)[number];

export const LLM_PROXY_FORMATS: Record<LlmProxySchemaName, StructuredOutputFormat> = {
  // Build a Sentence: a generated or given sentence with its translations.
  sentence_translation: {
    name: 'sentence_translation',
    schema: {
      type: 'object',
      properties: {
        sentence: { type: 'string' },
        translationRu: { type: 'string' },
        translationUk: { type: 'string' },
        translationEn: { type: 'string' },
      },
      required: ['sentence', 'translationRu', 'translationUk', 'translationEn'],
      additionalProperties: false,
    },
    maxOutputTokens: 800,
  },
  // Build a Sentence: distractor words for one word of a sentence.
  distractor_words: {
    name: 'distractor_words',
    schema: {
      type: 'object',
      properties: {
        words: { type: 'array', items: { type: 'string' } },
      },
      required: ['words'],
      additionalProperties: false,
    },
    maxOutputTokens: 300,
  },
};
