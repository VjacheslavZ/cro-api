/**
 * @module useGenerateItems
 * @description Mutation for POST /admin/topics/:topicId/build-sentence-items/generate. Returns a
 * preview only: nothing is saved, so no query is invalidated. Also exports the shared helper
 * that turns an axios error into the server message.
 * @usedBy GenerateItemsPanel
 */
import { useMutation } from '@tanstack/react-query';

import { apiClient } from '../../../../api/client.ts';
import type { GenerateResponse } from '../schema.ts';

/** Body of the generate request. */
export interface GenerateRequest {
  prompt: string;
  amount: number;
  collectionIds: string[];
  excludeSentences?: string[];
}

/**
 * Generates Build a Sentence preview items with the LLM for a topic.
 * Invalidates nothing (the preview is not saved).
 * @param topicId - The topic the items are for
 * @returns Mutation whose data is the GenerateResponse `{ requested, items, shortfall }`
 */
export function useGenerateItems(topicId: string) {
  return useMutation<GenerateResponse, unknown, GenerateRequest>({
    mutationFn: async (body) => {
      const { data } = await apiClient.post<GenerateResponse>(
        `/admin/topics/${topicId}/build-sentence-items/generate`,
        body,
      );
      return data;
    },
  });
}

/**
 * Reads the server error message of a failed request.
 * @param err - The rejected axios error
 * @returns The `message` from the response body (joined when it is a list), or a fallback
 */
export function serverMessage(err: unknown): string {
  const message = (err as { response?: { data?: { message?: unknown } } })?.response?.data?.message;
  if (Array.isArray(message)) return message.join(', ');
  return typeof message === 'string' && message ? message : 'An error occurred';
}
