import { useState } from 'react';
import { act, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { useKeyboardKeeper } from '@/shared/hooks/useKeyboardKeeper.ts';

import { RENDER_MODES, applyRenderMode, isKeyboardKeeper } from '../../../test-utils/focus';
import { renderWithProviders } from '../../../test-utils/renderWithProviders';
import { TextInputExercise } from './TextInputExercise';

const defaultProps = {
  itemId: 'item1',
  correctAnswer: 'čaj',
  placeholder: 'Enter answer...',
  prompt: <div>What is tea?</div>,
  correctMessage: 'Correct!',
  incorrectMessage: 'Incorrect. The correct answer is: čaj',
  onAnswer: jest.fn(),
};

interface SessionItem {
  id: string;
  answer: string;
  placeholder: string;
  prompt: string;
}

const SESSION_ITEMS: SessionItem[] = [
  { id: 'w1', answer: 'voda', placeholder: 'Answer 1...', prompt: 'What is water?' },
  { id: 'w2', answer: 'kava', placeholder: 'Answer 2...', prompt: 'What is coffee?' },
  { id: 'w3', answer: 'sok', placeholder: 'Answer 3...', prompt: 'What is juice?' },
];

/** A minimal session page: arms the keyboard keeper and shows one keyed item at a time. */
function KeeperSession({ items = SESSION_ITEMS }: { items?: SessionItem[] }) {
  useKeyboardKeeper();
  const [index, setIndex] = useState(0);
  const item = items[index];
  if (!item) return <p>Done</p>;
  return (
    <TextInputExercise
      key={item.id}
      {...defaultProps}
      itemId={item.id}
      correctAnswer={item.answer}
      placeholder={item.placeholder}
      prompt={<div>{item.prompt}</div>}
      onAnswer={() => setIndex((i) => i + 1)}
    />
  );
}

/** Waits one animation frame, after which the window Enter listener is attached. */
const nextFrame = () => act(() => new Promise((resolve) => requestAnimationFrame(resolve)));

function expectFocused(input: HTMLElement) {
  expect(isKeyboardKeeper(document.activeElement)).toBe(false);
  expect(document.activeElement).toBe(input);
}

describe('TextInputExercise', () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it('renders the prompt, placeholder and progress header', () => {
    const onStop = jest.fn();
    renderWithProviders(
      <TextInputExercise
        {...defaultProps}
        onAnswer={jest.fn()}
        progress={{ currentIndex: 1, total: 5, onStop }}
      />,
    );

    expect(screen.getByText('What is tea?')).toBeInTheDocument();
    expect(screen.getByPlaceholderText('Enter answer...')).toBeInTheDocument();
    expect(screen.getByText('2 / 5')).toBeInTheDocument();
  });

  it('disables the check button while the input is empty', () => {
    renderWithProviders(<TextInputExercise {...defaultProps} onAnswer={jest.fn()} />);

    expect(screen.getByRole('button', { name: 'Check' })).toBeDisabled();
  });

  it('accepts the correct answer after trimming and case normalization, then calls onAnswer', async () => {
    jest.useFakeTimers();
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    const onAnswer = jest.fn();
    renderWithProviders(<TextInputExercise {...defaultProps} onAnswer={onAnswer} />);

    await user.type(screen.getByPlaceholderText('Enter answer...'), '  ČAJ  '.trim());

    expect(await screen.findByText('Correct!')).toBeInTheDocument();
    expect(onAnswer).not.toHaveBeenCalled();

    jest.advanceTimersByTime(1000);

    expect(onAnswer).toHaveBeenCalledWith({
      itemId: 'item1',
      givenAnswer: 'ČAJ',
      isCorrect: true,
    });
  });

  it('rejects a wrong answer, shows feedback, and calls onAnswer with isCorrect=false on Next', async () => {
    const user = userEvent.setup();
    const onAnswer = jest.fn();
    renderWithProviders(<TextInputExercise {...defaultProps} onAnswer={onAnswer} />);

    await user.type(screen.getByPlaceholderText('Enter answer...'), 'kava');
    await user.click(screen.getByRole('button', { name: 'Check' }));

    expect(screen.getByText('Incorrect. The correct answer is: čaj')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Check' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Next' }));

    expect(onAnswer).toHaveBeenCalledWith({
      itemId: 'item1',
      givenAnswer: 'kava',
      isCorrect: false,
    });
  });

  it('checks the answer when Enter is pressed with non-empty input', async () => {
    const user = userEvent.setup();
    renderWithProviders(<TextInputExercise {...defaultProps} onAnswer={jest.fn()} />);

    await user.type(screen.getByPlaceholderText('Enter answer...'), 'kava{Enter}');

    expect(screen.getByText('Incorrect. The correct answer is: čaj')).toBeInTheDocument();
  });

  it('reveals the next character of the answer when the hint button is used', async () => {
    const user = userEvent.setup();
    renderWithProviders(<TextInputExercise {...defaultProps} onAnswer={jest.fn()} />);

    await user.click(screen.getByTitle('Hint'));

    expect(screen.getByPlaceholderText('Enter answer...')).toHaveValue('č');
  });

  it('turns off keyboard suggestions, autocorrect and auto-capitalization', () => {
    renderWithProviders(<TextInputExercise {...defaultProps} onAnswer={jest.fn()} />);

    const input = screen.getByPlaceholderText('Enter answer...');
    expect(input).toHaveAttribute('autocomplete', 'off');
    expect(input).toHaveAttribute('autocorrect', 'off');
    expect(input).toHaveAttribute('autocapitalize', 'none');
    expect(input).toHaveAttribute('spellcheck', 'false');
  });

  it('keeps the input focused after a wrong answer and advances once on Enter', async () => {
    const user = userEvent.setup();
    const onAnswer = jest.fn();
    renderWithProviders(<TextInputExercise {...defaultProps} onAnswer={onAnswer} />);

    const input = screen.getByPlaceholderText('Enter answer...');
    await user.type(input, 'kava{Enter}');

    // Focus stays on the input so the mobile keyboard does not close; typing is ignored
    expect(input).toHaveFocus();
    expect(input).toBeEnabled();
    await user.type(input, 'x');
    expect(input).toHaveValue('kava');

    // The window Enter listener is attached on the next animation frame
    await act(() => new Promise((resolve) => requestAnimationFrame(resolve)));
    await user.keyboard('{Enter}');

    expect(onAnswer).toHaveBeenCalledTimes(1);
    expect(onAnswer).toHaveBeenCalledWith({
      itemId: 'item1',
      givenAnswer: 'kava',
      isCorrect: false,
    });
  });

  it('keeps the input focused when the Check button is pressed', async () => {
    const user = userEvent.setup();
    renderWithProviders(<TextInputExercise {...defaultProps} onAnswer={jest.fn()} />);

    const input = screen.getByPlaceholderText('Enter answer...');
    await user.type(input, 'kava');
    await user.click(screen.getByRole('button', { name: 'Check' }));

    expect(input).toHaveFocus();
  });

  it('without acceptVariants a single variant is not accepted', async () => {
    const user = userEvent.setup();
    const onAnswer = jest.fn();
    renderWithProviders(
      <TextInputExercise
        {...defaultProps}
        correctAnswer="sam, si"
        incorrectMessage="Incorrect. The correct answer is: sam, si"
        onAnswer={onAnswer}
      />,
    );

    await user.type(screen.getByPlaceholderText('Enter answer...'), 'sam');

    expect(screen.queryByText('Correct!')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Check' }));
    expect(screen.getByText('Incorrect. The correct answer is: sam, si')).toBeInTheDocument();
  });

  describe('with acceptVariants', () => {
    const variantProps = {
      ...defaultProps,
      correctAnswer: 'в настоящее время, сейчас',
      incorrectMessage: 'Incorrect. Correct answer: в настоящее время, сейчас',
      acceptVariants: true,
    };

    it('accepts one variant automatically, then calls onAnswer after the delay', async () => {
      jest.useFakeTimers();
      const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
      const onAnswer = jest.fn();
      renderWithProviders(<TextInputExercise {...variantProps} onAnswer={onAnswer} />);

      await user.type(screen.getByPlaceholderText('Enter answer...'), '  СЕЙЧАС');

      expect(await screen.findByText('Correct!')).toBeInTheDocument();
      expect(onAnswer).not.toHaveBeenCalled();

      jest.advanceTimersByTime(1000);

      expect(onAnswer).toHaveBeenCalledWith({
        itemId: 'item1',
        givenAnswer: '  СЕЙЧАС',
        isCorrect: true,
      });
    });

    it.each([
      ['в настоящее время', 'в настоящее время, сейчас'],
      ['теперь', 'сейчас; теперь'],
      ['теперь', 'сейчас/теперь'],
    ])('accepts the variant «%s» of «%s»', async (typed, correctAnswer) => {
      const user = userEvent.setup();
      renderWithProviders(
        <TextInputExercise {...variantProps} correctAnswer={correctAnswer} onAnswer={jest.fn()} />,
      );

      await user.type(screen.getByPlaceholderText('Enter answer...'), typed);

      expect(screen.getByText('Correct!')).toBeInTheDocument();
    });

    it('accepts the whole original string pasted in another case with surrounding spaces', async () => {
      const user = userEvent.setup();
      renderWithProviders(<TextInputExercise {...variantProps} onAnswer={jest.fn()} />);

      await user.click(screen.getByPlaceholderText('Enter answer...'));
      await user.paste('  В НАСТОЯЩЕЕ ВРЕМЯ, СЕЙЧАС  ');

      expect(screen.getByText('Correct!')).toBeInTheDocument();
    });

    it.each([
      ['дом', 'дом'],
      ['сейчас', 'сейчас,'],
      ['теперь', 'сейчас, , теперь'],
    ])(
      'accepts a single-variant answer and non-empty variants around empty ones («%s» of «%s»)',
      async (typed, correctAnswer) => {
        const user = userEvent.setup();
        renderWithProviders(
          <TextInputExercise
            {...variantProps}
            correctAnswer={correctAnswer}
            onAnswer={jest.fn()}
          />,
        );

        await user.type(screen.getByPlaceholderText('Enter answer...'), typed);

        expect(screen.getByText('Correct!')).toBeInTheDocument();
      },
    );

    it('keeps Check disabled and ignores Enter for an empty input', async () => {
      const user = userEvent.setup();
      const onAnswer = jest.fn();
      renderWithProviders(
        <TextInputExercise
          {...variantProps}
          correctAnswer="сейчас, , теперь"
          onAnswer={onAnswer}
        />,
      );

      expect(screen.getByRole('button', { name: 'Check' })).toBeDisabled();
      await user.type(screen.getByPlaceholderText('Enter answer...'), '{Enter}');

      expect(screen.queryByText('Correct!')).not.toBeInTheDocument();
      expect(screen.queryByText(variantProps.incorrectMessage)).not.toBeInTheDocument();
      expect(onAnswer).not.toHaveBeenCalled();
    });

    it('rejects an input that matches no variant and shows the incorrect message with Next', async () => {
      const user = userEvent.setup();
      renderWithProviders(<TextInputExercise {...variantProps} onAnswer={jest.fn()} />);

      await user.type(screen.getByPlaceholderText('Enter answer...'), 'сейч{Enter}');

      expect(screen.getByText(variantProps.incorrectMessage)).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Next' })).toBeInTheDocument();
    });

    it('rejects a reordered combination of variants pasted at once', async () => {
      const user = userEvent.setup();
      renderWithProviders(
        <TextInputExercise
          {...variantProps}
          correctAnswer="сейчас, , теперь"
          incorrectMessage="Incorrect. Correct answer: сейчас, , теперь"
          onAnswer={jest.fn()}
        />,
      );

      await user.click(screen.getByPlaceholderText('Enter answer...'));
      await user.paste('теперь сейчас');
      await user.click(screen.getByRole('button', { name: 'Check' }));

      expect(screen.getByText('Incorrect. Correct answer: сейчас, , теперь')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Next' })).toBeInTheDocument();
    });

    it('accepts a Croatian variant', async () => {
      const user = userEvent.setup();
      renderWithProviders(
        <TextInputExercise {...variantProps} correctAnswer="sada, trenutno" onAnswer={jest.fn()} />,
      );

      await user.type(screen.getByPlaceholderText('Enter answer...'), 'trenutno');

      expect(screen.getByText('Correct!')).toBeInTheDocument();
    });

    it('hint extends the variant with the longest matching prefix', async () => {
      const user = userEvent.setup();
      renderWithProviders(<TextInputExercise {...variantProps} onAnswer={jest.fn()} />);

      const input = screen.getByPlaceholderText('Enter answer...');
      await user.type(input, 'се');
      await user.click(screen.getByTitle('Hint'));

      expect(input).toHaveValue('сей');
    });

    it('hint falls back to the first variant', async () => {
      const user = userEvent.setup();
      renderWithProviders(<TextInputExercise {...variantProps} onAnswer={jest.fn()} />);

      const input = screen.getByPlaceholderText('Enter answer...');
      await user.click(screen.getByTitle('Hint'));
      expect(input).toHaveValue('в');

      await user.clear(input);
      await user.type(input, 'х');
      await user.click(screen.getByTitle('Hint'));
      expect(input).toHaveValue('в');
    });

    it('hint that completes a variant auto-checks as incorrect', async () => {
      const user = userEvent.setup();
      const onAnswer = jest.fn();
      renderWithProviders(
        <TextInputExercise
          {...variantProps}
          correctAnswer="да, нет"
          incorrectMessage="Incorrect. Correct answer: да, нет"
          onAnswer={onAnswer}
        />,
      );

      const input = screen.getByPlaceholderText('Enter answer...');
      await user.type(input, 'не');
      await user.click(screen.getByTitle('Hint'));

      expect(input).toHaveValue('нет');
      expect(screen.getByText('Incorrect. Correct answer: да, нет')).toBeInTheDocument();

      await user.click(screen.getByRole('button', { name: 'Next' }));

      expect(onAnswer).toHaveBeenCalledWith({
        itemId: 'item1',
        givenAnswer: 'нет',
        isCorrect: false,
      });
    });

    it('accepts at the first matching variant when one variant is a prefix of another', async () => {
      jest.useFakeTimers();
      const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
      const onAnswer = jest.fn();
      renderWithProviders(
        <TextInputExercise {...variantProps} correctAnswer="сей, сейчас" onAnswer={onAnswer} />,
      );

      await user.type(screen.getByPlaceholderText('Enter answer...'), 'сейчас');
      jest.advanceTimersByTime(1000);

      expect(onAnswer).toHaveBeenCalledTimes(1);
      expect(onAnswer).toHaveBeenCalledWith({
        itemId: 'item1',
        givenAnswer: 'сей',
        isCorrect: true,
      });
    });
  });
});

