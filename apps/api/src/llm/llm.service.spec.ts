import { describe, it, mock, afterEach } from 'node:test';
import * as assert from 'node:assert/strict';

import { Logger } from '@nestjs/common';
import OpenAI from 'openai';

import { LlmNotConfiguredError, LlmRequestError } from './llm.errors';
import {
  LlmFunctionTool,
  LlmService,
  MAX_TOOL_TURNS,
  OPENAI_REASONING_EFFORT,
  StructuredOutputFormat,
} from './llm.service';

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

  it('calls create with a single argument when no options are given', async () => {
    const client = createMockClient();
    client.responses.create.mock.mockImplementation(async () => completed('{"value":"x"}'));
    const service = new LlmService(client as never, createMockConfig());

    await service.generateJson('Say x', FORMAT);

    assert.equal(client.responses.create.mock.calls[0].arguments.length, 1);
  });

  it('passes per-call options as SDK request options', async () => {
    const client = createMockClient();
    client.responses.create.mock.mockImplementation(async () => completed('{"value":"x"}'));
    const service = new LlmService(client as never, createMockConfig());
    const signal = new AbortController().signal;

    await service.generateJson('Say x', FORMAT, { timeoutMs: 4000, maxRetries: 0, signal });

    const { arguments: args } = client.responses.create.mock.calls[0];
    assert.equal(args.length, 2);
    assert.deepEqual(Object.keys(args[0]).sort(), [
      'input',
      'max_output_tokens',
      'model',
      'reasoning',
      'text',
    ]);
    assert.deepEqual(args[1], { timeout: 4000, maxRetries: 0, signal });
  });
});

