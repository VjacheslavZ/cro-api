import { act, fireEvent, screen, within } from '@testing-library/react';
import { Route, Routes } from 'react-router-dom';
import type { DictionaryPracticeItem } from '@cro/shared';

import { apiClient } from '@/api/client';

import { renderWithProviders } from '../../../test-utils/renderWithProviders';
import { SpeedQuizPage } from './SpeedQuizPage';

jest.mock('@/api/client', () => ({
  apiClient: { get: jest.fn(), post: jest.fn() },
}));

const mockedApiClient = apiClient as unknown as { get: jest.Mock; post: jest.Mock };

const ITEMS: DictionaryPracticeItem[] = [
  { wordId: 'w1', wordHr: 'kruh', translation: 'bread' },
  { wordId: 'w2', wordHr: 'voda', translation: 'water' },
];
const POOL = ['bread', 'water', 'milk', 'house', 'dog'];

function renderQuiz(items: DictionaryPracticeItem[]) {
  return renderWithProviders(
    <Routes>
      <Route path="/exercises/vocabulary" element={<p>vocabulary page</p>} />
      <Route path="/exercises/vocabulary/speed-quiz" element={<SpeedQuizPage />} />
      <Route path="/dictionary/practice/results/:sessionId" element={<p>results page</p>} />
    </Routes>,
    undefined,
    {
      initialEntries: [
        {
          pathname: '/exercises/vocabulary/speed-quiz',
          state: { items, totalQuestions: items.length, sessionId: 's1', distractorPool: POOL },
        },
      ],
    },
  );
}

/** The word on screen and its answer options (every button except Stop). */
function currentQuestion(items: DictionaryPracticeItem[]) {
  const item = items.find((i) => screen.queryByText(i.wordHr))!;
  const options = screen
    .getAllByRole('button')
    .map((b) => b.textContent ?? '')
    .filter((text) => text !== 'Stop');
  return { item, options };
}

function expectThreeOptions({ item, options }: ReturnType<typeof currentQuestion>) {
  expect(options).toHaveLength(3);
  expect(new Set(options).size).toBe(3);
  expect(options).toContain(item.translation);
}

async function wait(ms: number) {
  await act(async () => {
    await jest.advanceTimersByTimeAsync(ms);
  });
}

/** Answers the current question and stays on its result. */
function pick(items: DictionaryPracticeItem[], isCorrect: boolean) {
  const { item, options } = currentQuestion(items);
  const picked = isCorrect ? item.translation : options.find((o) => o !== item.translation)!;
  fireEvent.click(screen.getByRole('button', { name: picked }));
  return { wordId: item.wordId, givenAnswer: picked, isCorrect };
}

/** Answers the current question and waits until the quiz moves on. */
async function answer(items: DictionaryPracticeItem[], isCorrect: boolean) {
  const answered = pick(items, isCorrect);
  await wait(isCorrect ? 1000 : 2000);
  return answered;
}

function expectHeader(label: string, percent: number) {
  expect(screen.getByText(label)).toBeInTheDocument();
  expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', String(percent));
}