describe.each(RENDER_MODES)('TextInputExercise focus on a new item (%s)', (_label, Wrapper) => {
  applyRenderMode(Wrapper);

  afterEach(() => {
    jest.useRealTimers();
  });

  it("focuses the first item's input on mount and typing goes into it", async () => {
    const user = userEvent.setup();
    renderWithProviders(
      <Wrapper>
        <KeeperSession />
      </Wrapper>,
    );

    const input = screen.getByPlaceholderText('Answer 1...');
    expectFocused(input);

    await user.keyboard('vo');
    expect(input).toHaveValue('vo');
  });

  it("focuses the next item's input after a correct answer auto-advances", async () => {
    jest.useFakeTimers();
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    renderWithProviders(
      <Wrapper>
        <KeeperSession />
      </Wrapper>,
    );

    await user.keyboard('voda');
    expect(screen.getByText('Correct!')).toBeInTheDocument();
    act(() => jest.advanceTimersByTime(1000));

    const next = screen.getByPlaceholderText('Answer 2...');
    expectFocused(next);
    await user.keyboard('ka');
    expect(next).toHaveValue('ka');
  });

  it("focuses the next item's input after a wrong answer and Enter", async () => {
    const user = userEvent.setup();
    renderWithProviders(
      <Wrapper>
        <KeeperSession />
      </Wrapper>,
    );

    await user.keyboard('xyz{Enter}');
    expect(screen.getByText(defaultProps.incorrectMessage)).toBeInTheDocument();
    await nextFrame();
    await user.keyboard('{Enter}');

    const next = screen.getByPlaceholderText('Answer 2...');
    expectFocused(next);
    await user.keyboard('ka');
    expect(next).toHaveValue('ka');
  });

  it("focuses the next item's input after a wrong answer and the Next button", async () => {
    const user = userEvent.setup();
    renderWithProviders(
      <Wrapper>
        <KeeperSession />
      </Wrapper>,
    );

    await user.keyboard('xyz{Enter}');
    await user.click(screen.getByRole('button', { name: 'Next' }));

    const next = screen.getByPlaceholderText('Answer 2...');
    expectFocused(next);
    await user.keyboard('ka');
    expect(next).toHaveValue('ka');
  });
});
