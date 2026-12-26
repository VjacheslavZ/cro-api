import { describe, it, mock, afterEach } from 'node:test';
import * as assert from 'node:assert/strict';

import { Logger } from '@nestjs/common';
import OpenAI from 'openai';

import { LlmNotConfiguredError, LlmRequestError } from './llm.errors';
import { LlmService, OPENAI_REASONING_EFFORT, StructuredOutputFormat } from './llm.service';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type MockFn = ReturnType<typeof mock.fn<any>>;

const FORMAT: StructuredOutputFormat = {
  name: 'test_format',
  schema: {
    type: 'object',
    properties: { value: { type: 'string' } },
    required: ['value'],
    additionalProperties: false,
  },
  maxOutputTokens: 123,
};

function createMockClient() {
  return { responses: { create: mock.fn() as MockFn } };
}

function createMockConfig() {
  return { get: mock.fn(() => 'test-model') } as never;
}

function message(content: unknown[]) {
  return { type: 'message', role: 'assistant', status: 'completed', content };
}

function completed(text: string) {
  return {
    status: 'completed',
    output_text: text,
    output: [{ type: 'reasoning', summary: [] }, message([{ type: 'output_text', text }])],
  };
}

function apiError(status: number) {
  return OpenAI.APIError.generate(status, { message: 'upstream' }, 'upstream', new Headers());
}

const FAILURES: [string, () => Promise<unknown> | unknown][] = [
  ['a generic error', () => Promise.reject(new Error('network'))],
  ['a 401', () => Promise.reject(apiError(401))],
  ['a 429', () => Promise.reject(apiError(429))],
  ['a 500', () => Promise.reject(apiError(500))],
  ['a timeout', () => Promise.reject(new OpenAI.APIConnectionTimeoutError())],
  [
    'an incomplete response',
    () => ({
      status: 'incomplete',
      incomplete_details: { reason: 'max_output_tokens' },
      output_text: '{"val',
      output: [message([{ type: 'output_text', text: '{"val' }])],
    }),
  ],
  [
    'a refusal',
    () => ({
      status: 'completed',
      output_text: '',
      output: [message([{ type: 'refusal', refusal: 'I cannot help with that.' }])],
    }),
  ],
  ['invalid JSON', () => completed('not json')],
  ['a JSON value that is not an object', () => completed('[1,2]')],
  ['no message item', () => ({ status: 'completed', output_text: '', output: [] })],
];

describe('LlmService', () => {
  afterEach(() => {
    mock.restoreAll();
  });

  it('returns the parsed structured output', async () => {
    const client = createMockClient();
    client.responses.create.mock.mockImplementation(async () => completed('{"value":"x"}'));
    const service = new LlmService(client as never, createMockConfig());

    assert.equal(service.isConfigured, true);
    assert.deepEqual(await service.generateJson('Say x', FORMAT), { value: 'x' });

    assert.equal(client.responses.create.mock.callCount(), 1);
    const args = client.responses.create.mock.calls[0].arguments[0];
    assert.deepEqual(Object.keys(args).sort(), [
      'input',
      'max_output_tokens',
      'model',
      'reasoning',
      'text',
    ]);
    assert.equal(args.model, 'test-model');
    assert.deepEqual(args.input, [{ role: 'user', content: 'Say x' }]);
    assert.equal(args.max_output_tokens, 123);
    assert.deepEqual(args.reasoning, { effort: OPENAI_REASONING_EFFORT });
    assert.deepEqual(args.text, {
      format: { type: 'json_schema', name: 'test_format', schema: FORMAT.schema, strict: true },
    });
    assert.equal('temperature' in args, false);
    assert.equal('top_p' in args, false);
  });

  it('rejects with LlmNotConfiguredError without a client', async () => {
    const service = new LlmService(null, createMockConfig());

    assert.equal(service.isConfigured, false);
    await assert.rejects(service.generateJson('Say x', FORMAT), LlmNotConfiguredError);
  });

  for (const [label, outcome] of FAILURES) {
    it(`rejects with LlmRequestError on ${label}`, async () => {
      mock.method(Logger.prototype, 'warn', () => undefined);
      const client = createMockClient();
      client.responses.create.mock.mockImplementation(outcome);
      const service = new LlmService(client as never, createMockConfig());

      await assert.rejects(service.generateJson('Say x', FORMAT), LlmRequestError);
    });
  }

  it('keeps the HTTP status of an API error', async () => {
    mock.method(Logger.prototype, 'warn', () => undefined);
    const client = createMockClient();
    client.responses.create.mock.mockImplementation(() => Promise.reject(apiError(429)));
    const service = new LlmService(client as never, createMockConfig());

    await assert.rejects(service.generateJson('Say x', FORMAT), (error: LlmRequestError) => {
      assert.equal(error.reason, 'api_error');
      assert.equal(error.status, 429);
      return true;
    });
  });

  it('classifies a token limit stop as incomplete', async () => {
    mock.method(Logger.prototype, 'warn', () => undefined);
    const client = createMockClient();
    client.responses.create.mock.mockImplementation(FAILURES[5][1]);
    const service = new LlmService(client as never, createMockConfig());

    await assert.rejects(service.generateJson('Say x', FORMAT), { reason: 'incomplete' });
  });

  it('never logs the API key or the Authorization header', async () => {
    const logged: unknown[] = [];
    const capture = (...args: unknown[]) => {
      logged.push(args);
    };
    mock.method(Logger.prototype, 'warn', capture);
    mock.method(Logger.prototype, 'error', capture);
    mock.method(Logger.prototype, 'log', capture);

    const leaking = Object.assign(new Error('Incorrect API key provided: sk-test-SECRET123'), {
      headers: { authorization: 'Bearer sk-test-SECRET123' },
    });
    const client = createMockClient();
    client.responses.create.mock.mockImplementation(() => Promise.reject(leaking));
    const service = new LlmService(client as never, createMockConfig());

    await assert.rejects(service.generateJson('Say x', FORMAT), (error: Error) => {
      assert.ok(!error.message.includes('sk-test-SECRET123'));
      return true;
    });

    assert.ok(logged.length > 0);
    const text = JSON.stringify(logged);
    assert.ok(!text.includes('sk-test-SECRET123'));
    assert.ok(!text.includes('Bearer'));
  });
});
