import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useLocation } from 'react-router-dom';

import { renderWithProviders } from '../../test-utils/renderWithProviders';
import { apiClient } from '../../api/client';
import { DictionaryCollectionsPage, type CollectionData } from './DictionaryCollectionsPage';

jest.mock('../../api/client', () => ({
  apiClient: {
    get: jest.fn(),
    post: jest.fn(),
    patch: jest.fn(),
    delete: jest.fn(),
  },
}));

const mockedApiClient = apiClient as jest.Mocked<typeof apiClient>;

const SEARCH_NAME = 'Search by name (RU, UA, EN)…';
/** The form returns to the table 1.5 seconds after a successful save. */
const AFTER_SAVE = { timeout: 4000 };

function collection(id: string, names: [ru: string, uk: string, en: string]): CollectionData {
  const [nameRu, nameUk, nameEn] = names;
  return {
    id,
    nameRu,
    nameUk,
    nameEn,
    description: null,
    sortOrder: 1,
    predefinedWordCount: 5,
  };
}

const FOOD = collection('food', ['Еда', 'Їжа', 'Food']);
const ANIMALS: CollectionData = {
  ...collection('animals', ['Животные', 'Тварини', 'Animals']),
  description: 'Pets and wildlife',
  sortOrder: 42,
  predefinedWordCount: 17,
};
const SEA = collection('sea', ['Морские обитатели', 'Мешканці моря', 'Sea animals']);

function LocationProbe() {
  return <output data-testid="location">{useLocation().pathname}</output>;
}

/** Renders the page; every GET of the collection list returns the next list, then the last one. */
function renderPage(...lists: CollectionData[][]) {
  let call = 0;
  mockedApiClient.get.mockImplementation(async (url: string) => {
    if (url !== '/admin/dictionary-collections') throw new Error(`unexpected GET ${url}`);
    const data = lists[Math.min(call, lists.length - 1)];
    call += 1;
    return { data };
  });
  renderWithProviders(
    <>
      <DictionaryCollectionsPage />
      <LocationProbe />
    </>,
  );
}

const searchField = () => screen.findByRole('textbox', { name: SEARCH_NAME });

/** The Name (RU) column of the visible rows, or the message of the "nothing found" row. */
function firstColumn() {
  return within(screen.getAllByRole('rowgroup')[1])
    .getAllByRole('row')
    .map((row) => within(row).getAllByRole('cell')[0].textContent);
}

const row = (name: string) => screen.getByRole('row', { name: new RegExp(name) });

