import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { renderWithProviders } from '../../../../test-utils/renderWithProviders';
import { apiClient } from '../../../../api/client';
import { GenerateItemsPanel } from './GenerateItemsPanel';

jest.mock('../../../../api/client', () => ({
  apiClient: {
    get: jest.fn(),
    post: jest.fn(),
  },
}));

const mockedApiClient = apiClient as jest.Mocked<typeof apiClient>;

const COLLECTIONS = [
  { id: 'c1', nameEn: 'People', nameRu: 'Люди', nameUk: 'Люди' },
  { id: 'c2', nameEn: 'Animals', nameRu: 'Животные', nameUk: 'Тварини' },
];

function renderPanel() {
  return renderWithProviders(<GenerateItemsPanel topicId="t1" onClose={jest.fn()} />);
}

const generateButton = () => screen.getByRole('button', { name: 'Generate' });

describe('GenerateItemsForm', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    localStorage.clear();
    mockedApiClient.get.mockResolvedValue({ data: COLLECTIONS });
  });

  it('renders Prompt, Amount (default 1) and the collection names', async () => {
    const user = userEvent.setup();
    renderPanel();

    expect(screen.getByLabelText('Prompt')).toHaveValue('');
    expect(screen.getByLabelText('Amount')).toHaveValue(1);
    await waitFor(() =>
      expect(mockedApiClient.get).toHaveBeenCalledWith('/admin/dictionary-collections'),
    );

    await user.click(screen.getByLabelText('Dictionary Collections'));
    const listbox = await screen.findByRole('listbox');
    expect(within(listbox).getByText('People')).toBeInTheDocument();
    expect(within(listbox).getByText('Animals')).toBeInTheDocument();
  });

  it('starts with the prompt remembered for the topic', async () => {
    localStorage.setItem('bsa_prompt_t1', 'Sentences with biti');
    renderPanel();

    expect(screen.getByLabelText('Prompt')).toHaveValue('Sentences with biti');
    await waitFor(() => expect(generateButton()).toBeEnabled());
  });

  it('disables Generate and shows errors while the form is invalid', async () => {
    const user = userEvent.setup();
    renderPanel();

    expect(generateButton()).toBeDisabled();

    await user.type(screen.getByLabelText('Prompt'), 'Sentences with biti');
    await waitFor(() => expect(generateButton()).toBeEnabled());

    await user.clear(screen.getByLabelText('Prompt'));
    expect(await screen.findByText('Prompt is required')).toBeInTheDocument();
    expect(generateButton()).toBeDisabled();

    await user.click(screen.getByLabelText('Prompt'));
    await user.paste('a'.repeat(2001));
    expect(await screen.findByText('At most 2000 characters')).toBeInTheDocument();
    expect(generateButton()).toBeDisabled();

    await user.clear(screen.getByLabelText('Prompt'));
    await user.type(screen.getByLabelText('Prompt'), 'Sentences');
    const amount = screen.getByLabelText('Amount');
    await user.clear(amount);
    await user.type(amount, '21');
    expect(await screen.findByText('At most 20')).toBeInTheDocument();
    expect(generateButton()).toBeDisabled();

    await user.clear(amount);
    await user.type(amount, '0');
    expect(await screen.findByText('At least 1')).toBeInTheDocument();
    expect(generateButton()).toBeDisabled();

    // Submitting with Enter still sends nothing.
    await user.type(amount, '{Enter}');
    expect(mockedApiClient.post).not.toHaveBeenCalled();
  });

  it('disables Generate while the request is running', async () => {
    const user = userEvent.setup();
    mockedApiClient.post.mockReturnValue(new Promise(() => undefined));
    renderPanel();

    await user.type(screen.getByLabelText('Prompt'), 'Sentences with biti');
    await waitFor(() => expect(generateButton()).toBeEnabled());
    await user.click(generateButton());

    await waitFor(() => expect(generateButton()).toBeDisabled());
    expect(mockedApiClient.post).toHaveBeenCalledTimes(1);
    expect(mockedApiClient.post).toHaveBeenCalledWith(
      '/admin/topics/t1/build-sentence-items/generate',
      { prompt: 'Sentences with biti', amount: 1, collectionIds: [] },
    );
  });

  it('sends the selected collections', async () => {
    const user = userEvent.setup();
    mockedApiClient.post.mockReturnValue(new Promise(() => undefined));
    renderPanel();

    await user.type(screen.getByLabelText('Prompt'), 'Sentences');
    await user.click(screen.getByLabelText('Dictionary Collections'));
    await user.click(await screen.findByRole('option', { name: 'Animals' }));
    await waitFor(() => expect(generateButton()).toBeEnabled());
    await user.click(generateButton());

    await waitFor(() => expect(mockedApiClient.post).toHaveBeenCalled());
    expect(mockedApiClient.post.mock.calls[0][1]).toEqual({
      prompt: 'Sentences',
      amount: 1,
      collectionIds: ['c2'],
    });
  });
});
