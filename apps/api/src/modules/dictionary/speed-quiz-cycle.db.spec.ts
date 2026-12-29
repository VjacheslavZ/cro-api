/**
 * The Speed Quiz cycle checked against a real PostgreSQL database: which words are served,
 * what a finish and a reset write, and that neither reaches another student's words.
 *
 * Runs only when TEST_DATABASE_URL is set (never DATABASE_URL, so a developer's .env or a
 * tunnel to a shared database is never written to by accident). Point it at a migrated scratch
 * database only. On GitHub Actions a missing TEST_DATABASE_URL fails the run instead of silently
 * skipping. All seeded users have a random `speed-quiz-test-` suffix and are deleted in `after`,
 * which cascades to their words, progress rows, review cards and sessions.
 */
import { describe, it, before, after } from 'node:test';
import * as assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { PrismaClient } from '@prisma/client';

import { GamificationService } from '../gamification/gamification.service';
import { DictionaryPracticeService } from './dictionary-practice.service';
import { DictionaryReviewService } from './dictionary-review.service';
import { DictionaryService } from './dictionary.service';

const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL;

if (process.env.GITHUB_ACTIONS && !TEST_DATABASE_URL) {
  describe('speed quiz cycle (database)', () => {
    it('requires TEST_DATABASE_URL in CI', () => {
      assert.fail('TEST_DATABASE_URL must be set in CI so the database-backed cycle spec runs');
    });
  });
}

