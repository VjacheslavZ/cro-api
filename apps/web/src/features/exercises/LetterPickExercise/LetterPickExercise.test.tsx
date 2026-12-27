import { act, fireEvent, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import type { PoolLetter } from './helpers';
import { renderWithProviders } from '../../../test-utils/renderWithProviders';
import { LetterPickExercise } from './LetterPickExercise';

// Deterministic, unshuffled pool: the word's own letters plus one distractor 'z',
// so tests can reliably target "the correct next letter" vs. "a wrong letter".
jest.mock('./helpers', () => ({
  buildPool: (wordHr: string): PoolLetter[] => [
    ...wordHr
      .toLowerCase()
      .split('')
      .map((char, idx) => ({ id: idx, char, used: false })),
    { id: 999, char: 'z', used: false },
  ],
}));

interface FakeAudio {
  currentTime: number;
  play: jest.Mock;
  pause: jest.Mock;
}

/**
 * Replaces `window.Audio` with a fake. `timesAtPlay` records `currentTime` at each
 * `play()` call; the fake then moves it to 0.4 to simulate playback progress.
 */
function installFakeAudio(playImpl: () => unknown = () => Promise.resolve()) {
  const instances: FakeAudio[] = [];
  const timesAtPlay: number[] = [];
  const ctor = jest.spyOn(window, 'Audio').mockImplementation(() => {
    const audio: FakeAudio = {
      currentTime: 0,
      play: jest.fn(() => {
        timesAtPlay.push(audio.currentTime);
        audio.currentTime = 0.4;
        return playImpl();
      }),
      pause: jest.fn(),
    };
    instances.push(audio);
    return audio as unknown as HTMLAudioElement;
  });
  const playCount = () => instances.reduce((sum, a) => sum + a.play.mock.calls.length, 0);
  return { ctor, instances, timesAtPlay, playCount };
}

async function completeKruh(user: ReturnType<typeof userEvent.setup>) {
  for (const name of ['K', 'R', 'U', 'H']) {
    await user.click(screen.getByRole('button', { name }));
  }
}

describe('LetterPickExercise', () => {
  it('shows the translation prompt and empty slots initially', () => {
    renderWithProviders(
      <LetterPickExercise itemId="item1" wordHr="kruh" translation="bread" onAnswer={jest.fn()} />,
    );

    expect(screen.getByText('bread')).toBeInTheDocument();
    expect(screen.getByText('Build the Croatian word:')).toBeInTheDocument();
    expect(screen.queryByText('Perfect! No mistakes!')).not.toBeInTheDocument();
  });

  it('completes the word without errors when letters are tapped in order', async () => {
    const user = userEvent.setup();
    renderWithProviders(
      <LetterPickExercise itemId="item1" wordHr="kruh" translation="bread" onAnswer={jest.fn()} />,
    );

    await user.click(screen.getByRole('button', { name: 'K' }));
    await user.click(screen.getByRole('button', { name: 'R' }));
    await user.click(screen.getByRole('button', { name: 'U' }));
    await user.click(screen.getByRole('button', { name: 'H' }));

    expect(screen.getByText('Perfect! No mistakes!')).toBeInTheDocument();
  });

  it('marks a wrong-letter tap as an error and shows the "with errors" state after completion', async () => {
    const user = userEvent.setup();
    renderWithProviders(
      <LetterPickExercise itemId="item1" wordHr="kruh" translation="bread" onAnswer={jest.fn()} />,
    );

    // 'z' is not the expected first letter ('k') — should not place a letter, just flash an error.
    await user.click(screen.getByRole('button', { name: 'Z' }));
    await user.click(screen.getByRole('button', { name: 'K' }));
    await user.click(screen.getByRole('button', { name: 'R' }));
    await user.click(screen.getByRole('button', { name: 'U' }));
    await user.click(screen.getByRole('button', { name: 'H' }));

    expect(screen.getByText('Completed with errors')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Next/i })).toBeInTheDocument();
  });

  it('reports isCorrect=false and the original word via onAnswer after an errored completion', async () => {
    const onAnswer = jest.fn();
    const user = userEvent.setup();
    renderWithProviders(
      <LetterPickExercise itemId="item1" wordHr="kruh" translation="bread" onAnswer={onAnswer} />,
    );

    await user.click(screen.getByRole('button', { name: 'Z' }));
    await user.click(screen.getByRole('button', { name: 'K' }));
    await user.click(screen.getByRole('button', { name: 'R' }));
    await user.click(screen.getByRole('button', { name: 'U' }));
    await user.click(screen.getByRole('button', { name: 'H' }));

    await user.click(screen.getByRole('button', { name: /Next/i }));

    expect(onAnswer).toHaveBeenCalledWith({
      itemId: 'item1',
      givenAnswer: 'kruh',
      isCorrect: false,
    });
  });

  it('resets placed letters back to the pool when Reset is clicked', async () => {
    const user = userEvent.setup();
    renderWithProviders(
      <LetterPickExercise itemId="item1" wordHr="kruh" translation="bread" onAnswer={jest.fn()} />,
    );

    await user.click(screen.getByRole('button', { name: 'K' }));
    expect(screen.getByText('Reset')).toBeInTheDocument();

    await user.click(screen.getByText('Reset'));

    expect(screen.queryByText('Reset')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'K' })).toBeInTheDocument();
  });

  it('renders the ExerciseProgressHeader with progress info and wires the stop button', async () => {
    const onStop = jest.fn();
    const user = userEvent.setup();
    renderWithProviders(
      <LetterPickExercise
        itemId="item1"
        wordHr="kruh"
        translation="bread"
        onAnswer={jest.fn()}
        progress={{ currentIndex: 1, total: 5, onStop }}
      />,
    );

    expect(screen.getByText('2 / 5')).toBeInTheDocument();

    await user.click(screen.getByText('Stop'));
    expect(onStop).toHaveBeenCalled();
  });

  describe('error sound', () => {
    let audio: ReturnType<typeof installFakeAudio>;
    const originalAudio = window.Audio;

    beforeEach(() => {
      audio = installFakeAudio();
    });

    afterEach(() => {
      jest.restoreAllMocks();
      window.Audio = originalAudio;
    });

    it('plays the error sound when a wrong tile is clicked', async () => {
      const user = userEvent.setup();
      renderWithProviders(
        <LetterPickExercise
          itemId="item1"
          wordHr="kruh"
          translation="bread"
          onAnswer={jest.fn()}
        />,
      );

      await user.click(screen.getByRole('button', { name: 'Z' }));

      expect(audio.ctor).toHaveBeenCalledWith('test-file-stub');
      expect(audio.playCount()).toBe(1);
    });

    it('plays the error sound when a wrong letter is typed', async () => {
      const user = userEvent.setup();
      renderWithProviders(
        <LetterPickExercise
          itemId="item1"
          wordHr="kruh"
          translation="bread"
          onAnswer={jest.fn()}
        />,
      );

      await user.keyboard('z');

      expect(audio.playCount()).toBe(1);
    });

    it('restarts the sound from the beginning on each wrong pick', async () => {
      const user = userEvent.setup();
      renderWithProviders(
        <LetterPickExercise
          itemId="item1"
          wordHr="kruh"
          translation="bread"
          onAnswer={jest.fn()}
        />,
      );

      await user.click(screen.getByRole('button', { name: 'Z' }));
      await user.click(screen.getByRole('button', { name: 'Z' }));
      await user.keyboard('z');

      expect(audio.ctor).toHaveBeenCalledTimes(1);
      expect(audio.playCount()).toBe(3);
      expect(audio.timesAtPlay).toEqual([0, 0, 0]);
    });

    it('does not play for a correct pick, hint, Reset, or a character with no tile', async () => {
      const user = userEvent.setup();
      const { unmount } = renderWithProviders(
        <LetterPickExercise
          itemId="item1"
          wordHr="kruh"
          translation="bread"
          onAnswer={jest.fn()}
        />,
      );

      await user.click(screen.getByRole('button', { name: 'K' }));
      await user.click(screen.getByRole('button', { name: /Hint/i }));
      await user.click(screen.getByText('Reset'));
      await user.keyboard('q');

      expect(audio.playCount()).toBe(0);
      unmount();

      // Scoring is unchanged: a character with no tile is not an error...
      const noTile = renderWithProviders(
        <LetterPickExercise
          itemId="item2"
          wordHr="kruh"
          translation="bread"
          onAnswer={jest.fn()}
        />,
      );
      await user.keyboard('q');
      await completeKruh(user);
      expect(screen.getByText('Perfect! No mistakes!')).toBeInTheDocument();
      noTile.unmount();

      // ...and the hint still counts as one.
      renderWithProviders(
        <LetterPickExercise
          itemId="item3"
          wordHr="kruh"
          translation="bread"
          onAnswer={jest.fn()}
        />,
      );
      await user.click(screen.getByRole('button', { name: /Hint/i }));
      for (const name of ['R', 'U', 'H']) {
        await user.click(screen.getByRole('button', { name }));
      }
      expect(screen.getByText('Completed with errors')).toBeInTheDocument();
      expect(audio.playCount()).toBe(0);
    });

    it('keeps working when playback fails', async () => {
      jest.restoreAllMocks();
      installFakeAudio(() => Promise.reject(new DOMException('', 'NotAllowedError')));

      const runErroredFlow = async () => {
        const onAnswer = jest.fn();
        const user = userEvent.setup();
        const view = renderWithProviders(
          <LetterPickExercise
            itemId="item1"
            wordHr="kruh"
            translation="bread"
            onAnswer={onAnswer}
          />,
        );

        await user.click(screen.getByRole('button', { name: 'Z' }));
        expect(screen.getByRole('button', { name: 'Z' })).toHaveClass('border-destructive');

        await completeKruh(user);
        expect(screen.getByText('Completed with errors')).toBeInTheDocument();

        await user.click(screen.getByRole('button', { name: /Next/i }));
        expect(onAnswer).toHaveBeenCalledWith({
          itemId: 'item1',
          givenAnswer: 'kruh',
          isCorrect: false,
        });
        view.unmount();
      };

      await runErroredFlow();

      jest.restoreAllMocks();
      // @ts-expect-error -- simulate an environment without HTMLAudioElement
      delete window.Audio;
      await runErroredFlow();
    });
  });

  describe('Space key', () => {
    let audio: ReturnType<typeof installFakeAudio>;
    const originalAudio = window.Audio;

    beforeEach(() => {
      audio = installFakeAudio();
    });

    afterEach(() => {
      jest.restoreAllMocks();
      window.Audio = originalAudio;
    });

    // Pool for "a b": a(0), ' '(1), b(2), z(999).
    const getSpaceTile = () => {
      const tile = screen.getAllByRole('button').find((b) => b.textContent === ' ');
      if (!tile) throw new Error('space tile not found');
      return tile;
    };
    const emptySlots = () => screen.queryAllByText('_').length;

    it('prevents the default of Space keydown while incomplete, wherever focus is', () => {
      const kruh = renderWithProviders(
        <LetterPickExercise
          itemId="item1"
          wordHr="kruh"
          translation="bread"
          onAnswer={jest.fn()}
        />,
      );
      expect(fireEvent.keyDown(document.body, { key: ' ' })).toBe(false);
      const z = screen.getByRole('button', { name: 'Z' });
      act(() => z.focus());
      expect(fireEvent.keyDown(z, { key: ' ' })).toBe(false);
      // Unchanged keys: Space with a modifier and letter keys keep their default.
      expect(fireEvent.keyDown(document.body, { key: ' ', ctrlKey: true })).toBe(true);
      expect(fireEvent.keyDown(document.body, { key: 'k' })).toBe(true);
      kruh.unmount();

      renderWithProviders(
        <LetterPickExercise itemId="item2" wordHr="a b" translation="x y" onAnswer={jest.fn()} />,
      );
      expect(fireEvent.keyDown(document.body, { key: ' ' })).toBe(false);
      const zTile = screen.getByRole('button', { name: 'Z' });
      act(() => zTile.focus());
      expect(fireEvent.keyDown(zTile, { key: ' ' })).toBe(false);
    });

    it('Space with a focused tile places exactly one space and does not activate the tile', async () => {
      const user = userEvent.setup();
      renderWithProviders(
        <LetterPickExercise itemId="item1" wordHr="a b" translation="x y" onAnswer={jest.fn()} />,
      );

      await user.click(screen.getByRole('button', { name: 'A' }));
      expect(emptySlots()).toBe(2);

      const z = screen.getByRole('button', { name: 'Z' });
      act(() => z.focus());
      await user.keyboard(' ');

      expect(emptySlots()).toBe(1);
      expect(screen.getByRole('button', { name: 'Z' })).not.toHaveClass('border-destructive');
      expect(audio.playCount()).toBe(0);

      await user.click(screen.getByRole('button', { name: 'B' }));
      expect(screen.getByText('Perfect! No mistakes!')).toBeInTheDocument();
    });

    it('Space with the Hint button focused does not apply the hint', async () => {
      const user = userEvent.setup();
      renderWithProviders(
        <LetterPickExercise itemId="item1" wordHr="a b" translation="x y" onAnswer={jest.fn()} />,
      );

      await user.click(screen.getByRole('button', { name: 'A' }));
      const hint = screen.getByRole('button', { name: /Hint/i });
      act(() => hint.focus());
      await user.keyboard(' ');

      expect(emptySlots()).toBe(1);
      expect(screen.getByRole('button', { name: 'B' })).toBeInTheDocument();

      await user.click(screen.getByRole('button', { name: 'B' }));
      expect(screen.getByText('Perfect! No mistakes!')).toBeInTheDocument();
    });

    it('cancels the keyup default of a handled Space press (Firefox activation path)', async () => {
      const user = userEvent.setup();
      renderWithProviders(
        <LetterPickExercise itemId="item1" wordHr="a b" translation="x y" onAnswer={jest.fn()} />,
      );

      await user.click(screen.getByRole('button', { name: 'A' }));
      const z = screen.getByRole('button', { name: 'Z' });
      act(() => z.focus());

      expect(fireEvent.keyDown(z, { key: ' ' })).toBe(false);
      expect(fireEvent.keyUp(z, { key: ' ' })).toBe(false);
    });

    it('Space when a space tile exists but is not expected counts as a wrong pick', async () => {
      const onAnswer = jest.fn();
      const user = userEvent.setup();
      renderWithProviders(
        <LetterPickExercise itemId="item1" wordHr="a b" translation="x y" onAnswer={onAnswer} />,
      );

      expect(fireEvent.keyDown(document.body, { key: ' ' })).toBe(false);
      fireEvent.keyUp(document.body, { key: ' ' });

      expect(getSpaceTile()).toHaveClass('border-destructive');
      expect(audio.playCount()).toBe(1);
      expect(emptySlots()).toBe(3);

      await user.click(screen.getByRole('button', { name: 'A' }));
      await user.click(getSpaceTile());
      await user.click(screen.getByRole('button', { name: 'B' }));
      expect(screen.getByText('Completed with errors')).toBeInTheDocument();

      await user.click(screen.getByRole('button', { name: /Next/i }));
      expect(onAnswer).toHaveBeenCalledWith({
        itemId: 'item1',
        givenAnswer: 'a b',
        isCorrect: false,
      });
    });

    it('Space with no unused space tile does nothing but still prevents scroll', async () => {
      const user = userEvent.setup();
      const kruh = renderWithProviders(
        <LetterPickExercise
          itemId="item1"
          wordHr="kruh"
          translation="bread"
          onAnswer={jest.fn()}
        />,
      );

      expect(fireEvent.keyDown(document.body, { key: ' ' })).toBe(false);
      fireEvent.keyUp(document.body, { key: ' ' });
      expect(emptySlots()).toBe(4);
      expect(audio.playCount()).toBe(0);
      await completeKruh(user);
      expect(screen.getByText('Perfect! No mistakes!')).toBeInTheDocument();
      kruh.unmount();

      renderWithProviders(
        <LetterPickExercise itemId="item2" wordHr="a b" translation="x y" onAnswer={jest.fn()} />,
      );
      await user.click(screen.getByRole('button', { name: 'A' }));
      await user.click(getSpaceTile());
      expect(emptySlots()).toBe(1);

      expect(fireEvent.keyDown(document.body, { key: ' ' })).toBe(false);
      fireEvent.keyUp(document.body, { key: ' ' });
      expect(emptySlots()).toBe(1);
      expect(audio.playCount()).toBe(0);

      await user.click(screen.getByRole('button', { name: 'B' }));
      expect(screen.getByText('Perfect! No mistakes!')).toBeInTheDocument();
    });

    it('after completion Space is left to the browser', async () => {
      const onAnswer = jest.fn();
      const user = userEvent.setup();
      renderWithProviders(
        <LetterPickExercise itemId="item1" wordHr="kruh" translation="bread" onAnswer={onAnswer} />,
      );

      await user.click(screen.getByRole('button', { name: 'Z' }));
      await completeKruh(user);
      const next = screen.getByRole('button', { name: /Next/i });
      expect(audio.playCount()).toBe(1);

      expect(fireEvent.keyDown(document.body, { key: ' ' })).toBe(true);
      expect(fireEvent.keyUp(document.body, { key: ' ' })).toBe(true);

      act(() => next.focus());
      await user.keyboard(' ');

      expect(onAnswer).toHaveBeenCalledWith({
        itemId: 'item1',
        givenAnswer: 'kruh',
        isCorrect: false,
      });
      expect(audio.playCount()).toBe(1);
    });

    it('removes the window key listeners on unmount', () => {
      const removeSpy = jest.spyOn(window, 'removeEventListener');
      const { unmount } = renderWithProviders(
        <LetterPickExercise
          itemId="item1"
          wordHr="kruh"
          translation="bread"
          onAnswer={jest.fn()}
        />,
      );

      unmount();

      const removed = removeSpy.mock.calls.map(([type]) => type);
      expect(removed).toEqual(expect.arrayContaining(['keydown', 'keyup']));
    });
  });
});
