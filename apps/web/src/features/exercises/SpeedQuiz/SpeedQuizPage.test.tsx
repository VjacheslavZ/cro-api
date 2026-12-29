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
          state: { items, totalQuestions: items.length, sessionId: 's1' },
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

/** Answers the current question and waits until the quiz moves on. */
async function answer(items: DictionaryPracticeItem[], isCorrect: boolean) {
  const { item, options } = currentQuestion(items);
  const picked = isCorrect ? item.translation : options.find((o) => o !== item.translation)!;
  fireEvent.click(screen.getByRole('button', { name: picked }));
  await act(async () => {
    await jest.advanceTimersByTimeAsync(isCorrect ? 1000 : 2000);
  });
  return { wordId: item.wordId, givenAnswer: picked, isCorrect };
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
});
