/**
 * Counting rules of grammar topic progress, checked against a real PostgreSQL database.
 *
 * Runs only when TEST_DATABASE_URL is set (never DATABASE_URL, so a developer's .env or a
 * tunnel to a shared database is never written to by accident). Point it at the local Docker
 * database only. On GitHub Actions (`GITHUB_ACTIONS` set) a missing TEST_DATABASE_URL fails
 * the run instead of silently skipping. `GITHUB_ACTIONS` rather than `CI`, because local gate
 * runners (the AI Software Factory gate script) set `CI=1` without a test database. All seeded rows use a random `progress-test-` suffix and are deleted in
 * `after` (deleting topics and users cascades to items, topic types and progress rows).
 */
import { describe, it, before, after } from 'node:test';
import * as assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { NotFoundException } from '@nestjs/common';
import { ExerciseType, TopicProgress } from '@cro/shared';
import { PrismaClient } from '@prisma/client';

import { ProgressService } from './progress.service';

const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL;

if (process.env.GITHUB_ACTIONS && !TEST_DATABASE_URL) {
  describe('progress summary (database)', () => {
    it('requires TEST_DATABASE_URL in CI', () => {
      assert.fail('TEST_DATABASE_URL must be set in CI so the database-backed progress spec runs');
    });
  });
}

