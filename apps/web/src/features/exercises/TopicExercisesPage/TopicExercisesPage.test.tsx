import { QueryClient } from '@tanstack/react-query';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Link, Route, Routes } from 'react-router-dom';
import { ExerciseType, type TopicProgress } from '@cro/shared';

import { apiClient } from '@/api/client';

import { renderWithProviders } from '../../../test-utils/renderWithProviders';
import { TopicExercisesPage } from './TopicExercisesPage';

jest.mock('@/api/client', () => ({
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

function topic(exerciseTypes: ExerciseType[]) {
  return {
    id: 't1',
    nameHr: 'Imenice',
    nameRu: 'Существительные',
    nameUk: 'Іменники',
    nameEn: 'Nouns',
    sortOrder: 0,
    isActive: true,
    exerciseTypes,
    rulesHtmlHr: null,
    rulesHtmlRu: null,
    rulesHtmlUk: null,
    rulesHtmlEn: null,
  };
}

function progress(entries: [ExerciseType, number, number][]): TopicProgress {
  const exerciseTypes = entries.map(([exerciseType, done, total]) => ({
    exerciseType,
    done,
    total,
    percent: total > 0 ? Math.floor((done * 100) / total) : 0,
  }));
  const counted = exerciseTypes.filter((e) => e.total > 0);
  const done = counted.reduce((sum, e) => sum + e.done, 0);
  const total = counted.reduce((sum, e) => sum + e.total, 0);
  return {
    topicId: 't1',
    done,
    total,
    percent: total > 0 ? Math.floor((done * 100) / total) : 0,
    exerciseTypes,
  };
}

function SessionStub() {
  return (
    <div>
      <p>session page</p>
      <Link to="/exercises/t1">back to topic</Link>
    </div>
  );
}

function renderPage(queryClient?: QueryClient) {
  return renderWithProviders(
    <Routes>
      <Route path="/exercises/:topicId" element={<TopicExercisesPage />} />
      <Route path="/exercises/session/:sessionId" element={<SessionStub />} />
    </Routes>,
    { auth: { loading: false, user } } as never,
    { initialEntries: ['/exercises/t1'], queryClient },
  );
}

function mockGet(handlers: Record<string, () => unknown>) {
  mockedApiClient.get.mockImplementation(async (url: string) => {
    const handler = handlers[url];
    if (!handler) throw new Error(`unexpected GET ${url}`);
    return { data: await handler() };
  });
}

describe('TopicExercisesPage progress', () => {
  beforeEach(() => {
    mockedApiClient.get.mockReset();
    mockedApiClient.post.mockReset();
  });

  it('shows percent, count and progressbar per type; 0% for unstarted; none for 0 items', async () => {
    mockGet({
      '/content/topics/t1': () =>
        topic([ExerciseType.FLASHCARDS, ExerciseType.TYPE_THE_ANSWER, ExerciseType.FILL_IN_BLANK]),
      '/exercises/progress/t1': () =>
        progress([
          [ExerciseType.FLASHCARDS, 50, 100],
          [ExerciseType.TYPE_THE_ANSWER, 0, 40],
          [ExerciseType.FILL_IN_BLANK, 0, 0],
        ]),
    });

    renderPage();

    const flashcards = await screen.findByRole('progressbar', { name: 'Progress: Flashcards' });
    expect(flashcards).toHaveAttribute('aria-valuenow', '50');
    expect(screen.getByText('50%')).toBeInTheDocument();
    expect(screen.getByText('50 / 100')).toBeInTheDocument();

    expect(screen.getByRole('progressbar', { name: 'Progress: Type the Answer' })).toHaveAttribute(
      'aria-valuenow',
      '0',
    );
    expect(screen.getByText('0%')).toBeInTheDocument();
    expect(screen.getByText('0 / 40')).toBeInTheDocument();

    expect(screen.getByText('Fill in the Blank')).toBeInTheDocument();
    expect(
      screen.queryByRole('progressbar', { name: 'Progress: Fill in the Blank' }),
    ).not.toBeInTheDocument();
    expect(screen.getAllByRole('progressbar')).toHaveLength(2);
  });

  it('still creates a session and navigates when Start is clicked', async () => {
    mockGet({
      '/content/topics/t1': () => topic([ExerciseType.FLASHCARDS]),
      '/exercises/progress/t1': () => progress([[ExerciseType.FLASHCARDS, 1, 10]]),
    });
    mockedApiClient.post.mockResolvedValue({
      data: {
        cycleExhausted: false,
        session: {
          id: 's1',
          exerciseType: 'FLASHCARDS',
          topicId: 't1',
          status: 'IN_PROGRESS',
          totalQuestions: 1,
          rulesHtmlHr: null,
          rulesHtmlRu: null,
          rulesHtmlUk: null,
          rulesHtmlEn: null,
          items: [],
        },
      },
    });
    const userEv = userEvent.setup();

    renderPage();
    await userEv.click(await screen.findByRole('button', { name: 'Start' }));

    expect(mockedApiClient.post).toHaveBeenCalledWith('/exercises/sessions', {
      topicId: 't1',
      exerciseType: 'FLASHCARDS',
    });
    expect(await screen.findByText('session page')).toBeInTheDocument();
  });

  it('renders the cards and Start without progress when the progress request fails', async () => {
    mockGet({
      '/content/topics/t1': () => topic([ExerciseType.FLASHCARDS, ExerciseType.TYPE_THE_ANSWER]),
      '/exercises/progress/t1': () => {
        throw new Error('network error');
      },
    });

    renderPage();

    expect(await screen.findByText('Flashcards')).toBeInTheDocument();
    expect(screen.getByText('Type the Answer')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Start' })).toHaveLength(2);
    await waitFor(() => expect(mockedApiClient.get).toHaveBeenCalledWith('/exercises/progress/t1'));
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('after reset and back, the type shows 0% and 0 / N while the other type keeps its value', async () => {
    let resetDone = false;
    mockGet({
      '/content/topics/t1': () => topic([ExerciseType.FLASHCARDS, ExerciseType.TYPE_THE_ANSWER]),
      '/exercises/progress/t1': () =>
        progress([
          [ExerciseType.FLASHCARDS, resetDone ? 0 : 10, 10],
          [ExerciseType.TYPE_THE_ANSWER, 3, 4],
        ]),
    });
    mockedApiClient.post.mockImplementation(async (url: string) => {
      if (url === '/exercises/cycle-reset') {
        resetDone = true;
        return { data: {} };
      }
      if (!resetDone) return { data: { cycleExhausted: true, session: null } };
      return {
        data: {
          cycleExhausted: false,
          session: {
            id: 's1',
            exerciseType: 'FLASHCARDS',
            topicId: 't1',
            status: 'IN_PROGRESS',
            totalQuestions: 10,
            rulesHtmlHr: null,
            rulesHtmlRu: null,
            rulesHtmlUk: null,
            rulesHtmlEn: null,
            items: [],
          },
        },
      };
    });
    // Production staleTime, so only the invalidation can refresh the cached progress.
    const queryClient = new QueryClient({
      defaultOptions: { queries: { staleTime: 5 * 60 * 1000, retry: false } },
    });
    const userEv = userEvent.setup();

    renderPage(queryClient);

    const flashcardsBar = await screen.findByRole('progressbar', { name: 'Progress: Flashcards' });
    expect(flashcardsBar).toHaveAttribute('aria-valuenow', '100');
    expect(screen.getByText('10 / 10')).toBeInTheDocument();

    const [flashcardsStart] = screen.getAllByRole('button', { name: 'Start' });
    await userEv.click(flashcardsStart);
    const dialog = await screen.findByRole('alertdialog');
    await userEv.click(within(dialog).getByRole('button', { name: 'Reset & Start Again' }));

    expect(await screen.findByText('session page')).toBeInTheDocument();
    expect(mockedApiClient.post).toHaveBeenCalledWith('/exercises/cycle-reset', {
      topicId: 't1',
      exerciseType: 'FLASHCARDS',
    });

    await userEv.click(screen.getByRole('link', { name: 'back to topic' }));

    await waitFor(() =>
      expect(screen.getByRole('progressbar', { name: 'Progress: Flashcards' })).toHaveAttribute(
        'aria-valuenow',
        '0',
      ),
    );
    expect(screen.getByText('0 / 10')).toBeInTheDocument();
    expect(screen.getByRole('progressbar', { name: 'Progress: Type the Answer' })).toHaveAttribute(
      'aria-valuenow',
      '75',
    );
    expect(screen.getByText('3 / 4')).toBeInTheDocument();
  });
});
