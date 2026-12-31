/**
 * The word progress in the practice finish response checked against a real PostgreSQL database:
 * the state after a whole Learn Words session, its agreement with My Dictionary, and that another
 * student's words are never returned.
 *
 * Runs only when TEST_DATABASE_URL is set (never DATABASE_URL, so a developer's .env or a
 * tunnel to a shared database is never written to by accident). Point it at a migrated scratch
 * database only. On GitHub Actions a missing TEST_DATABASE_URL fails the run instead of silently
 * skipping. All seeded users have a random `learn-words-test-` suffix and are deleted in `after`,
 * which cascades to their words, progress rows, review cards and sessions.
 */
import { describe, it, before, after } from 'node:test';
import * as assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { PrismaClient } from '@prisma/client';
import type { PracticeWordProgress, VocabularyExerciseType } from '@cro/shared';

import { GamificationService } from '../gamification/gamification.service';
import { DictionaryPracticeService } from './dictionary-practice.service';
import { DictionaryReviewService } from './dictionary-review.service';
import { DictionaryService } from './dictionary.service';

const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL;

/** The Learn Words steps in the order the web app runs them. */
const STEPS: VocabularyExerciseType[] = [
  'letter-pick',
  'word-to-translate',
  'translate-to-word',
  'matching',
];

if (process.env.GITHUB_ACTIONS && !TEST_DATABASE_URL) {
  describe('learn words progress (database)', () => {
    it('requires TEST_DATABASE_URL in CI', () => {
      assert.fail('TEST_DATABASE_URL must be set in CI so the database-backed progress spec runs');
    });
  });
}

describe(
  'learn words progress (database)',
  { skip: TEST_DATABASE_URL ? false : 'TEST_DATABASE_URL is not set' },
  () => {
    const suffix = randomUUID().slice(0, 8);
    const userIds: string[] = [];
    let prisma: PrismaClient;
    let service: DictionaryPracticeService;
    let dictionaryService: DictionaryService;

    async function createUser(): Promise<string> {
      const name = `learn-words-test-${suffix}-${userIds.length}`;
      const user = await prisma.user.create({ data: { email: `${name}@example.test`, name } });
      userIds.push(user.id);
      return user.id;
    }

    async function addWord(
      userId: string,
      percents?: {
        wordToTranslatePercent?: number;
        translateToWordPercent?: number;
        letterPickPercent?: number;
        matchingPercent?: number;
      },
    ) {
      const text = randomUUID();
      return prisma.userDictionaryWord.create({
        data: {
          userId,
          wordHr: `hr-${text}`,
          translation: `en-${text}`,
          translationLanguage: 'EN',
          ...(percents ? { progress: { create: { userId, ...percents } } } : {}),
        },
        select: { id: true, wordHr: true, translation: true },
      });
    }

    /**
     * Runs the four Learn Words steps. `passed` lists the steps each word is answered correctly
     * in; every other answer is wrong. Returns the word progress of the last finish response.
     */
    async function learn(
      userId: string,
      passed: Record<string, VocabularyExerciseType[]>,
    ): Promise<PracticeWordProgress[]> {
      const wordIds = Object.keys(passed);
      let wordProgress: PracticeWordProgress[] | undefined;
      for (const exerciseType of STEPS) {
        const session = await service.startSession(userId, { wordIds, exerciseType });
        const result = await service.finishSession(userId, session.sessionId, {
          exerciseType,
          answers: session.items.map(({ wordId }) => ({
            wordId,
            givenAnswer: 'answer',
            isCorrect: passed[wordId].includes(exerciseType),
          })),
        });
        wordProgress = result.wordProgress;
      }
      assert.ok(wordProgress, 'the last finish response has no wordProgress');
      return wordProgress;
    }

    const byId = (words: PracticeWordProgress[]) =>
      Object.fromEntries(words.map((w) => [w.wordId, [w.progressPercent, w.isLearned]]));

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

    it('returns learned, 50% and 0% after a session with 4, 2 and 0 passed exercises (AC-1, AC-2)', async () => {
      const user = await createUser();
      const [all, half, none] = [await addWord(user), await addWord(user), await addWord(user)];
      await addWord(user);

      const words = await learn(user, {
        [all.id]: STEPS,
        [half.id]: ['letter-pick', 'translate-to-word'],
        [none.id]: [],
      });

      assert.equal(words.length, 3);
      assert.deepEqual(byId(words), {
        [all.id]: [100, true],
        [half.id]: [50, false],
        [none.id]: [0, false],
      });
      const learned = words.find((w) => w.wordId === all.id);
      assert.equal(learned?.wordHr, all.wordHr);
      assert.equal(learned?.translation, all.translation);
    });

    it('counts exercises passed before the session, even when they are answered wrong now (AC-3)', async () => {
      const user = await createUser();
      const passedBefore = { letterPickPercent: 100, matchingPercent: 100 };
      const [both, one] = [await addWord(user, passedBefore), await addWord(user, passedBefore)];

      const words = await learn(user, {
        [both.id]: ['word-to-translate', 'translate-to-word'],
        [one.id]: ['word-to-translate'],
      });

      assert.deepEqual(byId(words), { [both.id]: [100, true], [one.id]: [75, false] });
    });

    it('agrees with My Dictionary on every word, also when 100/100/100/99 rounds to 100 (AC-4)', async () => {
      const user = await createUser();
      const rounded = await addWord(user, {
        wordToTranslatePercent: 100,
        translateToWordPercent: 100,
        letterPickPercent: 100,
        matchingPercent: 99,
      });
      const [all, three, none] = [await addWord(user), await addWord(user), await addWord(user)];

      const words = await learn(user, {
        [rounded.id]: [],
        [all.id]: STEPS,
        [three.id]: ['letter-pick', 'word-to-translate', 'matching'],
        [none.id]: [],
      });

      const { items } = await dictionaryService.getWords(user, {});
      assert.equal(words.length, 4);
      assert.deepEqual(
        byId(words),
        Object.fromEntries(items.map((w) => [w.id, [w.progressPercent, w.isLearned]])),
      );
      assert.deepEqual(byId(words)[rounded.id], [100, false]);
    });

    it("leaves out another student's words, with and without a progress row (AC-7)", async () => {
      const user = await createUser();
      const other = await createUser();
      const own = await addWord(user);
      const foreign = [await addWord(other, { matchingPercent: 100 }), await addWord(other)];
      const session = await service.startSession(user, { wordIds: [own.id] });

      const result = await service.finishSession(user, session.sessionId, {
        exerciseType: 'matching',
        answers: [own, ...foreign].map((w) => ({
          wordId: w.id,
          givenAnswer: 'answer',
          isCorrect: true,
        })),
      });

      assert.deepEqual(result.wordProgress, [
        {
          wordId: own.id,
          wordHr: own.wordHr,
          translation: own.translation,
          progressPercent: 25,
          isLearned: false,
        },
      ]);
    });
  },
);
