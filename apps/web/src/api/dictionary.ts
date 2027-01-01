import { useEffect } from 'react';
import {
  useMutation,
  useQuery,
  useInfiniteQuery,
  useQueryClient,
  type QueryClient,
} from '@tanstack/react-query';
import {
  SPEED_QUIZ_NOT_ENOUGH_WORDS,
  type DictionaryWord,
  type DictionaryCollection,
  type TranslationSuggestion,
  type PaginatedResponse,
  type DictionaryPracticeSessionResponse,
  type FinishDictionaryPracticeResponse,
  type StartDictionaryPracticeRequest,
  type FinishDictionaryPracticeRequest,
  type AddSetResponse,
  type PredefinedDictionaryWord,
  type DictionaryReviewSessionResponse,
  type FinishDictionaryReviewRequest,
  type FinishDictionaryReviewResponse,
  type StartDictionaryReviewRequest,
  type DictionaryReviewDueCountResponse,
  type StartSpeedQuizResponse,
} from '@cro/shared';

import { useAppSelector } from '@/store';

import { apiClient } from './client';

/** First element of the due-count query key; the second one is the id of the student. */
const REVIEW_DUE_COUNT_KEY = 'dictionary-review-due-count';
const REVIEW_DUE_COUNT_STALE_TIME = 5 * 60 * 1000;

/**
 * Requests the due count again after an action that can change it. Call it in `onSuccess` of
 * every such mutation, without waiting for it.
 * @param queryClient - Client that holds the cached count
 */
function refreshReviewDueCount(queryClient: QueryClient): void {
  const filters = { queryKey: [REVIEW_DUE_COUNT_KEY] };
  // A first load that is still running would be joined by the refetch, and its answer, older
  // than the action, would be kept as fresh. So drop the running request first.
  queryClient.cancelQueries(filters);
  queryClient.invalidateQueries(filters);
}

// --- Words ---

export type DictionaryWordSort = 'newest' | 'oldest' | 'word' | 'collection' | 'progress';

export function useDictionaryWords(params: {
  search?: string;
  collectionId?: string;
  excludeLearned?: boolean;
  sort?: DictionaryWordSort;
}) {
  return useInfiniteQuery<PaginatedResponse<DictionaryWord>>({
    queryKey: ['dictionary-words', params],
    queryFn: async ({ pageParam }) => {
      const { data } = await apiClient.get('/dictionary/words', {
        params: { ...params, cursor: pageParam, limit: 20 },
      });
      return data;
    },
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
  });
}

export function useAddWord() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (params: { wordHr: string; translation: string; collectionId?: string }) => {
      const { data } = await apiClient.post('/dictionary/words', params);
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['dictionary-words'] });
    },
  });
}

export function useUpdateWord() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (params: { wordId: string; wordHr?: string; translation?: string }) => {
      const { wordId, ...body } = params;
      const { data } = await apiClient.patch(`/dictionary/words/${wordId}`, body);
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['dictionary-words'] });
    },
  });
}

export function useResetWordProgress() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (wordId: string) => {
      await apiClient.patch(`/dictionary/words/${wordId}/progress/reset`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['dictionary-words'] });
    },
  });
}

export function useMarkWordAsLearned() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (wordId: string) => {
      await apiClient.patch(`/dictionary/words/${wordId}/learned`);
    },
    onSuccess: () => {
      refreshReviewDueCount(queryClient);
      queryClient.invalidateQueries({ queryKey: ['dictionary-words'] });
    },
  });
}

export function useDeleteWord() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (wordId: string) => {
      await apiClient.delete(`/dictionary/words/${wordId}`);
    },
    onSuccess: () => {
      refreshReviewDueCount(queryClient);
      queryClient.invalidateQueries({ queryKey: ['dictionary-words'] });
    },
  });
}

export function useBatchAssignCollection() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (params: { wordIds: string[]; collectionId: string | null }) => {
      await apiClient.patch('/dictionary/words/batch', params);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['dictionary-words'] });
    },
  });
}

