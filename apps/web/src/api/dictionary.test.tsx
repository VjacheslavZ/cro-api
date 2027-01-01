import type { ReactNode } from 'react';
import { configureStore } from '@reduxjs/toolkit';
import { QueryClient, QueryClientProvider, onlineManager } from '@tanstack/react-query';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { Provider } from 'react-redux';
import { SPEED_QUIZ_NOT_ENOUGH_WORDS } from '@cro/shared';

import { authReducer, clearAuth, setUser, type UserProfile } from '@/store/auth.slice';
import { preferencesReducer } from '@/store/preferences.slice';

import { apiClient } from './client';
import {
  isNotEnoughLearnedWordsError,
  useDictionaryReviewDueCount,
  useFinishDictionaryPractice,
  useResetSpeedQuizCycle,
  useStartSpeedQuiz,
} from './dictionary';

jest.mock('./client', () => ({
  apiClient: { get: jest.fn(), post: jest.fn() },
}));

const mockedApiClient = apiClient as unknown as Record<'get' | 'post', jest.Mock>;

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

const STUDENT_A: UserProfile = {
  id: 'student-a',
  email: 'a@b.com',
  name: 'Ana Horvat',
  avatarUrl: null,
  role: 'STUDENT',
  nativeLanguage: 'EN',
  theme: 'SYSTEM',
  xpTotal: 0,
  currentStreak: 0,
};
const STUDENT_B: UserProfile = { ...STUDENT_A, id: 'student-b', email: 'b@b.com' };

const dueCountKey = (user: UserProfile) => ['dictionary-review-due-count', user.id];

/** Lets promise callbacks and the zero-delay timers TanStack Query notifies with run. */
async function flush() {
  await act(async () => {
    for (let i = 0; i < 3; i += 1) {
      await new Promise((resolve) => {
        setTimeout(resolve, 0);
      });
    }
  });
}

describe('due count', () => {
  interface PendingRequest {
    answer: (dueCount: number) => Promise<void>;
    fail: () => Promise<void>;
  }

  /** Every due-count request sent so far; each one waits until the test settles it. */
  let requests: PendingRequest[] = [];

  beforeEach(() => {
    requests = [];
    mockedApiClient.get.mockReset().mockImplementation(
      () =>
        new Promise((resolve, reject) => {
          requests.push({
            answer: async (dueCount) => {
              resolve({ data: { dueCount } });
              await flush();
            },
            fail: async () => {
              reject(new Error('Network Error'));
              await flush();
            },
          });
        }),
    );
  });

  afterEach(() => {
    cleanup();
    onlineManager.setOnline(true);
  });

  function renderDueCount(user: UserProfile | null) {
    const store = configureStore({
      reducer: { auth: authReducer, preferences: preferencesReducer },
      preloadedState: { auth: { user, loading: false } },
    });
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    /** Every value the hook has returned, to catch a count that is shown only briefly. */
    const shown: (number | undefined)[] = [];
    const view = renderHook(
      () => {
        const { data } = useDictionaryReviewDueCount();
        shown.push(data);
        return data;
      },
      {
        wrapper: ({ children }: { children: ReactNode }) => (
          <Provider store={store}>
            <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
          </Provider>
        ),
      },
    );
    return {
      ...view,
      queryClient,
      shown,
      signIn: (next: UserProfile) => act(() => store.dispatch(setUser(next))),
      signOut: () => act(() => store.dispatch(clearAuth())),
      /** Makes the known count of student A older than the 5 minutes it stays fresh. */
      age: (dueCount: number) =>
        act(() => {
          queryClient.setQueryData(dueCountKey(STUDENT_A), dueCount, {
            updatedAt: Date.now() - 5 * 60 * 1000 - 1000,
          });
        }),
    };
  }

  const returnToTab = () => act(() => window.dispatchEvent(new Event('visibilitychange')));

  it('sends no request for a guest', async () => {
    const { result, signIn } = renderDueCount(null);

    await flush();
    expect(requests).toHaveLength(0);
    expect(result.current).toBeUndefined();

    signIn(STUDENT_A);
    await waitFor(() => expect(requests).toHaveLength(1));
    expect(mockedApiClient.get).toHaveBeenCalledWith('/dictionary/review/due-count');
  });

  it('a late answer for student A is never shown to student B', async () => {
    const { result, shown, signIn, signOut } = renderDueCount(STUDENT_A);
    await waitFor(() => expect(requests).toHaveLength(1));

    signOut();
    signIn(STUDENT_B);
    await waitFor(() => expect(requests).toHaveLength(2));
    await requests[0].answer(7);
    expect(result.current).toBeUndefined();

    await requests[1].answer(2);
    await waitFor(() => expect(result.current).toBe(2));
    expect(shown).not.toContain(7);
  });

  it('requests again when a student signs in again in the same tab', async () => {
    const { result, queryClient, signIn, signOut } = renderDueCount(STUDENT_A);
    await waitFor(() => expect(requests).toHaveLength(1));
    await requests[0].answer(3);
    await waitFor(() => expect(result.current).toBe(3));

    signOut();
    expect(result.current).toBeUndefined();
    await waitFor(() => expect(queryClient.getQueryState(dueCountKey(STUDENT_A))).toBeUndefined());

    signIn(STUDENT_A);
    await waitFor(() => expect(requests).toHaveLength(2));
    expect(result.current).toBeUndefined();
    await requests[1].answer(1);
    await waitFor(() => expect(result.current).toBe(1));
  });

  it('does not refetch on reconnect', async () => {
    const { result, age } = renderDueCount(STUDENT_A);
    await waitFor(() => expect(requests).toHaveLength(1));
    await requests[0].answer(3);
    await waitFor(() => expect(result.current).toBe(3));
    age(3);

    act(() => onlineManager.setOnline(false));
    act(() => onlineManager.setOnline(true));
    await flush();
    expect(requests).toHaveLength(1);

    // The same old count is requested when the student returns to the tab.
    returnToTab();
    await waitFor(() => expect(requests).toHaveLength(2));
  });
});
