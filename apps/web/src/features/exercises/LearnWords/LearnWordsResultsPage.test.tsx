import type { ReactNode } from 'react';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  BrowserRouter,
  MemoryRouter,
  Route,
  Routes,
  useLocation,
  useNavigate,
} from 'react-router-dom';
import type { FinishDictionaryPracticeResponse, PracticeWordProgress } from '@cro/shared';

import i18n from '../../../i18n';
import { apiClient } from '../../../api/client';
import { fetchMe } from '../../../api/auth';
import { AuthGuard } from '../../../app/guards';
import type { UserProfile } from '../../../store/auth.slice';
import { renderWithProviders } from '../../../test-utils/renderWithProviders';
import { LearnWordsResultsPage } from './LearnWordsResultsPage';

jest.mock('../../../api/client', () => ({ apiClient: { get: jest.fn() } }));

jest.mock('../../../lib/auth-client', () => {
  const session = { data: { user: { id: 'u1' } }, isPending: false };
  return { authClient: { useSession: () => session } };
});

const RESULTS_PATH = '/exercises/vocabulary/learn/results';
const UNAVAILABLE = 'Word progress could not be loaded. You can check it in My Dictionary.';

const voda: PracticeWordProgress = {
  wordId: 'w1',
  wordHr: 'voda',
  translation: 'water',
  progressPercent: 50,
  isLearned: false,
};
const kruh: PracticeWordProgress = {
  wordId: 'w2',
  wordHr: 'kruh',
  translation: 'bread',
  progressPercent: 100,
  isLearned: true,
};
const kava: PracticeWordProgress = {
  wordId: 'w3',
  wordHr: 'kava',
  translation: 'coffee',
  progressPercent: 0,
  isLearned: false,
};

/** The finish responses of the four steps; the last one gets `wordProgress`. */
function results(
  wordProgress?: PracticeWordProgress[],
  earlier?: PracticeWordProgress[],
): FinishDictionaryPracticeResponse[] {
  return [earlier, earlier, earlier, wordProgress].map((progress, i) => ({
    sessionId: `s${i}`,
    correctAnswers: 2,
    totalQuestions: 3,
    xpEarned: 20,
    newXpTotal: 20 * (i + 1),
    currentStreak: 1,
    longestStreak: 1,
    ...(progress ? { wordProgress: progress } : {}),
  }));
}

const FULL_STATE = { allResults: results([voda, kruh, kava]), wordIds: ['w1', 'w2', 'w3'] };

/** Any page other than the results: shows its address and leads back. */
function OtherPage({ children }: { children?: ReactNode }) {
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  return (
    <>
      <p data-testid="location">{`${pathname}${search}`}</p>
      <button type="button" onClick={() => navigate(-1)}>
        Go back
      </button>
      {children}
    </>
  );
}

function OpenResultsButton({ state }: { state: unknown }) {
  const navigate = useNavigate();
  return (
    <button type="button" onClick={() => navigate(RESULTS_PATH, { state })}>
      Open results
    </button>
  );
}

function AppRoutes({ state }: { state?: unknown }) {
  return (
    <Routes>
      <Route path={RESULTS_PATH} element={<LearnWordsResultsPage />} />
      <Route
        path="*"
        element={
          <OtherPage>
            <OpenResultsButton state={state} />
          </OtherPage>
        }
      />
    </Routes>
  );
}

function renderResults(state: unknown) {
  return render(
    <MemoryRouter initialEntries={['/home', { pathname: RESULTS_PATH, state }]} initialIndex={1}>
      <AppRoutes />
    </MemoryRouter>,
  );
}

async function clickButton(name: string) {
  const button = await screen.findByRole('button', { name });
  await waitFor(() => expect(button).toBeEnabled());
  await userEvent.click(button);
}

/** Croatian words of a group in display order, or null when the group is absent. */
function groupWords(name: string): string[] | null {
  const group = screen.queryByRole('region', { name });
  if (!group) return null;
  return within(group)
    .getAllByRole('listitem')
    .map((item) => item.querySelector('p')?.textContent ?? '');
}

