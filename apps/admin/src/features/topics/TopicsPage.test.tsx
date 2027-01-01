import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useLocation } from 'react-router-dom';

import { renderWithProviders } from '../../test-utils/renderWithProviders';
import { apiClient } from '../../api/client';
import { TopicsPage, type TopicData } from './TopicsPage';

jest.mock('../../api/client', () => ({
  apiClient: {
    get: jest.fn(),
    post: jest.fn(),
    patch: jest.fn(),
    delete: jest.fn(),
  },
}));

jest.mock('../../shared/components/RichTextEditor', () => ({
  RichTextEditor: ({ label }: { label?: string }) => <textarea aria-label={label} />,
}));

const mockedApiClient = apiClient as jest.Mocked<typeof apiClient>;

const SEARCH_NAME = 'Search by name (RU, HR, UA, EN)…';
/** The form returns to the table 1.5 seconds after a successful save. */
const AFTER_SAVE = { timeout: 4000 };

function topic(id: string, names: [ru: string, hr: string, uk: string, en: string]): TopicData {
  const [nameRu, nameHr, nameUk, nameEn] = names;
  return {
    id,
    nameRu,
    nameHr,
    nameUk,
    nameEn,
    sortOrder: 1,
    isActive: true,
    exerciseTypes: [],
    rulesHtmlHr: null,
    rulesHtmlRu: null,
    rulesHtmlUk: null,
    rulesHtmlEn: null,
    createdAt: '2024-01-01T00:00:00.000Z',
  };
}

const NOUNS = topic('nouns', ['Существительные', 'Imenice', 'Іменники', 'Nouns']);
const VERBS: TopicData = {
  ...topic('verbs', ['Глаголы', 'Glagoli', 'Дієслова', 'Verbs']),
  sortOrder: 42,
  isActive: false,
  exerciseTypes: ['TYPE_THE_ANSWER', 'FLASHCARDS'],
};
const ADVERBS = topic('adverbs', ['Наречия', 'Prilozi', 'Прислівники', 'Adverbs']);

function LocationProbe() {
  return <output data-testid="location">{useLocation().pathname}</output>;
}