export function useDictionaryLearnedWordCount() {
  return useQuery<number>({
    queryKey: ['dictionary-word-count', 'learned'],
    queryFn: async () => {
      const { data } = await apiClient.get<PaginatedResponse<DictionaryWord>>('/dictionary/words', {
        params: { limit: 1, onlyLearned: true },
      });
      return data.total;
    },
  });
}

// --- Suggestions ---

export function useTranslationSuggestions(word: string) {
  return useQuery<TranslationSuggestion[]>({
    queryKey: ['dictionary-suggestions', word],
    queryFn: async () => {
      const { data } = await apiClient.get('/dictionary/suggestions', {
        params: { word },
      });
      return data;
    },
    enabled: word.length >= 2,
  });
}

export function useAiTranslation(word: string) {
  return useQuery<{ translations: string[]; sentences: { hr: string; translation: string }[] }>({
    queryKey: ['dictionary-ai-translation', word],
    queryFn: async () => {
      const { data } = await apiClient.get('/dictionary/ai-translation', { params: { word } });
      return data;
    },
    enabled: word.length >= 2,
    staleTime: 5 * 60 * 1000,
  });
}

// --- Collections ---

export function useDictionaryCollections() {
  return useQuery<DictionaryCollection[]>({
    queryKey: ['dictionary-collections'],
    queryFn: async () => {
      const { data } = await apiClient.get('/dictionary/collections');
      return data;
    },
  });
}

export function useCreateCollection() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (params: { name: string; description?: string }) => {
      const { data } = await apiClient.post('/dictionary/collections', params);
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['dictionary-collections'] });
    },
  });
}

export function useUpdateCollection() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (params: { id: string; name?: string; description?: string }) => {
      const { id, ...body } = params;
      const { data } = await apiClient.patch(`/dictionary/collections/${id}`, body);
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['dictionary-collections'] });
    },
  });
}

