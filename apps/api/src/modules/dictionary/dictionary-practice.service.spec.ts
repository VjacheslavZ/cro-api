import { describe, it, afterEach, beforeEach, mock } from 'node:test';
import * as assert from 'node:assert/strict';

import { Logger, NotFoundException } from '@nestjs/common';
import { normalizeAnswer, SPEED_QUIZ_NOT_ENOUGH_WORDS } from '@cro/shared';

import { DictionaryPracticeService } from './dictionary-practice.service';
import { StartPracticeDto } from './dto/start-practice.dto';
import { FinishPracticeDto } from './dto/finish-practice.dto';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type MockFn = ReturnType<typeof mock.fn<any>>;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type MockArgs = { where?: any; data?: any };

function createMockPrisma() {
  return {
    userDictionaryWord: {
      findMany: mock.fn(async () => []) as MockFn,
    },
    dictionaryPracticeSession: {
      create: mock.fn() as MockFn,
      findUnique: mock.fn() as MockFn,
      update: mock.fn() as MockFn,
    },
    dictionaryPracticeAnswer: {
      createMany: mock.fn(async () => ({ count: 0 })) as MockFn,
    },
    dictionaryWordProgress: {
      findUnique: mock.fn(async () => null) as MockFn,
      upsert: mock.fn(async () => ({})) as MockFn,
      updateMany: mock.fn(async () => ({ count: 0 })) as MockFn,
    },
    $transaction: mock.fn(async (operations: Promise<unknown>[]) =>
      Promise.all(operations),
    ) as MockFn,
  };
}

function createMockGamificationService() {
  return {
    awardXpAndUpdateStreak: mock.fn() as MockFn,
  };
}

function createMockReviewService() {
  return {
    seedIfLearned: mock.fn(async () => {}) as MockFn,
  };
}

/** Learned words as `startSpeedQuiz` selects them; the first `passed` ones are passed. */
function createLearnedWords(total: number, passed: number) {
  return Array.from({ length: total }, (_, i) => ({
    id: `word${i}`,
    wordHr: `hrWord${i}`,
    translation: `translation${i}`,
    progress: { speedQuizPassed: i < passed },
  }));
}

