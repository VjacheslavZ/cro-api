import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes, useLocation } from 'react-router-dom';
import { SPEED_QUIZ_NOT_ENOUGH_WORDS } from '@cro/shared';

import { apiClient } from '@/api/client';
import en from '@/i18n/locales/en.json';

import { renderWithProviders } from '../../test-utils/renderWithProviders';
import { VocabularyPage } from './VocabularyPage';

jest.mock('@/api/client', () => ({
  apiClient: { get: jest.fn(), post: jest.fn() },
}));

const mockedApiClient = apiClient as unknown as { get: jest.Mock; post: jest.Mock };

const START_URL = '/dictionary/practice/sessions';
const RESET_URL = '/dictionary/practice/speed-quiz/cycle-reset';
const REVIEW_URL = '/dictionary/review/sessions';

const NOT_ENOUGH_WORDS = en.exercises.speedQuiz.notEnoughWords;
const GENERAL_ERROR = en.common.error;
const NO_WORDS = en.dictionary.practice.noWords;

const QUIZ = {
  cycleExhausted: false,
  sessionId: 's1',
  items: [{ wordId: 'w1', wordHr: 'kruh', translation: 'bread' }],
  totalQuestions: 1,
  distractorPool: ['bread', 'milk', 'water'],
};
const EXHAUSTED = { cycleExhausted: true };

const notEnoughWordsError = {
  response: { status: 404, data: { statusCode: 404, code: SPEED_QUIZ_NOT_ENOUGH_WORDS } },
};
const plainNotFoundError = { response: { status: 404, data: { statusCode: 404 } } };
const serverError = { response: { status: 500, data: { statusCode: 500 } } };
const networkError = new Error('Network Error');

function StateStub({ name }: { name: string }) {
  const { state } = useLocation();
  return (
    <div>
      <p>{name}</p>
      <pre data-testid="state">{JSON.stringify(state)}</pre>
    </div>
  );
}

function renderPage() {
  renderWithProviders(
    <Routes>
      <Route path="/exercises/vocabulary" element={<VocabularyPage />} />
      <Route path="/exercises/vocabulary/speed-quiz" element={<StateStub name="quiz page" />} />
      <Route path="/dictionary/practice/:sessionId" element={<StateStub name="practice page" />} />
    </Routes>,
    undefined,
    { initialEntries: ['/exercises/vocabulary'] },
  );
  return userEvent.setup();
}

/** Queues responses per URL; an Error or an object with `response` rejects. */
function mockPost(responses: Record<string, unknown[]>) {
  mockedApiClient.post.mockImplementation(async (url: string) => {
    const queue = responses[url];
    if (!queue?.length) throw new Error(`unexpected POST ${url}`);
    const next = queue.shift();
    if (next instanceof Error || (next && typeof next === 'object' && 'response' in next)) {
      throw next;
    }
    return { data: next };
  });
}

const postedUrls = () => mockedApiClient.post.mock.calls.map(([url]) => url as string);
const speedQuizCard = () => screen.getByRole('button', { name: /Speed Quiz/ });
const practiceCard = () =>
  screen.getByRole('button', { name: new RegExp(en.exercises.vocabulary.matching) });
const revisionCard = () => screen.getByRole('button', { name: /Revision/ });
const learnWordsCard = () =>
  screen.getByRole('button', { name: new RegExp(en.exercises.vocabulary.learnWords) });
/** Speed Quiz, Revision and the four practice modes. */
const launchCards = () => {
  const { wordToTranslate, translateToWord, letterPick, matching } = en.exercises.vocabulary;
  return [
    speedQuizCard(),
    revisionCard(),
    ...[wordToTranslate, translateToWord, letterPick, matching].map((title) =>
      screen.getByRole('button', { name: new RegExp(title) }),
    ),
  ];
};
/**
 * Clicks a launch card once it is enabled. The Revision alert is rendered just before its
 * transition ends, so right after that alert the cards can still be disabled.
 */
async function launch(user: ReturnType<typeof userEvent.setup>, card: () => HTMLElement) {
  await waitFor(() => expect(card()).toBeEnabled());
  await user.click(card());
}
const confirmButton = () => screen.getByRole('button', { name: 'Reset & Start Again' });

/** Keeps a closing dialog mounted, as its close animation does in a browser. */
function mockEndlessAnimation() {
  Element.prototype.getAnimations = () => [
    { finished: new Promise<Animation>(() => {}) } as Animation,
  ];
}

