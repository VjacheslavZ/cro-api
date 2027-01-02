import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { renderWithProviders } from '../../../test-utils/renderWithProviders';
import { apiClient } from '../../../api/client';
import { BuildSentenceTab } from './index';
import type { GeneratedItem } from './schema';

jest.mock('../../../api/client', () => ({
  apiClient: {
    get: jest.fn(),
    post: jest.fn(),
  },
}));

const mockedApiClient = apiClient as jest.Mocked<typeof apiClient>;

const ITEMS_PATH = '/admin/topics/t1/build-sentence-items';

function generated(sentence: string): GeneratedItem {
  return {
    sentenceHr: sentence,
    translationRu: `ru ${sentence}`,
    translationUk: `uk ${sentence}`,
    translationEn: `en ${sentence}`,
    collectionWords: [],
    words: sentence.split(' ').map((wordHr, position) => ({
      wordHr,
      position,
      distractors: [1, 2, 3, 4, 5].map((n) => `${wordHr}${n}`),
      distractorSetName: null,
      distractorOptions: [],
    })),
  };
}

const itemRequests = () => mockedApiClient.get.mock.calls.filter(([path]) => path === ITEMS_PATH);

describe('BuildSentenceTab', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    localStorage.clear();
    mockedApiClient.get.mockResolvedValue({ data: [] });
  });

  it('opens the Generate items panel', async () => {
    const user = userEvent.setup();
    renderWithProviders(<BuildSentenceTab topicId="t1" />);

    await user.click(await screen.findByRole('button', { name: 'Generate items' }));

    expect(screen.getByLabelText('Prompt')).toBeInTheDocument();
    expect(screen.getByLabelText('Amount')).toHaveValue(1);
    expect(screen.getByLabelText('Dictionary Collections')).toBeInTheDocument();
    await waitFor(() =>
      expect(mockedApiClient.get).toHaveBeenCalledWith('/admin/dictionary-collections'),
    );

    await user.click(screen.getByRole('button', { name: 'Close generator' }));
    expect(screen.queryByLabelText('Prompt')).not.toBeInTheDocument();
  });

  it('keeps the generator open after Save selected', async () => {
    localStorage.setItem('bsa_prompt_t1', 'Sentences with biti');
    mockedApiClient.post
      .mockResolvedValueOnce({
        data: {
          requested: 1,
          items: [generated('Ja sam')],
          shortfall: { duplicates: 0, invalid: 0 },
        },
      })
      .mockResolvedValueOnce({ data: [] });
    const user = userEvent.setup();
    renderWithProviders(<BuildSentenceTab topicId="t1" />);

    await user.click(await screen.findByRole('button', { name: 'Generate items' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Generate' })).toBeEnabled());
    await user.click(screen.getByRole('button', { name: 'Generate' }));
    await user.click(await screen.findByRole('button', { name: /Save selected/ }));

    await waitFor(() =>
      expect(screen.queryByRole('group', { name: 'Example 1' })).not.toBeInTheDocument(),
    );
    await waitFor(() => expect(itemRequests()).toHaveLength(2));
    expect(screen.getByLabelText('Prompt')).toHaveValue('Sentences with biti');
    expect(screen.getByRole('button', { name: 'Close generator' })).toBeInTheDocument();
  });

  it('keeps the generator and the old rows when the refresh after a save fails', async () => {
    localStorage.setItem('bsa_prompt_t1', 'Sentences with biti');
    const row = {
      id: 'i1',
      translationRu: 'ru',
      translationUk: 'uk',
      translationEn: 'The old row',
      sortOrder: 0,
      createdAt: '2026-01-01T00:00:00.000Z',
      words: [{ id: 'w1', wordHr: 'Stari', position: 0, distractors: [] }],
    };
    mockedApiClient.get.mockImplementation(async (path) => {
      if (path !== ITEMS_PATH) return { data: [] };
      if (itemRequests().length > 1) throw new Error('Network Error');
      return { data: [row] };
    });
    mockedApiClient.post
      .mockResolvedValueOnce({
        data: {
          requested: 2,
          items: [generated('Ja sam'), generated('Ti si')],
          shortfall: { duplicates: 0, invalid: 0 },
        },
      })
      .mockResolvedValueOnce({ data: [] });
    const user = userEvent.setup();
    renderWithProviders(<BuildSentenceTab topicId="t1" />);

    await user.click(await screen.findByRole('button', { name: 'Generate items' }));
    const amount = screen.getByLabelText('Amount');
    await user.clear(amount);
    await user.type(amount, '3');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Generate' })).toBeEnabled());
    await user.click(screen.getByRole('button', { name: 'Generate' }));
    await user.click(await screen.findByRole('checkbox', { name: 'Save example 2' }));
    await user.click(screen.getByRole('button', { name: /Save selected/ }));

    expect(await screen.findByText('Failed to load items')).toBeInTheDocument();
    expect(await screen.findByText('Saved 1 item')).toBeInTheDocument();
    expect(screen.getByLabelText('Prompt')).toHaveValue('Sentences with biti');
    expect(screen.getByLabelText('Amount')).toHaveValue(3);
    expect(screen.getByLabelText('Croatian sentence')).toHaveValue('Ti si');
    expect(screen.getByText('The old row')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Close generator' })).toBeInTheDocument();
  });

  it('shows only the error when the first load fails', async () => {
    mockedApiClient.get.mockRejectedValue(new Error('Network Error'));
    renderWithProviders(<BuildSentenceTab topicId="t1" />);

    expect(await screen.findByText('Failed to load items')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Generate items' })).not.toBeInTheDocument();
  });

  it('has no single-sentence generator in the Add Item form', async () => {
    const user = userEvent.setup();
    renderWithProviders(<BuildSentenceTab topicId="t1" />);

    await user.click(await screen.findByRole('button', { name: 'Add Item' }));

    expect(screen.getByRole('button', { name: 'Create' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Generate sentence' })).not.toBeInTheDocument();
    expect(screen.queryByText(/Format prompt/)).not.toBeInTheDocument();
    expect(screen.queryByPlaceholderText('Promt')).not.toBeInTheDocument();
  });
});
