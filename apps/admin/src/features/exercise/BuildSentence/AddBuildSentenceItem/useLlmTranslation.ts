/**
 * @module useLlmTranslation
 * @description Fires POST /admin/llm/generate when debouncedSentence changes (≥2 tokens) to
 * auto-fill translationRu/Uk/En. Skips the call while skipLlmRef is set (a guard for callers
 * that reset the whole form). Form updates run through Effect Events, so
 * the effect re-runs only when the sentence or the edited item changes, never when a callback's
 * identity changes.
 * @usedBy AddBuildSentenceItem
 */
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import type { UseFormSetValue } from 'react-hook-form';

import { apiClient } from '../../../../api/client.ts';
import type { BuildSentenceFormData } from '../schema.ts';
import type { BuildSentenceItemData } from '../schema.ts';

// Appended to the sentence in the auto-translation request. The response format itself is
// enforced by the server's strict sentence_translation schema.
const TRANSLATION_FORMAT_PROMPT = `
  Provide correct translations to:
  - Russian
  - Ukrainian
  - English

  FORMAT RULES (STRICT):
  - Return ONLY valid JSON
  - NO explanations
  - NO extra text
  - ALL fields are required

  OUTPUT FORMAT:
  {
    "sentence": "...",
    "translationRu": "...",
    "translationUk": "...",
    "translationEn": "..."
  }
`;

/** The sentence_translation answer of POST /admin/llm/generate. */
interface LLMRawResponse {
  sentence: string;
  translationRu: string;
  translationUk: string;
  translationEn: string;
}

interface Params {
  debouncedSentence: string;
  editing: BuildSentenceItemData | null;
  setValue: UseFormSetValue<BuildSentenceFormData>;
  clearDistractorInputs: () => void;
  handleRegenerate: (position: number, wordHr: string) => Promise<void>;
}

export function useLlmTranslation({
  debouncedSentence,
  editing,
  setValue,
  clearDistractorInputs,
  handleRegenerate,
}: Params) {
  const [isLlmLoading, setIsLlmLoading] = useState(false);
  const skipLlmRef = useRef(false);

  // Rebuild the word list from the new sentence and regenerate distractors for every token.
  const resetWords = useEffectEvent((tokens: string[]) => {
    setValue(
      'words',
      tokens.map((wordHr, idx) => ({ wordHr, position: idx, distractors: [] })),
      { shouldValidate: true },
    );
    clearDistractorInputs();
    tokens.forEach((wordHr, idx) => void handleRegenerate(idx, wordHr));
  });

  const applyTranslations = useEffectEvent((data: LLMRawResponse) => {
    setValue('translationRu', data.translationRu);
    setValue('translationUk', data.translationUk);
    setValue('translationEn', data.translationEn);
  });

  useEffect(() => {
    if (skipLlmRef.current) {
      skipLlmRef.current = false;
      return;
    }

    const tokens = debouncedSentence.trim().split(/\s+/).filter(Boolean);
    if (tokens.length < 2) return;

    if (editing) {
      const editingSentence = editing.words
        .slice()
        .sort((a, b) => a.position - b.position)
        .map((w) => w.wordHr)
        .join(' ');
      if (debouncedSentence === editingSentence) return;
    }

    resetWords(tokens);

    const prompt = `For the following Croatian sentence: "${tokens.join(' ')}"\n\n${TRANSLATION_FORMAT_PROMPT}`;

    setIsLlmLoading(true);
    apiClient
      .post<{ response: string }>('/admin/llm/generate', {
        prompt,
        schema: 'sentence_translation',
      })
      .then(({ data: raw }) => applyTranslations(JSON.parse(raw.response) as LLMRawResponse))
      .catch(() => {})
      .finally(() => setIsLlmLoading(false));
  }, [debouncedSentence, editing]);

  return { isLlmLoading, skipLlmRef };
}
