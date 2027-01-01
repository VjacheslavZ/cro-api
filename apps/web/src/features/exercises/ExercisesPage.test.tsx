import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, screen, waitFor, within } from '@testing-library/react';
import { ExerciseType, type TopicProgress } from '@cro/shared';

import { apiClient } from '../../api/client';
import { useFinishSession, useResetCycle } from '../../api/exercises';
import { cardSequence } from '../../test-utils/cardSequence';
import { renderWithProviders } from '../../test-utils/renderWithProviders';
import { ExercisesPage } from './ExercisesPage';

jest.mock('../../api/client', () => ({
  apiClient: { get: jest.fn(), post: jest.fn() },
}));

const mockedApiClient = apiClient as unknown as { get: jest.Mock; post: jest.Mock };

const user = {
  id: 'user1',
  email: 'a@b.com',
  name: 'A',
  avatarUrl: null,
  role: 'STUDENT',
  nativeLanguage: 'EN',
  theme: 'SYSTEM',
  xpTotal: 0,
  currentStreak: 0,
};

function topic(id: string, nameEn: string, exerciseTypes: ExerciseType[]) {
  return {
    id,
    nameHr: nameEn,
    nameRu: nameEn,
    nameUk: nameEn,
    nameEn,
    sortOrder: 0,
    isActive: true,
    exerciseTypes,
    rulesHtmlHr: null,
    rulesHtmlRu: null,
    rulesHtmlUk: null,
    rulesHtmlEn: null,
  };
}

function topicProgress(topicId: string, done: number, total: number): TopicProgress {
  return {
    topicId,
    done,
    total,
    percent: total > 0 ? Math.floor((done * 100) / total) : 0,
    exerciseTypes: [],
  };
}

const TOPICS = [
  topic('a', 'Topic A', [ExerciseType.FLASHCARDS, ExerciseType.TYPE_THE_ANSWER]),
  topic('b', 'Topic B', [ExerciseType.FILL_IN_BLANK]),
  topic('c', 'Topic C', [ExerciseType.FLASHCARDS]),
];

function mockGet(progress: () => TopicProgress[]) {
  mockedApiClient.get.mockImplementation(async (url: string) => {
    if (url === '/content/topics') return { data: TOPICS };
    if (url === '/exercises/progress') return { data: progress() };
    throw new Error(`unexpected GET ${url}`);
  });
}

function productionLikeClient() {
  return new QueryClient({
    defaultOptions: { queries: { staleTime: 5 * 60 * 1000, retry: false } },
  });
}

function renderPage(queryClient?: QueryClient) {
  return renderWithProviders(<ExercisesPage />, { auth: { loading: false, user } } as never, {
    queryClient,
  });
}

function card(name: string) {
  return screen.getByRole('link', { name: new RegExp(name) });
}

describe('ExercisesPage progress', () => {
  beforeEach(() => {
    mockedApiClient.get.mockReset();
    mockedApiClient.post.mockReset();
  });

  it('shows the aggregate on each topic card; badges and links unchanged', async () => {
    mockGet(() => [
      topicProgress('a', 30, 100),
      topicProgress('b', 0, 25),
      topicProgress('c', 0, 0),
    ]);

    renderPage();

    const barA = await screen.findByRole('progressbar', { name: 'Topic progress: Topic A' });
    expect(barA).toHaveAttribute('aria-valuenow', '30');
    const cardA = card('Topic A');
    expect(within(cardA).getByText('30%')).toBeInTheDocument();
    expect(within(cardA).getByText('30 / 100')).toBeInTheDocument();
    expect(within(cardA).getByText('Flashcards')).toBeInTheDocument();
    expect(within(cardA).getByText('Type the Answer')).toBeInTheDocument();
    expect(cardA).toHaveAttribute('href', '/exercises/a');

    const cardB = card('Topic B');
    expect(within(cardB).getByRole('progressbar')).toHaveAttribute('aria-valuenow', '0');
    expect(within(cardB).getByText('0%')).toBeInTheDocument();
    expect(within(cardB).getByText('0 / 25')).toBeInTheDocument();
    expect(within(cardB).getByText('Fill in the Blank')).toBeInTheDocument();
    expect(cardB).toHaveAttribute('href', '/exercises/b');

    const cardC = card('Topic C');
    expect(within(cardC).queryByRole('progressbar')).not.toBeInTheDocument();
    expect(within(cardC).getByText('Flashcards')).toBeInTheDocument();
    expect(cardC).toHaveAttribute('href', '/exercises/c');
  });

  it('renders topics without progress when the progress request fails', async () => {
    mockGet(() => {
      throw new Error('network error');
    });

    const { queryClient } = renderPage();

    expect(await screen.findByRole('link', { name: /Topic A/ })).toBeInTheDocument();
    expect(card('Topic B')).toBeInTheDocument();
    expect(card('Topic C')).toBeInTheDocument();
    await waitFor(() =>
      expect(queryClient.getQueryState(['grammar-progress'])?.status).toBe('error'),
    );
    expect(mockedApiClient.get).toHaveBeenCalledWith('/exercises/progress');
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
  });

  it('shows the updated count after a finished session without a reload', async () => {
    let done = 5;
    mockGet(() => [topicProgress('a', done, 10)]);
    mockedApiClient.post.mockResolvedValue({ data: { sessionId: 's1' } });
    const queryClient = productionLikeClient();

    const first = renderPage(queryClient);
    expect(await screen.findByText('5 / 10')).toBeInTheDocument();
    first.unmount();

    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    );
    const { result } = renderHook(() => useFinishSession(), { wrapper });
    done = 7;
    await act(async () => {
      await result.current.mutateAsync({ sessionId: 's1', answers: [] });
    });

    renderPage(queryClient);

    expect(await screen.findByText('7 / 10')).toBeInTheDocument();
    expect(screen.getByText('70%')).toBeInTheDocument();
  });

  it('drops the aggregate by the reset type share and keeps other topics', async () => {
    let doneA = 30;
    mockGet(() => [topicProgress('a', doneA, 100), topicProgress('b', 5, 25)]);
    mockedApiClient.post.mockResolvedValue({ data: {} });
    const queryClient = productionLikeClient();

    const first = renderPage(queryClient);
    expect(await screen.findByText('30 / 100')).toBeInTheDocument();
    first.unmount();

    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    );
    const { result } = renderHook(() => useResetCycle(), { wrapper });
    // The reset type had 20 of topic A's 30 done items.
    doneA = 10;
    await act(async () => {
      await result.current.mutateAsync({ topicId: 'a', exerciseType: 'FLASHCARDS' });
    });

    renderPage(queryClient);

    expect(await screen.findByText('10 / 100')).toBeInTheDocument();
    expect(within(card('Topic A')).getByText('10%')).toBeInTheDocument();
    expect(within(card('Topic B')).getByText('5 / 25')).toBeInTheDocument();
    expect(within(card('Topic B')).getByText('20%')).toBeInTheDocument();
  });
});

