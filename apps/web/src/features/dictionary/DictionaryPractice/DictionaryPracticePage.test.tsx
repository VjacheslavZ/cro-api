import { act, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { DictionaryPracticeItem } from '@cro/shared';

import {
  RENDER_MODES,
  applyRenderMode,
  isKeyboardKeeper,
  type RenderWrapper,
} from '../../../test-utils/focus';
import { renderWithProviders } from '../../../test-utils/renderWithProviders';
import { DictionaryPracticePage } from './DictionaryPracticePage';

const mockMutateAsync = jest.fn();

jest.mock('../../../api/dictionary.ts', () => ({
  useFinishDictionaryPractice: () => ({ mutateAsync: mockMutateAsync, isError: false }),
}));

jest.mock('../../../api/client', () => ({ apiClient: {} }));

function renderPractice(
  items: DictionaryPracticeItem[],
  direction: 'word-to-translate' | 'translate-to-word',
  Wrapper?: RenderWrapper,
) {
  const page = Wrapper ? (
    <Wrapper>
      <DictionaryPracticePage />
    </Wrapper>
  ) : (
    <DictionaryPracticePage />
  );
  return renderWithProviders(page, undefined, {
    initialEntries: [{ pathname: '/dictionary/practice/s1', state: { items, direction } }],
  });
}

const FOCUS_ITEMS: DictionaryPracticeItem[] = [
  { wordId: 'w1', wordHr: 'voda', translation: 'water' },
  { wordId: 'w2', wordHr: 'kava', translation: 'coffee' },
];

function expectFocused(input: HTMLElement) {
  expect(isKeyboardKeeper(document.activeElement)).toBe(false);
  expect(document.activeElement).toBe(input);
}

/** Waits one animation frame, after which the window Enter listener is attached. */
const nextFrame = () => act(() => new Promise((resolve) => requestAnimationFrame(resolve)));

describe('DictionaryPracticePage', () => {
  afterEach(() => {
    jest.useRealTimers();
    mockMutateAsync.mockReset();
  });

  it('word-to-translate: typing one meaning shows all meanings and opens the next word after the delay', async () => {
    jest.useFakeTimers();
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    renderPractice(
      [
        { wordId: 'w1', wordHr: 'trenutno', translation: 'в настоящее время, сейчас' },
        { wordId: 'w2', wordHr: 'kuća', translation: 'дом' },
      ],
      'word-to-translate',
    );

    expect(screen.getByText('trenutno')).toBeInTheDocument();
    await user.type(screen.getByPlaceholderText('Enter translation...'), 'сейчас');

    expect(
      screen.getByText('Correct! All meanings: в настоящее время, сейчас'),
    ).toBeInTheDocument();

    await act(async () => {
      jest.advanceTimersByTime(1000);
    });

    expect(screen.getByText('kuća')).toBeInTheDocument();
  });

  it('single-meaning translation shows the plain Correct! message', async () => {
    const user = userEvent.setup();
    renderPractice([{ wordId: 'w1', wordHr: 'kuća', translation: 'дом' }], 'word-to-translate');

    await user.type(screen.getByPlaceholderText('Enter translation...'), 'дом');

    expect(screen.getByText('Correct!')).toBeInTheDocument();
  });

  it('translate-to-word accepts one Croatian variant', async () => {
    const user = userEvent.setup();
    renderPractice(
      [{ wordId: 'w1', wordHr: 'sada, trenutno', translation: 'сейчас' }],
      'translate-to-word',
    );

    await user.type(screen.getByPlaceholderText('Enter Croatian word...'), 'trenutno');

    expect(screen.getByText('Correct! All meanings: sada, trenutno')).toBeInTheDocument();
  });
});

describe.each(RENDER_MODES)('DictionaryPracticePage focus (%s)', (_label, Wrapper) => {
  applyRenderMode(Wrapper);

  afterEach(() => {
    jest.useRealTimers();
    mockMutateAsync.mockReset();
  });

  it('word-to-translate: first word input is focused and typing goes into it', async () => {
    const user = userEvent.setup();
    renderPractice(FOCUS_ITEMS, 'word-to-translate', Wrapper);

    const input = screen.getByPlaceholderText('Enter translation...');
    expectFocused(input);
    await user.keyboard('wa');
    expect(input).toHaveValue('wa');
  });

  it('translate-to-word: first word input is focused and typing goes into it', async () => {
    const user = userEvent.setup();
    renderPractice(FOCUS_ITEMS, 'translate-to-word', Wrapper);

    const input = screen.getByPlaceholderText('Enter Croatian word...');
    expectFocused(input);
    await user.keyboard('vo');
    expect(input).toHaveValue('vo');
  });

  it('focuses the next word after a correct answer auto-advances', async () => {
    jest.useFakeTimers();
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    renderPractice(FOCUS_ITEMS, 'word-to-translate', Wrapper);

    await user.keyboard('water');
    expect(screen.getByText('Correct!')).toBeInTheDocument();
    await act(async () => {
      jest.advanceTimersByTime(1000);
    });

    expect(screen.getByText('kava')).toBeInTheDocument();
    const next = screen.getByPlaceholderText('Enter translation...');
    expectFocused(next);
    await user.keyboard('co');
    expect(next).toHaveValue('co');
  });

  it('focuses the next word after a wrong answer and Enter', async () => {
    const user = userEvent.setup();
    renderPractice(FOCUS_ITEMS, 'word-to-translate', Wrapper);

    await user.keyboard('xyz{Enter}');
    await nextFrame();
    await user.keyboard('{Enter}');

    expect(screen.getByText('kava')).toBeInTheDocument();
    const next = screen.getByPlaceholderText('Enter translation...');
    expectFocused(next);
    await user.keyboard('co');
    expect(next).toHaveValue('co');
  });

  it('focuses the next word after a wrong answer and Next', async () => {
    const user = userEvent.setup();
    renderPractice(FOCUS_ITEMS, 'word-to-translate', Wrapper);

    await user.keyboard('xyz{Enter}');
    await user.click(screen.getByRole('button', { name: 'Next' }));

    expect(screen.getByText('kava')).toBeInTheDocument();
    const next = screen.getByPlaceholderText('Enter translation...');
    expectFocused(next);
    await user.keyboard('co');
    expect(next).toHaveValue('co');
  });

  it('opening the stop dialog does not pull focus back to the input', async () => {
    // Checks the stop dialog flow on the page. The alert dialog moves focus into itself
    // anyway, so this does not isolate re-render focus stealing: the guard for AC-8 is
    // "does not pull focus back when the same item re-renders" in TextInputExercise.test.tsx.
    const user = userEvent.setup();
    renderPractice(FOCUS_ITEMS, 'word-to-translate', Wrapper);

    const input = screen.getByPlaceholderText('Enter translation...');
    expect(input).toHaveFocus();

    await user.click(screen.getByRole('button', { name: 'Stop' }));

    expect(await screen.findByRole('alertdialog')).toBeInTheDocument();
    expect(screen.getByText('voda')).toBeInTheDocument();
    expect(input).not.toHaveFocus();
  });
});
