import { act, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router-dom';
import { ExerciseType, type ExerciseItem } from '@cro/shared';

import {
  RENDER_MODES,
  applyRenderMode,
  isKeyboardKeeper,
  type RenderWrapper,
} from '../../test-utils/focus';
import { renderWithProviders } from '../../test-utils/renderWithProviders';
import { SessionPage } from './SessionPage';

const mockMutateAsync = jest.fn();

jest.mock('../../api/exercises', () => ({
  useFinishSession: () => ({ mutateAsync: mockMutateAsync, isError: false }),
}));

jest.mock('../../api/client', () => ({ apiClient: {} }));

interface SessionCase {
  exerciseType: ExerciseType.TYPE_THE_ANSWER | ExerciseType.FILL_IN_BLANK;
  items: ExerciseItem[];
  placeholder: string;
  /** Prompt text of the first and the second item. */
  prompts: [string, string];
  /** Correct answers of the first and the second item. */
  answers: [string, string];
}

const TRANSLATIONS = { translationRu: '-', translationUk: '-', translationEn: '-' };

const CASES: SessionCase[] = [
  {
    exerciseType: ExerciseType.TYPE_THE_ANSWER,
    items: [
      {
        type: ExerciseType.TYPE_THE_ANSWER,
        id: 't1',
        topicId: 'topic1',
        baseForm: 'kruh',
        answer: 'kruhovi',
        sortOrder: 0,
        ...TRANSLATIONS,
      },
      {
        type: ExerciseType.TYPE_THE_ANSWER,
        id: 't2',
        topicId: 'topic1',
        baseForm: 'stol',
        answer: 'stolovi',
        sortOrder: 1,
        ...TRANSLATIONS,
      },
    ],
    placeholder: 'Enter plural form...',
    prompts: ['kruh', 'stol'],
    answers: ['kruhovi', 'stolovi'],
  },
  {
    exerciseType: ExerciseType.FILL_IN_BLANK,
    items: [
      {
        type: ExerciseType.FILL_IN_BLANK,
        id: 'f1',
        topicId: 'topic1',
        sentenceHr: 'Ja jedem {{BLANK}}.',
        blankAnswer: 'kruh',
        sortOrder: 0,
        ...TRANSLATIONS,
      },
      {
        type: ExerciseType.FILL_IN_BLANK,
        id: 'f2',
        topicId: 'topic1',
        sentenceHr: 'Ja pijem {{BLANK}}.',
        blankAnswer: 'vodu',
        sortOrder: 1,
        ...TRANSLATIONS,
      },
    ],
    placeholder: 'Enter the missing word...',
    prompts: ['Ja jedem ______.', 'Ja pijem ______.'],
    answers: ['kruh', 'vodu'],
  },
];

function renderSession({ exerciseType, items }: SessionCase, Wrapper: RenderWrapper) {
  mockMutateAsync.mockResolvedValue({
    correctAnswers: items.length,
    totalQuestions: items.length,
    xpEarned: 5,
    currentStreak: 1,
  });
  return renderWithProviders(
    <Routes>
      <Route
        path="/exercises/session/:sessionId"
        element={
          <Wrapper>
            <SessionPage />
          </Wrapper>
        }
      />
      <Route path="/exercises/results/:sessionId" element={<p>Results</p>} />
    </Routes>,
    undefined,
    {
      initialEntries: [
        {
          pathname: '/exercises/session/s1',
          state: { items, exerciseType, totalQuestions: items.length, rulesHtml: null },
        },
      ],
    },
  );
}

function expectFocused(input: HTMLElement) {
  expect(isKeyboardKeeper(document.activeElement)).toBe(false);
  expect(document.activeElement).toBe(input);
}

/** Waits one animation frame, after which the window Enter listener is attached. */
const nextFrame = () => act(() => new Promise((resolve) => requestAnimationFrame(resolve)));

describe.each(RENDER_MODES)('SessionPage focus (%s)', (_label, Wrapper) => {
  applyRenderMode(Wrapper);

  afterEach(() => {
    jest.useRealTimers();
    mockMutateAsync.mockReset();
  });

  describe.each(CASES)('$exerciseType', (sessionCase) => {
    const { placeholder, prompts, answers } = sessionCase;

    it("focuses the first item's input and typing goes into it", async () => {
      const user = userEvent.setup();
      renderSession(sessionCase, Wrapper);

      expect(screen.getByText(prompts[0])).toBeInTheDocument();
      const input = screen.getByPlaceholderText(placeholder);
      expectFocused(input);
      await user.keyboard('ab');
      expect(input).toHaveValue('ab');
    });

    it('focuses the next item after a correct answer auto-advances', async () => {
      jest.useFakeTimers();
      const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
      renderSession(sessionCase, Wrapper);

      await user.keyboard(answers[0]);
      expect(screen.getByText('Correct!')).toBeInTheDocument();
      await act(async () => {
        jest.advanceTimersByTime(1000);
      });

      expect(screen.getByText(prompts[1])).toBeInTheDocument();
      const next = screen.getByPlaceholderText(placeholder);
      expectFocused(next);
      await user.keyboard('ab');
      expect(next).toHaveValue('ab');
    });

    it.each(['Enter', 'Next'])(
      'focuses the next item after a wrong answer and %s',
      async (advanceWith) => {
        const user = userEvent.setup();
        renderSession(sessionCase, Wrapper);

        await user.keyboard('xyz{Enter}');
        if (advanceWith === 'Enter') {
          await nextFrame();
          await user.keyboard('{Enter}');
        } else {
          await user.click(screen.getByRole('button', { name: 'Next' }));
        }

        expect(screen.getByText(prompts[1])).toBeInTheDocument();
        const next = screen.getByPlaceholderText(placeholder);
        expectFocused(next);
        await user.keyboard('ab');
        expect(next).toHaveValue('ab');
      },
    );

    it('does not leave focus on the keeper on the results page', async () => {
      const user = userEvent.setup();
      renderSession(sessionCase, Wrapper);

      await user.keyboard('xyz{Enter}');
      await user.click(screen.getByRole('button', { name: 'Next' }));
      await user.keyboard('xyz{Enter}');
      await user.click(screen.getByRole('button', { name: 'Next' }));

      expect(await screen.findByText('Results')).toBeInTheDocument();
      expect(isKeyboardKeeper(document.activeElement)).toBe(false);
    });
  });
});