describe('DictionaryPracticeService', () => {
  let service: DictionaryPracticeService;
  let prisma: ReturnType<typeof createMockPrisma>;
  let gamificationService: ReturnType<typeof createMockGamificationService>;
  let reviewService: ReturnType<typeof createMockReviewService>;

  beforeEach(() => {
    prisma = createMockPrisma();
    gamificationService = createMockGamificationService();
    reviewService = createMockReviewService();
    service = new DictionaryPracticeService(
      prisma as never,
      gamificationService as never,
      reviewService as never,
    );
  });

  describe('startSession', () => {
    it('should start a session with explicitly selected wordIds', async () => {
      const words = [
        { id: 'word1', wordHr: 'kruh', translation: 'хлеб' },
        { id: 'word2', wordHr: 'voda', translation: 'вода' },
      ];
      prisma.userDictionaryWord.findMany.mock.mockImplementation(async () => words);
      prisma.dictionaryPracticeSession.create.mock.mockImplementation(async () => ({
        id: 'session2',
      }));

      const dto = { wordIds: ['word1', 'word2'] } as StartPracticeDto;
      const result = await service.startSession('user1', dto);

      assert.equal(result.sessionId, 'session2');
      assert.equal(result.totalQuestions, 2);
      assert.equal(result.items[0].wordHr, 'kruh');
    });

    for (const [flow, dto] of [
      ['default', {}],
      ['wordIds', { wordIds: ['word1'] }],
    ] as [string, StartPracticeDto][]) {
      it(`should keep the response shape and not start a Speed Quiz in the ${flow} flow`, async () => {
        prisma.userDictionaryWord.findMany.mock.mockImplementation(async () => [
          { id: 'word1', wordHr: 'kruh', translation: 'bread', progress: null },
        ]);
        prisma.dictionaryPracticeSession.create.mock.mockImplementation(async () => ({
          id: 'session1',
        }));

        const result = await service.startSession('user1', dto);

        assert.deepEqual(Object.keys(result).sort(), ['items', 'sessionId', 'totalQuestions']);
        const { data } = prisma.dictionaryPracticeSession.create.mock.calls[0].arguments[0];
        assert.notEqual(data.isSpeedQuiz, true);
      });
    }

    it('should reject when none of the requested wordIds are found', async () => {
      prisma.userDictionaryWord.findMany.mock.mockImplementation(async () => []);

      const dto = { wordIds: ['missing1'] } as StartPracticeDto;

      await assert.rejects(() => service.startSession('user1', dto), {
        name: 'NotFoundException',
      });
    });

    it('should reject when no words are available for the default flow', async () => {
      prisma.userDictionaryWord.findMany.mock.mockImplementation(async () => []);

      const dto = {} as StartPracticeDto;

      await assert.rejects(() => service.startSession('user1', dto), {
        name: 'NotFoundException',
      });
    });

    it('should sort by newest first when filter=newest', async () => {
      const words = [
        {
          id: 'old',
          wordHr: 'old',
          translation: 't',
          createdAt: new Date('2026-01-01'),
          progress: null,
        },
        {
          id: 'new',
          wordHr: 'new',
          translation: 't',
          createdAt: new Date('2026-02-01'),
          progress: null,
        },
      ];
      prisma.userDictionaryWord.findMany.mock.mockImplementation(async () => words);
      prisma.dictionaryPracticeSession.create.mock.mockImplementation(async () => ({
        id: 'session3',
      }));

      const dto = { filter: 'newest', count: 10 } as StartPracticeDto;
      const result = await service.startSession('user1', dto);

      assert.equal(result.items[0].wordHr, 'new');
      assert.equal(result.items[1].wordHr, 'old');
    });

    it('should sort by oldest first when filter=oldest', async () => {
      const words = [
        {
          id: 'new',
          wordHr: 'new',
          translation: 't',
          createdAt: new Date('2026-02-01'),
          progress: null,
        },
        {
          id: 'old',
          wordHr: 'old',
          translation: 't',
          createdAt: new Date('2026-01-01'),
          progress: null,
        },
      ];
      prisma.userDictionaryWord.findMany.mock.mockImplementation(async () => words);
      prisma.dictionaryPracticeSession.create.mock.mockImplementation(async () => ({
        id: 'session4',
      }));

      const dto = { filter: 'oldest', count: 10 } as StartPracticeDto;
      const result = await service.startSession('user1', dto);

      assert.equal(result.items[0].wordHr, 'old');
      assert.equal(result.items[1].wordHr, 'new');
    });

    it('should put words that still need the requested exercise type first', async () => {
      const progress = { totalAttempts: 2, correctAttempts: 1, letterPickPercent: 0 };
      const words = [
        {
          id: 'done',
          wordHr: 'done',
          translation: 't',
          progress: { ...progress, wordToTranslatePercent: 100 },
        },
        {
          id: 'pending',
          wordHr: 'pending',
          translation: 't',
          progress: { ...progress, correctAttempts: 2, wordToTranslatePercent: 0 },
        },
      ];
      prisma.userDictionaryWord.findMany.mock.mockImplementation(async () => words);
      prisma.dictionaryPracticeSession.create.mock.mockImplementation(async () => ({
        id: 'session1',
      }));

      const dto = { exerciseType: 'word-to-translate' } as StartPracticeDto;
      const result = await service.startSession('user1', dto);

      assert.deepEqual(
        result.items.map((i) => i.wordId),
        ['pending', 'done'],
      );
    });

    it('should sort by average progress ascending when filter=progress', async () => {
      const words = [
        {
          id: 'high',
          wordHr: 'high',
          translation: 't',
          createdAt: new Date(),
          progress: {
            wordToTranslatePercent: 100,
            translateToWordPercent: 100,
            letterPickPercent: 100,
            matchingPercent: 0,
          },
        },
        {
          id: 'low',
          wordHr: 'low',
          translation: 't',
          createdAt: new Date(),
          progress: null,
        },
      ];
      prisma.userDictionaryWord.findMany.mock.mockImplementation(async () => words);
      prisma.dictionaryPracticeSession.create.mock.mockImplementation(async () => ({
        id: 'session5',
      }));

      const dto = { filter: 'progress', count: 10 } as StartPracticeDto;
      const result = await service.startSession('user1', dto);

      assert.equal(result.items[0].wordHr, 'low');
      assert.equal(result.items[1].wordHr, 'high');
    });

    it('should truncate results to the requested count', async () => {
      const words = Array.from({ length: 5 }, (_, i) => ({
        id: `word${i}`,
        wordHr: `hr${i}`,
        translation: 't',
        createdAt: new Date(),
        progress: null,
      }));
      prisma.userDictionaryWord.findMany.mock.mockImplementation(async () => words);
      prisma.dictionaryPracticeSession.create.mock.mockImplementation(async () => ({
        id: 'session6',
      }));

      const dto = { count: 2 } as StartPracticeDto;
      const result = await service.startSession('user1', dto);

      assert.equal(result.totalQuestions, 2);
      assert.equal(result.items.length, 2);
    });
  });

  describe('startSpeedQuiz', () => {
    function mockLearnedWords(total: number, passed: number) {
      prisma.userDictionaryWord.findMany.mock.mockImplementation(async () =>
        createLearnedWords(total, passed),
      );
      prisma.dictionaryPracticeSession.create.mock.mockImplementation(async () => ({
        id: 'session1',
      }));
    }

    async function startQuiz() {
      const result = await service.startSpeedQuiz('user1');
      assert.ok(!result.cycleExhausted);
      return result;
    }

    it('should start a session with fully-learned words', async () => {
      mockLearnedWords(12, 0);

      const result = await startQuiz();

      assert.equal(result.sessionId, 'session1');
      assert.equal(result.totalQuestions, 12);
      assert.equal(result.items.length, 12);
      const { where } = prisma.userDictionaryWord.findMany.mock.calls[0].arguments[0];
      assert.equal(where.userId, 'user1');
      assert.deepEqual(where.progress, {
        wordToTranslatePercent: 100,
        translateToWordPercent: 100,
        letterPickPercent: 100,
        matchingPercent: 100,
      });
    });

    for (const unpassed of [1, 2]) {
      it(`should serve only the ${unpassed} unpassed of 14 words and offer other translations`, async () => {
        mockLearnedWords(14, 14 - unpassed);

        const result = await startQuiz();

        assert.deepEqual(
          result.items.map((i) => i.wordId).sort(),
          ['word12', 'word13'].slice(2 - unpassed),
        );
        assert.equal(result.totalQuestions, unpassed);
        assert.ok(new Set(result.distractorPool.map(normalizeAnswer)).size >= 3);
      });
    }

    it('should report an exhausted cycle without creating a session', async () => {
      mockLearnedWords(12, 12);

      assert.deepEqual(await service.startSpeedQuiz('user1'), { cycleExhausted: true });
      assert.equal(prisma.dictionaryPracticeSession.create.mock.callCount(), 0);
    });

    for (const passed of [11, 4]) {
      it(`should reject 11 learned words, ${passed} of them passed, with a code`, async () => {
        mockLearnedWords(11, passed);

        await assert.rejects(
          () => service.startSpeedQuiz('user1'),
          (error: unknown) => {
            assert.ok(error instanceof NotFoundException);
            assert.deepEqual(error.getResponse(), {
              statusCode: 404,
              error: 'Not Found',
              message: 'Not enough learned words',
              code: SPEED_QUIZ_NOT_ENOUGH_WORDS,
            });
            return true;
          },
        );
        assert.equal(prisma.dictionaryPracticeSession.create.mock.callCount(), 0);
      });
    }

    it('should serve a word learned after all the others were passed', async () => {
      mockLearnedWords(13, 12);

      const result = await startQuiz();

      assert.deepEqual(result.items, [
        { wordId: 'word12', wordHr: 'hrWord12', translation: 'translation12' },
      ]);
    });

    it('should mark nothing as passed, so an unfinished quiz can be started again', async () => {
      mockLearnedWords(20, 5);

      const first = await startQuiz();
      const second = await startQuiz();

      const served = (result: typeof first) => result.items.map((i) => i.wordId).sort();
      assert.deepEqual(served(first), served(second));
      assert.equal(prisma.dictionaryWordProgress.updateMany.mock.callCount(), 0);
      assert.equal(prisma.dictionaryWordProgress.upsert.mock.callCount(), 0);
    });

    for (const total of [12, 200]) {
      it(`should run one query and create one Speed Quiz session for ${total} words`, async () => {
        mockLearnedWords(total, 0);

        const result = await startQuiz();

        const questions = Math.min(total, 30);
        assert.equal(result.items.length, questions);
        assert.equal(prisma.userDictionaryWord.findMany.mock.callCount(), 1);
        assert.equal(prisma.dictionaryPracticeSession.create.mock.callCount(), 1);
        assert.deepEqual(prisma.dictionaryPracticeSession.create.mock.calls[0].arguments[0].data, {
          userId: 'user1',
          totalQuestions: questions,
          isSpeedQuiz: true,
        });
      });
    }
  });

  describe('finishSession', () => {
    it('should reject when session is not found', async () => {
      prisma.dictionaryPracticeSession.findUnique.mock.mockImplementation(async () => null);

      const dto = { answers: [] } as FinishPracticeDto;

      await assert.rejects(() => service.finishSession('user1', 'session1', dto), {
        name: 'NotFoundException',
      });
    });

    it('should reject finishing another user session', async () => {
      prisma.dictionaryPracticeSession.findUnique.mock.mockImplementation(async () => ({
        id: 'session1',
        userId: 'other-user',
        status: 'IN_PROGRESS',
        totalQuestions: 2,
      }));

      const dto = { answers: [] } as FinishPracticeDto;

      await assert.rejects(() => service.finishSession('user1', 'session1', dto), {
        name: 'ForbiddenException',
      });
    });

    it('should reject finishing an already-completed session', async () => {
      prisma.dictionaryPracticeSession.findUnique.mock.mockImplementation(async () => ({
        id: 'session1',
        userId: 'user1',
        status: 'COMPLETED',
        totalQuestions: 2,
      }));

      const dto = { answers: [] } as FinishPracticeDto;

      await assert.rejects(() => service.finishSession('user1', 'session1', dto), {
        name: 'ForbiddenException',
      });
    });

    it('should complete the exercise type after one correct answer, keep progress on a wrong one, and seed FSRS review when exerciseType is given', async () => {
      prisma.dictionaryPracticeSession.findUnique.mock.mockImplementation(async () => ({
        id: 'session1',
        userId: 'user1',
        status: 'IN_PROGRESS',
        totalQuestions: 2,
      }));
      gamificationService.awardXpAndUpdateStreak.mock.mockImplementation(async () => ({
        xpEarned: 10,
        xpTotal: 60,
        currentStreak: 1,
        longestStreak: 3,
      }));

      const dto = {
        answers: [
          { wordId: 'word1', givenAnswer: 'a', isCorrect: true },
          { wordId: 'word2', givenAnswer: 'b', isCorrect: false },
        ],
        exerciseType: 'word-to-translate',
      } as FinishPracticeDto;

      const result = await service.finishSession('user1', 'session1', dto);

      assert.equal(result.correctAnswers, 1);
      assert.equal(prisma.dictionaryWordProgress.upsert.mock.callCount(), 2);
      const firstUpsertArgs = prisma.dictionaryWordProgress.upsert.mock.calls[0].arguments[0];
      assert.equal(firstUpsertArgs.create.wordToTranslatePercent, 100);
      assert.equal(firstUpsertArgs.update.wordToTranslatePercent, 100);
      assert.equal('translateToWordPercent' in firstUpsertArgs.update, false);
      assert.deepEqual(firstUpsertArgs.update.totalAttempts, { increment: 1 });
      const secondUpsertArgs = prisma.dictionaryWordProgress.upsert.mock.calls[1].arguments[0];
      assert.equal('wordToTranslatePercent' in secondUpsertArgs.create, false);
      assert.equal('wordToTranslatePercent' in secondUpsertArgs.update, false);
      assert.equal(reviewService.seedIfLearned.mock.callCount(), 2);
      assert.equal(result.xpEarned, 10);
      assert.equal(result.newXpTotal, 60);
    });

    it('should only update totalAttempts/correctAttempts when no exerciseType is given', async () => {
      prisma.dictionaryPracticeSession.findUnique.mock.mockImplementation(async () => ({
        id: 'session1',
        userId: 'user1',
        status: 'IN_PROGRESS',
        totalQuestions: 1,
      }));
      gamificationService.awardXpAndUpdateStreak.mock.mockImplementation(async () => ({
        xpEarned: 5,
        xpTotal: 5,
        currentStreak: 1,
        longestStreak: 1,
      }));

      const dto = {
        answers: [{ wordId: 'word1', givenAnswer: 'a', isCorrect: true }],
      } as FinishPracticeDto;

      await service.finishSession('user1', 'session1', dto);

      assert.equal(prisma.dictionaryWordProgress.upsert.mock.callCount(), 1);
      const upsertArgs = prisma.dictionaryWordProgress.upsert.mock.calls[0].arguments[0];
      assert.deepEqual(upsertArgs.update.totalAttempts, { increment: 1 });
      assert.deepEqual(upsertArgs.update.correctAttempts, { increment: 1 });
      assert.equal(reviewService.seedIfLearned.mock.callCount(), 0);
    });

    it('should not increment correctAttempts for incorrect legacy answers', async () => {
      prisma.dictionaryPracticeSession.findUnique.mock.mockImplementation(async () => ({
        id: 'session1',
        userId: 'user1',
        status: 'IN_PROGRESS',
        totalQuestions: 1,
      }));
      gamificationService.awardXpAndUpdateStreak.mock.mockImplementation(async () => ({
        xpEarned: 0,
        xpTotal: 0,
        currentStreak: 0,
        longestStreak: 0,
      }));

      const dto = {
        answers: [{ wordId: 'word1', givenAnswer: 'wrong', isCorrect: false }],
      } as FinishPracticeDto;

      await service.finishSession('user1', 'session1', dto);

      const upsertArgs = prisma.dictionaryWordProgress.upsert.mock.calls[0].arguments[0];
      assert.equal('correctAttempts' in upsertArgs.update, false);
    });

    it('should apply speed quiz progress targets', async () => {
      prisma.dictionaryPracticeSession.findUnique.mock.mockImplementation(async () => ({
        id: 'session1',
        userId: 'user1',
        status: 'IN_PROGRESS',
        totalQuestions: 1,
      }));
      gamificationService.awardXpAndUpdateStreak.mock.mockImplementation(async () => ({
        xpEarned: 5,
        xpTotal: 5,
        currentStreak: 1,
        longestStreak: 1,
      }));

      const dto = {
        answers: [{ wordId: 'word1', givenAnswer: 'a', isCorrect: true }],
        speedQuizOutcomes: [{ wordId: 'word1', progressTarget: 0 }],
      } as FinishPracticeDto;

      await service.finishSession('user1', 'session1', dto);

      const upsertCalls = prisma.dictionaryWordProgress.upsert.mock.calls;
      const speedQuizCall = upsertCalls[upsertCalls.length - 1].arguments[0];
      assert.equal(speedQuizCall.update.wordToTranslatePercent, 0);
      assert.equal(speedQuizCall.update.matchingPercent, 0);
    });

    it('should mark the session as completed with correct totals', async () => {
      prisma.dictionaryPracticeSession.findUnique.mock.mockImplementation(async () => ({
        id: 'session1',
        userId: 'user1',
        status: 'IN_PROGRESS',
        totalQuestions: 1,
      }));
      gamificationService.awardXpAndUpdateStreak.mock.mockImplementation(async () => ({
        xpEarned: 5,
        xpTotal: 5,
        currentStreak: 1,
        longestStreak: 1,
      }));

      const dto = {
        answers: [{ wordId: 'word1', givenAnswer: 'a', isCorrect: true }],
      } as FinishPracticeDto;

      await service.finishSession('user1', 'session1', dto);

      assert.equal(prisma.dictionaryPracticeSession.update.mock.callCount(), 1);
      const updateArgs = prisma.dictionaryPracticeSession.update.mock.calls[0].arguments[0];
      assert.equal(updateArgs.data.status, 'COMPLETED');
      assert.equal(updateArgs.data.correctAnswers, 1);
      assert.equal(updateArgs.data.xpEarned, 5);
    });

    describe('wordProgress', () => {
      const percents = (letterPickPercent: number, matchingPercent: number) => ({
        wordToTranslatePercent: 100,
        translateToWordPercent: 100,
        letterPickPercent,
        matchingPercent,
      });

      const finish = (wordIds: string[], exerciseType?: string) =>
        service.finishSession('user1', 'session1', {
          answers: wordIds.map((wordId) => ({ wordId, givenAnswer: 'secret', isCorrect: true })),
          exerciseType,
        });

      beforeEach(() => {
        prisma.dictionaryPracticeSession.findUnique.mock.mockImplementation(async () => ({
          id: 'session1',
          userId: 'user1',
          status: 'IN_PROGRESS',
          totalQuestions: 3,
        }));
        gamificationService.awardXpAndUpdateStreak.mock.mockImplementation(async () => ({
          xpEarned: 30,
          xpTotal: 130,
          currentStreak: 2,
          longestStreak: 4,
        }));
      });

      afterEach(() => mock.restoreAll());

      it('should return the text, percent and learned state of each word next to the existing fields', async () => {
        prisma.userDictionaryWord.findMany.mock.mockImplementation(async () => [
          { id: 'word1', wordHr: 'kruh', translation: 'bread', progress: percents(100, 100) },
          { id: 'word2', wordHr: 'voda', translation: 'water', progress: percents(0, 0) },
          { id: 'word3', wordHr: 'kava', translation: 'coffee', progress: null },
        ]);

        const result = await finish(['word1', 'word2', 'word3'], 'matching');

        assert.deepEqual(result, {
          sessionId: 'session1',
          correctAnswers: 3,
          totalQuestions: 3,
          xpEarned: 30,
          newXpTotal: 130,
          currentStreak: 2,
          longestStreak: 4,
          wordProgress: [
            {
              wordId: 'word1',
              wordHr: 'kruh',
              translation: 'bread',
              progressPercent: 100,
              isLearned: true,
            },
            {
              wordId: 'word2',
              wordHr: 'voda',
              translation: 'water',
              progressPercent: 50,
              isLearned: false,
            },
            {
              wordId: 'word3',
              wordHr: 'kava',
              translation: 'coffee',
              progressPercent: 0,
              isLearned: false,
            },
          ],
        });
      });

      it('should read the progress after the answers are saved and the session is completed', async () => {
        const calls: string[] = [];
        // Each write is logged when it ends, so a read that does not wait for it comes too early
        const logged = (name: string, result: unknown) => async () => {
          await new Promise((resolve) => setImmediate(resolve));
          calls.push(name);
          return result;
        };
        prisma.dictionaryWordProgress.upsert.mock.mockImplementation(logged('upsert', {}));
        prisma.$transaction.mock.mockImplementation(logged('transaction', []));
        prisma.userDictionaryWord.findMany.mock.mockImplementation(async () => {
          calls.push('read');
          return [];
        });

        await finish(['word1', 'word2'], 'matching');

        assert.deepEqual(calls, ['upsert', 'upsert', 'transaction', 'read']);
      });

      it('should read 20 answered words with one query, by unique id and limited to the owner', async () => {
        const wordIds = Array.from({ length: 20 }, (_, i) => `word${i}`);

        await finish([...wordIds, 'word0'], 'matching');

        assert.equal(prisma.userDictionaryWord.findMany.mock.callCount(), 1);
        const { where } = prisma.userDictionaryWord.findMany.mock.calls[0].arguments[0];
        assert.deepEqual(where, { id: { in: wordIds }, userId: 'user1' });
      });

      it('should still finish the session, without the field, when the read fails', async () => {
        const warn = mock.method(Logger.prototype, 'warn', () => {});
        prisma.userDictionaryWord.findMany.mock.mockImplementation(async () => {
          throw new TypeError('kruh cannot be read');
        });

        const result = await finish(['word1'], 'matching');

        assert.equal('wordProgress' in result, false);
        assert.equal(result.xpEarned, 30);
        const { data } = prisma.dictionaryPracticeSession.update.mock.calls[0].arguments[0];
        assert.equal(data.status, 'COMPLETED');
        assert.equal(warn.mock.callCount(), 1);
        const logged = JSON.stringify(warn.mock.calls[0].arguments);
        assert.match(logged, /session1/);
        assert.match(logged, /TypeError/);
        assert.doesNotMatch(logged, /kruh|secret/);
      });

      it('should neither read nor return word progress without an exerciseType', async () => {
        const result = await finish(['word1']);

        assert.equal('wordProgress' in result, false);
        assert.equal(prisma.userDictionaryWord.findMany.mock.callCount(), 0);
      });
    });

    describe('Speed Quiz cycle', () => {
      function mockSession(isSpeedQuiz: boolean) {
        prisma.dictionaryPracticeSession.findUnique.mock.mockImplementation(async () => ({
          id: 'session1',
          userId: 'user1',
          status: 'IN_PROGRESS',
          totalQuestions: 3,
          isSpeedQuiz,
        }));
        gamificationService.awardXpAndUpdateStreak.mock.mockImplementation(async () => ({
          xpEarned: 10,
          xpTotal: 10,
          currentStreak: 1,
          longestStreak: 1,
        }));
      }

      const answer = (wordId: string, isCorrect: boolean) => ({
        wordId,
        givenAnswer: isCorrect ? 'right' : 'wrong',
        isCorrect,
      });

      it('should mark words answered correctly at once or on the retry, limited to the owner', async () => {
        mockSession(true);

        const dto: FinishPracticeDto = {
          answers: [
            answer('first-try', true),
            answer('retried', false),
            answer('failed', false),
            answer('retried', true),
            answer('failed', false),
          ],
          speedQuizOutcomes: [{ wordId: 'failed', progressTarget: 0 }],
        };
        await service.finishSession('user1', 'session1', dto);

        assert.equal(prisma.dictionaryWordProgress.updateMany.mock.callCount(), 1);
        assert.deepEqual(prisma.dictionaryWordProgress.updateMany.mock.calls[0].arguments[0], {
          where: { wordId: { in: ['first-try', 'retried'] }, word: { userId: 'user1' } },
          data: { speedQuizPassed: true },
        });
        assert.equal(prisma.$transaction.mock.callCount(), 1);
        assert.equal(prisma.$transaction.mock.calls[0].arguments[0].length, 2);
      });

      it('should mark a repeated word once and skip one that also has a zero target', async () => {
        mockSession(true);

        await service.finishSession('user1', 'session1', {
          answers: [answer('twice', true), answer('twice', true), answer('contradictory', true)],
          speedQuizOutcomes: [{ wordId: 'contradictory', progressTarget: 0 }],
        });

        const { where } = prisma.dictionaryWordProgress.updateMany.mock.calls[0].arguments[0];
        assert.deepEqual(where.wordId, { in: ['twice'] });
      });

      it('should mark nothing when every answer is wrong', async () => {
        mockSession(true);

        await service.finishSession('user1', 'session1', {
          answers: [answer('word1', false), answer('word1', false)],
          speedQuizOutcomes: [{ wordId: 'word1', progressTarget: 0 }],
        });

        assert.equal(prisma.dictionaryWordProgress.updateMany.mock.callCount(), 0);
        assert.equal(prisma.dictionaryPracticeSession.update.mock.callCount(), 1);
      });

      it('should mark words and complete the session when speedQuizOutcomes is null', async () => {
        mockSession(true);

        // null passes @IsOptional(), so it reaches the service
        await service.finishSession('user1', 'session1', {
          answers: [answer('word1', true)],
          speedQuizOutcomes: null,
        } as unknown as FinishPracticeDto);

        const { where } = prisma.dictionaryWordProgress.updateMany.mock.calls[0].arguments[0];
        assert.deepEqual(where.wordId, { in: ['word1'] });
        assert.equal(prisma.dictionaryPracticeSession.update.mock.callCount(), 1);
      });

      for (const exerciseType of ['word-to-translate', undefined]) {
        it(`should mark nothing in another session with exerciseType ${exerciseType}`, async () => {
          mockSession(false);

          await service.finishSession('user1', 'session1', {
            answers: [answer('word1', true)],
            exerciseType,
          });

          assert.equal(prisma.dictionaryWordProgress.updateMany.mock.callCount(), 0);
          assert.equal(prisma.dictionaryPracticeSession.update.mock.callCount(), 1);
        });
      }

      it('should neither mark words nor complete the session when awarding XP fails', async () => {
        mockSession(true);
        gamificationService.awardXpAndUpdateStreak.mock.mockImplementation(async () => {
          throw new Error('XP failed');
        });

        await assert.rejects(
          () => service.finishSession('user1', 'session1', { answers: [answer('word1', true)] }),
          /XP failed/,
        );

        assert.equal(prisma.dictionaryWordProgress.updateMany.mock.callCount(), 0);
        assert.equal(prisma.dictionaryPracticeSession.update.mock.callCount(), 0);
      });

      it('should serve 70 words in quizzes of 30, 30 and 10 without repeats, then report the end', async () => {
        const words = createLearnedWords(70, 0);
        const sessions = new Map<string, Record<string, unknown>>();
        prisma.userDictionaryWord.findMany.mock.mockImplementation(async () =>
          structuredClone(words),
        );
        prisma.dictionaryPracticeSession.create.mock.mockImplementation(
          async ({ data }: MockArgs) => {
            const session = { id: `session${sessions.size}`, status: 'IN_PROGRESS', ...data };
            sessions.set(session.id, session);
            return session;
          },
        );
        prisma.dictionaryPracticeSession.findUnique.mock.mockImplementation(
          async ({ where }: MockArgs) => sessions.get(where.id),
        );
        prisma.dictionaryPracticeSession.update.mock.mockImplementation(
          async ({ where, data }: MockArgs) => Object.assign(sessions.get(where.id)!, data),
        );
        prisma.dictionaryWordProgress.updateMany.mock.mockImplementation(
          async ({ where, data }: MockArgs) => {
            for (const word of words) {
              if (where.wordId.in.includes(word.id)) Object.assign(word.progress, data);
            }
          },
        );
        gamificationService.awardXpAndUpdateStreak.mock.mockImplementation(async () => ({
          xpEarned: 10,
          xpTotal: 10,
          currentStreak: 1,
          longestStreak: 1,
        }));

        const sizes: number[] = [];
        const served: string[] = [];
        let quiz = await service.startSpeedQuiz('user1');
        while (!quiz.cycleExhausted && sizes.length < 10) {
          const quizIds = quiz.items.map((i) => i.wordId);
          sizes.push(quizIds.length);
          served.push(...quizIds);
          await service.finishSession('user1', quiz.sessionId, {
            answers: quizIds.map((id) => answer(id, true)),
          });
          quiz = await service.startSpeedQuiz('user1');
        }

        assert.deepEqual(sizes, [30, 30, 10]);
        assert.equal(new Set(served).size, 70);
        assert.deepEqual(quiz, { cycleExhausted: true });
      });
    });
  });

  describe('resetSpeedQuizCycle', () => {
    it('should clear only the passed flag, only for words of the user, in one statement', async () => {
      await service.resetSpeedQuizCycle('user1');

      assert.equal(prisma.dictionaryWordProgress.updateMany.mock.callCount(), 1);
      assert.deepEqual(prisma.dictionaryWordProgress.updateMany.mock.calls[0].arguments, [
        {
          where: { word: { userId: 'user1' }, speedQuizPassed: true },
          data: { speedQuizPassed: false },
        },
      ]);
    });
  });
});
