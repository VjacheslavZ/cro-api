import { renderHook, waitFor } from '@testing-library/react';

import { useLlmTranslation } from './useLlmTranslation';
import { apiClient } from '../../../../api/client';

jest.mock('../../../../api/client', () => ({
  apiClient: {
    post: jest.fn(),
  },
}));

const mockedApiClient = apiClient as jest.Mocked<typeof apiClient>;

function renderTranslation() {
  const setValue = jest.fn();
  const handleRegenerate = jest.fn().mockResolvedValue(undefined);
  const hook = renderHook(() =>
    useLlmTranslation({
      debouncedSentence: 'Ja idem kući',
      editing: null,
      setValue,
      clearDistractorInputs: jest.fn(),
      handleRegenerate,
    }),
  );
  return { ...hook, setValue };
}

describe('useLlmTranslation', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    localStorage.clear();
  });

  it('sends only prompt and the sentence_translation schema and fills the translations', async () => {
    mockedApiClient.post.mockResolvedValue({
      data: {
        response: JSON.stringify({
          sentence: 'Ja idem kući',
          translationRu: 'Я иду домой',
          translationUk: 'Я йду додому',
          translationEn: 'I am going home',
        }),
      },
    });

    const { result, setValue } = renderTranslation();

    await waitFor(() => expect(result.current.isLlmLoading).toBe(false));
    expect(mockedApiClient.post).toHaveBeenCalledTimes(1);
    const [path, body] = mockedApiClient.post.mock.calls[0] as [string, Record<string, unknown>];
    expect(path).toBe('/admin/llm/generate');
    expect(Object.keys(body).sort()).toEqual(['prompt', 'schema']);
    expect(body.schema).toBe('sentence_translation');
    expect(body.prompt).toEqual(expect.stringContaining('"Ja idem kući"'));
    expect(setValue).toHaveBeenCalledWith('translationRu', 'Я иду домой');
    expect(setValue).toHaveBeenCalledWith('translationUk', 'Я йду додому');
    expect(setValue).toHaveBeenCalledWith('translationEn', 'I am going home');
  });

  it('stops loading without throwing when the API answers 502', async () => {
    mockedApiClient.post.mockRejectedValue(new Error('Request failed with status code 502'));

    const { result, setValue } = renderTranslation();

    await waitFor(() => expect(mockedApiClient.post).toHaveBeenCalled());
    await waitFor(() => expect(result.current.isLlmLoading).toBe(false));
    expect(setValue).not.toHaveBeenCalledWith('translationEn', expect.anything());
  });
});
