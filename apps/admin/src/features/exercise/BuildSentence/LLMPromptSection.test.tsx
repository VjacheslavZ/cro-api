import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { renderWithProviders } from '../../../test-utils/renderWithProviders';
import { LLMPromptSection } from './LLMPromptSection';
import { apiClient } from '../../../api/client';

jest.mock('../../../api/client', () => ({
  apiClient: {
    post: jest.fn(),
  },
}));

const mockedApiClient = apiClient as jest.Mocked<typeof apiClient>;

describe('LLMPromptSection', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    localStorage.clear();
  });

  it('sends only prompt and the sentence_translation schema and passes on the result', async () => {
    const user = userEvent.setup();
    const onGenerate = jest.fn();
    mockedApiClient.post.mockResolvedValue({
      data: {
        response: JSON.stringify({
          sentence: 'Ja idem kući.',
          translationRu: 'Я иду домой.',
          translationUk: 'Я йду додому.',
          translationEn: 'I am going home.',
        }),
      },
    });
    renderWithProviders(<LLMPromptSection topicId="t1" onGenerate={onGenerate} />);

    await user.type(screen.getByPlaceholderText('Promt'), 'A sentence about home');
    await user.click(screen.getByRole('button', { name: 'Generate sentence' }));

    await waitFor(() => expect(onGenerate).toHaveBeenCalled());
    expect(mockedApiClient.post).toHaveBeenCalledTimes(1);
    const [path, body] = mockedApiClient.post.mock.calls[0] as [string, Record<string, unknown>];
    expect(path).toBe('/admin/llm/generate');
    expect(Object.keys(body).sort()).toEqual(['prompt', 'schema']);
    expect(body.schema).toBe('sentence_translation');
    expect(body.prompt).toEqual(expect.stringContaining('A sentence about home'));
    expect(onGenerate).toHaveBeenCalledWith({
      sentenceHr: 'Ja idem kući',
      translationRu: 'Я иду домой.',
      translationUk: 'Я йду додому.',
      translationEn: 'I am going home.',
      words: [
        { wordHr: 'Ja', position: 0, distractors: [] },
        { wordHr: 'idem', position: 1, distractors: [] },
        { wordHr: 'kući', position: 2, distractors: [] },
      ],
    });
  });

  it.each([502, 503])('shows the error alert when the API answers %i', async (status) => {
    const user = userEvent.setup();
    const onGenerate = jest.fn();
    mockedApiClient.post.mockRejectedValue(new Error(`Request failed with status code ${status}`));
    renderWithProviders(<LLMPromptSection topicId="t1" onGenerate={onGenerate} />);

    await user.type(screen.getByPlaceholderText('Promt'), 'A sentence');
    await user.click(screen.getByRole('button', { name: 'Generate sentence' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      `Request failed with status code ${status}`,
    );
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Generate sentence' })).toBeEnabled(),
    );
    expect(onGenerate).not.toHaveBeenCalled();
  });
});
