import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';

import { apiClient } from './client';
import {
  useFinishSession,
  useGrammarProgress,
  useResetCycle,
  useTopicGrammarProgress,
} from './exercises';

jest.mock('./client', () => ({
  apiClient: { get: jest.fn(), post: jest.fn() },
}));

const mockedApiClient = apiClient as unknown as { get: jest.Mock; post: jest.Mock };

function createClient() {
  // Same staleTime as production (api/query-client.ts), so only invalidation can refresh data.
  return new QueryClient({
    defaultOptions: { queries: { staleTime: 5 * 60 * 1000, retry: false } },
  });
}

function wrapperFor(client: QueryClient) {
  return function Wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  };
}

function seed(client: QueryClient) {
  client.setQueryData(['grammar-progress'], []);
  client.setQueryData(['grammar-progress', 't1'], { topicId: 't1' });
  client.setQueryData(['topics'], []);
  client.setQueryData(['topic', 't1'], { id: 't1' });
}

function isInvalidated(client: QueryClient, key: unknown[]) {
  return client.getQueryState(key)?.isInvalidated ?? false;
}

describe('grammar progress queries', () => {
  beforeEach(() => {
    mockedApiClient.get.mockReset();
    mockedApiClient.post.mockReset();
  });

  it('useGrammarProgress calls GET /exercises/progress', async () => {
    mockedApiClient.get.mockResolvedValue({ data: [{ topicId: 't1' }] });
    const client = createClient();

    const { result } = renderHook(() => useGrammarProgress(), { wrapper: wrapperFor(client) });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(mockedApiClient.get).toHaveBeenCalledWith('/exercises/progress');
    expect(result.current.data).toEqual([{ topicId: 't1' }]);
  });

  it('useTopicGrammarProgress calls GET /exercises/progress/:topicId', async () => {
    mockedApiClient.get.mockResolvedValue({ data: { topicId: 't1' } });
    const client = createClient();

    const { result } = renderHook(() => useTopicGrammarProgress('t1'), {
      wrapper: wrapperFor(client),
    });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(mockedApiClient.get).toHaveBeenCalledWith('/exercises/progress/t1');
  });

  it('useTopicGrammarProgress does not fetch without a topic id', () => {
    const client = createClient();

    renderHook(() => useTopicGrammarProgress(undefined), { wrapper: wrapperFor(client) });

    expect(mockedApiClient.get).not.toHaveBeenCalled();
  });
});

describe('progress invalidation', () => {
  beforeEach(() => {
    mockedApiClient.get.mockReset();
    mockedApiClient.post.mockReset();
  });

  it('finish invalidates grammar-progress keys but not topic keys', async () => {
    mockedApiClient.post.mockResolvedValue({ data: { sessionId: 's1' } });
    const client = createClient();
    seed(client);

    const { result } = renderHook(() => useFinishSession(), { wrapper: wrapperFor(client) });
    await act(async () => {
      await result.current.mutateAsync({ sessionId: 's1', answers: [] });
    });

    expect(isInvalidated(client, ['grammar-progress'])).toBe(true);
    expect(isInvalidated(client, ['grammar-progress', 't1'])).toBe(true);
    expect(isInvalidated(client, ['topics'])).toBe(false);
    expect(isInvalidated(client, ['topic', 't1'])).toBe(false);
  });

  it('reset invalidates grammar-progress keys but not topic keys', async () => {
    mockedApiClient.post.mockResolvedValue({ data: {} });
    const client = createClient();
    seed(client);

    const { result } = renderHook(() => useResetCycle(), { wrapper: wrapperFor(client) });
    await act(async () => {
      await result.current.mutateAsync({ topicId: 't1', exerciseType: 'FLASHCARDS' });
    });

    expect(mockedApiClient.post).toHaveBeenCalledWith('/exercises/cycle-reset', {
      topicId: 't1',
      exerciseType: 'FLASHCARDS',
    });
    expect(isInvalidated(client, ['grammar-progress'])).toBe(true);
    expect(isInvalidated(client, ['grammar-progress', 't1'])).toBe(true);
    expect(isInvalidated(client, ['topics'])).toBe(false);
    expect(isInvalidated(client, ['topic', 't1'])).toBe(false);
  });

  it('a rejected finish invalidates nothing', async () => {
    mockedApiClient.post.mockRejectedValue(new Error('network error'));
    const client = createClient();
    seed(client);

    const { result } = renderHook(() => useFinishSession(), { wrapper: wrapperFor(client) });
    await act(async () => {
      await result.current.mutateAsync({ sessionId: 's1', answers: [] }).catch(() => undefined);
    });

    expect(isInvalidated(client, ['grammar-progress'])).toBe(false);
    expect(isInvalidated(client, ['grammar-progress', 't1'])).toBe(false);
  });
});
