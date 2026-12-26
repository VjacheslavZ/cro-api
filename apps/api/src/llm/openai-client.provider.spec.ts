import { describe, it, mock } from 'node:test';
import * as assert from 'node:assert/strict';

import OpenAI from 'openai';

import {
  createOpenAiClient,
  OPENAI_MAX_RETRIES,
  OPENAI_TIMEOUT_MS,
} from './openai-client.provider';

function createMockConfig(apiKey: string | undefined) {
  return { get: mock.fn(() => apiKey) } as never;
}

describe('createOpenAiClient', () => {
  for (const apiKey of [undefined, '', '  ']) {
    it(`returns null for the key ${JSON.stringify(apiKey)}`, () => {
      assert.equal(createOpenAiClient(createMockConfig(apiKey)), null);
    });
  }

  it('creates a client with a short timeout and few retries', () => {
    const fetchSpy = mock.method(global, 'fetch');

    try {
      const client = createOpenAiClient(createMockConfig(' sk-test-x '));

      assert.ok(client instanceof OpenAI);
      assert.equal(client.apiKey, 'sk-test-x');
      assert.equal(client.timeout, OPENAI_TIMEOUT_MS);
      assert.ok(OPENAI_TIMEOUT_MS <= 30_000);
      assert.equal(client.maxRetries, OPENAI_MAX_RETRIES);
      assert.equal(fetchSpy.mock.callCount(), 0);
    } finally {
      fetchSpy.mock.restore();
    }
  });
});