describe('ExercisesPage sort order groups', () => {
  const NAMES = ['Topic A', 'Topic B', 'Topic C', 'Topic D'];

  function mockTopics(sortOrders: number[]) {
    const topics = sortOrders.map((sortOrder, i) => ({
      ...topic(`t${i}`, NAMES[i], [ExerciseType.FLASHCARDS]),
      sortOrder,
    }));
    mockedApiClient.get.mockImplementation(async (url: string) => ({
      data: url === '/content/topics' ? topics : [],
    }));
  }

  /** The cards and dividers of the loaded page, in DOM order. */
  async function pageSequence() {
    const firstCard = await screen.findByRole('link', { name: /Topic A/ });
    return cardSequence(firstCard.parentElement!, NAMES);
  }

  beforeEach(() => {
    mockedApiClient.get.mockReset();
  });

  it('divides topics with sort orders 1, 1, 2, 5 after the second and the third card', async () => {
    mockTopics([1, 1, 2, 5]);

    renderPage();

    expect(await pageSequence()).toEqual(['Topic A', 'Topic B', '|', 'Topic C', '|', 'Topic D']);
    expect(screen.getAllByRole('separator')).toHaveLength(2);
  });

  it.each([
    ['all topics have the same sort order', [4, 4, 4], ['Topic A', 'Topic B', 'Topic C']],
    ['there is only one topic', [4], ['Topic A']],
  ])('has no divider when %s', async (_case, sortOrders, expected) => {
    mockTopics(sortOrders);

    renderPage();

    expect(await pageSequence()).toEqual(expected);
    expect(screen.queryByRole('separator')).not.toBeInTheDocument();
  });

  it('has no divider in the loading, error and empty states', async () => {
    mockedApiClient.get.mockImplementation(() => new Promise(() => {}));
    const loading = renderPage();
    expect(loading.container.querySelectorAll('[data-slot="skeleton"]').length).toBeGreaterThan(0);
    expect(screen.queryByRole('separator')).not.toBeInTheDocument();
    loading.unmount();

    mockedApiClient.get.mockRejectedValue(new Error('network error'));
    const failed = renderPage();
    expect(await screen.findByRole('button', { name: 'Retry' })).toBeInTheDocument();
    expect(screen.queryByRole('separator')).not.toBeInTheDocument();
    failed.unmount();

    mockTopics([]);
    renderPage();
    expect(await screen.findByText('No topics available')).toBeInTheDocument();
    expect(screen.queryByRole('separator')).not.toBeInTheDocument();
  });

  it('does not show sort order numbers', async () => {
    mockTopics([701, 802]);

    const { container } = renderPage();

    expect(await pageSequence()).toEqual(['Topic A', '|', 'Topic B']);
    expect(container.innerHTML).not.toMatch(/701|802/);
  });
});