export function useDeleteCollection() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      await apiClient.delete(`/dictionary/collections/${id}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['dictionary-collections'] });
    },
  });
}

export function useCollectionWords(collectionId: string) {
  return useQuery<PredefinedDictionaryWord[]>({
    queryKey: ['collection-words', collectionId],
    queryFn: async () => {
      const { data } = await apiClient.get(`/dictionary/collections/${collectionId}/words`);
      return data;
    },
  });
}

export function useAddSet() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (params: { collectionId: string; wordIds?: string[] }) => {
      const { data } = await apiClient.post<AddSetResponse>(
        `/dictionary/collections/${params.collectionId}/add-set`,
        { wordIds: params.wordIds },
      );
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['dictionary-words'] });
      queryClient.invalidateQueries({ queryKey: ['dictionary-collections'] });
    },
  });
}

// --- Practice ---

export function useStartDictionaryPractice() {
  return useMutation({
    mutationFn: async (params: StartDictionaryPracticeRequest) => {
      const { data } = await apiClient.post<DictionaryPracticeSessionResponse>(
        '/dictionary/practice/sessions',
        params,
      );
      return data;
    },
  });
}

/**
 * Starts a Speed Quiz from learned words not passed in the current cycle. Separate from
 * `useStartDictionaryPractice`, so a failed quiz start does not set that mutation's error.
 * Invalidates nothing: no cached query contains the cycle state.
 * @returns Mutation with the session and its wrong-option pool, or `cycleExhausted: true`
 */
export function useStartSpeedQuiz() {
  return useMutation({
    mutationFn: async () => {
      const params: StartDictionaryPracticeRequest = { learnedOnly: true };
      const { data } = await apiClient.post<StartSpeedQuizResponse>(
        '/dictionary/practice/sessions',
        params,
      );
      return data;
    },
  });
}

/**
 * Resets the current student's Speed Quiz cycle, so passed words are served again.
 * Invalidates nothing: no cached query contains the cycle state.
 * @returns Mutation without a result
 */
export function useResetSpeedQuizCycle() {
  return useMutation({
    mutationFn: async () => {
      await apiClient.post('/dictionary/practice/speed-quiz/cycle-reset');
    },
  });
}

/**
 * Tells "too few learned words" apart from every other failed Speed Quiz start.
 * @param err - The value a `useStartSpeedQuiz` mutation rejected with
 * @returns True only when the API answered with SPEED_QUIZ_NOT_ENOUGH_WORDS
 */
export function isNotEnoughLearnedWordsError(err: unknown): boolean {
  if (!err || typeof err !== 'object' || !('response' in err)) return false;
  const { response } = err as { response?: { data?: { code?: unknown } | string } };
  const data = response?.data;
  return typeof data === 'object' && data?.code === SPEED_QUIZ_NOT_ENOUGH_WORDS;
}

export function useFinishDictionaryPractice() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (params: { sessionId: string } & FinishDictionaryPracticeRequest) => {
      const { sessionId, ...body } = params;
      const { data } = await apiClient.post<FinishDictionaryPracticeResponse>(
        `/dictionary/practice/sessions/${sessionId}/finish`,
        body,
      );
      return data;
    },
    onSuccess: () => {
      refreshReviewDueCount(queryClient);
      queryClient.invalidateQueries({ queryKey: ['dictionary-words'] });
      queryClient.removeQueries({ queryKey: ['learn-words-preview'] });
    },
  });
}

// --- Revision (FSRS) ---

/**
 * Number of the current student's words that are due for review now. The header marker,
 * VocabularyPage and HomePage share this query, so they show the same count with one request.
 * @returns Query without data for a guest, for whom no request is sent
 */
export function useDictionaryReviewDueCount() {
  const userId = useAppSelector((state) => state.auth.user?.id);
  return useQuery<number>({
    // The id keeps the count of a previous student in this tab away from the next one.
    queryKey: [REVIEW_DUE_COUNT_KEY, userId],
    queryFn: async () => {
      const { data } = await apiClient.get<DictionaryReviewDueCountResponse>(
        '/dictionary/review/due-count',
      );
      return data.dueCount;
    },
    enabled: !!userId,
    staleTime: REVIEW_DUE_COUNT_STALE_TIME,
    // Drop the count at sign-out: a student who signs in again must get a new one.
    gcTime: 0,
    // An idle app sends no requests, so a network reconnect must not cause one.
    refetchOnReconnect: false,
  });
}

/**
 * Requests the due count again when the student opens another page and the known count is more
 * than 5 minutes old or its last request failed. Needed in the header, which stays mounted when
 * the route changes, so TanStack Query does not check the age of the count by itself.
 * @param pathname - Path of the current page
 */
export function useRefreshStaleReviewDueCount(pathname: string): void {
  const queryClient = useQueryClient();
  useEffect(() => {
    queryClient.refetchQueries(
      {
        queryKey: [REVIEW_DUE_COUNT_KEY],
        // Leaves out guests, whose query is disabled.
        type: 'active',
        predicate: (query) => query.isStaleByTime(REVIEW_DUE_COUNT_STALE_TIME),
      },
      // Join a request that is already running, for example one started by the new page.
      { cancelRefetch: false },
    );
  }, [queryClient, pathname]);
}

export function useStartDictionaryReview() {
  return useMutation({
    mutationFn: async (params: StartDictionaryReviewRequest) => {
      const { data } = await apiClient.post<DictionaryReviewSessionResponse>(
        '/dictionary/review/sessions',
        params,
      );
      return data;
    },
  });
}

export function useFinishDictionaryReview() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (params: { sessionId: string } & FinishDictionaryReviewRequest) => {
      const { sessionId, ...body } = params;
      const { data } = await apiClient.post<FinishDictionaryReviewResponse>(
        `/dictionary/review/sessions/${sessionId}/finish`,
        body,
      );
      return data;
    },
    onSuccess: () => {
      refreshReviewDueCount(queryClient);
      queryClient.invalidateQueries({ queryKey: ['dictionary-words'] });
    },
  });
}

export function useLearnWordsPreview(
  params: { count: number; filter: string; collectionId?: string },
  enabled: boolean,
) {
  return useQuery<DictionaryWord[]>({
    queryKey: ['learn-words-preview', params],
    queryFn: async () => {
      const { data } = await apiClient.get<PaginatedResponse<DictionaryWord>>('/dictionary/words', {
        params: {
          limit: params.count,
          sort: params.filter,
          collectionId: params.collectionId,
          excludeLearned: true,
        },
      });
      return data.items;
    },
    enabled,
  });
}