describe('DictionaryCollectionsPage', () => {
  beforeEach(() => {
    jest.resetAllMocks();
  });

  it('shows the columns in order, each with its own value', async () => {
    renderPage([FOOD, ANIMALS]);
    await searchField();

    expect(screen.getAllByRole('columnheader').map((header) => header.textContent)).toEqual([
      'Name (RU)',
      'Name (UA)',
      'Name (EN)',
      'Description',
      'Words',
      'Sort Order',
      'Actions',
    ]);
    expect(
      within(row('Animals'))
        .getAllByRole('cell')
        .map((cell) => cell.textContent),
    ).toEqual(['Животные', 'Тварини', 'Animals', 'Pets and wildlife', '17', '42', '']);
  });

  it.each([
    ['RU', ' живот '],
    ['UA', 'ТВАР'],
    ['EN', ' animals'],
  ])('filters while typing by the %s name', async (_language, text) => {
    const user = userEvent.setup();
    renderPage([FOOD, ANIMALS]);

    await user.type(await searchField(), text);

    expect(firstColumn()).toEqual(['Животные']);
  });

  it('keeps the original order of the matching collections', async () => {
    const user = userEvent.setup();
    renderPage([SEA, FOOD, ANIMALS]);

    await user.type(await searchField(), 'animals');

    expect(firstColumn()).toEqual(['Морские обитатели', 'Животные']);
  });

  it('does not search the description', async () => {
    const user = userEvent.setup();
    renderPage([FOOD, ANIMALS]);

    await user.type(await searchField(), 'wildlife');

    expect(firstColumn()).toEqual(['No collections found']);
  });

  it('shows all collections for a blank search', async () => {
    const user = userEvent.setup();
    renderPage([FOOD, ANIMALS, SEA]);
    const field = await searchField();
    expect(firstColumn()).toEqual(['Еда', 'Животные', 'Морские обитатели']);

    await user.type(field, '   ');

    expect(firstColumn()).toEqual(['Еда', 'Животные', 'Морские обитатели']);
  });

  it('keeps the search field when nothing matches, and clearing it brings all collections back', async () => {
    const user = userEvent.setup();
    renderPage([FOOD, ANIMALS]);

    await user.type(await searchField(), 'zzz');
    expect(firstColumn()).toEqual(['No collections found']);

    await user.clear(await searchField());
    expect(firstColumn()).toEqual(['Еда', 'Животные']);
    expect(screen.queryByText('No collections found')).not.toBeInTheDocument();
  });

  it('row click, edit and delete on a filtered table use that collection', async () => {
    mockedApiClient.delete.mockResolvedValue({ data: {} });
    const user = userEvent.setup();
    renderPage([FOOD, ANIMALS, SEA]);
    await user.type(await searchField(), 'Животные');

    await user.click(screen.getByText('Тварини'));
    expect(screen.getByTestId('location')).toHaveTextContent(
      '/dictionary-collections/animals/words',
    );

    await user.click(within(row('Animals')).getByTestId('EditIcon'));
    expect(screen.getByLabelText('Name (Ukrainian)')).toHaveValue('Тварини');
    expect(screen.getByRole('button', { name: 'Update Collection' })).toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: 'Collections' }));
    await user.click(within(row('Animals')).getByTestId('DeleteIcon'));
    await user.click(screen.getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(mockedApiClient.delete).toHaveBeenCalledTimes(1));
    expect(mockedApiClient.delete).toHaveBeenCalledWith('/admin/dictionary-collections/animals');
  });

  it('keeps the search and filters the new list after a delete', async () => {
    mockedApiClient.delete.mockResolvedValue({ data: {} });
    const user = userEvent.setup();
    const farm = collection('farm', ['Ферма', 'Ферма', 'Farm animals']);
    renderPage([FOOD, ANIMALS, SEA], [FOOD, SEA, farm]);
    await user.type(await searchField(), 'animals');
    expect(firstColumn()).toEqual(['Животные', 'Морские обитатели']);

    await user.click(within(row('Животные')).getByTestId('DeleteIcon'));
    await user.click(screen.getByRole('button', { name: 'Delete' }));

    expect(await screen.findByText('Farm animals')).toBeInTheDocument();
    expect(await searchField()).toHaveValue('animals');
    expect(firstColumn()).toEqual(['Морские обитатели', 'Ферма']);
  });

  it('keeps the search and filters the new list after a saved edit', async () => {
    mockedApiClient.patch.mockResolvedValue({ data: {} });
    const user = userEvent.setup();
    renderPage(
      [FOOD, ANIMALS, SEA],
      [FOOD, { ...ANIMALS, nameEn: 'Fauna' }, { ...SEA, nameRu: 'Морские животные' }],
    );
    await user.type(await searchField(), 'animals');

    await user.click(within(row('Животные')).getByTestId('EditIcon'));
    await user.clear(screen.getByLabelText('Name (English)'));
    await user.type(screen.getByLabelText('Name (English)'), 'Fauna');
    await user.click(screen.getByRole('button', { name: 'Update Collection' }));

    expect(await screen.findByText('Морские животные', undefined, AFTER_SAVE)).toBeInTheDocument();
    expect(mockedApiClient.patch).toHaveBeenCalledWith(
      '/admin/dictionary-collections/animals',
      expect.objectContaining({ nameEn: 'Fauna' }),
    );
    expect(await searchField()).toHaveValue('animals');
    expect(firstColumn()).toEqual(['Морские животные']);
  });

  it('keeps the search when switching to the create tab and back', async () => {
    const user = userEvent.setup();
    renderPage([FOOD, ANIMALS]);
    await user.type(await searchField(), 'animals');

    await user.click(screen.getByRole('tab', { name: 'Create Collection' }));
    expect(screen.queryByRole('textbox', { name: SEARCH_NAME })).not.toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: 'Collections' }));

    expect(await searchField()).toHaveValue('animals');
    expect(firstColumn()).toEqual(['Животные']);
  });
});
