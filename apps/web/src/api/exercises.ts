import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ExerciseItem, FinishSessionResponse, TopicProgress } from '@cro/shared';

import { apiClient } from './client';

export interface CreateSessionResponse {
  cycleExhausted: boolean;
  session: {
    id: string;
    exerciseType: string;
    topicId: string;
    status: string;
    totalQuestions: number;
    rulesHtmlHr: string | null;
    rulesHtmlRu: string | null;
    rulesHtmlUk: string | null;
    rulesHtmlEn: string | null;
    items: ExerciseItem[];
  } | null;
}

export function useCreateSession() {
  return useMutation({
    mutationFn: async (params: { topicId: string; exerciseType: string }) => {
      const { data } = await apiClient.post<CreateSessionResponse>('/exercises/sessions', params);
      return data;
    },
  });
}

/** Query key prefix of every grammar progress query; invalidate it to refresh them all. */
const GRAMMAR_PROGRESS_KEY = ['grammar-progress'] as const;

/**
 * Current-cycle progress of the signed-in student for every active grammar topic
 * (`GET /exercises/progress`), one request for the whole topic list.
 */
export function useGrammarProgress() {
  return useQuery<TopicProgress[]>({
    queryKey: GRAMMAR_PROGRESS_KEY,
    queryFn: async () => {
      const { data } = await apiClient.get<TopicProgress[]>('/exercises/progress');
      return data;
    },
  });
}

/**
 * Current-cycle progress of the signed-in student for one grammar topic
 * (`GET /exercises/progress/:topicId`), per exercise type. Disabled without a topic id.
 */
export function useTopicGrammarProgress(topicId: string | undefined) {
  return useQuery<TopicProgress>({
    queryKey: [...GRAMMAR_PROGRESS_KEY, topicId],
    queryFn: async () => {
      const { data } = await apiClient.get<TopicProgress>(`/exercises/progress/${topicId}`);
      return data;
    },
    enabled: !!topicId,
  });
}

/** Finishes a grammar session; on success marks every grammar progress query stale. */
export function useFinishSession() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (params: {
      sessionId: string;
      answers: { itemId: string; givenAnswer: string; isCorrect: boolean }[];
    }) => {
      const { data } = await apiClient.post<FinishSessionResponse>(
        `/exercises/sessions/${params.sessionId}/finish`,
        { answers: params.answers },
      );
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: GRAMMAR_PROGRESS_KEY });
    },
  });
}

/** Starts a new cycle for a topic + exercise type; on success marks every grammar progress query stale. */
export function useResetCycle() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (params: { topicId: string; exerciseType: string }) => {
      const { data } = await apiClient.post('/exercises/cycle-reset', params);
      return data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: GRAMMAR_PROGRESS_KEY });
    },
  });
}
