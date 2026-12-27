import { act, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { DictionaryPracticeItem, DictionaryWord } from '@cro/shared';

import { renderWithProviders } from '../../../test-utils/renderWithProviders';
import { LearnWordsSessionPage } from './LearnWordsSessionPage';

const mockStartMutateAsync = jest.fn();
const mockFinishMutateAsync = jest.fn();

jest.mock('../../../api/dictionary', () => ({
  useStartDictionaryPractice: () => ({ mutateAsync: mockStartMutateAsync, isError: false }),
  useFinishDictionaryPractice: () => ({ mutateAsync: mockFinishMutateAsync, isError: false }),
}));

jest.mock('../../../api/client', () => ({ apiClient: {} }));

jest.mock('../LetterPickExercise/LetterPickExercise', () => ({
  LetterPickExercise: ({
    itemId,
    onAnswer,
  }: {
    itemId: string;
    onAnswer: (answer: { itemId: string; givenAnswer: string; isCorrect: boolean }) => void;
  }) => (
    <button type="button" onClick={() => onAnswer({ itemId, givenAnswer: 'x', isCorrect: true })}>
      Finish letter pick
    </button>
  ),
}));

function renderSession(items: DictionaryPracticeItem[]) {
  mockStartMutateAsync.mockResolvedValue({ sessionId: 's1', items, totalQuestions: items.length });
  mockFinishMutateAsync.mockResolvedValue({
    correctAnswers: items.length,
    totalQuestions: items.length,
    xpEarned: 5,
    currentStreak: 1,
  });
  const words = items.map((item) => ({ id: item.wordId }) as DictionaryWord);
  return renderWithProviders(<LearnWordsSessionPage />, undefined, {
    initialEntries: [{ pathname: '/exercises/vocabulary/learn/session', state: { words } }],
  });
}

describe('LearnWordsSessionPage', () => {
  afterEach(() => {
    jest.useRealTimers();
    mockStartMutateAsync.mockReset();
    mockFinishMutateAsync.mockReset();
  });

  it('word-to-translate step accepts one meaning and shows all meanings', async () => {
    const user = userEvent.setup();
    renderSession([{ wordId: 'w1', wordHr: 'trenutno', translation: 'в настоящее время, сейчас' }]);

    await user.click(await screen.findByRole('button', { name: 'Finish letter pick' }));
    await user.type(await screen.findByPlaceholderText('Enter translation...'), 'сейчас');

    expect(
      screen.getByText('Correct! All meanings: в настоящее время, сейчас'),
    ).toBeInTheDocument();
  });

  it('translate-to-word step accepts one Croatian variant', async () => {
    jest.useFakeTimers();
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    renderSession([{ wordId: 'w1', wordHr: 'sada, trenutno', translation: 'сейчас' }]);

    await user.click(await screen.findByRole('button', { name: 'Finish letter pick' }));
    await user.type(await screen.findByPlaceholderText('Enter translation...'), 'сейчас');

    expect(screen.getByText('Correct!')).toBeInTheDocument();

    await act(async () => {
      jest.advanceTimersByTime(1000);
    });
    await user.type(await screen.findByPlaceholderText('Enter Croatian word...'), 'trenutno');

    expect(screen.getByText('Correct! All meanings: sada, trenutno')).toBeInTheDocument();
  });
});
