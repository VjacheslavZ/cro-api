import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { renderWithProviders } from '../../../../test-utils/renderWithProviders';
import { apiClient } from '../../../../api/client';
import type { GeneratedItem, GenerateResponse } from '../schema';
import { GenerateItemsPanel } from './GenerateItemsPanel';

jest.mock('../../../../api/client', () => ({
  apiClient: {
    get: jest.fn(),
    post: jest.fn(),
  },
}));

// Each test renders the MUI panel, types a prompt and edits several examples. On CI with
// coverage a single test can take longer than Jest's default 5 s, so allow more time.
jest.setTimeout(20_000);

const mockedApiClient = apiClient as jest.Mocked<typeof apiClient>;

const GENERATE_PATH = '/admin/topics/t1/build-sentence-items/generate';
const BATCH_PATH = '/admin/topics/t1/build-sentence-items/batch';

function generated(sentence: string, extra: Partial<GeneratedItem> = {}): GeneratedItem {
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
      distractorOptions: [1, 2, 3, 4, 5, 6].map((n) => `${wordHr}${n}`),
    })),
    ...extra,
  };
}

const FIRST = generated('Ja sam student', {
  collectionWords: [
    { wordHr: 'student', usedAs: 'student', collectionId: 'c1', collectionName: 'People' },
  ],
});
FIRST.words[0].distractorSetName = 'Pronouns';
const SECOND = generated('Ti si dobar');
const THIRD = generated('Mi smo ovdje');

function response(items: GeneratedItem[], shortfall = { duplicates: 0, invalid: 0 }) {
  return {
    data: {
      requested: items.length + shortfall.duplicates + shortfall.invalid,
      items,
      shortfall,
    } satisfies GenerateResponse,
  };
}

function apiError(status: number, data: Record<string, unknown>) {
  return Object.assign(new Error(`Request failed with status code ${status}`), {
    response: { status, data },
  });
}

/** A promise resolved by the test, to act while a request is still running. */
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

const example = (n: number) => screen.getByRole('group', { name: `Example ${n}` });

async function renderAndGenerate(first = response([FIRST, SECOND], { duplicates: 1, invalid: 0 })) {
  const user = userEvent.setup();
  mockedApiClient.post.mockResolvedValueOnce(first);
  const utils = renderWithProviders(<GenerateItemsPanel topicId="t1" />);

  await user.type(screen.getByLabelText('Prompt'), 'Sentences with biti');
  await waitFor(() => expect(screen.getByRole('button', { name: 'Generate' })).toBeEnabled());
  await user.click(screen.getByRole('button', { name: 'Generate' }));
  await screen.findByRole('group', { name: 'Example 1' });
  return { user, ...utils };
}

// The error Alert (the shortfall notice is an Alert too).
const errorAlert = () =>
  screen.getAllByRole('alert').find((el) => el.classList.contains('MuiAlert-colorError'));

const saveButton = () => screen.getByRole('button', { name: /Save selected/ });

const checkbox = (n: number) => screen.getByRole('checkbox', { name: `Save example ${n}` });

// The Croatian sentences in the preview. "Example N" is a list position, so it changes when
// examples leave; the sentence identifies an example.
const sentences = () =>
  screen.queryAllByLabelText<HTMLInputElement>('Croatian sentence').map((el) => el.value);

