import { StructuredOutputFormat } from '../../llm/llm.service';

/** GET /dictionary/ai-translation: the meanings of a word and example sentences. */
export const AI_TRANSLATION_FORMAT: StructuredOutputFormat = {
  name: 'ai_translation',
  schema: {
    type: 'object',
    properties: {
      translations: { type: 'array', items: { type: 'string' } },
      sentences: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            hr: { type: 'string' },
            translation: { type: 'string' },
          },
          required: ['hr', 'translation'],
          additionalProperties: false,
        },
      },
    },
    required: ['translations', 'sentences'],
    additionalProperties: false,
  },
  maxOutputTokens: 1500,
};

/** GET /admin/dictionary-collections/ai-translation: one translation per language. */
export const AI_TRANSLATION_ADMIN_FORMAT: StructuredOutputFormat = {
  name: 'ai_translation_admin',
  schema: {
    type: 'object',
    properties: {
      translationRu: { type: 'string' },
      translationUk: { type: 'string' },
      translationEn: { type: 'string' },
    },
    required: ['translationRu', 'translationUk', 'translationEn'],
    additionalProperties: false,
  },
  maxOutputTokens: 500,
};
