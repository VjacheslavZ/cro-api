import { describe, it, beforeEach, mock } from 'node:test';
import * as assert from 'node:assert/strict';

import { NotFoundException } from '@nestjs/common';

import { ProgressService } from './progress.service';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type MockFn = ReturnType<typeof mock.fn<any>>;

function createMockPrisma() {
  return {
    $queryRaw: mock.fn() as MockFn,
    exerciseTopic: {
      findMany: mock.fn() as MockFn,
      findFirst: mock.fn() as MockFn,
    },
    userExerciseProgress: {
      createMany: mock.fn() as MockFn,
      findMany: mock.fn() as MockFn,
      count: mock.fn() as MockFn,
      updateMany: mock.fn() as MockFn,
    },
  };
}

function createMockContentService() {
  return {
    getItemsForTopic: mock.fn() as MockFn,
    getItemsByIds: mock.fn() as MockFn,
  };
}

describe('ProgressService', () => {
  let service: ProgressService;
  let prisma: ReturnType<typeof createMockPrisma>;
  let contentService: ReturnType<typeof createMockContentService>;

  beforeEach(() => {
    prisma = createMockPrisma();
    contentService = createMockContentService();
    service = new ProgressService(prisma as never, contentService as never);
  });

  describe('initializeProgressForTopic', () => {
    it('should create progress records for all items in the topic', async () => {
      contentService.getItemsForTopic.mock.mockImplementation(async () => [
        { id: 'item1' },
        { id: 'item2' },
      ]);
      prisma.userExerciseProgress.createMany.mock.mockImplementation(async () => ({ count: 2 }));

      await service.initializeProgressForTopic('user1', 'topic1', 'FLASHCARDS' as never);

      assert.equal(prisma.userExerciseProgress.createMany.mock.callCount(), 1);
      const call = prisma.userExerciseProgress.createMany.mock.calls[0];
      assert.equal(call.arguments[0].data.length, 2);
      assert.equal(call.arguments[0].data[0].topicId, 'topic1');
      assert.equal(call.arguments[0].skipDuplicates, true);
    });

    it('should do nothing if no items exist', async () => {
      contentService.getItemsForTopic.mock.mockImplementation(async () => []);

      await service.initializeProgressForTopic('user1', 'topic1', 'FLASHCARDS' as never);

      assert.equal(prisma.userExerciseProgress.createMany.mock.callCount(), 0);
    });
  });

  describe('getNextItems', () => {
    it('should return unseen items', async () => {
      prisma.userExerciseProgress.findMany.mock.mockImplementation(async () => [
        { itemId: 'item1' },
      ]);
      contentService.getItemsByIds.mock.mockImplementation(async () => [
        {
          id: 'item1',
          frontText: 'kruh',
          translationRu: 'хлеб',
          translationUk: 'хліб',
          translationEn: 'bread',
        },
      ]);

      const result = await service.getNextItems('user1', 'FLASHCARDS' as never, 'topic1', 10);

      assert.equal(result.items.length, 1);
      assert.equal(result.cycleExhausted, false);
    });

    it('should return cycleExhausted=true when all items seen', async () => {
      prisma.userExerciseProgress.findMany.mock.mockImplementation(async () => []);
      prisma.userExerciseProgress.count.mock.mockImplementation(async () => 5);

      const result = await service.getNextItems('user1', 'FLASHCARDS' as never, 'topic1', 10);

      assert.equal(result.items.length, 0);
      assert.equal(result.cycleExhausted, true);
    });

    it('should return cycleExhausted=false when no progress exists', async () => {
      prisma.userExerciseProgress.findMany.mock.mockImplementation(async () => []);
      prisma.userExerciseProgress.count.mock.mockImplementation(async () => 0);

      const result = await service.getNextItems('user1', 'FLASHCARDS' as never, 'topic1', 10);

      assert.equal(result.items.length, 0);
      assert.equal(result.cycleExhausted, false);
    });
  });

  describe('resetCycle', () => {
    it('should reset all progress records for the topic', async () => {
      prisma.userExerciseProgress.updateMany.mock.mockImplementation(async () => ({ count: 2 }));

      await service.resetCycle('user1', 'FLASHCARDS' as never, 'topic1');

      assert.equal(prisma.userExerciseProgress.updateMany.mock.callCount(), 1);
      const call = prisma.userExerciseProgress.updateMany.mock.calls[0];
      assert.deepEqual(call.arguments[0].data.seenInCurrentCycle, false);
    });
  });

  describe('markItemsSeen', () => {
    it('should update seen status for given items', async () => {
      prisma.userExerciseProgress.updateMany.mock.mockImplementation(async () => ({ count: 2 }));

      await service.markItemsSeen('user1', 'FLASHCARDS' as never, ['item1', 'item2']);

      assert.equal(prisma.userExerciseProgress.updateMany.mock.callCount(), 1);
      const call = prisma.userExerciseProgress.updateMany.mock.calls[0];
      assert.equal(call.arguments[0].data.seenInCurrentCycle, true);
    });
  });

  describe('getAllTopicProgress', () => {
    function topicIds(count: number) {
      return Array.from({ length: count }, (_, i) => ({ id: `topic${i}` }));
    }

    for (const count of [3, 30]) {
      it(`makes exactly one topic query and one SQL aggregate for ${count} topics`, async () => {
        prisma.exerciseTopic.findMany.mock.mockImplementation(async () => topicIds(count));
        prisma.$queryRaw.mock.mockImplementation(async () => []);

        const result = await service.getAllTopicProgress('user1');

        assert.equal(result.length, count);
        assert.equal(prisma.exerciseTopic.findMany.mock.callCount(), 1);
        assert.equal(prisma.$queryRaw.mock.callCount(), 1);
      });
    }

    it('follows the active topic order and gives total 0 to topics without rows', async () => {
      prisma.exerciseTopic.findMany.mock.mockImplementation(async () => [
        { id: 'b' },
        { id: 'a' },
        { id: 'c' },
      ]);
      prisma.$queryRaw.mock.mockImplementation(async () => [
        { topicId: 'a', exerciseType: 'FLASHCARDS', done: 5, total: 10 },
        { topicId: 'b', exerciseType: 'TYPE_THE_ANSWER', done: 30, total: 40 },
        { topicId: 'b', exerciseType: 'FILL_IN_BLANK', done: 0, total: 60 },
      ]);

      const result = await service.getAllTopicProgress('user1');

      assert.deepEqual(
        result.map((t) => t.topicId),
        ['b', 'a', 'c'],
      );
      assert.equal(result[0].done, 30);
      assert.equal(result[0].total, 100);
      assert.equal(result[0].percent, 30);
      assert.equal(result[1].percent, 50);
      assert.deepEqual(result[2], {
        topicId: 'c',
        done: 0,
        total: 0,
        percent: 0,
        exerciseTypes: [],
      });

      const findManyArgs = prisma.exerciseTopic.findMany.mock.calls[0].arguments[0];
      assert.deepEqual(findManyArgs.where, { isActive: true });
      assert.deepEqual(findManyArgs.orderBy, { sortOrder: 'asc' });
    });

    it('passes only the session userId to the SQL', async () => {
      prisma.exerciseTopic.findMany.mock.mockImplementation(async () => [{ id: 'topic1' }]);
      prisma.$queryRaw.mock.mockImplementation(async () => []);

      await service.getAllTopicProgress('user-session');

      const sql = prisma.$queryRaw.mock.calls[0].arguments[0];
      assert.ok(Array.isArray(sql.strings), 'expected a Prisma.sql template');
      assert.deepEqual(sql.values, ['user-session']);
    });

    it('never writes progress rows', async () => {
      prisma.exerciseTopic.findMany.mock.mockImplementation(async () => [{ id: 'topic1' }]);
      prisma.$queryRaw.mock.mockImplementation(async () => []);

      await service.getAllTopicProgress('user1');

      assert.equal(prisma.userExerciseProgress.createMany.mock.callCount(), 0);
      assert.equal(prisma.userExerciseProgress.updateMany.mock.callCount(), 0);
    });
  });

  describe('getTopicProgress', () => {
    it('returns the progress of one active topic', async () => {
      prisma.exerciseTopic.findFirst.mock.mockImplementation(async () => ({ id: 'topic1' }));
      prisma.$queryRaw.mock.mockImplementation(async () => [
        { topicId: 'topic1', exerciseType: 'FLASHCARDS', done: 50, total: 100 },
      ]);

      const result = await service.getTopicProgress('user1', 'topic1');

      assert.equal(result.topicId, 'topic1');
      assert.deepEqual(result.exerciseTypes, [
        { exerciseType: 'FLASHCARDS', done: 50, total: 100, percent: 50 },
      ]);
      const findFirstArgs = prisma.exerciseTopic.findFirst.mock.calls[0].arguments[0];
      assert.deepEqual(findFirstArgs.where, { id: 'topic1', isActive: true });
      const sql = prisma.$queryRaw.mock.calls[0].arguments[0];
      assert.deepEqual(sql.values, ['user1', 'topic1']);
    });

    it('rejects with NotFoundException for an unknown or inactive topic without running the SQL', async () => {
      prisma.exerciseTopic.findFirst.mock.mockImplementation(async () => null);

      await assert.rejects(service.getTopicProgress('user1', 'missing'), NotFoundException);
      assert.equal(prisma.$queryRaw.mock.callCount(), 0);
    });

    it('never writes progress rows', async () => {
      prisma.exerciseTopic.findFirst.mock.mockImplementation(async () => ({ id: 'topic1' }));
      prisma.$queryRaw.mock.mockImplementation(async () => []);

      await service.getTopicProgress('user1', 'topic1');

      assert.equal(prisma.userExerciseProgress.createMany.mock.callCount(), 0);
      assert.equal(prisma.userExerciseProgress.updateMany.mock.callCount(), 0);
    });
  });
});
