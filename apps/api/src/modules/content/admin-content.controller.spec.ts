import { describe, it, afterEach, mock } from 'node:test';
import * as assert from 'node:assert/strict';

import { INestApplication, Logger, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';

import { PrismaService } from '../../prisma/prisma.service';
import { LlmService } from '../../llm/llm.service';
import { OPENAI_CLIENT } from '../../llm/openai-client.provider';
import { AdminContentController } from './admin-content.controller';
import { ContentCacheService } from './content-cache.service';
import { ContentService } from './content.service';
import { LLM_PROXY_FORMATS } from './llm-proxy.formats';
import { BuildSentenceGenerationService } from './build-sentence-generation.service';
import { buildSentenceGenerationLimitsProvider } from './build-sentence-generation.limits';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type MockFn = ReturnType<typeof mock.fn<any>>;

const JWT_SECRET = 'test-jwt-secret-0123456789';
const SECRET_KEY = 'sk-test-SECRET123';

const TRANSLATION = {
  sentence: 'Ja idem kući.',
  translationRu: 'Я иду домой.',
  translationUk: 'Я йду додому.',
  translationEn: 'I am going home.',
};

function message(content: unknown[]) {
  return { type: 'message', role: 'assistant', status: 'completed', content };
}

function completed(text: string) {
  return {
    status: 'completed',
    output_text: text,
    output: [message([{ type: 'output_text', text }])],
  };
}

function createMockOpenAi() {
  return { responses: { create: mock.fn() as MockFn } };
}

describe('AdminContentController POST /admin/llm/generate', () => {
  let app: INestApplication | undefined;
  let url: string;
  let distractorSets: { id: string; name: string; words: string[] }[];
  const token = new JwtService().sign(
    { sub: 'admin-1', email: 'admin@example.com', type: 'admin' },
    { secret: JWT_SECRET },
  );

  async function startApp(client: ReturnType<typeof createMockOpenAi> | null) {
    distractorSets = [];
    const config: Record<string, string> = { JWT_SECRET, OPENAI_MODEL: 'test-model' };
    const moduleRef = await Test.createTestingModule({
      controllers: [AdminContentController],
      providers: [
        ContentService,
        LlmService,
        BuildSentenceGenerationService,
        buildSentenceGenerationLimitsProvider,
        // A factory, as in production, where an absent key yields null.
        { provide: OPENAI_CLIENT, useFactory: () => client },
        { provide: ConfigService, useValue: { get: (key: string) => config[key] } },
        { provide: JwtService, useValue: new JwtService() },
        {
          provide: PrismaService,
          useValue: { distractorSet: { findMany: async () => distractorSets } },
        },
        { provide: ContentCacheService, useValue: {} },
      ],
    }).compile();
    app = moduleRef.createNestApplication({ logger: false });
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.listen(0, '127.0.0.1');
    url = await app.getUrl();
  }

  async function generate(body: unknown, auth = true) {
    const response = await fetch(`${url}/admin/llm/generate`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(auth ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(body),
    });
    const text = await response.text();
    return { status: response.status, text, body: JSON.parse(text) as Record<string, unknown> };
  }

  afterEach(async () => {
    mock.restoreAll();
    await app?.close();
    app = undefined;
  });

  it('returns the sentence_translation structured output as a JSON string', async () => {
    const client = createMockOpenAi();
    client.responses.create.mock.mockImplementation(async () =>
      completed(JSON.stringify(TRANSLATION)),
    );
    await startApp(client);
    const prompt = 'Translate "Ja idem kući." to Russian, Ukrainian and English.';

    const result = await generate({ prompt, schema: 'sentence_translation' });

    assert.equal(result.status, 201);
    assert.deepEqual(Object.keys(result.body), ['response']);
    assert.equal(typeof result.body.response, 'string');
    const parsed = JSON.parse(result.body.response as string) as Record<string, unknown>;
    assert.deepEqual(Object.keys(parsed).sort(), [
      'sentence',
      'translationEn',
      'translationRu',
      'translationUk',
    ]);

    assert.equal(client.responses.create.mock.callCount(), 1);
    const args = client.responses.create.mock.calls[0].arguments[0];
    assert.equal(args.input[0].content, prompt);
    assert.equal(args.model, 'test-model');
    assert.deepEqual(args.text.format, {
      type: 'json_schema',
      name: 'sentence_translation',
      schema: LLM_PROXY_FORMATS.sentence_translation.schema,
      strict: true,
    });
    const schema = args.text.format.schema;
    assert.deepEqual(schema.required, [
      'sentence',
      'translationRu',
      'translationUk',
      'translationEn',
    ]);
    assert.equal(schema.additionalProperties, false);
  });

  const INVALID_BODIES: [string, unknown][] = [
    ['without schema', { prompt: 'x' }],
    ['with an unknown schema', { prompt: 'x', schema: 'free_text' }],
    ['without prompt', { schema: 'sentence_translation' }],
    ['with a non-string prompt', { prompt: 42, schema: 'sentence_translation' }],
  ];

  for (const [label, body] of INVALID_BODIES) {
    it(`answers 400 ${label} and does not call OpenAI`, async () => {
      const client = createMockOpenAi();
      await startApp(client);

      const result = await generate(body);

      assert.equal(result.status, 400);
      assert.equal(client.responses.create.mock.callCount(), 0);
    });
  }

  it('ignores the legacy model and options fields', async () => {
    const client = createMockOpenAi();
    client.responses.create.mock.mockImplementation(async () =>
      completed(JSON.stringify(TRANSLATION)),
    );
    await startApp(client);

    const result = await generate({
      prompt: 'Translate',
      schema: 'sentence_translation',
      options: { repeat_penalty: 1.2, top_p: 0.9, temperature: 1 },
      model: 'gpt-4o',
    });

    assert.equal(result.status, 201);
    const args = client.responses.create.mock.calls[0].arguments[0];
    assert.deepEqual(Object.keys(args).sort(), [
      'input',
      'max_output_tokens',
      'model',
      'reasoning',
      'text',
    ]);
    assert.equal(args.model, 'test-model');
    const sent = JSON.stringify(args);
    for (const field of ['repeat_penalty', 'top_p', 'temperature', 'gpt-4o']) {
      assert.ok(!sent.includes(field), field);
    }
  });

  it('answers distractors from a matching set without an API key', async () => {
    await startApp(null);
    distractorSets = [{ id: 'ds1', name: 'pronouns', words: ['Ja', 'Ti', 'On', 'Ona', 'Mi'] }];

    const result = await generate({
      prompt: 'String: "ja"\n\n<rules>',
      schema: 'distractor_words',
    });

    assert.equal(result.status, 201);
    const parsed = JSON.parse(result.body.response as string) as { words: string[] };
    assert.ok(parsed.words.length > 0 && parsed.words.length <= 5);
    assert.equal(
      parsed.words.some((w) => w.toLowerCase() === 'ja'),
      false,
    );
  });

  it('answers 503 without an API key', async () => {
    await startApp(null);

    const result = await generate({ prompt: 'Translate', schema: 'sentence_translation' });

    assert.equal(result.status, 503);
    assert.match(String(result.body.message), /not configured/);
  });

  const FAILURES: [string, () => unknown][] = [
    [
      'an API error',
      () =>
        Promise.reject(
          Object.assign(new Error(`Incorrect API key provided: ${SECRET_KEY}`), {
            status: 401,
            headers: { authorization: `Bearer ${SECRET_KEY}` },
          }),
        ),
    ],
    [
      'a refusal',
      () => ({
        status: 'completed',
        output_text: '',
        output: [message([{ type: 'refusal', refusal: `refused ${SECRET_KEY}` }])],
      }),
    ],
    ['invalid JSON', () => completed('not json')],
    [
      'a token limit stop',
      () => ({
        status: 'incomplete',
        incomplete_details: { reason: 'max_output_tokens' },
        output_text: '{"sent',
        output: [message([{ type: 'output_text', text: '{"sent' }])],
      }),
    ],
  ];

  for (const [label, outcome] of FAILURES) {
    it(`answers 502 on ${label} without leaking the API key`, async () => {
      const logged: unknown[] = [];
      const capture = (...args: unknown[]) => {
        logged.push(args);
      };
      for (const method of ['warn', 'error', 'log'] as const) {
        mock.method(Logger.prototype, method, capture);
      }
      const client = createMockOpenAi();
      client.responses.create.mock.mockImplementation(outcome);
      await startApp(client);

      const result = await generate({ prompt: 'Translate', schema: 'sentence_translation' });

      assert.equal(result.status, 502);
      assert.ok(!result.text.includes(SECRET_KEY));
      const text = JSON.stringify(logged);
      assert.ok(!text.includes(SECRET_KEY));
      assert.ok(!text.includes('Bearer'));
    });
  }

  it('answers 401 without an admin token', async () => {
    const client = createMockOpenAi();
    await startApp(client);

    const result = await generate({ prompt: 'Translate', schema: 'sentence_translation' }, false);

    assert.equal(result.status, 401);
    assert.equal(client.responses.create.mock.callCount(), 0);
  });
});
