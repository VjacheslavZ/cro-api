/**
 * @module useSentenceActions
 * @description Encapsulates the duplicate-check and sentence-blur handlers for the
 * Build-a-Sentence form. Owns isCheckingDuplicate state. checkDuplicate is intentionally
 * internal — callers use handleSentenceBlur.
 * @usedBy AddBuildSentenceItem
 */
import { useState } from 'react';
import type {
  UseFormClearErrors,
  UseFormSetError,
  UseFormSetValue,
  UseFormWatch,
} from 'react-hook-form';
import type { Dispatch, SetStateAction } from 'react';

import { apiClient } from '../../../../api/client.ts';
import type { BuildSentenceFormData, BuildSentenceItemData } from '../schema.ts';

interface Params {
  topicId: string;
  editing: BuildSentenceItemData | null;
  watch: UseFormWatch<BuildSentenceFormData>;
  setValue: UseFormSetValue<BuildSentenceFormData>;
  setError: UseFormSetError<BuildSentenceFormData>;
  clearErrors: UseFormClearErrors<BuildSentenceFormData>;
  setDistractorInputs: Dispatch<SetStateAction<Record<number, string>>>;
}

/**
 * Duplicate check on sentence blur for the manual Build-a-Sentence form.
 * @param params - Topic, edited item and the react-hook-form helpers it updates
 * @returns `isCheckingDuplicate` and `handleSentenceBlur`, which re-splits the sentence into
 *   word slots (keeping distractors by position) and checks the topic for a duplicate
 */
export function useSentenceActions({
  topicId,
  editing,
  watch,
  setValue,
  setError,
  clearErrors,
  setDistractorInputs,
}: Params) {
  const [isCheckingDuplicate, setIsCheckingDuplicate] = useState(false);

  const checkDuplicate = async (sentence: string) => {
    clearErrors('sentenceHr');
    setIsCheckingDuplicate(true);
    try {
      const params = new URLSearchParams({ sentence });
      if (editing?.id) params.set('excludeId', editing.id);
      const { data } = await apiClient.get(
        `/admin/topics/${topicId}/build-sentence-items/check?${params}`,
      );
      if (data.exists) {
        setError('sentenceHr', { message: 'This sentence already exists in this topic' });
      }
    } catch {
      // ignore check failure — don't block saving
    } finally {
      setIsCheckingDuplicate(false);
    }
  };

  const handleSentenceBlur = async () => {
    const sentenceHr = watch('sentenceHr');
    const tokens = sentenceHr.trim().split(/\s+/).filter(Boolean);
    if (tokens.length === 0) return;
    const currentWords = watch('words');
    setValue(
      'words',
      tokens.map((token, idx) => ({
        wordHr: token,
        position: idx,
        distractors: currentWords.find((w) => w.position === idx)?.distractors ?? [],
      })),
      { shouldValidate: true },
    );
    setDistractorInputs({});
    await checkDuplicate(tokens.join(' '));
  };

  return { isCheckingDuplicate, handleSentenceBlur };
}
