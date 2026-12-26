import { describe, it, afterEach, mock } from 'node:test';
import * as assert from 'node:assert/strict';

import { INestApplication, Logger, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';

import { RateLimitModule } from '../../common/rate-limit.module';
import { PrismaService } from '../../prisma/prisma.service';
import { LlmService } from '../../llm/llm.service';
import { OPENAI_CLIENT } from '../../llm/openai-client.provider';
import { AdminContentController } from './admin-content.controller';
import { ContentCacheService } from './content-cache.service';
import { ContentService } from './content.service';
import { BuildSentenceGenerationService } from './build-sentence-generation.service';
import { buildSentenceGenerationLimitsProvider } from './build-sentence-generation.limits';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type MockFn = ReturnType<typeof mock.fn<any>>;

const JWT_SECRET = 'test-jwt-secret-0123456789';
const SECRET_KEY = 'sk-test-SECRET123';
const TOPIC_ID = '11111111-1111-4111-8111-111111111111';
const UNKNOWN_TOPIC_ID = '33333333-3333-4333-8333-333333333333';
const ADMIN_COLLECTION_ID = '22222222-2222-4222-8222-222222222222';
const USER_COLLECTION_ID = '44444444-4444-4444-8444-444444444444';

const COLLECTIONS = [
  {
    id: ADMIN_COLLECTION_ID,
    nameEn: 'People',
    isPublic: true,
    predefinedWords: [{ wordHr: 'student' }],
  },
  { id: USER_COLLECTION_ID, nameEn: 'Mine', isPublic: false, predefinedWords: [] },
];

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

const ANSWER = completed(
  JSON.stringify({
    items: [
      {
        sentenceHr: 'Ti si student.',
        translationRu: 'Ты студент.',
        translationUk: 'Ти студент.',
        translationEn: 'You are a student.',
        collectionWords: [{ wordHr: 'student', usedAs: 'student' }],
      },
    ],
  }),
);

function createMockOpenAi() {
  return { responses: { create: mock.fn() as MockFn } };
}

function createPrisma() {
  return {
    exerciseTopic: {
      findUnique: async (args: { where: { id: string } }) =>
        args.where.id === TOPIC_ID ? { id: TOPIC_ID, topicTypes: [] } : null,
    },
    buildSentenceItem: { findMany: async () => [], create: mock.fn() as MockFn },
    dictionaryCollection: {
      findMany: async (args: { where: { id: { in: string[] }; isPublic: boolean } }) =>
        COLLECTIONS.filter(
          (c) => args.where.id.in.includes(c.id) && c.isPublic === args.where.isPublic,
        ),
    },
    distractorSet: { findMany: async () => [] },
  };
}

describe('AdminContentController POST /admin/topics/:topicId/build-sentence-items/generate', () => {
  let app: INestApplication | undefined;
  let url: string;
  let prisma: ReturnType<typeof createPrisma>;
  const token = new JwtService().sign(
    { sub: 'admin-1', email: 'admin@example.com', type: 'admin' },
    { secret: JWT_SECRET },
  );

  async function startApp(
    client: ReturnType<typeof createMockOpenAi> | null,
    { rateLimit = false } = {},
  ) {
    prisma = createPrisma();
    const config: Record<string, string> = { JWT_SECRET, OPENAI_MODEL: 'test-model' };
    const moduleRef = await Test.createTestingModule({
      imports: rateLimit ? [RateLimitModule] : [],
      controllers: [AdminContentController],
      providers: [
        ContentService,
        LlmService,
        BuildSentenceGenerationService,
        buildSentenceGenerationLimitsProvider,
        { provide: OPENAI_CLIENT, useFactory: () => client },
        { provide: ConfigService, useValue: { get: (key: string) => config[key] } },
        { provide: JwtService, useValue: new JwtService() },
        { provide: PrismaService, useValue: prisma },
        { provide: ContentCacheService, useValue: {} },
      ],
    }).compile();
    app = moduleRef.createNestApplication({ logger: false });
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.listen(0, '127.0.0.1');
    url = await app.getUrl();
  }

  async function generate(body: unknown, { auth = true, topicId = TOPIC_ID } = {}) {
    const response = await fetch(`${url}/admin/topics/${topicId}/build-sentence-items/generate`, {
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

  const VALID = { prompt: 'Sentences with biti', amount: 1 };

  const INVALID_BODIES: [string, unknown][] = [
    ['without prompt', { amount: 1 }],
    ['with a blank prompt', { prompt: '   ', amount: 1 }],
    ['with a 2001-character prompt', { prompt: 'a'.repeat(2001), amount: 1 }],
    ['without amount', { prompt: 'x' }],
    ['with a string amount', { prompt: 'x', amount: '5' }],
    ['with a fractional amount', { prompt: 'x', amount: 1.5 }],
    ['with amount 0', { prompt: 'x', amount: 0 }],
    ['with amount 21', { prompt: 'x', amount: 21 }],
    ['with collectionIds that is not an array', { ...VALID, collectionIds: ADMIN_COLLECTION_ID }],
    ['with a non-UUID collection id', { ...VALID, collectionIds: ['not-a-uuid'] }],
    [
      'with 11 collection ids',
      {
        ...VALID,
        collectionIds: Array.from(
          { length: 11 },
          (_, i) => `22222222-2222-4222-8222-${String(i).padStart(12, '0')}`,
        ),
      },
    ],
    ['with 21 exclude sentences', { ...VALID, excludeSentences: Array(21).fill('Ja sam') }],
    ['with a 301-character exclude sentence', { ...VALID, excludeSentences: ['a'.repeat(301)] }],
  ];

  for (const [label, body] of INVALID_BODIES) {
    it(`answers 400 ${label} and does not call OpenAI`, async () => {
      const client = createMockOpenAi();
      await startApp(client);

      const result = await generate(body);

      assert.equal(result.status, 400, result.text);
      assert.equal(client.responses.create.mock.callCount(), 0);
    });
  }

  it('answers 400 for a non-UUID topic id', async () => {
    const client = createMockOpenAi();
    await startApp(client);

    const result = await generate(VALID, { topicId: 'not-a-uuid' });

    assert.equal(result.status, 400);
    assert.equal(client.responses.create.mock.callCount(), 0);
  });

  it('answers 404 for an unknown topic', async () => {
    const client = createMockOpenAi();
    await startApp(client);

    const result = await generate(VALID, { topicId: UNKNOWN_TOPIC_ID });

    assert.equal(result.status, 404);
    assert.equal(client.responses.create.mock.callCount(), 0);
  });

  for (const [label, id] of [
    ['an unknown collection', '55555555-5555-4555-8555-555555555555'],
    ['a collection that is not an admin collection', USER_COLLECTION_ID],
  ]) {
    it(`answers 400 for ${label}`, async () => {
      const client = createMockOpenAi();
      await startApp(client);

      const result = await generate({ ...VALID, collectionIds: [id] });

      assert.equal(result.status, 400);
      assert.equal(client.responses.create.mock.callCount(), 0);
    });
  }

  it('answers 401 without an admin token', async () => {
    const client = createMockOpenAi();
    await startApp(client);

    const result = await generate(VALID, { auth: false });

    assert.equal(result.status, 401);
    assert.equal(client.responses.create.mock.callCount(), 0);
  });

  it('answers 200 with the preview items', async () => {
    const client = createMockOpenAi();
    client.responses.create.mock.mockImplementation(
      async (body: { text: { format: { name: string } } }) =>
        body.text.format.name === 'build_sentence_batch' ? ANSWER : completed('{"words":[]}'),
    );
    await startApp(client);

    const result = await generate({
      ...VALID,
      prompt: '  Sentences with biti  ',
      collectionIds: [ADMIN_COLLECTION_ID],
      excludeSentences: ['Ja sam student'],
    });

    assert.equal(result.status, 200, result.text);
    assert.deepEqual(Object.keys(result.body).sort(), ['items', 'requested', 'shortfall']);
    assert.equal(result.body.requested, 1);
    assert.deepEqual(result.body.shortfall, { duplicates: 0, invalid: 0 });
    const items = result.body.items as { sentenceHr: string; collectionWords: unknown[] }[];
    assert.equal(items[0].sentenceHr, 'Ti si student');
    assert.deepEqual(items[0].collectionWords, [
      {
        wordHr: 'student',
        usedAs: 'student',
        collectionId: ADMIN_COLLECTION_ID,
        collectionName: 'People',
      },
    ]);
    const first = client.responses.create.mock.calls[0].arguments[0];
    assert.deepEqual(first.input, [{ role: 'user', content: 'Sentences with biti' }]);
    assert.equal(prisma.buildSentenceItem.create.mock.callCount(), 0);
  });

  it('answers 503 without an API key', async () => {
    await startApp(null);

    const result = await generate(VALID);

    assert.equal(result.status, 503);
    assert.equal(result.body.message, 'LLM is not configured');
  });

  it('answers 502 on an upstream 401 without leaking the API key', async () => {
    const logged: unknown[] = [];
    const capture = (...args: unknown[]) => {
      logged.push(args);
    };
    for (const method of ['warn', 'error', 'log'] as const) {
      mock.method(Logger.prototype, method, capture);
    }
    const client = createMockOpenAi();
    client.responses.create.mock.mockImplementation(() =>
      Promise.reject(
        Object.assign(new Error(`Incorrect API key provided: ${SECRET_KEY}`), {
          status: 401,
          headers: { authorization: `Bearer ${SECRET_KEY}` },
        }),
      ),
    );
    await startApp(client);

    const result = await generate(VALID);

    assert.equal(result.status, 502);
    assert.equal(result.body.message, 'LLM request failed');
    assert.ok(!result.text.includes(SECRET_KEY));
    const text = JSON.stringify(logged);
    assert.ok(!text.includes(SECRET_KEY));
    assert.ok(!text.includes('Bearer'));
  });

  it('allows 10 requests a minute and answers 429 to the 11th', async () => {
    const client = createMockOpenAi();
    client.responses.create.mock.mockImplementation(
      async (body: { text: { format: { name: string } } }) =>
        body.text.format.name === 'build_sentence_batch' ? ANSWER : completed('{"words":[]}'),
    );
    await startApp(client, { rateLimit: true });

    const statuses: number[] = [];
    for (let i = 0; i < 11; i += 1) statuses.push((await generate(VALID)).status);

    assert.deepEqual(statuses, [...Array(10).fill(200), 429]);
  });
});
