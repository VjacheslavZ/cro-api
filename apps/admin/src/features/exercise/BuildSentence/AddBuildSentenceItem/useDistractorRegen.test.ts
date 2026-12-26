import { act, renderHook } from '@testing-library/react';

import { useDistractorRegen } from './useDistractorRegen';
import { apiClient } from '../../../../api/client';

jest.mock('../../../../api/client', () => ({
  apiClient: {
    post: jest.fn(),
  },
}));

const mockedApiClient = apiClient as jest.Mocked<typeof apiClient>;

function renderRegen() {
  const getValues = jest.fn().mockReturnValue([{ wordHr: 'ja', position: 0, distractors: [] }]);
  const setValue = jest.fn();
  const hook = renderHook(() => useDistractorRegen('t1', getValues as never, setValue));
  return { ...hook, setValue };
}

describe('useDistractorRegen', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    localStorage.clear();
  });

  it('sends only prompt and the distractor_words schema and sets the distractors', async () => {
    mockedApiClient.post.mockResolvedValue({
      data: { response: JSON.stringify({ words: ['ti', 'on', 'ona', 'mi', 'vi', 'oni'] }) },
    });
    const { result, setValue } = renderRegen();

    await act(() => result.current.handleRegenerate(0, 'ja'));

    expect(mockedApiClient.post).toHaveBeenCalledTimes(1);
    const [path, body] = mockedApiClient.post.mock.calls[0] as [string, Record<string, unknown>];
    expect(path).toBe('/admin/llm/generate');
    expect(Object.keys(body).sort()).toEqual(['prompt', 'schema']);
    expect(body.schema).toBe('distractor_words');
    expect(String(body.prompt).startsWith('String: "ja"')).toBe(true);
    expect(setValue).toHaveBeenCalledWith('words.0.distractors', ['ti', 'on', 'ona', 'mi', 'vi'], {
      shouldValidate: true,
    });
    expect(result.current.regeneratingPositions.size).toBe(0);
  });

  it('clears the loading position without throwing when the API answers 503', async () => {
    mockedApiClient.post.mockRejectedValue(new Error('Request failed with status code 503'));
    const { result, setValue } = renderRegen();

    await act(() => result.current.handleRegenerate(0, 'ja'));

    expect(setValue).not.toHaveBeenCalled();
    expect(result.current.regeneratingPositions.size).toBe(0);
  });
});
