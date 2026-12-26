import { act, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { DictionaryPracticeItem } from '@cro/shared';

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
) {
  return renderWithProviders(<DictionaryPracticePage />, undefined, {
    initialEntries: [{ pathname: '/dictionary/practice/s1', state: { items, direction } }],
  });
}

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
