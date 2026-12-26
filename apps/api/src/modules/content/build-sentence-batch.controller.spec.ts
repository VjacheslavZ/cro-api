import { describe, it, afterEach, mock } from 'node:test';
import * as assert from 'node:assert/strict';

import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';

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
const TOPIC_ID = '11111111-1111-4111-8111-111111111111';
const UNKNOWN_TOPIC_ID = '33333333-3333-4333-8333-333333333333';

const DISTRACTORS = ['d1', 'd2', 'd3', 'd4', 'd5'];

function batchItem(words: string[], extra: Record<string, unknown> = {}) {
  return {
    translationRu: 'Ты хороший.',
    translationUk: 'Ти добрий.',
    translationEn: 'You are good.',
    words: words.map((wordHr, position) => ({ wordHr, position, distractors: DISTRACTORS })),
    ...extra,
  };
}

function createPrisma() {
  let n = 0;
  const prisma = {
    exerciseTopic: {
      findUnique: async (args: { where: { id: string } }) =>
        args.where.id === TOPIC_ID ? { id: TOPIC_ID, topicTypes: [] } : null,
    },
    buildSentenceItem: {
      findMany: async () => [
        { id: 'bs1', words: [{ wordHr: 'Ja' }, { wordHr: 'sam' }, { wordHr: 'student' }] },
      ],
      aggregate: async () => ({ _max: { sortOrder: 2 } }),
      create: mock.fn(
        async (args: { data: { words: { create: unknown[] } } & Record<string, unknown> }) => {
          n += 1;
          return { id: `new${n}`, ...args.data, words: args.data.words.create };
        },
      ) as MockFn,
    },
    $transaction: mock.fn() as MockFn,
  };
  prisma.$transaction.mock.mockImplementation(async (fn: (tx: unknown) => unknown) => fn(prisma));
  return prisma;
}