describe('LlmService.generateJsonWithTools', () => {
  afterEach(() => {
    mock.restoreAll();
  });

  const PARAMETERS = {
    type: 'object',
    properties: { sentence: { type: 'string' } },
    required: ['sentence'],
    additionalProperties: false,
  };

  function createTool(handler: (args: Record<string, unknown>) => Promise<unknown>) {
    const tool: LlmFunctionTool = {
      name: 'check_sentence_exists',
      description: 'Checks a sentence',
      parameters: PARAMETERS,
      handler: mock.fn(handler),
    };
    return tool;
  }

  function functionCall(callId: string, args: string, name = 'check_sentence_exists') {
    return { type: 'function_call', id: `fc_${callId}`, call_id: callId, name, arguments: args };
  }

  function toolTurn(...calls: ReturnType<typeof functionCall>[]) {
    return { status: 'completed', output_text: '', output: calls };
  }

  function run(service: LlmService, tool: LlmFunctionTool, extra: Record<string, unknown> = {}) {
    return service.generateJsonWithTools({
      instructions: 'Server rules',
      prompt: 'Admin prompt',
      format: FORMAT,
      tools: [tool],
      maxTurns: MAX_TOOL_TURNS,
      ...extra,
    });
  }

  it('stops after MAX_TOOL_TURNS calls and disables tools on the last one', async () => {
    mock.method(Logger.prototype, 'warn', () => undefined);
    const client = createMockClient();
    let n = 0;
    client.responses.create.mock.mockImplementation(async () => {
      n += 1;
      return toolTurn(functionCall(`c${n}`, '{"sentence":"Ja sam"}'));
    });
    const service = new LlmService(client as never, createMockConfig());
    const tool = createTool(async () => ({ exists: false }));

    await assert.rejects(run(service, tool), (error: unknown) => {
      assert.ok(error instanceof LlmRequestError);
      assert.equal(error.reason, 'no_output');
      return true;
    });

    assert.equal(MAX_TOOL_TURNS, 5);
    assert.equal(client.responses.create.mock.callCount(), 5);
    const choices = client.responses.create.mock.calls.map(
      (c: { arguments: { tool_choice: string }[] }) => c.arguments[0].tool_choice,
    );
    assert.deepEqual(choices, ['auto', 'auto', 'auto', 'auto', 'none']);
  });

  it('returns the parsed answer and sends the tool output on the next turn', async () => {
    const client = createMockClient();
    const call = functionCall('call_1', '{"sentence":"ja sam student."}');
    client.responses.create.mock.mockImplementation(async () =>
      client.responses.create.mock.callCount() === 0 ? toolTurn(call) : completed('{"value":"x"}'),
    );
    const service = new LlmService(client as never, createMockConfig());
    const tool = createTool(async () => ({ exists: true }));

    assert.deepEqual(await run(service, tool), { value: 'x' });

    assert.equal(client.responses.create.mock.callCount(), 2);
    const handler = tool.handler as unknown as MockFn;
    assert.equal(handler.mock.callCount(), 1);
    assert.deepEqual(handler.mock.calls[0].arguments[0], { sentence: 'ja sam student.' });

    const first = client.responses.create.mock.calls[0].arguments[0];
    const second = client.responses.create.mock.calls[1].arguments[0];
    assert.deepEqual(first.input, [{ role: 'user', content: 'Admin prompt' }]);
    assert.deepEqual(second.input, [
      { role: 'user', content: 'Admin prompt' },
      call,
      {
        type: 'function_call_output',
        call_id: 'call_1',
        output: JSON.stringify({ exists: true }),
      },
    ]);
  });

  it('sends strict tools, the strict format, the instructions and no sampling parameters', async () => {
    const client = createMockClient();
    client.responses.create.mock.mockImplementation(async () =>
      client.responses.create.mock.callCount() === 0
        ? toolTurn(functionCall('c1', '{"sentence":"a"}'))
        : completed('{"value":"x"}'),
    );
    const service = new LlmService(client as never, createMockConfig());

    await run(
      service,
      createTool(async () => ({ exists: false })),
    );

    for (const { arguments: args } of client.responses.create.mock.calls) {
      const body = args[0];
      assert.equal(args.length, 1);
      assert.equal(body.model, 'test-model');
      assert.equal(body.instructions, 'Server rules');
      assert.deepEqual(body.input[0], { role: 'user', content: 'Admin prompt' });
      assert.equal(body.input.filter((item: { role?: string }) => item.role === 'user').length, 1);
      assert.deepEqual(body.tools, [
        {
          type: 'function',
          name: 'check_sentence_exists',
          description: 'Checks a sentence',
          parameters: PARAMETERS,
          strict: true,
        },
      ]);
      assert.deepEqual(body.text, {
        format: { type: 'json_schema', name: 'test_format', schema: FORMAT.schema, strict: true },
      });
      assert.deepEqual(body.reasoning, { effort: OPENAI_REASONING_EFFORT });
      assert.equal(body.max_output_tokens, 123);
      assert.equal('temperature' in body, false);
      assert.equal('top_p' in body, false);
    }
  });

  it('passes per-call options to every turn', async () => {
    const client = createMockClient();
    client.responses.create.mock.mockImplementation(async () =>
      client.responses.create.mock.callCount() === 0
        ? toolTurn(functionCall('c1', '{"sentence":"a"}'))
        : completed('{"value":"x"}'),
    );
    const service = new LlmService(client as never, createMockConfig());
    const signal = new AbortController().signal;

    await run(
      service,
      createTool(async () => ({ exists: false })),
      {
        options: { timeoutMs: 1000, maxRetries: 0, signal },
      },
    );

    for (const { arguments: args } of client.responses.create.mock.calls) {
      assert.deepEqual(args[1], { timeout: 1000, maxRetries: 0, signal });
    }
  });

  for (const [label, call] of [
    ['invalid argument JSON', functionCall('c1', '{"sentence":')],
    ['arguments that are not an object', functionCall('c1', '"text"')],
    ['an unknown tool', functionCall('c1', '{"sentence":"a"}', 'drop_table')],
  ] as const) {
    it(`answers ${label} with an error output and does not call the handler`, async () => {
      const client = createMockClient();
      client.responses.create.mock.mockImplementation(async () =>
        client.responses.create.mock.callCount() === 0
          ? toolTurn(call)
          : completed('{"value":"x"}'),
      );
      const service = new LlmService(client as never, createMockConfig());
      const tool = createTool(async () => ({ exists: false }));

      assert.deepEqual(await run(service, tool), { value: 'x' });

      assert.equal((tool.handler as unknown as MockFn).mock.callCount(), 0);
      const input = client.responses.create.mock.calls[1].arguments[0].input;
      assert.deepEqual(input.at(-1), {
        type: 'function_call_output',
        call_id: 'c1',
        output: '{"error":"invalid_arguments"}',
      });
    });
  }

  it('re-throws a handler error unchanged', async () => {
    const client = createMockClient();
    client.responses.create.mock.mockImplementation(async () =>
      toolTurn(functionCall('c1', '{"sentence":"a"}')),
    );
    const service = new LlmService(client as never, createMockConfig());
    const dbError = new Error('database is down');

    await assert.rejects(
      run(
        service,
        createTool(async () => {
          throw dbError;
        }),
      ),
      (error: unknown) => {
        assert.equal(error, dbError);
        return true;
      },
    );
    assert.equal(client.responses.create.mock.callCount(), 1);
  });

  it('rejects with LlmNotConfiguredError without a client', async () => {
    const service = new LlmService(null, createMockConfig());

    await assert.rejects(
      run(
        service,
        createTool(async () => ({})),
      ),
      LlmNotConfiguredError,
    );
  });

  for (const [label, outcome] of FAILURES) {
    it(`rejects with LlmRequestError on ${label}`, async () => {
      mock.method(Logger.prototype, 'warn', () => undefined);
      const client = createMockClient();
      client.responses.create.mock.mockImplementation(outcome);
      const service = new LlmService(client as never, createMockConfig());

      await assert.rejects(
        run(
          service,
          createTool(async () => ({})),
        ),
        LlmRequestError,
      );
    });
  }

  it('never logs the API key or the prompt', async () => {
    const logged: unknown[] = [];
    const capture = (...args: unknown[]) => {
      logged.push(args);
    };
    mock.method(Logger.prototype, 'warn', capture);
    mock.method(Logger.prototype, 'error', capture);
    mock.method(Logger.prototype, 'log', capture);

    const leaking = Object.assign(new Error('Incorrect API key provided: sk-test-SECRET123'), {
      status: 401,
      headers: { authorization: 'Bearer sk-test-SECRET123' },
    });
    const client = createMockClient();
    client.responses.create.mock.mockImplementation(() => Promise.reject(leaking));
    const service = new LlmService(client as never, createMockConfig());

    await assert.rejects(
      run(
        service,
        createTool(async () => ({})),
      ),
      LlmRequestError,
    );

    assert.ok(logged.length > 0);
    const text = JSON.stringify(logged);
    assert.ok(!text.includes('sk-test-SECRET123'));
    assert.ok(!text.includes('Bearer'));
    assert.ok(!text.includes('Admin prompt'));
  });
});
