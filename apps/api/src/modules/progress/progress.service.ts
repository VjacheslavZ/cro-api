import { Injectable, NotFoundException } from '@nestjs/common';
import { ExerciseType, TopicProgress } from '@cro/shared';
import { Prisma } from '@prisma/client';

import { PrismaService } from '../../prisma/prisma.service';
import { ContentService } from '../content/content.service';
import { buildTopicProgress, ExerciseTypeCountRow } from './grammar-progress';

interface TopicTypeCountRow extends ExerciseTypeCountRow {
  topicId: string;
}

@Injectable()
export class ProgressService {
  constructor(
    private prisma: PrismaService,
    private contentService: ContentService,
  ) {}

  async initializeProgressForTopic(
    userId: string,
    topicId: string,
    exerciseType: ExerciseType,
  ): Promise<void> {
    const items = await this.contentService.getItemsForTopic(topicId, exerciseType);

    if (items.length === 0) return;

    await this.prisma.userExerciseProgress.createMany({
      data: items.map((item: { id: string }) => ({
        userId,
        itemId: item.id,
        topicId,
        exerciseType,
        seenInCurrentCycle: false,
        cycleNumber: 1,
      })),
      skipDuplicates: true,
    });
  }

  async getNextItems(
    userId: string,
    exerciseType: ExerciseType,
    topicId: string,
    count: number = 10,
  ): Promise<{
    items: Record<string, unknown>[];
    cycleExhausted: boolean;
  }> {
    const unseenProgress = await this.prisma.userExerciseProgress.findMany({
      where: {
        userId,
        exerciseType,
        topicId,
        seenInCurrentCycle: false,
      },
      select: { itemId: true },
      take: count,
    });

    if (unseenProgress.length > 0) {
      const itemIds = unseenProgress.map((p) => p.itemId);
      const items = await this.contentService.getItemsByIds(exerciseType, itemIds);
      return { items, cycleExhausted: false };
    }

    const totalProgress = await this.prisma.userExerciseProgress.count({
      where: { userId, exerciseType, topicId },
    });

    return { items: [], cycleExhausted: totalProgress > 0 };
  }

  async resetCycle(userId: string, exerciseType: ExerciseType, topicId: string): Promise<void> {
    await this.prisma.userExerciseProgress.updateMany({
      where: { userId, exerciseType, topicId },
      data: {
        seenInCurrentCycle: false,
        cycleNumber: { increment: 1 },
      },
    });
  }

  async markItemsSeen(
    userId: string,
    exerciseType: ExerciseType,
    itemIds: string[],
  ): Promise<void> {
    await this.prisma.userExerciseProgress.updateMany({
      where: {
        userId,
        exerciseType,
        itemId: { in: itemIds },
      },
      data: {
        seenInCurrentCycle: true,
        lastSeenAt: new Date(),
      },
    });
  }

  async recordAttempts(
    userId: string,
    exerciseType: ExerciseType,
    answers: { itemId: string; isCorrect: boolean }[],
  ): Promise<void> {
    for (const answer of answers) {
      await this.prisma.userExerciseProgress.updateMany({
        where: {
          userId,
          itemId: answer.itemId,
          exerciseType,
        },
        data: {
          totalAttempts: { increment: 1 },
          ...(answer.isCorrect
            ? {
                correctAttempts: { increment: 1 },
                lastCorrectAt: new Date(),
              }
            : {}),
        },
      });
    }
  }

  /**
   * Cycle progress of the user for every active topic, in `sortOrder` like `GET /content/topics`.
   * Read-only; always two DB queries regardless of the number of topics or items.
   */
  async getAllTopicProgress(userId: string): Promise<TopicProgress[]> {
    const topics = await this.prisma.exerciseTopic.findMany({
      where: { isActive: true },
      orderBy: { sortOrder: 'asc' },
      select: { id: true },
    });
    const rows = await this.countProgressRows(userId);

    const rowsByTopic = new Map<string, ExerciseTypeCountRow[]>();
    for (const { topicId, ...row } of rows) {
      const list = rowsByTopic.get(topicId) ?? [];
      list.push(row);
      rowsByTopic.set(topicId, list);
    }

    return topics.map(({ id }) => buildTopicProgress(id, rowsByTopic.get(id) ?? []));
  }

  /**
   * Cycle progress of the user for one active topic.
   * @throws NotFoundException when the topic does not exist or is inactive.
   */
  async getTopicProgress(userId: string, topicId: string): Promise<TopicProgress> {
    const topic = await this.prisma.exerciseTopic.findFirst({
      where: { id: topicId, isActive: true },
      select: { id: true },
    });
    if (!topic) throw new NotFoundException('Topic not found');

    const rows = await this.countProgressRows(userId, topic.id);
    return buildTopicProgress(
      topic.id,
      rows.map(({ topicId: _topicId, ...row }) => row),
    );
  }

  /**
   * Counts, per active topic and enabled exercise type, the items that exist now (`total`)
   * and those of them the user has seen in the current cycle (`done`).
   *
   * Raw SQL because `UserExerciseProgress.itemId` has no foreign key to the four item tables:
   * only a join against the items that still exist (and still belong to the topic) can ignore
   * orphaned progress rows, and the Prisma query builder cannot express that join without
   * loading item ids into memory. All values are bound parameters.
   */
  private countProgressRows(userId: string, topicId?: string): Promise<TopicTypeCountRow[]> {
    return this.prisma.$queryRaw<TopicTypeCountRow[]>(Prisma.sql`
      SELECT t.id AS "topicId", tt."exerciseType",
             COUNT(i.id)::int AS total,
             COUNT(p.id)::int AS done
      FROM "ExerciseTopic" t
      JOIN "ExerciseTopicType" tt ON tt."topicId" = t.id
      LEFT JOIN (
        SELECT id, "topicId", 'TYPE_THE_ANSWER'::"ExerciseType" AS "exerciseType" FROM "TypeTheAnswerItem"
        UNION ALL SELECT id, "topicId", 'FLASHCARDS'::"ExerciseType" FROM "FlashcardItem"
        UNION ALL SELECT id, "topicId", 'FILL_IN_BLANK'::"ExerciseType" FROM "FillInBlankItem"
        UNION ALL SELECT id, "topicId", 'BUILD_SENTENCE'::"ExerciseType" FROM "BuildSentenceItem"
      ) i ON i."topicId" = t.id AND i."exerciseType" = tt."exerciseType"
      LEFT JOIN "UserExerciseProgress" p
        ON p."userId" = ${userId}
       AND p."exerciseType" = i."exerciseType"
       AND p."itemId" = i.id
       AND p."topicId" = i."topicId"
       AND p."seenInCurrentCycle" = true
      WHERE t."isActive" = true ${topicId ? Prisma.sql`AND t.id = ${topicId}` : Prisma.empty}
      GROUP BY t.id, tt."exerciseType"
    `);
  }
}