function expectScoreAndButtons() {
  expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Learning Session Complete!');
  expect(screen.getByText('Total: 8 / 12')).toBeInTheDocument();
  expect(screen.getByText('+80 XP')).toBeInTheDocument();
  expect(screen.getByText('Current streak: 1 day')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Learn Again' })).toBeEnabled();
  expect(screen.getByRole('button', { name: 'Back to Dictionary' })).toBeEnabled();
}

function expectFullPage() {
  expectScoreAndButtons();
  expect(groupWords('Learned')).toEqual(['kruh']);
  expect(groupWords('In progress')).toEqual(['voda', 'kava']);
  expect(screen.getByText('50%')).toBeInTheDocument();
  expect(screen.getByText('0%')).toBeInTheDocument();
  expect(screen.queryByText(UNAVAILABLE)).not.toBeInTheDocument();
}

function expectOnlyMessage() {
  expect(screen.getByText(UNAVAILABLE)).toBeInTheDocument();
  expect(screen.queryByRole('heading', { level: 2 })).not.toBeInTheDocument();
  expect(screen.queryByRole('listitem')).not.toBeInTheDocument();
  expectScoreAndButtons();
}

describe('LearnWordsResultsPage', () => {
  it('shows everything on the first render, with the groups between the score and the buttons', () => {
    renderResults(FULL_STATE);

    // No waiting: there is no loading phase
    expectFullPage();
    const inOrder = [
      screen.getByText('Total: 8 / 12'),
      screen.getByRole('region', { name: 'Learned' }),
      screen.getByRole('region', { name: 'In progress' }),
      screen.getByRole('button', { name: 'Learn Again' }),
    ];
    for (let i = 1; i < inOrder.length; i += 1) {
      expect(inOrder[i - 1].compareDocumentPosition(inOrder[i])).toBe(
        Node.DOCUMENT_POSITION_FOLLOWING,
      );
    }
  });

  it.each([
    ['Learn Again', undefined, '/exercises/vocabulary/learn'],
    ['Learn Again', 'c1', '/exercises/vocabulary/learn?collectionId=c1'],
    ['Back to Dictionary', undefined, '/dictionary/my'],
    ['Back to Dictionary', 'c1', '/dictionary/my?collectionId=c1'],
  ])('"%s" with collection %s leads to %s', async (name, collectionId, target) => {
    renderResults({ ...FULL_STATE, collectionId });

    await clickButton(name);

    expect(await screen.findByTestId('location')).toHaveTextContent(target);
    expect(screen.getByTestId('location').textContent).toBe(target);
  });

  it('lists the words in the chosen order, not in the response order', () => {
    renderResults({ allResults: results([voda, kruh, kava]), wordIds: ['w3', 'w2', 'w1'] });

    expect(groupWords('In progress')).toEqual(['kava', 'voda']);
  });

  it('keeps the response order when the state has no word order', () => {
    renderResults({ allResults: results([kava, kruh, voda]) });

    expect(groupWords('Learned')).toEqual(['kruh']);
    expect(groupWords('In progress')).toEqual(['kava', 'voda']);
  });

  it('shows only the percent of the last step', () => {
    const allResults = [25, 50, 75, 65].map(
      (progressPercent) => results([{ ...voda, progressPercent }])[3],
    );
    renderResults({ allResults, wordIds: ['w1'] });

    expect(screen.getByText('65%')).toBeInTheDocument();
    expect(screen.getAllByText(/%/)).toHaveLength(1);
  });

  it.each([
    ['is absent', results()],
    ['is empty', results([])],
    ['came only with earlier steps', results(undefined, [voda, kruh, kava])],
  ])('shows the message instead of the groups when the progress %s', async (_label, allResults) => {
    renderResults({ allResults, wordIds: ['w1', 'w2', 'w3'] });

    expectOnlyMessage();

    await clickButton('Back to Dictionary');
    expect(await screen.findByTestId('location')).toHaveTextContent('/dictionary/my');
  });

  it.each([
    ['ru', 'Не удалось загрузить прогресс слов. Его можно посмотреть в словаре.'],
    ['uk', 'Не вдалося завантажити прогрес слів. Його можна переглянути у словнику.'],
  ])('shows the message in the interface language (%s)', async (lng, message) => {
    await i18n.changeLanguage(lng);
    try {
      renderResults({ allResults: results(), wordIds: ['w1'] });

      expect(screen.getByText(message)).toBeInTheDocument();
      expect(screen.queryByText(UNAVAILABLE)).not.toBeInTheDocument();
    } finally {
      await act(() => i18n.changeLanguage('en'));
    }
  });

  it('leaves out a word without progress and shows the others without the message', () => {
    renderResults({ allResults: results([kava, kruh]), wordIds: ['w1', 'w2', 'w3'] });

    expect(groupWords('Learned')).toEqual(['kruh']);
    expect(groupWords('In progress')).toEqual(['kava']);
    expect(screen.queryByText('voda')).not.toBeInTheDocument();
    expect(screen.queryByText(UNAVAILABLE)).not.toBeInTheDocument();
  });

  it.each([
    ['without state', null],
    ['with empty results', { allResults: [], wordIds: [] }],
  ])('redirects to the setup page %s and replaces the history entry', async (_label, state) => {
    renderResults(state);

    // No waiting: the redirect happens on the first render
    expect(screen.getByTestId('location').textContent).toBe('/exercises/vocabulary/learn');

    await clickButton('Go back');
    await waitFor(() => expect(screen.getByTestId('location').textContent).toBe('/home'));
  });

  describe('in the browser history', () => {
    const renderApp = () =>
      render(
        <BrowserRouter>
          <AppRoutes state={FULL_STATE} />
        </BrowserRouter>,
      );

    beforeEach(() => window.history.replaceState(null, '', '/start'));
    afterEach(() => window.history.replaceState(null, '', '/'));

    it('shows the same content after a reload', async () => {
      const app = renderApp();
      await clickButton('Open results');
      await screen.findByRole('heading', { level: 1 });
      expectFullPage();

      app.unmount();
      renderApp();

      expectFullPage();
    });

    it('shows the same content after leaving and going back', async () => {
      renderApp();
      await clickButton('Open results');
      await clickButton('Back to Dictionary');
      expect(await screen.findByTestId('location')).toHaveTextContent('/dictionary/my');

      await clickButton('Go back');

      await screen.findByRole('heading', { level: 1 });
      expectFullPage();
    });
  });

  it('shows the words again after AuthGuard unmounted the page because fetchMe failed', async () => {
    const user = { id: 'u1', theme: 'LIGHT', nativeLanguage: 'EN' } as UserProfile;
    const get = apiClient.get as jest.Mock;
    let resolveRetry: (value: { data: UserProfile }) => void = () => {};
    get.mockRejectedValueOnce({ message: 'Network Error' }).mockReturnValueOnce(
      new Promise((resolve) => {
        resolveRetry = resolve;
      }),
    );
    const { store } = renderWithProviders(
      <AuthGuard>
        <AppRoutes />
      </AuthGuard>,
      { auth: { user, loading: false } },
      { initialEntries: [{ pathname: RESULTS_PATH, state: FULL_STATE }] },
    );
    expectFullPage();

    await act(async () => {
      await store.dispatch(fetchMe());
    });

    // The guard has unmounted the page and retries fetchMe itself
    await waitFor(() => expect(get).toHaveBeenCalledTimes(2));
    expect(screen.queryByRole('heading', { level: 1 })).not.toBeInTheDocument();

    await act(async () => resolveRetry({ data: user }));

    await screen.findByRole('heading', { level: 1 });
    expectFullPage();
  });
});
