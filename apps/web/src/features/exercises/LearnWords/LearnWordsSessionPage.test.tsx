import { act, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { DictionaryPracticeItem, DictionaryWord } from '@cro/shared';

import {
  RENDER_MODES,
  applyRenderMode,
  isKeyboardKeeper,
  type RenderWrapper,
} from '../../../test-utils/focus';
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

function renderSession(items: DictionaryPracticeItem[], Wrapper?: RenderWrapper) {
  mockStartMutateAsync.mockResolvedValue({ sessionId: 's1', items, totalQuestions: items.length });
  mockFinishMutateAsync.mockResolvedValue({
    correctAnswers: items.length,
    totalQuestions: items.length,
    xpEarned: 5,
    currentStreak: 1,
  });
  const words = items.map((item) => ({ id: item.wordId }) as DictionaryWord);
  const page = Wrapper ? (
    <Wrapper>
      <LearnWordsSessionPage />
    </Wrapper>
  ) : (
    <LearnWordsSessionPage />
  );
  return renderWithProviders(page, undefined, {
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

const FOCUS_ITEMS: DictionaryPracticeItem[] = [
  { wordId: 'w1', wordHr: 'voda', translation: 'water' },
  { wordId: 'w2', wordHr: 'kava', translation: 'coffee' },
];

function expectFocused(input: HTMLElement) {
  expect(isKeyboardKeeper(document.activeElement)).toBe(false);
  expect(document.activeElement).toBe(input);
}

/** Lets the mocked session start / finish promises resolve and the page re-render. */
const flushPromises = () => act(async () => {});

/** Runs the correct-answer delay, after which the exercise moves on. */
const advanceCorrectDelay = () =>
  act(async () => {
    jest.advanceTimersByTime(1000);
  });

describe.each(RENDER_MODES)('LearnWordsSessionPage focus (%s)', (_label, Wrapper) => {
  applyRenderMode(Wrapper);

  let user: ReturnType<typeof userEvent.setup>;

  beforeEach(() => {
    jest.useFakeTimers();
    user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
  });

  afterEach(() => {
    jest.useRealTimers();
    mockStartMutateAsync.mockReset();
    mockFinishMutateAsync.mockReset();
  });

  async function finishLetterPick() {
    await user.click(await screen.findByRole('button', { name: 'Finish letter pick' }));
    await user.click(await screen.findByRole('button', { name: 'Finish letter pick' }));
    await flushPromises();
  }

  async function answerCorrectly(answer: string) {
    await user.keyboard(answer);
    await advanceCorrectDelay();
    await flushPromises();
  }

  it('focuses the first word of step 2 after letter pick', async () => {
    renderSession(FOCUS_ITEMS, Wrapper);
    await finishLetterPick();

    const input = await screen.findByPlaceholderText('Enter translation...');
    expect(screen.getByText('voda')).toBeInTheDocument();
    expectFocused(input);
    await user.keyboard('wa');
    expect(input).toHaveValue('wa');
  });

  it('focuses the next word inside step 2 after auto-advance', async () => {
    renderSession(FOCUS_ITEMS, Wrapper);
    await finishLetterPick();
    await screen.findByPlaceholderText('Enter translation...');

    await answerCorrectly('water');

    expect(screen.getByText('kava')).toBeInTheDocument();
    const next = screen.getByPlaceholderText('Enter translation...');
    expectFocused(next);
    await user.keyboard('co');
    expect(next).toHaveValue('co');
  });

  it('focuses the first word of step 3 after the last word of step 2 and the spinner', async () => {
    renderSession(FOCUS_ITEMS, Wrapper);
    await finishLetterPick();
    await screen.findByPlaceholderText('Enter translation...');

    await answerCorrectly('water');
    await answerCorrectly('coffee');

    const input = await screen.findByPlaceholderText('Enter Croatian word...');
    expect(screen.getByText('water')).toBeInTheDocument();
    expectFocused(input);
    await user.keyboard('vo');
    expect(input).toHaveValue('vo');
  });

  it('does not leave focus on the keeper when step 3 ends and matching starts', async () => {
    renderSession(FOCUS_ITEMS, Wrapper);
    await finishLetterPick();
    await screen.findByPlaceholderText('Enter translation...');
    await answerCorrectly('water');
    await answerCorrectly('coffee');
    await screen.findByPlaceholderText('Enter Croatian word...');

    await answerCorrectly('voda');
    await answerCorrectly('kava');

    expect(await screen.findByText('Exercise 4 of 4')).toBeInTheDocument();
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(isKeyboardKeeper(document.activeElement)).toBe(false);
  });
});