/** Renders the page; every GET of the topic list returns the next list, then the last one again. */
function renderPage(...lists: TopicData[][]) {
  let call = 0;
  mockedApiClient.get.mockImplementation(async (url: string) => {
    if (url !== '/admin/topics') throw new Error(`unexpected GET ${url}`);
    const data = lists[Math.min(call, lists.length - 1)];
    call += 1;
    return { data };
  });
  renderWithProviders(
    <>
      <TopicsPage />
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

describe('TopicsPage', () => {
  beforeEach(() => {
    jest.resetAllMocks();
  });

  it('shows the columns in order, each with its own value', async () => {
    renderPage([NOUNS, VERBS]);
    await searchField();

    expect(screen.getAllByRole('columnheader').map((header) => header.textContent)).toEqual([
      'Name (RU)',
      'Name (HR)',
      'Name (UA)',
      'Name (EN)',
      'Exercise Types',
      'Sort Order',
      'Active',
      'Actions',
    ]);
    expect(
      within(row('Verbs'))
        .getAllByRole('cell')
        .map((cell) => cell.textContent),
    ).toEqual(['Глаголы', 'Glagoli', 'Дієслова', 'Verbs', 'TypeFlash', '42', 'No', '']);
  });

  it.each([
    ['RU', ' глаг '],
    ['HR', 'GLAG'],
    ['UA', 'дієсл'],
    ['EN', ' verbs'],
  ])('filters while typing by the %s name', async (_language, text) => {
    const user = userEvent.setup();
    renderPage([NOUNS, VERBS, topic('numbers', ['Числа', 'Brojevi', 'Числа', 'Numbers'])]);

    await user.type(await searchField(), text);

    expect(firstColumn()).toEqual(['Глаголы']);
  });

  it('keeps the original order of the matching topics', async () => {
    const user = userEvent.setup();
    renderPage([VERBS, NOUNS, ADVERBS]);

    await user.type(await searchField(), 'verb');

    expect(firstColumn()).toEqual(['Глаголы', 'Наречия']);
  });

  it('shows all topics for a blank search', async () => {
    const user = userEvent.setup();
    renderPage([NOUNS, VERBS, ADVERBS]);
    const field = await searchField();
    expect(firstColumn()).toEqual(['Существительные', 'Глаголы', 'Наречия']);

    await user.type(field, '   ');

    expect(firstColumn()).toEqual(['Существительные', 'Глаголы', 'Наречия']);
  });

  it('keeps the search field when nothing matches, and clearing it brings all topics back', async () => {
    const user = userEvent.setup();
    renderPage([NOUNS, VERBS]);

    await user.type(await searchField(), 'zzz');
    expect(firstColumn()).toEqual(['No topics found']);

    await user.clear(await searchField());
    expect(firstColumn()).toEqual(['Существительные', 'Глаголы']);
    expect(screen.queryByText('No topics found')).not.toBeInTheDocument();
  });

  it('row click, edit and delete on a filtered table use that topic', async () => {
    mockedApiClient.delete.mockResolvedValue({ data: {} });
    const user = userEvent.setup();
    renderPage([NOUNS, VERBS, ADVERBS]);
    await user.type(await searchField(), 'Глаголы');

    await user.click(screen.getByText('Glagoli'));
    expect(screen.getByTestId('location')).toHaveTextContent('/topics/verbs/items');

    await user.click(within(row('Verbs')).getByTestId('EditIcon'));
    expect(screen.getByLabelText('Name (HR)')).toHaveValue('Glagoli');
    expect(screen.getByRole('button', { name: 'Update Topic' })).toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: 'Topics' }));
    await user.click(within(row('Verbs')).getByTestId('DeleteIcon'));
    await user.click(screen.getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(mockedApiClient.delete).toHaveBeenCalledTimes(1));
    expect(mockedApiClient.delete).toHaveBeenCalledWith('/admin/topics/verbs');
  });

  it('keeps the search and filters the new list after a delete', async () => {
    mockedApiClient.delete.mockResolvedValue({ data: {} });
    const user = userEvent.setup();
    const proverbs = topic('proverbs', ['Пословицы', 'Poslovice', "Прислів'я", 'Proverbs']);
    renderPage([NOUNS, VERBS, ADVERBS], [NOUNS, ADVERBS, proverbs]);
    await user.type(await searchField(), 'verb');
    expect(firstColumn()).toEqual(['Глаголы', 'Наречия']);

    await user.click(within(row('Glagoli')).getByTestId('DeleteIcon'));
    await user.click(screen.getByRole('button', { name: 'Delete' }));

    expect(await screen.findByText('Пословицы')).toBeInTheDocument();
    expect(await searchField()).toHaveValue('verb');
    expect(firstColumn()).toEqual(['Наречия', 'Пословицы']);
  });

  it('keeps the search and filters the new list after a saved edit', async () => {
    mockedApiClient.patch.mockResolvedValue({ data: {} });
    const user = userEvent.setup();
    renderPage(
      [NOUNS, VERBS, ADVERBS],
      [NOUNS, { ...VERBS, nameEn: 'Actions' }, { ...ADVERBS, nameRu: 'Наречия 2' }],
    );
    await user.type(await searchField(), 'verb');

    await user.click(within(row('Glagoli')).getByTestId('EditIcon'));
    await user.clear(screen.getByLabelText('Name (EN)'));
    await user.type(screen.getByLabelText('Name (EN)'), 'Actions');
    await user.click(screen.getByRole('button', { name: 'Update Topic' }));

    expect(await screen.findByText('Наречия 2', undefined, AFTER_SAVE)).toBeInTheDocument();
    expect(mockedApiClient.patch).toHaveBeenCalledWith(
      '/admin/topics/verbs',
      expect.objectContaining({ nameEn: 'Actions' }),
    );
    expect(await searchField()).toHaveValue('verb');
    expect(firstColumn()).toEqual(['Наречия 2']);
  });

  it('keeps the search when switching to the create tab and back', async () => {
    const user = userEvent.setup();
    renderPage([NOUNS, VERBS]);
    await user.type(await searchField(), 'verb');

    await user.click(screen.getByRole('tab', { name: 'Create Topic' }));
    expect(screen.queryByRole('textbox', { name: SEARCH_NAME })).not.toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: 'Topics' }));

    expect(await searchField()).toHaveValue('verb');
    expect(firstColumn()).toEqual(['Глаголы']);
  });
});
