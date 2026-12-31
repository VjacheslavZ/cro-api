/**
 * The last step of a Learn Words session together with the real results page. Kept apart from
 * LearnWordsSessionPage.test.tsx: here every exercise is replaced by a "finish" button, while the
 * focus tests there need the real text inputs.
 */
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router-dom';
import type {
  DictionaryPracticeItem,
  DictionaryWord,
  FinishDictionaryPracticeResponse,
  PracticeWordProgress,
} from '@cro/shared';

import { renderWithProviders } from '../../../test-utils/renderWithProviders';
import { LearnWordsResultsPage } from './LearnWordsResultsPage';
import { LearnWordsSessionPage } from './LearnWordsSessionPage';

const mockStartMutateAsync = jest.fn();
const mockFinishMutateAsync = jest.fn();

jest.mock('../../../api/dictionary', () => ({
  useStartDictionaryPractice: () => ({ mutateAsync: mockStartMutateAsync, isError: false }),
  useFinishDictionaryPractice: () => ({ mutateAsync: mockFinishMutateAsync, isError: false }),
}));

jest.mock('../../../api/client', () => ({
  apiClient: { get: jest.fn(() => new Promise(() => {})) },
}));

/** Answers the current word of a one-word-at-a-time exercise. */
function mockFinishWordButton({
  itemId,
  onAnswer,
}: {
  itemId: string;
  onAnswer: (answer: { itemId: string; givenAnswer: string; isCorrect: boolean }) => void;
}) {
  return (
    <button type="button" onClick={() => onAnswer({ itemId, givenAnswer: 'x', isCorrect: true })}>
      {`Finish ${itemId}`}
    </button>
  );
}

jest.mock('../LetterPickExercise/LetterPickExercise', () => ({
  LetterPickExercise: mockFinishWordButton,
}));

jest.mock('../TextInputExercise/TextInputExercise', () => ({
  TextInputExercise: mockFinishWordButton,
}));

jest.mock('../MatchingExercise/MatchingExercise', () => ({
  MatchingExercise: ({
    items,
    onComplete,
  }: {
    items: DictionaryPracticeItem[];
    onComplete: (answers: { wordId: string; givenAnswer: string; isCorrect: boolean }[]) => void;
  }) => (
    <button
      type="button"
      onClick={() =>
        onComplete(items.map(({ wordId }) => ({ wordId, givenAnswer: 'x', isCorrect: true })))
      }
    >
      Finish matching
    </button>
  ),
}));

const TEXTS: Record<string, { wordHr: string; translation: string }> = {
  w1: { wordHr: 'voda', translation: 'water' },
  w2: { wordHr: 'kruh', translation: 'bread' },
  w3: { wordHr: 'kava', translation: 'coffee' },
};

/** The order chosen for the session; the API answers in another one. */
const CHOSEN_IDS = ['w3', 'w1', 'w2'];
const API_IDS = ['w1', 'w2', 'w3'];

/** The percent every chosen word had before the session. */
const OLD_PERCENT = 13;

function progress(percents: number[]): PracticeWordProgress[] {
  return API_IDS.map((wordId, i) => ({
    wordId,
    ...TEXTS[wordId],
    progressPercent: percents[i],
    isLearned: percents[i] === 100,
  }));
}

function finishResponse(wordProgress?: PracticeWordProgress[]): FinishDictionaryPracticeResponse {
  return {
    sessionId: 's1',
    correctAnswers: 3,
    totalQuestions: 3,
    xpEarned: 30,
    newXpTotal: 30,
    currentStreak: 1,
    longestStreak: 1,
    ...(wordProgress ? { wordProgress } : {}),
  };
}

async function clickButton(name: string) {
  const button = await screen.findByRole('button', { name });
  await waitFor(() => expect(button).toBeEnabled());
  await userEvent.click(button);
}

/** Runs all four steps of a session whose finish requests get these responses. */
async function runSession(responses: FinishDictionaryPracticeResponse[]) {
  mockStartMutateAsync.mockResolvedValue({
    sessionId: 's1',
    items: API_IDS.map((wordId) => ({ wordId, ...TEXTS[wordId] })),
    totalQuestions: API_IDS.length,
  });
  responses.forEach((response) => mockFinishMutateAsync.mockResolvedValueOnce(response));

  const words = CHOSEN_IDS.map(
    (id) =>
      ({ id, ...TEXTS[id], progressPercent: OLD_PERCENT, isLearned: false }) as DictionaryWord,
  );
  renderWithProviders(
    <Routes>
      <Route path="/exercises/vocabulary/learn/session" element={<LearnWordsSessionPage />} />
      <Route path="/exercises/vocabulary/learn/results" element={<LearnWordsResultsPage />} />
    </Routes>,
    undefined,
    { initialEntries: [{ pathname: '/exercises/vocabulary/learn/session', state: { words } }] },
  );

  for (const step of [1, 2, 3]) {
    await screen.findByText(`Exercise ${step} of 4`);
    for (const id of API_IDS) await clickButton(`Finish ${id}`);
  }
  await clickButton('Finish matching');
  await screen.findByRole('heading', { name: 'Learning Session Complete!' });
}

function groupWords(name: string) {
  return within(screen.getByRole('region', { name }))
    .getAllByRole('listitem')
    .map((item) => item.querySelector('p')?.textContent);
}

describe('LearnWordsSessionPage results', () => {
  afterEach(() => {
    mockStartMutateAsync.mockReset();
    mockFinishMutateAsync.mockReset();
  });

  it('opens the results with the chosen words, in the chosen order, as the last step left them', async () => {
    await runSession([
      finishResponse(progress([25, 25, 0])),
      finishResponse(progress([50, 50, 0])),
      finishResponse(progress([75, 75, 0])),
      finishResponse(progress([80, 100, 5])),
    ]);

    expect(mockFinishMutateAsync).toHaveBeenCalledTimes(4);
    expect(screen.getByText('Total: 12 / 12')).toBeInTheDocument();
    expect(groupWords('Learned')).toEqual(['kruh']);
    expect(groupWords('In progress')).toEqual(['kava', 'voda']);
    expect(screen.getAllByText(/%/).map((el) => el.textContent)).toEqual(['5%', '80%']);
  });

  it('opens the results with the message, not the old percents, without progress in the last response', async () => {
    await runSession([
      finishResponse(progress([25, 25, 0])),
      finishResponse(progress([50, 50, 0])),
      finishResponse(progress([75, 75, 0])),
      finishResponse(),
    ]);

    expect(screen.getByText('Total: 12 / 12')).toBeInTheDocument();
    expect(
      screen.getByText('Word progress could not be loaded. You can check it in My Dictionary.'),
    ).toBeInTheDocument();
    expect(screen.queryByText(/%/)).not.toBeInTheDocument();
    expect(screen.queryByRole('listitem')).not.toBeInTheDocument();
  });
});
