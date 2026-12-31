import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react';
import { SPEED_QUIZ_NOT_ENOUGH_WORDS } from '@cro/shared';

import { apiClient } from './client';
import {
  isNotEnoughLearnedWordsError,
  useFinishDictionaryPractice,
  useResetSpeedQuizCycle,
  useStartSpeedQuiz,
} from './dictionary';

jest.mock('./client', () => ({
  apiClient: { get: jest.fn(), post: jest.fn() },
}));

const mockedApiClient = apiClient as unknown as { post: jest.Mock };

function Wrapper({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>;
}

describe('Speed Quiz hooks', () => {
  beforeEach(() => {
    mockedApiClient.post.mockReset();
  });

  it('useStartSpeedQuiz starts a session from learned words and returns the response', async () => {
    mockedApiClient.post.mockResolvedValue({ data: { cycleExhausted: true } });
    const { result } = renderHook(() => useStartSpeedQuiz(), { wrapper: Wrapper });

    let response: unknown;
    await act(async () => {
      response = await result.current.mutateAsync();
    });

    expect(mockedApiClient.post).toHaveBeenCalledWith('/dictionary/practice/sessions', {
      learnedOnly: true,
    });
    expect(response).toEqual({ cycleExhausted: true });
  });

  it('useResetSpeedQuizCycle posts to the reset endpoint without a body', async () => {
    mockedApiClient.post.mockResolvedValue({ data: '' });
    const { result } = renderHook(() => useResetSpeedQuizCycle(), { wrapper: Wrapper });

    await act(async () => {
      await result.current.mutateAsync();
    });

    expect(mockedApiClient.post.mock.calls).toEqual([
      ['/dictionary/practice/speed-quiz/cycle-reset'],
    ]);
  });
});

describe('useFinishDictionaryPractice', () => {
  it('marks the cached My Dictionary lists as outdated, so they are refetched', async () => {
    mockedApiClient.post.mockReset().mockResolvedValue({ data: { sessionId: 's1' } });
    const queryClient = new QueryClient();
    const wordsKey = ['dictionary-words', { sort: 'word' }];
    const otherKey = ['dictionary-collections'];
    queryClient.setQueryData(wordsKey, { pages: [], pageParams: [] });
    queryClient.setQueryData(otherKey, []);
    const { result } = renderHook(() => useFinishDictionaryPractice(), {
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
      ),
    });
    expect(queryClient.getQueryState(wordsKey)?.isInvalidated).toBe(false);

    await act(async () => {
      await result.current.mutateAsync({ sessionId: 's1', answers: [], exerciseType: 'matching' });
    });

    expect(queryClient.getQueryState(wordsKey)?.isInvalidated).toBe(true);
    expect(queryClient.getQueryState(otherKey)?.isInvalidated).toBe(false);
  });
});

describe('isNotEnoughLearnedWordsError', () => {
  it('is true for a response with the code', () => {
    expect(
      isNotEnoughLearnedWordsError({
        response: { status: 404, data: { code: SPEED_QUIZ_NOT_ENOUGH_WORDS } },
      }),
    ).toBe(true);
  });

  it.each([
    ['a 404 without the code', { response: { status: 404, data: { message: 'Not Found' } } }],
    ['a 404 with a text body', { response: { status: 404, data: 'Not Found' } }],
    ['a 500', { response: { status: 500, data: { message: 'Internal server error' } } }],
    ['a response without a body', { response: { status: 502 } }],
    ['a network error', new Error('Network Error')],
    ['undefined', undefined],
    ['null', null],
  ])('is false for %s', (_label, error) => {
    expect(isNotEnoughLearnedWordsError(error)).toBe(false);
  });
});