describe(
  'speed quiz cycle (database)',
  { skip: TEST_DATABASE_URL ? false : 'TEST_DATABASE_URL is not set' },
  () => {
    const suffix = randomUUID().slice(0, 8);
    const userIds: string[] = [];
    let prisma: PrismaClient;
    let service: DictionaryPracticeService;
    let dictionaryService: DictionaryService;

    async function createUser(): Promise<string> {
      const name = `speed-quiz-test-${suffix}-${userIds.length}`;
      const user = await prisma.user.create({ data: { email: `${name}@example.test`, name } });
      userIds.push(user.id);
      return user.id;
    }

    async function addWords(userId: string, count: number): Promise<string[]> {
      const words = await prisma.userDictionaryWord.createManyAndReturn({
        data: Array.from({ length: count }, () => {
          const text = randomUUID();
          return {
            userId,
            wordHr: `hr-${text}`,
            translation: `en-${text}`,
            translationLanguage: 'EN' as const,
          };
        }),
        select: { id: true },
      });
      return words.map((w) => w.id);
    }

    async function addLearnedWords(userId: string, count: number): Promise<string[]> {
      const ids = await addWords(userId, count);
      await prisma.dictionaryWordProgress.createMany({
        data: ids.map((wordId) => ({
          userId,
          wordId,
          wordToTranslatePercent: 100,
          translateToWordPercent: 100,
          letterPickPercent: 100,
          matchingPercent: 100,
        })),
      });
      return ids;
    }

    async function startQuiz(userId: string) {
      const quiz = await service.startSpeedQuiz(userId);
      assert.ok(!quiz.cycleExhausted, 'expected a quiz, got an exhausted cycle');
      return { sessionId: quiz.sessionId, wordIds: quiz.items.map((i) => i.wordId) };
    }

    const correct = (wordId: string) => ({ wordId, givenAnswer: 'right', isCorrect: true });
    const wrong = (wordId: string) => ({ wordId, givenAnswer: 'wrong', isCorrect: false });

    /** Plays one quiz; words in `failed` are answered wrong twice, the rest correctly. */
    async function playQuiz(userId: string, failed: string[] = []): Promise<string[]> {
      const { sessionId, wordIds } = await startQuiz(userId);
      const failedInQuiz = wordIds.filter((id) => failed.includes(id));
      await service.finishSession(userId, sessionId, {
        answers: [
          ...wordIds.map((id) => (failed.includes(id) ? wrong(id) : correct(id))),
          ...failedInQuiz.map(wrong),
        ],
        speedQuizOutcomes: failedInQuiz.map((wordId) => ({ wordId, progressTarget: 0 })),
      });
      return wordIds;
    }

    async function passedWordIds(userId: string): Promise<string[]> {
      const rows = await prisma.dictionaryWordProgress.findMany({
        where: { word: { userId }, speedQuizPassed: true },
        select: { wordId: true },
      });
      return rows.map((r) => r.wordId).sort();
    }

    /** Everything about a student that a cycle reset must not change. */
    async function snapshot(userId: string) {
      const [progress, reviews, user] = await Promise.all([
        prisma.dictionaryWordProgress.findMany({
          where: { word: { userId } },
          omit: { speedQuizPassed: true },
          orderBy: { wordId: 'asc' },
        }),
        prisma.dictionaryWordReview.findMany({ where: { userId }, orderBy: { wordId: 'asc' } }),
        prisma.user.findUniqueOrThrow({ where: { id: userId } }),
      ]);
      return { progress, reviews, user };
    }

    before(async () => {
      prisma = new PrismaClient({ datasources: { db: { url: TEST_DATABASE_URL } } });
      const gamification = new GamificationService(prisma as never);
      const review = new DictionaryReviewService(prisma as never, gamification);
      service = new DictionaryPracticeService(prisma as never, gamification, review);
      dictionaryService = new DictionaryService(prisma as never, {} as never, review);
    });

    after(async () => {
      if (!prisma) return;
      await prisma.user.deleteMany({ where: { id: { in: userIds } } });
      await prisma.$disconnect();
    });

    it('serves 70 words in quizzes of 30, 30 and 10 without repeats, then reports the end (AC-1, AC-5)', async () => {
      const user = await createUser();
      const words = await addLearnedWords(user, 70);

      const quizzes = [await playQuiz(user), await playQuiz(user), await playQuiz(user)];

      assert.deepEqual(
        quizzes.map((q) => q.length),
        [30, 30, 10],
      );
      assert.deepEqual(quizzes.flat().sort(), [...words].sort());
      const sessionsBefore = await prisma.dictionaryPracticeSession.count({
        where: { userId: user },
      });
      assert.deepEqual(await service.startSpeedQuiz(user), { cycleExhausted: true });
      assert.equal(
        await prisma.dictionaryPracticeSession.count({ where: { userId: user } }),
        sessionsBefore,
      );
    });

    it('resets only the cycle of the student who asked and nothing else (AC-6, AC-8)', async () => {
      const userA = await createUser();
      const userB = await createUser();
      const wordsA = await addLearnedWords(userA, 12);
      const wordsB = await addLearnedWords(userB, 12);
      await dictionaryService.markWordAsLearned(userA, wordsA[0]);
      await dictionaryService.markWordAsLearned(userB, wordsB[0]);
      await playQuiz(userA);
      await playQuiz(userB);
      assert.equal((await passedWordIds(userA)).length, 12);
      const unchanged = [await snapshot(userA), await snapshot(userB)];
      assert.equal(unchanged[0].reviews.length, 1);
      assert.equal(unchanged[0].user.xpTotal, 120);

      await service.resetSpeedQuizCycle(userA);

      assert.deepEqual(await passedWordIds(userA), []);
      assert.deepEqual(await passedWordIds(userB), [...wordsB].sort());
      assert.deepEqual([await snapshot(userA), await snapshot(userB)], unchanged);
      assert.deepEqual((await startQuiz(userA)).wordIds.sort(), [...wordsA].sort());
    });

    it("never marks another student's word sent in a finish request (AC-12)", async () => {
      const userA = await createUser();
      const userB = await createUser();
      const wordsA = await addLearnedWords(userA, 12);
      const [withProgress] = await addLearnedWords(userB, 1);
      const [withoutProgress] = await addWords(userB, 1);
      const { sessionId } = await startQuiz(userA);

      await service.finishSession(userA, sessionId, {
        answers: [wordsA[0], withProgress, withoutProgress].map(correct),
      });

      assert.deepEqual(await passedWordIds(userA), [wordsA[0]]);
      assert.deepEqual(await passedWordIds(userB), []);
    });

    it('serves a failed word again once it is relearned, but not a passed one (AC-2)', async () => {
      const user = await createUser();
      const [failed, passed] = await addLearnedWords(user, 14);

      await playQuiz(user, [failed]);
      assert.equal((await passedWordIds(user)).includes(failed), false);

      await dictionaryService.resetWordProgress(user, passed);
      await dictionaryService.markWordAsLearned(user, passed);
      await dictionaryService.markWordAsLearned(user, failed);

      assert.deepEqual((await startQuiz(user)).wordIds, [failed]);
    });

    it('passes nothing in practice sessions and serves a word learned through them (AC-9, AC-12)', async () => {
      const user = await createUser();
      await addLearnedWords(user, 12);
      await playQuiz(user);
      const passedBefore = await passedWordIds(user);
      const [fresh] = await addWords(user, 1);
      assert.deepEqual(await service.startSpeedQuiz(user), { cycleExhausted: true });

      // The first session is started as Learn Words does, the others as practice modes do.
      const flows = [
        { exerciseType: 'word-to-translate', wordIds: [fresh] },
        { exerciseType: 'translate-to-word' },
        { exerciseType: 'letter-pick' },
        { exerciseType: 'matching' },
      ];
      for (const flow of flows) {
        const session = await service.startSession(user, flow);
        await service.finishSession(user, session.sessionId, {
          exerciseType: flow.exerciseType,
          answers: session.items.map((i) => correct(i.wordId)),
        });
      }

      assert.equal(passedBefore.length, 12);
      assert.deepEqual(await passedWordIds(user), passedBefore);
      assert.deepEqual((await startQuiz(user)).wordIds, [fresh]);
    });

    it('deletes the cycle state together with the word', async () => {
      const user = await createUser();
      const [word] = await addLearnedWords(user, 12);
      await playQuiz(user);

      await dictionaryService.deleteWord(user, word);

      assert.equal(await prisma.dictionaryWordProgress.count({ where: { wordId: word } }), 0);
    });
  },
);
