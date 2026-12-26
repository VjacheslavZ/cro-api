/**
 * @module useSaveGeneratedItems
 * @description Mutation for POST /admin/topics/:topicId/build-sentence-items/batch, which saves
 * the checked preview examples in one transaction. On success invalidates
 * ['build-sentence-items', topicId] so the items table refreshes.
 * @usedBy GenerateItemsPanel
 */
import { useMutation, useQueryClient } from '@tanstack/react-query';

import { apiClient } from '../../../../api/client.ts';
import type { BatchPayload } from './previewModel.ts';

/**
 * Saves a batch of generated items.
 * On success: invalidates ['build-sentence-items', topicId].
 * @param topicId - The topic the items belong to
 * @returns Mutation taking the BatchPayload; a 409 error carries `duplicateIndexes` in its body
 */
export function useSaveGeneratedItems(topicId: string) {
  const queryClient = useQueryClient();
  return useMutation<unknown, unknown, BatchPayload>({
    mutationFn: async (payload) => {
      const { data } = await apiClient.post(
        `/admin/topics/${topicId}/build-sentence-items/batch`,
        payload,
      );
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['build-sentence-items', topicId] });
    },
  });
}

/**
 * Reads `duplicateIndexes` from a 409 batch save error.
 * @param err - The rejected axios error
 * @returns The indexes into the sent items, or null when the error is not a 409 with indexes
 */
export function duplicateIndexesOf(err: unknown): number[] | null {
  const response = (
    err as { response?: { status?: number; data?: { duplicateIndexes?: unknown } } }
  )?.response;
  const indexes = response?.data?.duplicateIndexes;
  if (response?.status !== 409 || !Array.isArray(indexes)) return null;
  return indexes.filter((i): i is number => typeof i === 'number');
}
