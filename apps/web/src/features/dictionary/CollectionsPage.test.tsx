import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useLocation } from 'react-router-dom';
import type { DictionaryCollection } from '@cro/shared';

import { apiClient } from '../../api/client';
import { cardSequence } from '../../test-utils/cardSequence';
import { renderWithProviders } from '../../test-utils/renderWithProviders';
import { CollectionsPage } from './CollectionsPage';

jest.mock('../../api/client', () => ({
  apiClient: { get: jest.fn(), post: jest.fn(), patch: jest.fn(), delete: jest.fn() },
}));

const mockedApiClient = apiClient as unknown as { get: jest.Mock };

const NAMES = ['Set A', 'Set B', 'Set C', 'Mine A', 'Mine B'];

function wordSet(name: string, sortOrder: number, wordCount: number): DictionaryCollection {
  return {
    id: name,
    name,
    description: null,
    isPublic: true,
    sortOrder,
    wordCount,
    predefinedWordCount: 9,
    type: 'predefined',
  };
}

function personal(name: string, sortOrder: number): DictionaryCollection {
  return {
    id: name,
    name,
    description: null,
    isPublic: false,
    sortOrder,
    wordCount: 2,
    type: 'personal',
  };
}

function LocationProbe() {
  const { pathname, search } = useLocation();
  return <output data-testid="location">{pathname + search}</output>;
}

function renderPage(collections: DictionaryCollection[]) {
  mockedApiClient.get.mockImplementation(async (url: string) => {
    if (url === '/dictionary/collections') return { data: collections };
    throw new Error(`unexpected GET ${url}`);
  });
  renderWithProviders(
    <>
      <CollectionsPage />
      <LocationProbe />
    </>,
  );
}

/** The cards and dividers of the section with this heading, in DOM order. */
async function sectionSequence(heading: string) {
  const title = await screen.findByRole('heading', { name: heading });
  return cardSequence(title.nextElementSibling!, NAMES);
}

describe('CollectionsPage', () => {
  beforeEach(() => {
    mockedApiClient.get.mockReset();
  });

  it('divides only the shown word sets', async () => {
    renderPage([wordSet('Set A', 1, 4), wordSet('Set B', 2, 0), wordSet('Set C', 5, 1)]);

    expect(await sectionSequence('From Word Sets')).toEqual(['Set A', '|', 'Set C']);
    expect(screen.getAllByRole('separator')).toHaveLength(1);
  });

  it('has no dividers between personal collections', async () => {
    renderPage([personal('Mine A', 1), personal('Mine B', 2)]);

    expect(await sectionSequence('My Collections')).toEqual(['Mine A', 'Mine B']);
    expect(screen.queryByRole('separator')).not.toBeInTheDocument();
  });

  it('has no divider for one group', async () => {
    renderPage([wordSet('Set A', 3, 4), wordSet('Set B', 3, 1), personal('Mine A', 8)]);

    expect(await sectionSequence('From Word Sets')).toEqual(['Set A', 'Set B']);
    expect(screen.queryByRole('separator')).not.toBeInTheDocument();
  });

  it('has no divider for one shown word set', async () => {
    renderPage([wordSet('Set A', 1, 4), wordSet('Set B', 2, 0)]);

    expect(await sectionSequence('From Word Sets')).toEqual(['Set A']);
    expect(screen.queryByRole('separator')).not.toBeInTheDocument();
  });

  it('keeps the loading, error and empty states', async () => {
    mockedApiClient.get.mockImplementation(() => new Promise(() => {}));
    const loading = renderWithProviders(<CollectionsPage />);
    expect(screen.getByRole('status')).toBeInTheDocument();
    expect(screen.queryByRole('separator')).not.toBeInTheDocument();
    loading.unmount();

    mockedApiClient.get.mockRejectedValue(new Error('network error'));
    const failed = renderWithProviders(<CollectionsPage />);
    expect(await screen.findByRole('alert')).toHaveTextContent('An error occurred');
    expect(screen.queryByRole('separator')).not.toBeInTheDocument();
    failed.unmount();

    renderPage([]);
    expect(await screen.findByText('No collections yet')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'From Word Sets' })).not.toBeInTheDocument();
    expect(screen.queryByRole('separator')).not.toBeInTheDocument();
  });

  it('does not show sort order numbers', async () => {
    renderPage([wordSet('Set A', 701, 4), wordSet('Set C', 802, 1), personal('Mine A', 903)]);

    expect(await sectionSequence('From Word Sets')).toEqual(['Set A', '|', 'Set C']);
    expect(document.body.innerHTML).not.toMatch(/701|802|903/);
  });

  it('a card still opens the filtered dictionary', async () => {
    const user = userEvent.setup();
    renderPage([wordSet('Set A', 1, 4), { ...wordSet('Set C', 5, 1), id: 'c-id' }]);

    await user.click(await screen.findByRole('button', { name: /Set C/ }));

    expect(screen.getByTestId('location')).toHaveTextContent('/dictionary/my?collectionId=c-id');
  });
});