describe('SpeedQuizPage', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    mockedApiClient.get.mockReset().mockResolvedValue({ data: { theme: 'SYSTEM' } });
    mockedApiClient.post.mockReset().mockResolvedValue({
      data: { correctAnswers: 1, totalQuestions: 1, xpEarned: 10, currentStreak: 1 },
    });
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('asks a word again when it was answered wrong on the last question', async () => {
    renderQuiz(ITEMS);

    const answers = [await answer(ITEMS, true), await answer(ITEMS, false)];
    expect(mockedApiClient.post).not.toHaveBeenCalled();
    answers.push(await answer(ITEMS, true));

    expect(answers[2].wordId).toBe(answers[1].wordId);
    expect(screen.getByText('results page')).toBeInTheDocument();
    expect(mockedApiClient.post.mock.calls).toEqual([
      ['/dictionary/practice/sessions/s1/finish', { answers, speedQuizOutcomes: [] }],
    ]);
  });

  it.each([1, 2])(
    'shows three different options for a quiz of %i word(s), also on the retry, and submits both answers',
    async (count) => {
      const items = ITEMS.slice(0, count);
      renderQuiz(items);
      const answers = [];

      for (let i = 0; i < count; i += 1) {
        expectThreeOptions(currentQuestion(items));
        answers.push(await answer(items, false));
      }
      for (let i = 0; i < count; i += 1) {
        expectThreeOptions(currentQuestion(items));
        answers.push(await answer(items, true));
      }

      expect(screen.getByText('results page')).toBeInTheDocument();
      expect(mockedApiClient.post.mock.calls).toEqual([
        ['/dictionary/practice/sessions/s1/finish', { answers, speedQuizOutcomes: [] }],
      ]);
    },
  );

  it('reports a word answered wrong twice with a zero target', async () => {
    const items = ITEMS.slice(0, 1);
    renderQuiz(items);

    const answers = [await answer(items, false), await answer(items, false)];

    expect(mockedApiClient.post).toHaveBeenCalledWith('/dictionary/practice/sessions/s1/finish', {
      answers,
      speedQuizOutcomes: [{ wordId: 'w1', progressTarget: 0 }],
    });
  });

  it.each([
    ['answered correctly on the retry', true],
    ['failed twice', false],
  ])('counts the only word once when it is %s', async (_label, retryIsCorrect) => {
    const items = ITEMS.slice(0, 1);
    renderQuiz(items);
    expectHeader('0 / 1', 0);

    pick(items, false);
    expectHeader('0 / 1', 0);
    await wait(2000);
    expectHeader('0 / 1', 0);

    pick(items, retryIsCorrect);
    expectHeader('1 / 1', 100);
  });

  it('counts finished words, not answers, in a quiz with a retry', async () => {
    renderQuiz(ITEMS);
    expectHeader('0 / 2', 0);

    await answer(ITEMS, false);
    expectHeader('0 / 2', 0);
    await answer(ITEMS, true);
    expectHeader('1 / 2', 50);

    pick(ITEMS, true);
    expectHeader('2 / 2', 100);
  });

  it('does not submit the quiz while the stop dialog is open on the last result, or after it is confirmed', async () => {
    const items = ITEMS.slice(0, 1);
    renderQuiz(items);
    pick(items, true);

    fireEvent.click(screen.getByRole('button', { name: 'Stop' }));
    await wait(10_000);

    const dialog = screen.getByRole('alertdialog');
    expect(mockedApiClient.post).not.toHaveBeenCalled();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Stop' }));
    await wait(10_000);

    expect(screen.getByText('vocabulary page')).toBeInTheDocument();
    expect(mockedApiClient.post).not.toHaveBeenCalled();
  });

  it('goes on from the last result when the stop dialog is cancelled', async () => {
    const items = ITEMS.slice(0, 1);
    renderQuiz(items);
    const answered = pick(items, true);
    fireEvent.click(screen.getByRole('button', { name: 'Stop' }));
    await wait(10_000);
    expect(mockedApiClient.post).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await wait(1000);

    expect(screen.getByText('results page')).toBeInTheDocument();
    expect(mockedApiClient.post.mock.calls).toEqual([
      ['/dictionary/practice/sessions/s1/finish', { answers: [answered], speedQuizOutcomes: [] }],
    ]);
  });

  it.each([
    ['is still pending', () => new Promise(() => {})],
    ['failed', () => Promise.reject(new Error('Network Error'))],
  ])(
    'submits once when the stop dialog is cancelled after a finish request that %s',
    async (_label, finish) => {
      mockedApiClient.post.mockImplementation(finish);
      const items = ITEMS.slice(0, 1);
      renderQuiz(items);
      await answer(items, true);
      expect(mockedApiClient.post).toHaveBeenCalledTimes(1);

      fireEvent.click(screen.getByRole('button', { name: 'Stop' }));
      fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
      await wait(2000);

      expect(mockedApiClient.post.mock.calls.map(([url]) => url)).toEqual([
        '/dictionary/practice/sessions/s1/finish',
      ]);
    },
  );

  it('sends no finish request when the student stops the quiz', async () => {
    renderQuiz(ITEMS);
    await answer(ITEMS, true);

    fireEvent.click(screen.getByRole('button', { name: 'Stop' }));
    fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Stop' }));
    await act(async () => {
      await jest.advanceTimersByTimeAsync(10_000);
    });

    expect(screen.getByText('vocabulary page')).toBeInTheDocument();
    expect(mockedApiClient.post).not.toHaveBeenCalled();
  });

  it('falls back to the quiz words when the page state has no pool', () => {
    const items = [...ITEMS, { wordId: 'w3', wordHr: 'pas', translation: 'dog' }];
    renderWithProviders(<SpeedQuizPage />, undefined, {
      initialEntries: [{ pathname: '/', state: { items, totalQuestions: 3, sessionId: 's1' } }],
    });

    expectThreeOptions(currentQuestion(items));
  });
});