describe(
  'progress summary (database)',
  { skip: TEST_DATABASE_URL ? false : 'TEST_DATABASE_URL is not set' },
  () => {
    const suffix = randomUUID().slice(0, 8);
    const topicIds: string[] = [];
    const userIds: string[] = [];
    let prisma: PrismaClient;
    let service: ProgressService;
    let userA: string;
    let userB: string;
    let itemCounter = 0;

    async function createUser(label: string): Promise<string> {
      const user = await prisma.user.create({
        data: {
          email: `progress-test-${suffix}-${label}@example.test`,
          name: `progress-test-${suffix}-${label}`,
        },
      });
      userIds.push(user.id);
      return user.id;
    }

    async function createTopic(types: ExerciseType[], isActive = true): Promise<string> {
      const name = `progress-test-${suffix}-${topicIds.length}`;
      const topic = await prisma.exerciseTopic.create({
        data: {
          nameHr: name,
          nameRu: name,
          nameUk: name,
          nameEn: name,
          isActive,
          topicTypes: { create: types.map((exerciseType) => ({ exerciseType })) },
        },
      });
      topicIds.push(topic.id);
      return topic.id;
    }

    async function addItems(topicId: string, type: ExerciseType, count: number): Promise<string[]> {
      const rows = Array.from({ length: count }, () => {
        itemCounter += 1;
        return {
          topicId,
          text: `progress-test-${suffix}-${itemCounter}`,
          translations: { translationRu: 'ru', translationUk: 'uk', translationEn: 'en' },
        };
      });
      let created: { id: string }[];
      switch (type) {
        case ExerciseType.TYPE_THE_ANSWER:
          created = await prisma.typeTheAnswerItem.createManyAndReturn({
            data: rows.map((r) => ({
              topicId: r.topicId,
              baseForm: r.text,
              answer: r.text,
              ...r.translations,
            })),
            select: { id: true },
          });
          break;
        case ExerciseType.FLASHCARDS:
          created = await prisma.flashcardItem.createManyAndReturn({
            data: rows.map((r) => ({ topicId: r.topicId, frontText: r.text, ...r.translations })),
            select: { id: true },
          });
          break;
        case ExerciseType.FILL_IN_BLANK:
          created = await prisma.fillInBlankItem.createManyAndReturn({
            data: rows.map((r) => ({
              topicId: r.topicId,
              sentenceHr: `${r.text} {{BLANK}}`,
              blankAnswer: 'x',
              ...r.translations,
            })),
            select: { id: true },
          });
          break;
        default:
          created = await prisma.buildSentenceItem.createManyAndReturn({
            data: rows.map((r) => ({ topicId: r.topicId, ...r.translations })),
            select: { id: true },
          });
      }
      return created.map((c) => c.id);
    }

    async function addProgress(
      userId: string,
      topicId: string,
      type: ExerciseType,
      itemIds: string[],
      seenInCurrentCycle: boolean,
    ): Promise<void> {
      await prisma.userExerciseProgress.createMany({
        data: itemIds.map((itemId) => ({
          userId,
          topicId,
          itemId,
          exerciseType: type,
          seenInCurrentCycle,
        })),
      });
    }

    function typeEntry(progress: TopicProgress, type: ExerciseType) {
      return progress.exerciseTypes.find((e) => e.exerciseType === type);
    }

    before(async () => {
      prisma = new PrismaClient({ datasources: { db: { url: TEST_DATABASE_URL } } });
      service = new ProgressService(prisma as never, {} as never);
      userA = await createUser('a');
      userB = await createUser('b');
    });

    after(async () => {
      if (!prisma) return;
      await prisma.exerciseTopic.deleteMany({ where: { id: { in: topicIds } } });
      await prisma.user.deleteMany({ where: { id: { in: userIds } } });
      await prisma.$disconnect();
    });

    it('gives user A 50 of 100 and user B 0 of 100 for the same topic (AC-2)', async () => {
      const topicId = await createTopic([ExerciseType.FLASHCARDS]);
      const items = await addItems(topicId, ExerciseType.FLASHCARDS, 100);
      await addProgress(userA, topicId, ExerciseType.FLASHCARDS, items.slice(0, 50), true);
      await addProgress(userA, topicId, ExerciseType.FLASHCARDS, items.slice(50), false);

      const a = await service.getTopicProgress(userA, topicId);
      const b = await service.getTopicProgress(userB, topicId);

      assert.deepEqual(typeEntry(a, ExerciseType.FLASHCARDS), {
        exerciseType: ExerciseType.FLASHCARDS,
        done: 50,
        total: 100,
        percent: 50,
      });
      assert.deepEqual(typeEntry(b, ExerciseType.FLASHCARDS), {
        exerciseType: ExerciseType.FLASHCARDS,
        done: 0,
        total: 100,
        percent: 0,
      });
    });

    it('reports an unstarted type as 0 of N and creates no progress rows (AC-3)', async () => {
      const topicId = await createTopic([ExerciseType.TYPE_THE_ANSWER]);
      await addItems(topicId, ExerciseType.TYPE_THE_ANSWER, 7);
      const rowsBefore = await prisma.userExerciseProgress.count({ where: { userId: userB } });

      const result = await service.getTopicProgress(userB, topicId);
      const all = await service.getAllTopicProgress(userB);

      assert.deepEqual(typeEntry(result, ExerciseType.TYPE_THE_ANSWER), {
        exerciseType: ExerciseType.TYPE_THE_ANSWER,
        done: 0,
        total: 7,
        percent: 0,
      });
      assert.equal(all.find((t) => t.topicId === topicId)?.total, 7);
      const rowsAfter = await prisma.userExerciseProgress.count({ where: { userId: userB } });
      assert.equal(rowsAfter, rowsBefore);
    });

    it('counts added items toward total only and ignores orphans of deleted items (AC-4)', async () => {
      const topicId = await createTopic([ExerciseType.FLASHCARDS]);
      const items = await addItems(topicId, ExerciseType.FLASHCARDS, 10);
      await addProgress(userA, topicId, ExerciseType.FLASHCARDS, items, true);

      const before10 = await service.getTopicProgress(userA, topicId);
      assert.equal(typeEntry(before10, ExerciseType.FLASHCARDS)?.percent, 100);

      await addItems(topicId, ExerciseType.FLASHCARDS, 5);
      const deleted = items.slice(0, 2);
      await prisma.flashcardItem.deleteMany({ where: { id: { in: deleted } } });

      const result = await service.getTopicProgress(userA, topicId);

      assert.deepEqual(typeEntry(result, ExerciseType.FLASHCARDS), {
        exerciseType: ExerciseType.FLASHCARDS,
        done: 8,
        total: 13,
        percent: 61,
      });
      const orphans = await prisma.userExerciseProgress.count({
        where: { userId: userA, itemId: { in: deleted } },
      });
      assert.equal(orphans, 2, 'orphaned progress rows are left in place');
    });

    it('aggregates only enabled types with items; empty or typeless topics have total 0 (AC-5)', async () => {
      const mixed = await createTopic([
        ExerciseType.TYPE_THE_ANSWER,
        ExerciseType.FILL_IN_BLANK,
        ExerciseType.FLASHCARDS,
      ]);
      const typeItems = await addItems(mixed, ExerciseType.TYPE_THE_ANSWER, 40);
      await addItems(mixed, ExerciseType.FILL_IN_BLANK, 60);
      const sentenceItems = await addItems(mixed, ExerciseType.BUILD_SENTENCE, 3);
      await addProgress(userA, mixed, ExerciseType.TYPE_THE_ANSWER, typeItems.slice(0, 30), true);
      await addProgress(userA, mixed, ExerciseType.BUILD_SENTENCE, sentenceItems, true);

      const noTypes = await createTopic([]);
      await addItems(noTypes, ExerciseType.FLASHCARDS, 4);
      const emptyType = await createTopic([ExerciseType.FILL_IN_BLANK]);

      const result = await service.getTopicProgress(userA, mixed);

      assert.equal(result.done, 30);
      assert.equal(result.total, 100);
      assert.equal(result.percent, 30);
      assert.deepEqual(typeEntry(result, ExerciseType.FLASHCARDS), {
        exerciseType: ExerciseType.FLASHCARDS,
        done: 0,
        total: 0,
        percent: 0,
      });
      assert.equal(typeEntry(result, ExerciseType.BUILD_SENTENCE), undefined);

      const all = await service.getAllTopicProgress(userA);
      assert.deepEqual(
        all.find((t) => t.topicId === noTypes),
        { topicId: noTypes, done: 0, total: 0, percent: 0, exerciseTypes: [] },
      );
      const empty = all.find((t) => t.topicId === emptyType);
      assert.equal(empty?.total, 0);
      assert.equal(empty?.percent, 0);
      assert.deepEqual(empty?.exerciseTypes, [
        { exerciseType: ExerciseType.FILL_IN_BLANK, done: 0, total: 0, percent: 0 },
      ]);
    });

    it('resetCycle sets done to 0 for that type only (AC-9)', async () => {
      const topicId = await createTopic([ExerciseType.FLASHCARDS, ExerciseType.TYPE_THE_ANSWER]);
      const cards = await addItems(topicId, ExerciseType.FLASHCARDS, 5);
      const typed = await addItems(topicId, ExerciseType.TYPE_THE_ANSWER, 4);
      await addProgress(userA, topicId, ExerciseType.FLASHCARDS, cards, true);
      await addProgress(userA, topicId, ExerciseType.TYPE_THE_ANSWER, typed.slice(0, 2), true);
      await addProgress(userA, topicId, ExerciseType.TYPE_THE_ANSWER, typed.slice(2), false);

      const otherTopic = await createTopic([ExerciseType.FLASHCARDS]);
      const otherCards = await addItems(otherTopic, ExerciseType.FLASHCARDS, 4);
      await addProgress(userA, otherTopic, ExerciseType.FLASHCARDS, otherCards.slice(0, 3), true);

      const beforeReset = await service.getTopicProgress(userA, topicId);
      assert.equal(beforeReset.done, 7);
      assert.equal(beforeReset.total, 9);

      await service.resetCycle(userA, ExerciseType.FLASHCARDS, topicId);

      const result = await service.getTopicProgress(userA, topicId);
      assert.deepEqual(typeEntry(result, ExerciseType.FLASHCARDS), {
        exerciseType: ExerciseType.FLASHCARDS,
        done: 0,
        total: 5,
        percent: 0,
      });
      assert.equal(typeEntry(result, ExerciseType.TYPE_THE_ANSWER)?.done, 2);
      assert.equal(result.done, 2);
      assert.equal(result.total, 9);
      assert.equal(result.percent, 22);

      const other = await service.getTopicProgress(userA, otherTopic);
      assert.equal(other.done, 3);
      assert.equal(other.percent, 75);
    });

    it('markItemsSeen raises done by the number of finished items (AC-8)', async () => {
      const topicId = await createTopic([ExerciseType.FILL_IN_BLANK]);
      const items = await addItems(topicId, ExerciseType.FILL_IN_BLANK, 10);
      await addProgress(userA, topicId, ExerciseType.FILL_IN_BLANK, items.slice(0, 2), true);
      await addProgress(userA, topicId, ExerciseType.FILL_IN_BLANK, items.slice(2), false);

      await service.markItemsSeen(userA, ExerciseType.FILL_IN_BLANK, items.slice(2, 5));

      const result = await service.getTopicProgress(userA, topicId);
      assert.equal(typeEntry(result, ExerciseType.FILL_IN_BLANK)?.done, 5);
      assert.equal(result.percent, 50);
    });

    it('leaves inactive topics out of the list and answers 404 for them', async () => {
      const inactive = await createTopic([ExerciseType.FLASHCARDS], false);
      await addItems(inactive, ExerciseType.FLASHCARDS, 3);

      const all = await service.getAllTopicProgress(userA);

      assert.equal(
        all.some((t) => t.topicId === inactive),
        false,
      );
      await assert.rejects(service.getTopicProgress(userA, inactive), NotFoundException);
      await assert.rejects(service.getTopicProgress(userA, randomUUID()), NotFoundException);
      await assert.rejects(service.getTopicProgress(userA, 'not-a-uuid'), NotFoundException);
    });

    it('does not count a progress row whose topicId differs from its item topic', async () => {
      const topicX = await createTopic([ExerciseType.FLASHCARDS]);
      const topicY = await createTopic([ExerciseType.FLASHCARDS]);
      await addItems(topicX, ExerciseType.FLASHCARDS, 2);
      const yItems = await addItems(topicY, ExerciseType.FLASHCARDS, 2);
      await addProgress(userA, topicX, ExerciseType.FLASHCARDS, [yItems[0]], true);

      const all = await service.getAllTopicProgress(userA);

      assert.equal(all.find((t) => t.topicId === topicX)?.done, 0);
      assert.equal(all.find((t) => t.topicId === topicY)?.done, 0);
      assert.equal(all.find((t) => t.topicId === topicY)?.total, 2);
    });
  },
);
