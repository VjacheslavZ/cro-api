import { describe, it, afterEach, mock } from 'node:test';
import * as assert from 'node:assert/strict';

import { INestApplication, NotFoundException, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ExerciseType, TopicProgress } from '@cro/shared';

import * as authModule from '../../auth';
import { PrismaService } from '../../prisma/prisma.service';
import { ProgressService } from '../progress/progress.service';
import { ExercisesController } from './exercises.controller';
import { ExercisesService } from './exercises.service';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type MockFn = ReturnType<typeof mock.fn<any>>;

const SESSION_USER_ID = 'session-user';

const TOPIC_PROGRESS: TopicProgress = {
  topicId: 't1',
  done: 50,
  total: 100,
  percent: 50,
  exerciseTypes: [{ exerciseType: ExerciseType.FLASHCARDS, done: 50, total: 100, percent: 50 }],
};

describe('ExercisesController grammar progress routes', () => {
  let app: INestApplication | undefined;
  let url: string;
  let progressService: { getAllTopicProgress: MockFn; getTopicProgress: MockFn };

  async function startApp({ signedIn }: { signedIn: boolean }) {
    mock.method(authModule, 'getAuth', () => ({
      api: {
        getSession: async () => (signedIn ? { user: { id: SESSION_USER_ID } } : null),
      },
    }));
    progressService = {
      getAllTopicProgress: mock.fn(async () => [TOPIC_PROGRESS]) as MockFn,
      getTopicProgress: mock.fn(async () => TOPIC_PROGRESS) as MockFn,
    };
    const prisma = {
      user: {
        findUnique: async () => ({
          id: SESSION_USER_ID,
          email: 'student@example.com',
          role: 'STUDENT',
          isBlocked: false,
        }),
      },
    };
    const moduleRef = await Test.createTestingModule({
      controllers: [ExercisesController],
      providers: [
        { provide: PrismaService, useValue: prisma },
        { provide: ExercisesService, useValue: {} },
        { provide: ProgressService, useValue: progressService },
      ],
    }).compile();
    app = moduleRef.createNestApplication({ logger: false });
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.listen(0, '127.0.0.1');
    url = await app.getUrl();
  }

  async function get(path: string) {
    const response = await fetch(`${url}${path}`);
    const text = await response.text();
    return { status: response.status, text, body: JSON.parse(text) as unknown };
  }

  afterEach(async () => {
    await app?.close();
    app = undefined;
    mock.restoreAll();
  });

  it('answers 401 without a session on GET /exercises/progress and /exercises/progress/:topicId, with no progress data', async () => {
    await startApp({ signedIn: false });

    for (const path of ['/exercises/progress', '/exercises/progress/t1']) {
      const result = await get(path);

      assert.equal(result.status, 401, path);
      for (const field of ['topics', 'topicId', 'done', 'total', 'percent', 'exerciseTypes']) {
        assert.equal(result.text.includes(`"${field}"`), false, `${path} leaks ${field}`);
      }
    }
    assert.equal(progressService.getAllTopicProgress.mock.callCount(), 0);
    assert.equal(progressService.getTopicProgress.mock.callCount(), 0);
  });

  it('returns the progress of every topic for the session user, ignoring ?userId', async () => {
    await startApp({ signedIn: true });

    const result = await get('/exercises/progress?userId=other-user');

    assert.equal(result.status, 200);
    assert.deepEqual(result.body, [TOPIC_PROGRESS]);
    assert.deepEqual(progressService.getAllTopicProgress.mock.calls[0].arguments, [
      SESSION_USER_ID,
    ]);
  });

  it('returns one topic for the session user, ignoring ?userId', async () => {
    await startApp({ signedIn: true });

    const result = await get('/exercises/progress/t1?userId=other-user');

    assert.equal(result.status, 200);
    assert.deepEqual(result.body, TOPIC_PROGRESS);
    assert.deepEqual(progressService.getTopicProgress.mock.calls[0].arguments, [
      SESSION_USER_ID,
      't1',
    ]);
  });

  it('answers 404 when the topic is unknown or inactive', async () => {
    await startApp({ signedIn: true });
    progressService.getTopicProgress.mock.mockImplementation(async () => {
      throw new NotFoundException('Topic not found');
    });

    const result = await get('/exercises/progress/not-a-uuid');

    assert.equal(result.status, 404);
    assert.equal(result.text.includes('"percent"'), false);
  });
});
