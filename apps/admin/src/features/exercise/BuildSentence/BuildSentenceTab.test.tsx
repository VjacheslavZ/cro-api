import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { renderWithProviders } from '../../../test-utils/renderWithProviders';
import { apiClient } from '../../../api/client';
import { BuildSentenceTab } from './index';

jest.mock('../../../api/client', () => ({
  apiClient: {
    get: jest.fn(),
    post: jest.fn(),
  },
}));

const mockedApiClient = apiClient as jest.Mocked<typeof apiClient>;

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