describe('GenerateItemsPanel', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    localStorage.clear();
    mockedApiClient.get.mockResolvedValue({ data: [] });
  });

  describe('preview (AC-10)', () => {
    it('renders each example with its fields, collection words and distractors', async () => {
      const { user } = await renderAndGenerate();

      const card = within(example(1));
      expect(card.getByRole('checkbox', { name: 'Save example 1' })).toBeChecked();
      expect(card.getByLabelText('Croatian sentence')).toHaveValue('Ja sam student');
      expect(card.getByLabelText('Russian')).toHaveValue('ru Ja sam student');
      expect(card.getByLabelText('Ukrainian')).toHaveValue('uk Ja sam student');
      expect(card.getByLabelText('English')).toHaveValue('en Ja sam student');
      expect(card.getByText('student · People')).toBeInTheDocument();
      expect(card.getByText('Set: Pronouns')).toBeInTheDocument();
      for (const d of FIRST.words[2].distractors) expect(card.getByText(d)).toBeInTheDocument();
      expect(within(example(2)).getByLabelText('Croatian sentence')).toHaveValue('Ti si dobar');

      await user.click(card.getByLabelText('3. student'));
      const listbox = await screen.findByRole('listbox');
      expect(within(listbox).getByText('student6')).toBeInTheDocument();
    });

    it('shows the shortfall notice only when something is missing', async () => {
      await renderAndGenerate();

      expect(screen.getByText('Generated 2 of 3: 1 duplicates, 0 invalid')).toBeInTheDocument();
    });

    it('shows no shortfall notice when nothing is missing', async () => {
      await renderAndGenerate(response([FIRST, SECOND]));

      expect(screen.queryByText(/^Generated \d+ of/)).not.toBeInTheDocument();
    });

    it('accepts a typed distractor', async () => {
      const { user } = await renderAndGenerate();
      const card = within(example(1));

      await user.click(card.getByRole('button', { name: /student5/ }).querySelector('svg')!);
      expect(card.getByText('4/5 distractors')).toBeInTheDocument();
      await user.type(card.getByLabelText('3. student'), 'studenti{Enter}');

      expect(card.getByText('studenti')).toBeInTheDocument();
      expect(card.queryByText('4/5 distractors')).not.toBeInTheDocument();
    });

    it('re-splits an edited sentence and keeps the distractors of unchanged words', async () => {
      const { user } = await renderAndGenerate();
      const card = within(example(1));

      const sentence = card.getByLabelText('Croatian sentence');
      await user.clear(sentence);
      await user.type(sentence, 'Ja sam učitelj');
      await user.tab();

      expect(card.getByLabelText('3. učitelj')).toBeInTheDocument();
      expect(card.getByText('0/5 distractors')).toBeInTheDocument();
      expect(card.getByText('Ja1')).toBeInTheDocument();
      expect(card.getByText('sam1')).toBeInTheDocument();
      expect(card.queryByText('student1')).not.toBeInTheDocument();
    });

    it('disables Save selected with the reason until the checked examples are valid', async () => {
      const broken = generated('Ti si dobar');
      broken.words[1].distractors = broken.words[1].distractors.slice(0, 4);
      const { user } = await renderAndGenerate(response([FIRST, broken]));

      expect(saveButton()).toBeDisabled();
      expect(screen.getByTestId('save-disabled-reason')).toHaveTextContent(
        '"si" needs exactly 5 distractors',
      );

      await user.click(within(example(2)).getByRole('checkbox', { name: 'Save example 2' }));
      expect(saveButton()).toBeEnabled();

      await user.click(within(example(1)).getByRole('checkbox', { name: 'Save example 1' }));
      expect(saveButton()).toBeDisabled();
      expect(screen.getByTestId('save-disabled-reason')).toHaveTextContent(
        'Select at least one example',
      );
    });

    it('saves only the checked examples, keeps the others and refreshes the items', async () => {
      const { user, queryClient } = await renderAndGenerate();
      const invalidate = jest.spyOn(queryClient, 'invalidateQueries');
      mockedApiClient.post.mockResolvedValueOnce({ data: [] });

      await user.click(within(example(1)).getByRole('checkbox', { name: 'Save example 1' }));
      await user.click(saveButton());

      await waitFor(() => expect(sentences()).toEqual(['Ja sam student']));
      expect(checkbox(1)).not.toBeChecked();
      const [path, body] = mockedApiClient.post.mock.calls[1];
      expect(path).toBe(BATCH_PATH);
      expect(body).toEqual({
        items: [
          {
            translationRu: 'ru Ti si dobar',
            translationUk: 'uk Ti si dobar',
            translationEn: 'en Ti si dobar',
            words: SECOND.words.map(({ wordHr, position, distractors }) => ({
              wordHr,
              position,
              distractors,
            })),
          },
        ],
      });
      expect(invalidate).toHaveBeenCalledWith({ queryKey: ['build-sentence-items', 't1'] });
    });

    it('keeps unchecked examples in order with their edits, and can save them later', async () => {
      const { user } = await renderAndGenerate(response([FIRST, SECOND, THIRD]));
      const english = within(example(3)).getByLabelText('English');
      await user.clear(english);
      await user.type(english, 'edited');
      await user.click(checkbox(1));
      await user.click(checkbox(3));
      mockedApiClient.post.mockResolvedValueOnce({ data: [] });

      await user.click(saveButton());

      await waitFor(() => expect(sentences()).toEqual(['Ja sam student', 'Mi smo ovdje']));
      expect(checkbox(1)).not.toBeChecked();
      expect(checkbox(2)).not.toBeChecked();
      expect(within(example(2)).getByLabelText('English')).toHaveValue('edited');

      mockedApiClient.post.mockResolvedValueOnce({ data: [] });
      await user.click(checkbox(2));
      await user.click(saveButton());

      await waitFor(() => expect(sentences()).toEqual(['Ja sam student']));
      expect(mockedApiClient.post).toHaveBeenCalledTimes(3);
      expect(mockedApiClient.post.mock.calls[2]).toEqual([
        BATCH_PATH,
        {
          items: [
            expect.objectContaining({
              translationRu: 'ru Mi smo ovdje',
              translationEn: 'edited',
            }),
          ],
        },
      ]);
    });

    it('keeps the form values after a save and can generate again', async () => {
      mockedApiClient.get.mockResolvedValue({ data: [{ id: 'c1', nameEn: 'People' }] });
      const { user } = await renderAndGenerate(response([FIRST]));
      const amount = screen.getByLabelText('Amount');
      await user.clear(amount);
      await user.type(amount, '3');
      await user.click(screen.getByLabelText('Dictionary Collections'));
      await user.click(await screen.findByRole('option', { name: 'People' }));
      mockedApiClient.post.mockResolvedValueOnce({ data: [] });

      await user.click(saveButton());

      await waitFor(() => expect(sentences()).toEqual([]));
      expect(screen.getByLabelText('Prompt')).toHaveValue('Sentences with biti');
      expect(screen.getByLabelText('Amount')).toHaveValue(3);
      expect(screen.getByRole('button', { name: 'People' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Generate' })).toBeEnabled();

      mockedApiClient.post.mockResolvedValueOnce(response([SECOND]));
      await user.click(screen.getByRole('button', { name: 'Generate' }));

      await waitFor(() => expect(sentences()).toEqual(['Ti si dobar']));
      expect(mockedApiClient.post.mock.calls[2]).toEqual([
        GENERATE_PATH,
        { prompt: 'Sentences with biti', amount: 3, collectionIds: ['c1'] },
      ]);
    });

    it('shows only the form when every example was saved', async () => {
      const { user } = await renderAndGenerate();
      mockedApiClient.post.mockResolvedValueOnce({ data: [] });

      await user.click(saveButton());

      await waitFor(() => expect(screen.queryAllByRole('group')).toHaveLength(0));
      expect(screen.queryByRole('button', { name: /Save selected/ })).not.toBeInTheDocument();
      expect(screen.getByLabelText('Prompt')).toBeInTheDocument();
    });

    it('hides the shortfall warning after a save', async () => {
      const { user } = await renderAndGenerate();
      expect(screen.getByText(/^Generated 2 of 3/)).toBeInTheDocument();
      await user.click(checkbox(1));
      mockedApiClient.post.mockResolvedValueOnce({ data: [] });

      await user.click(saveButton());

      await waitFor(() => expect(sentences()).toEqual(['Ja sam student']));
      expect(screen.queryByText(/^Generated \d+ of/)).not.toBeInTheDocument();
    });

    it('ignores checkbox changes made while the save runs', async () => {
      const { user } = await renderAndGenerate(response([FIRST, SECOND, THIRD]));
      const save = deferred<{ data: unknown[] }>();
      mockedApiClient.post.mockReturnValueOnce(save.promise);
      await user.click(checkbox(2));
      await user.click(checkbox(3));
      await user.click(saveButton());
      await waitFor(() => expect(mockedApiClient.post).toHaveBeenCalledTimes(2));

      await user.click(checkbox(1));
      await user.click(checkbox(2));
      await user.click(checkbox(3));
      await act(async () => save.resolve({ data: [] }));

      await waitFor(() => expect(sentences()).toEqual(['Ti si dobar', 'Mi smo ovdje']));
      expect(checkbox(1)).toBeChecked();
      expect(checkbox(2)).toBeChecked();
      expect(screen.getByText('Saved 1 item')).toBeInTheDocument();
    });

    it('keeps a preview generated while the save runs', async () => {
      const { user } = await renderAndGenerate();
      const save = deferred<{ data: unknown[] }>();
      mockedApiClient.post
        .mockReturnValueOnce(save.promise)
        .mockResolvedValueOnce(response([THIRD], { duplicates: 0, invalid: 4 }));
      await user.click(saveButton());
      await waitFor(() => expect(mockedApiClient.post).toHaveBeenCalledTimes(2));

      await user.click(screen.getByRole('button', { name: 'Generate' }));
      await waitFor(() => expect(sentences()).toEqual(['Mi smo ovdje']));
      await act(async () => save.resolve({ data: [] }));

      await waitFor(() => expect(saveButton()).toBeEnabled());
      expect(sentences()).toEqual(['Mi smo ovdje']);
      expect(screen.getByText('Generated 1 of 5: 0 duplicates, 4 invalid')).toBeInTheDocument();
      expect(screen.getByText('Saved 2 items')).toBeInTheDocument();
    });

    it('shows how many items were saved and can be dismissed', async () => {
      const { user } = await renderAndGenerate();
      mockedApiClient.post.mockResolvedValueOnce({ data: [] });

      await user.click(saveButton());

      const alert = (await screen.findByText('Saved 2 items')).closest<HTMLElement>(
        '[role="alert"]',
      )!;
      expect(alert).toHaveClass('MuiAlert-colorSuccess');
      await user.click(within(alert).getByRole('button', { name: 'Close' }));
      expect(screen.queryByText('Saved 2 items')).not.toBeInTheDocument();
    });

    it('uses the singular for one saved item', async () => {
      const { user } = await renderAndGenerate();
      await user.click(checkbox(1));
      mockedApiClient.post.mockResolvedValueOnce({ data: [] });

      await user.click(saveButton());

      expect(await screen.findByText('Saved 1 item')).toBeInTheDocument();
    });

    it.each([
      ['generate', () => screen.getByRole('button', { name: 'Generate' })],
      ['regenerate', () => screen.getByRole('button', { name: 'Regenerate' })],
      ['save', saveButton],
    ])('clears the saved message as soon as a new %s starts', async (_action, button) => {
      const { user } = await renderAndGenerate();
      await user.click(checkbox(1));
      mockedApiClient.post.mockResolvedValueOnce({ data: [] });
      await user.click(saveButton());
      await screen.findByText('Saved 1 item');
      await user.click(checkbox(1));
      expect(screen.getByText('Saved 1 item')).toBeInTheDocument();
      mockedApiClient.post.mockReturnValueOnce(new Promise(() => undefined));

      await user.click(button());

      await waitFor(() => expect(mockedApiClient.post).toHaveBeenCalledTimes(3));
      expect(screen.queryByText(/^Saved \d+ item/)).not.toBeInTheDocument();
    });

    it('marks the examples a 409 names as duplicates and keeps the panel open', async () => {
      const { user } = await renderAndGenerate();
      mockedApiClient.post.mockRejectedValueOnce(
        apiError(409, { message: 'Some sentences already exist', duplicateIndexes: [0] }),
      );

      await user.click(saveButton());

      expect(await within(example(1)).findByText(/^Duplicate:/)).toBeInTheDocument();
      expect(within(example(2)).queryByText(/^Duplicate:/)).not.toBeInTheDocument();
      expect(errorAlert()).toHaveTextContent('Some sentences already exist');
      expect(saveButton()).toBeDisabled();
      expect(screen.getByLabelText('Prompt')).toHaveValue('Sentences with biti');
      expect(sentences()).toEqual(['Ja sam student', 'Ti si dobar']);
      expect(screen.queryByText(/^Saved \d+ item/)).not.toBeInTheDocument();
    });
  });

  describe('regenerate (AC-7)', () => {
    it('replaces only that example and keeps the selection and other edits', async () => {
      const { user } = await renderAndGenerate();
      const english = within(example(2)).getByLabelText('English');
      await user.clear(english);
      await user.type(english, 'edited');
      await user.click(within(example(1)).getByRole('checkbox', { name: 'Save example 1' }));
      mockedApiClient.post.mockResolvedValueOnce(response([generated('On je ovdje')]));

      await user.click(within(example(1)).getByRole('button', { name: 'Regenerate' }));

      await waitFor(() =>
        expect(within(example(1)).getByLabelText('Croatian sentence')).toHaveValue('On je ovdje'),
      );
      expect(mockedApiClient.post.mock.calls[1]).toEqual([
        GENERATE_PATH,
        {
          prompt: 'Sentences with biti',
          amount: 1,
          collectionIds: [],
          excludeSentences: ['Ti si dobar'],
        },
      ]);
      expect(
        within(example(1)).getByRole('checkbox', { name: 'Save example 1' }),
      ).not.toBeChecked();
      expect(within(example(2)).getByLabelText('English')).toHaveValue('edited');
    });

    it('leaves the example unchanged and shows a notice when nothing comes back', async () => {
      const { user } = await renderAndGenerate();
      mockedApiClient.post.mockResolvedValueOnce(response([], { duplicates: 1, invalid: 0 }));

      await user.click(within(example(1)).getByRole('button', { name: 'Regenerate' }));

      expect(await screen.findByText(/left unchanged/)).toBeInTheDocument();
      expect(within(example(1)).getByLabelText('Croatian sentence')).toHaveValue('Ja sam student');
    });
  });

  describe('errors (AC-11)', () => {
    it.each([
      [502, 'LLM request failed'],
      [503, 'LLM is not configured'],
    ])('shows the %i message and keeps the prompt and the preview', async (status, message) => {
      const { user } = await renderAndGenerate();
      mockedApiClient.post.mockRejectedValueOnce(apiError(status, { message }));

      await user.click(screen.getByRole('button', { name: 'Generate' }));

      await waitFor(() => expect(errorAlert()).toHaveTextContent(message));
      expect(screen.getByLabelText('Prompt')).toHaveValue('Sentences with biti');
      expect(within(example(1)).getByLabelText('Croatian sentence')).toHaveValue('Ja sam student');
      await waitFor(() => expect(screen.getByRole('button', { name: 'Generate' })).toBeEnabled());
    });
  });
});