describe('AdminContentController POST /admin/topics/:topicId/build-sentence-items/batch', () => {
  let app: INestApplication | undefined;
  let url: string;
  let prisma: ReturnType<typeof createPrisma>;
  let cache: { invalidate: MockFn };
  const token = new JwtService().sign(
    { sub: 'admin-1', email: 'admin@example.com', type: 'admin' },
    { secret: JWT_SECRET },
  );

  async function startApp() {
    prisma = createPrisma();
    cache = { invalidate: mock.fn(async () => undefined) as MockFn };
    const config: Record<string, string> = { JWT_SECRET, OPENAI_MODEL: 'test-model' };
    const moduleRef = await Test.createTestingModule({
      controllers: [AdminContentController],
      providers: [
        ContentService,
        LlmService,
        BuildSentenceGenerationService,
        buildSentenceGenerationLimitsProvider,
        // No OPENAI_API_KEY: the batch save must not need one.
        { provide: OPENAI_CLIENT, useFactory: () => null },
        { provide: ConfigService, useValue: { get: (key: string) => config[key] } },
        { provide: JwtService, useValue: new JwtService() },
        { provide: PrismaService, useValue: prisma },
        { provide: ContentCacheService, useValue: cache },
      ],
    }).compile();
    app = moduleRef.createNestApplication({ logger: false });
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.listen(0, '127.0.0.1');
    url = await app.getUrl();
  }

  async function save(body: unknown, { auth = true, topicId = TOPIC_ID } = {}) {
    const response = await fetch(`${url}/admin/topics/${topicId}/build-sentence-items/batch`, {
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
    await app?.close();
    app = undefined;
  });

  it('answers 201 with the created items without an API key', async () => {
    await startApp();

    const result = await save({
      items: [batchItem(['Ti', 'si', 'dobar']), batchItem(['On', 'je', 'tu'])],
    });

    assert.equal(result.status, 201, result.text);
    const items = result.body as unknown as { sortOrder: number; words: unknown[] }[];
    assert.equal(items.length, 2);
    assert.deepEqual(
      items.map((i) => i.sortOrder),
      [3, 4],
    );
    assert.equal(prisma.$transaction.mock.callCount(), 1);
    assert.equal(cache.invalidate.mock.callCount(), 1);
  });

  it('trims words, translations and distractors', async () => {
    await startApp();

    const result = await save({
      items: [
        {
          ...batchItem([]),
          translationEn: '  You are good.  ',
          words: [{ wordHr: ' Ti ', position: 0, distractors: [' On', 'Ona ', 'Mi', 'Vi', 'Oni'] }],
        },
      ],
    });

    assert.equal(result.status, 201, result.text);
    const data = prisma.buildSentenceItem.create.mock.calls[0].arguments[0].data;
    assert.equal(data.translationEn, 'You are good.');
    assert.deepEqual(data.words.create, [
      { wordHr: 'Ti', position: 0, distractors: ['On', 'Ona', 'Mi', 'Vi', 'Oni'] },
    ]);
  });

  const INVALID_BODIES: [string, unknown][] = [
    ['without items', {}],
    ['with no items', { items: [] }],
    ['with 21 items', { items: Array.from({ length: 21 }, (_, i) => batchItem([`Riječ${i}`])) }],
    ['with an empty translation', { items: [batchItem(['Ti'], { translationRu: '  ' })] }],
    ['with no words', { items: [batchItem([])] }],
    [
      'with 4 distractors',
      {
        items: [
          batchItem([], {
            words: [{ wordHr: 'Ti', position: 0, distractors: DISTRACTORS.slice(1) }],
          }),
        ],
      },
    ],
    [
      'with 6 distractors',
      {
        items: [
          batchItem([], {
            words: [{ wordHr: 'Ti', position: 0, distractors: [...DISTRACTORS, 'd6'] }],
          }),
        ],
      },
    ],
    [
      'with a 51-character distractor',
      {
        items: [
          batchItem([], {
            words: [
              { wordHr: 'Ti', position: 0, distractors: [...DISTRACTORS.slice(1), 'x'.repeat(51)] },
            ],
          }),
        ],
      },
    ],
    [
      'with a blank distractor',
      {
        items: [
          batchItem([], {
            words: [{ wordHr: 'Ti', position: 0, distractors: [...DISTRACTORS.slice(1), '  '] }],
          }),
        ],
      },
    ],
    ['with a 51-character word', { items: [batchItem(['x'.repeat(51)])] }],
    [
      'with a distractor equal to its word',
      {
        items: [
          batchItem([], {
            words: [{ wordHr: 'Ti', position: 0, distractors: [...DISTRACTORS.slice(1), 'TI'] }],
          }),
        ],
      },
    ],
    [
      'with positions that are not 0..n-1',
      {
        items: [
          batchItem([], {
            words: [
              { wordHr: 'Ti', position: 1, distractors: DISTRACTORS },
              { wordHr: 'si', position: 2, distractors: DISTRACTORS },
            ],
          }),
        ],
      },
    ],
  ];

  for (const [label, body] of INVALID_BODIES) {
    it(`answers 400 ${label} and writes nothing`, async () => {
      await startApp();

      const result = await save(body);

      assert.equal(result.status, 400, result.text);
      assert.equal(prisma.buildSentenceItem.create.mock.callCount(), 0);
    });
  }

  it('answers 409 with the duplicate indexes and writes nothing', async () => {
    await startApp();

    const result = await save({
      items: [batchItem(['Ti', 'si']), batchItem(['Ja', 'sam', 'student.'])],
    });

    assert.equal(result.status, 409);
    assert.deepEqual(result.body.duplicateIndexes, [1]);
    assert.equal(prisma.buildSentenceItem.create.mock.callCount(), 0);
  });

  it('answers 404 for an unknown topic', async () => {
    await startApp();

    const result = await save({ items: [batchItem(['Ti'])] }, { topicId: UNKNOWN_TOPIC_ID });

    assert.equal(result.status, 404);
  });

  it('answers 401 without an admin token', async () => {
    await startApp();

    const result = await save({ items: [batchItem(['Ti'])] }, { auth: false });

    assert.equal(result.status, 401);
    assert.equal(prisma.buildSentenceItem.create.mock.callCount(), 0);
  });
});
