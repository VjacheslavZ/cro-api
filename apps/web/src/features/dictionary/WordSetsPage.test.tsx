import { screen } from '@testing-library/react';
import type { DictionaryCollection } from '@cro/shared';

import { apiClient } from '../../api/client';
import { cardSequence } from '../../test-utils/cardSequence';
import { renderWithProviders } from '../../test-utils/renderWithProviders';
import { WordSetsPage } from './WordSetsPage';

jest.mock('../../api/client', () => ({
  apiClient: { get: jest.fn() },
}));

const mockedApiClient = apiClient as unknown as { get: jest.Mock };

const NAMES = ['Set A', 'Set B', 'Set C', 'Set D'];

function wordSets(sortOrders: number[]): DictionaryCollection[] {
  return sortOrders.map((sortOrder, i) => ({
    id: `s${i}`,
    name: NAMES[i],
    description: null,
    isPublic: true,
    sortOrder,
    wordCount: 0,
    predefinedWordCount: 3,
    type: 'predefined',
  }));
}

function mockCollections(collections: unknown[]) {
  mockedApiClient.get.mockImplementation(async (url: string) => {
    if (url === '/dictionary/collections') return { data: collections };
    throw new Error(`unexpected GET ${url}`);
  });
}

/** The cards and dividers of the loaded page, in DOM order. */
async function pageSequence() {
  const firstCard = await screen.findByRole('button', { name: /Set A/ });
  return cardSequence(firstCard.parentElement!, NAMES);
}

describe('WordSetsPage', () => {
  beforeEach(() => {
    mockedApiClient.get.mockReset();
  });

  it('divides word sets with sort orders 1, 1, 2, 5', async () => {
    mockCollections(wordSets([1, 1, 2, 5]));

    renderWithProviders(<WordSetsPage />);

    expect(await pageSequence()).toEqual(['Set A', 'Set B', '|', 'Set C', '|', 'Set D']);
    expect(screen.getAllByRole('separator')).toHaveLength(2);
  });

  it.each([
    ['one group', [3, 3, 3], ['Set A', 'Set B', 'Set C']],
    ['one set', [3], ['Set A']],
  ])('has no divider for %s', async (_case, sortOrders, expected) => {
    mockCollections(wordSets(sortOrders));

    renderWithProviders(<WordSetsPage />);

    expect(await pageSequence()).toEqual(expected);
    expect(screen.queryByRole('separator')).not.toBeInTheDocument();
  });

  it('shows word sets without dividers when the API sends no sortOrder', async () => {
    mockCollections(wordSets([1, 2, 5]).map((set) => ({ ...set, sortOrder: undefined })));

    renderWithProviders(<WordSetsPage />);

    expect(await pageSequence()).toEqual(['Set A', 'Set B', 'Set C']);
    expect(screen.queryByRole('separator')).not.toBeInTheDocument();
  });

  it('keeps the loading, error and empty states', async () => {
    mockedApiClient.get.mockImplementation(() => new Promise(() => {}));
    const loading = renderWithProviders(<WordSetsPage />);
    expect(screen.getByRole('status')).toBeInTheDocument();
    expect(screen.queryByRole('separator')).not.toBeInTheDocument();
    loading.unmount();

    mockedApiClient.get.mockRejectedValue(new Error('network error'));
    const failed = renderWithProviders(<WordSetsPage />);
    expect(await screen.findByRole('alert')).toHaveTextContent('An error occurred');
    expect(screen.queryByRole('separator')).not.toBeInTheDocument();
    failed.unmount();

    mockCollections([]);
    renderWithProviders(<WordSetsPage />);
    expect(await screen.findByText('No word sets available yet')).toBeInTheDocument();
    expect(screen.queryByRole('separator')).not.toBeInTheDocument();
  });

  it('does not show sort order numbers', async () => {
    mockCollections(wordSets([701, 802]));

    const { container } = renderWithProviders(<WordSetsPage />);

    expect(await pageSequence()).toEqual(['Set A', '|', 'Set B']);
    expect(container.innerHTML).not.toMatch(/701|802/);
  });
});