describe('VocabularyPage Speed Quiz launch', () => {
  beforeEach(() => {
    mockedApiClient.get.mockReset().mockResolvedValue({ data: { dueCount: 0 } });
    mockedApiClient.post.mockReset();
  });

  afterEach(() => {
    // Unmount first: a frame that Base UI has already scheduled still calls the stub.
    cleanup();
    // jsdom does not implement it
    delete (Element.prototype as Partial<Element>).getAnimations;
  });

  it('opens the quiz with its words and the pool of wrong options', async () => {
    mockPost({ [START_URL]: [QUIZ] });
    const user = renderPage();

    await launch(user, speedQuizCard);

    expect(await screen.findByText('quiz page')).toBeInTheDocument();
    expect(mockedApiClient.post.mock.calls).toEqual([[START_URL, { learnedOnly: true }]]);
    expect(JSON.parse(screen.getByTestId('state').textContent!)).toEqual({
      items: QUIZ.items,
      totalQuestions: 1,
      sessionId: 's1',
      distractorPool: QUIZ.distractorPool,
    });
  });

  it('stays on the page and opens the reset dialog when every word is passed', async () => {
    mockPost({ [START_URL]: [EXHAUSTED] });
    const user = renderPage();

    await launch(user, speedQuizCard);

    expect(
      await screen.findByRole('alertdialog', { name: 'All learned words passed' }),
    ).toBeInTheDocument();
    expect(screen.queryByText('quiz page')).not.toBeInTheDocument();
    expect(screen.queryByText(NOT_ENOUGH_WORDS)).not.toBeInTheDocument();
  });

  it('resets the cycle and opens a new quiz after one confirmation', async () => {
    mockPost({ [START_URL]: [EXHAUSTED, QUIZ], [RESET_URL]: [''] });
    const user = renderPage();
    await launch(user, speedQuizCard);
    await screen.findByRole('alertdialog');

    await user.click(confirmButton());

    expect(await screen.findByText('quiz page')).toBeInTheDocument();
    expect(postedUrls()).toEqual([START_URL, RESET_URL, START_URL]);
  });

  it.each([
    [
      'back',
      (user: ReturnType<typeof userEvent.setup>) =>
        user.click(screen.getByRole('button', { name: 'Back' })),
    ],
    ['Escape', (user: ReturnType<typeof userEvent.setup>) => user.keyboard('{Escape}')],
  ])(
    'closes the dialog on %s without a reset and opens it on the next click',
    async (_l, close) => {
      mockPost({ [START_URL]: [EXHAUSTED, EXHAUSTED] });
      const user = renderPage();
      await launch(user, speedQuizCard);
      await screen.findByRole('alertdialog');

      await close(user);

      await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
      expect(postedUrls()).toEqual([START_URL]);

      await launch(user, speedQuizCard);

      expect(await screen.findByRole('alertdialog')).toBeInTheDocument();
      expect(postedUrls()).toEqual([START_URL, START_URL]);
    },
  );

  it('shows the 12-word warning only for the "not enough words" code', async () => {
    mockPost({ [START_URL]: [notEnoughWordsError] });
    const user = renderPage();

    await launch(user, speedQuizCard);

    expect(await screen.findByText(NOT_ENOUGH_WORDS)).toBeInTheDocument();
    expect(screen.queryByText(GENERAL_ERROR)).not.toBeInTheDocument();
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  });

  it.each([
    ['a 500', serverError],
    ['a network error', networkError],
    ['a 404 without the code', plainNotFoundError],
  ])('shows the general error on %s and allows another try', async (_label, error) => {
    mockPost({ [START_URL]: [error, QUIZ] });
    const user = renderPage();

    await launch(user, speedQuizCard);

    expect(await screen.findByText(GENERAL_ERROR)).toBeInTheDocument();
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    expect(screen.queryByText('quiz page')).not.toBeInTheDocument();

    await launch(user, speedQuizCard);

    expect(await screen.findByText('quiz page')).toBeInTheDocument();
  });

  it('shows the general error on the page when the start after a reset fails', async () => {
    mockPost({ [START_URL]: [EXHAUSTED, serverError, QUIZ], [RESET_URL]: [''] });
    const user = renderPage();
    await launch(user, speedQuizCard);
    await screen.findByRole('alertdialog');

    await user.click(confirmButton());

    expect(await screen.findByText(GENERAL_ERROR)).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    expect(screen.queryByText(NOT_ENOUGH_WORDS)).not.toBeInTheDocument();

    await launch(user, speedQuizCard);

    expect(await screen.findByText('quiz page')).toBeInTheDocument();
    expect(postedUrls()).toEqual([START_URL, RESET_URL, START_URL, START_URL]);
  });

  it('starts one quiz when the reset is confirmed again while the dialog closes', async () => {
    mockEndlessAnimation();
    let openQuiz = (_quiz: typeof QUIZ) => {};
    const pendingQuiz = new Promise<typeof QUIZ>((resolve) => {
      openQuiz = resolve;
    });
    mockPost({ [START_URL]: [EXHAUSTED, pendingQuiz, QUIZ], [RESET_URL]: ['', ''] });
    const user = renderPage();
    await launch(user, speedQuizCard);
    await screen.findByRole('alertdialog');
    await user.click(confirmButton());
    await waitFor(() => expect(postedUrls()).toEqual([START_URL, RESET_URL, START_URL]));

    fireEvent.click(confirmButton());
    await act(async () => openQuiz(QUIZ));

    expect(await screen.findByText('quiz page')).toBeInTheDocument();
    expect(postedUrls()).toEqual([START_URL, RESET_URL, START_URL]);
  });

  it('starts one quiz when the reset is confirmed twice at once', async () => {
    mockPost({ [START_URL]: [EXHAUSTED, QUIZ, QUIZ], [RESET_URL]: ['', ''] });
    const user = renderPage();
    await launch(user, speedQuizCard);
    await screen.findByRole('alertdialog');

    const confirm = confirmButton();
    fireEvent.click(confirm);
    fireEvent.click(confirm);

    expect(await screen.findByText('quiz page')).toBeInTheDocument();
    expect(postedUrls().filter((url) => url === START_URL)).toHaveLength(2);
  });

  it('drops the Revision warning when Speed Quiz is started', async () => {
    mockPost({ [REVIEW_URL]: [plainNotFoundError], [START_URL]: [EXHAUSTED] });
    const user = renderPage();
    await launch(user, revisionCard);
    expect(await screen.findByText(en.dictionary.review.noWordsDue)).toBeInTheDocument();

    await launch(user, speedQuizCard);
    await screen.findByRole('alertdialog');
    await user.click(screen.getByRole('button', { name: 'Back' }));

    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('starts a practice mode as before', async () => {
    const { sessionId, items, totalQuestions } = QUIZ;
    mockPost({ [START_URL]: [{ sessionId, items, totalQuestions }] });
    const user = renderPage();

    await launch(user, practiceCard);

    expect(await screen.findByText('practice page')).toBeInTheDocument();
    expect(mockedApiClient.post.mock.calls).toEqual([
      [START_URL, { count: 10, exerciseType: 'matching' }],
    ]);
  });

  it.each([
    ['a practice mode', practiceCard, START_URL, NO_WORDS],
    ['Speed Quiz', speedQuizCard, START_URL, GENERAL_ERROR],
    ['Revision', revisionCard, REVIEW_URL, en.dictionary.review.noWordsDue],
  ])(
    'disables every launch card while %s is starting and shows its failure',
    async (_label, card, url, message) => {
      let failStart = (_error: unknown) => {};
      const pendingStart = new Promise((_resolve, reject) => {
        failStart = reject;
      });
      mockPost({ [url]: [pendingStart] });
      const user = renderPage();

      await launch(user, card);

      await waitFor(() => launchCards().forEach((c) => expect(c).toBeDisabled()));
      expect(learnWordsCard()).toBeEnabled();
      for (const other of launchCards()) await user.click(other);
      expect(postedUrls()).toEqual([url]);

      await act(async () => failStart(plainNotFoundError));

      expect(await screen.findByText(message)).toBeInTheDocument();
      expect(screen.getAllByRole('alert')).toHaveLength(1);
      await waitFor(() => launchCards().forEach((c) => expect(c).toBeEnabled()));
    },
  );

  it('shows only the alert of the mode started last', async () => {
    mockPost({
      [START_URL]: [plainNotFoundError, notEnoughWordsError, plainNotFoundError],
      [REVIEW_URL]: [plainNotFoundError],
    });
    const user = renderPage();

    const steps: [() => HTMLElement, string][] = [
      [practiceCard, NO_WORDS],
      [speedQuizCard, NOT_ENOUGH_WORDS],
      [revisionCard, en.dictionary.review.noWordsDue],
      [practiceCard, NO_WORDS],
    ];
    for (const [card, message] of steps) {
      await launch(user, card);
      expect(await screen.findByText(message)).toBeInTheDocument();
      expect(screen.getAllByRole('alert')).toHaveLength(1);
    }
  });
});
