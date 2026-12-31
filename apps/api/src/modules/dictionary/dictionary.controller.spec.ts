import { describe, it, afterEach, mock } from 'node:test';
import * as assert from 'node:assert/strict';

import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { SPEED_QUIZ_NOT_ENOUGH_WORDS } from '@cro/shared';

import * as authModule from '../../auth';
import { PrismaService } from '../../prisma/prisma.service';
import { GamificationService } from '../gamification/gamification.service';
import { DictionaryController } from './dictionary.controller';
import { DictionaryCollectionsService } from './dictionary-collections.service';
import { DictionaryPracticeService } from './dictionary-practice.service';
import { DictionaryReviewService } from './dictionary-review.service';
import { DictionaryService } from './dictionary.service';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type MockFn = ReturnType<typeof mock.fn<any>>;

const SESSION_USER_ID = 'session-user';

describe('DictionaryController Speed Quiz routes', () => {
  let app: INestApplication | undefined;
  let url: string;
  let prisma: {
    user: { findUnique: MockFn };
    userDictionaryWord: { findMany: MockFn };
    dictionaryWordProgress: { updateMany: MockFn };
    dictionaryPracticeSession: { create: MockFn };
  };

  /** Runs the real guard and practice service over a mocked Prisma. */
  async function startApp({ signedIn, learned = 0 }: { signedIn: boolean; learned?: number }) {
    mock.method(authModule, 'getAuth', () => ({
      api: {
        getSession: async () => (signedIn ? { user: { id: SESSION_USER_ID } } : null),
      },
    }));
    prisma = {
      user: {
        findUnique: mock.fn(async () => ({
          id: SESSION_USER_ID,
          email: 'student@example.com',
          role: 'STUDENT',
          isBlocked: false,
        })) as MockFn,
      },
      userDictionaryWord: {
        findMany: mock.fn(async () =>
          Array.from({ length: learned }, (_, i) => ({
            id: `word${i}`,
            wordHr: `hrWord${i}`,
            translation: `translation${i}`,
            progress: { speedQuizPassed: true },
          })),
        ) as MockFn,
      },
      dictionaryWordProgress: { updateMany: mock.fn(async () => ({ count: 0 })) as MockFn },
      dictionaryPracticeSession: { create: mock.fn() as MockFn },
    };
    const moduleRef = await Test.createTestingModule({
      controllers: [DictionaryController],
      providers: [
        DictionaryPracticeService,
        { provide: PrismaService, useValue: prisma },
        { provide: DictionaryService, useValue: {} },
        { provide: DictionaryCollectionsService, useValue: {} },
        { provide: DictionaryReviewService, useValue: {} },
        { provide: GamificationService, useValue: {} },
      ],
    }).compile();
    app = moduleRef.createNestApplication({ logger: false });
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.listen(0, '127.0.0.1');
    url = await app.getUrl();
  }

  async function post(path: string, body?: unknown) {
    const response = await fetch(`${url}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    return { status: response.status, body: text ? (JSON.parse(text) as unknown) : null };
  }

  afterEach(async () => {
    await app?.close();
    app = undefined;
    mock.restoreAll();
  });

  describe('POST /dictionary/practice/speed-quiz/cycle-reset', () => {
    it('answers 401 without a session and resets nothing', async () => {
      await startApp({ signedIn: false });

      const result = await post('/dictionary/practice/speed-quiz/cycle-reset');

      assert.equal(result.status, 401);
      assert.equal(prisma.dictionaryWordProgress.updateMany.mock.callCount(), 0);
    });

    it('answers 204 and resets the cycle of the session user, ignoring a userId in the body', async () => {
      await startApp({ signedIn: true });

      const result = await post('/dictionary/practice/speed-quiz/cycle-reset', {
        userId: 'other-user',
      });

      assert.equal(result.status, 204);
      assert.equal(result.body, null);
      assert.equal(prisma.dictionaryWordProgress.updateMany.mock.callCount(), 1);
      const { where } = prisma.dictionaryWordProgress.updateMany.mock.calls[0].arguments[0];
      assert.deepEqual(where.word, { userId: SESSION_USER_ID });
    });
  });

  describe('POST /dictionary/practice/sessions with learnedOnly', () => {
    it('answers 404 with a code when there are too few learned words', async () => {
      await startApp({ signedIn: true, learned: 5 });

      const result = await post('/dictionary/practice/sessions', { learnedOnly: true });

      assert.equal(result.status, 404);
      assert.deepEqual(result.body, {
        statusCode: 404,
        error: 'Not Found',
        message: 'Not enough learned words',
        code: SPEED_QUIZ_NOT_ENOUGH_WORDS,
      });
    });

    it('answers 201 with only cycleExhausted when every learned word is passed', async () => {
      await startApp({ signedIn: true, learned: 12 });

      const result = await post('/dictionary/practice/sessions', { learnedOnly: true });

      assert.equal(result.status, 201);
      assert.deepEqual(result.body, { cycleExhausted: true });
      assert.equal(prisma.dictionaryPracticeSession.create.mock.callCount(), 0);
    });
  });
});
