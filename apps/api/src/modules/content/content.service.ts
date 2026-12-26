/**
 * @module ContentService
 * @description Topics and per-type exercise item CRUD, the cached public item
 * reads, Distractor Sets and the admin LLM proxy. Build a Sentence duplicates
 * use the shared key from `build-sentence-text.ts`.
 * @usedBy AdminContentController, ContentController, BuildSentenceGenerationService, ProgressService
 */
import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ExerciseType } from '@cro/shared';
import { Prisma } from '@prisma/client';

import { PrismaService } from '../../prisma/prisma.service';
import { LlmNotConfiguredError } from '../../llm/llm.errors';
import { LlmService } from '../../llm/llm.service';
import { ContentCacheService } from './content-cache.service';
import { LLM_PROXY_FORMATS } from './llm-proxy.formats';
import { buildSentenceKey } from './build-sentence-text';
import { shuffleArray } from './shuffle';
import { CreateTopicDto } from './dto/create-topic.dto';
import { UpdateTopicDto } from './dto/update-topic.dto';
import { CreateTypeTheAnswerItemDto } from './dto/create-type-the-answer-item.dto';
import { UpdateTypeTheAnswerItemDto } from './dto/update-type-the-answer-item.dto';
import { CreateFlashcardItemDto } from './dto/create-flashcard-item.dto';
import { UpdateFlashcardItemDto } from './dto/update-flashcard-item.dto';
import { CreateFillInBlankItemDto } from './dto/create-fill-in-blank-item.dto';
import { UpdateFillInBlankItemDto } from './dto/update-fill-in-blank-item.dto';
import { CreateBuildSentenceItemDto } from './dto/create-build-sentence-item.dto';
import { UpdateBuildSentenceItemDto } from './dto/update-build-sentence-item.dto';
import { UpdateBuildSentenceWordDto } from './dto/update-build-sentence-word.dto';
import {
  BuildSentenceBatchItemDto,
  CreateBuildSentenceBatchDto,
} from './dto/create-build-sentence-batch.dto';
import { LlmGenerateDto } from './dto/llm-generate.dto';
import { CreateDistractorSetDto } from './dto/create-distractor-set.dto';
import { UpdateDistractorSetDto } from './dto/update-distractor-set.dto';

/** A Prisma client or transaction client that can read Build a Sentence items. */
export type BuildSentenceReader = Pick<Prisma.TransactionClient, 'buildSentenceItem'>;

@Injectable()
export class ContentService {
  constructor(
    private prisma: PrismaService,
    private cache: ContentCacheService,
    private llm: LlmService,
  ) {}

  // --- Topics ---

  async getActiveTopics() {
    const cacheKey = 'content:topics';
    const cached = await this.cache.get(cacheKey);
    if (cached) return cached;

    const topics = await this.prisma.exerciseTopic.findMany({
      where: { isActive: true },
      orderBy: { sortOrder: 'asc' },
      include: { topicTypes: true },
    });

    const result = topics.map(({ topicTypes, ...topic }) => ({
      ...topic,
      exerciseTypes: topicTypes.map((tt) => tt.exerciseType),
    }));

    await this.cache.set(cacheKey, result);
    return result;
  }

  async getAllTopics() {
    const topics = await this.prisma.exerciseTopic.findMany({
      orderBy: { sortOrder: 'asc' },
      include: { topicTypes: true },
    });

    return topics.map(({ topicTypes, ...topic }) => ({
      ...topic,
      exerciseTypes: topicTypes.map((tt) => tt.exerciseType),
    }));
  }

  async getTopicById(id: string) {
    const topic = await this.prisma.exerciseTopic.findUnique({
      where: { id },
      include: { topicTypes: true },
    });
    if (!topic) throw new NotFoundException('Topic not found');
    const { topicTypes, ...rest } = topic;
    return {
      ...rest,
      exerciseTypes: topicTypes.map((tt) => tt.exerciseType),
    };
  }

  async createTopic(dto: CreateTopicDto) {
    const topic = await this.prisma.exerciseTopic.create({ data: dto });
    await this.cache.invalidate('content:topics');
    return { ...topic, exerciseTypes: [] };
  }

  async updateTopic(id: string, dto: UpdateTopicDto) {
    await this.getTopicById(id);
    const topic = await this.prisma.exerciseTopic.update({
      where: { id },
      data: dto,
      include: { topicTypes: true },
    });
    await this.cache.invalidate('content:topics');
    const { topicTypes, ...rest } = topic;
    return { ...rest, exerciseTypes: topicTypes.map((tt) => tt.exerciseType) };
  }

  async deleteTopic(id: string) {
    await this.getTopicById(id);
    const itemCount = await this.countTopicItems(id);
    if (itemCount > 0) {
      throw new ConflictException('Remove all items first');
    }
    await this.prisma.exerciseTopic.delete({ where: { id } });
    await this.cache.invalidate('content:topics');
  }

  // --- Topic Types ---

  async updateTopicTypes(
    topicId: string,
    configs: { exerciseType: ExerciseType; enabled: boolean }[],
  ) {
    await this.getTopicById(topicId);

    for (const config of configs) {
      if (config.enabled) {
        await this.prisma.exerciseTopicType.upsert({
          where: {
            topicId_exerciseType: { topicId, exerciseType: config.exerciseType },
          },
          update: {},
          create: { topicId, exerciseType: config.exerciseType },
        });
      } else {
        await this.prisma.exerciseTopicType.deleteMany({
          where: { topicId, exerciseType: config.exerciseType },
        });
      }
    }

    await this.cache.invalidate('content:topics');
    return this.getTopicById(topicId);
  }
  // --- Type The Answer Items ---
  async getTypeTheAnswerItems(topicId: string) {
    return this.prisma.typeTheAnswerItem.findMany({
      where: { topicId },
      orderBy: { sortOrder: 'asc' },
    });
  }

  async createTypeTheAnswerItem(dto: CreateTypeTheAnswerItemDto) {
    await this.getTopicById(dto.topicId);
    const duplicate = await this.prisma.typeTheAnswerItem.findUnique({
      where: { baseForm: dto.baseForm },
    });
    if (duplicate) {
      throw new ConflictException('Item with this baseForm already exists');
    }
    const item = await this.prisma.typeTheAnswerItem.create({ data: dto });
    await this.invalidateItemsCache(dto.topicId, ExerciseType.TYPE_THE_ANSWER);
    return item;
  }

  async updateTypeTheAnswerItem(id: string, dto: UpdateTypeTheAnswerItemDto) {
    const existing = await this.prisma.typeTheAnswerItem.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Type the answer item not found');
    if (dto.baseForm && dto.baseForm !== existing.baseForm) {
      const duplicate = await this.prisma.typeTheAnswerItem.findUnique({
        where: { baseForm: dto.baseForm },
      });
      if (duplicate) {
        throw new ConflictException('Item with this baseForm already exists');
      }
    }
    const item = await this.prisma.typeTheAnswerItem.update({ where: { id }, data: dto });
    await this.invalidateItemsCache(existing.topicId, ExerciseType.TYPE_THE_ANSWER);
    return item;
  }

  async deleteTypeTheAnswerItem(id: string) {
    const existing = await this.prisma.typeTheAnswerItem.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Type the answer item not found');
    await this.prisma.typeTheAnswerItem.delete({ where: { id } });
    await this.invalidateItemsCache(existing.topicId, ExerciseType.TYPE_THE_ANSWER);
  }

  // --- Flashcard Items ---
  async getFlashcardItems(topicId: string) {
    return this.prisma.flashcardItem.findMany({
      where: { topicId },
      orderBy: { sortOrder: 'asc' },
    });
  }

  async createFlashcardItem(dto: CreateFlashcardItemDto) {
    await this.getTopicById(dto.topicId);
    const item = await this.prisma.flashcardItem.create({ data: dto });
    await this.invalidateItemsCache(dto.topicId, ExerciseType.FLASHCARDS);
    return item;
  }

  async updateFlashcardItem(id: string, dto: UpdateFlashcardItemDto) {
    const existing = await this.prisma.flashcardItem.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Flashcard item not found');
    const item = await this.prisma.flashcardItem.update({ where: { id }, data: dto });
    await this.invalidateItemsCache(existing.topicId, ExerciseType.FLASHCARDS);
    return item;
  }

  async deleteFlashcardItem(id: string) {
    const existing = await this.prisma.flashcardItem.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Flashcard item not found');
    await this.prisma.flashcardItem.delete({ where: { id } });
    await this.invalidateItemsCache(existing.topicId, ExerciseType.FLASHCARDS);
  }

  // --- Fill In Blank Items ---
  async getFillInBlankItems(topicId: string) {
    return this.prisma.fillInBlankItem.findMany({
      where: { topicId },
      orderBy: { sortOrder: 'asc' },
    });
  }

  async createFillInBlankItem(dto: CreateFillInBlankItemDto) {
    await this.getTopicById(dto.topicId);
    const item = await this.prisma.fillInBlankItem.create({ data: dto });
    await this.invalidateItemsCache(dto.topicId, ExerciseType.FILL_IN_BLANK);
    return item;
  }

  async updateFillInBlankItem(id: string, dto: UpdateFillInBlankItemDto) {
    const existing = await this.prisma.fillInBlankItem.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Fill in blank item not found');
    const item = await this.prisma.fillInBlankItem.update({ where: { id }, data: dto });
    await this.invalidateItemsCache(existing.topicId, ExerciseType.FILL_IN_BLANK);
    return item;
  }

  async deleteFillInBlankItem(id: string) {
    const existing = await this.prisma.fillInBlankItem.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Fill in blank item not found');
    await this.prisma.fillInBlankItem.delete({ where: { id } });
    await this.invalidateItemsCache(existing.topicId, ExerciseType.FILL_IN_BLANK);
  }

  // --- Build Sentence Items ---

  async getBuildSentenceItems(topicId: string) {
    return this.prisma.buildSentenceItem.findMany({
      where: { topicId },
      include: { words: { orderBy: { position: 'asc' } } },
      orderBy: { createdAt: 'desc' },
    });
  }

  /**
   * Checks whether a Croatian sentence already exists in the topic, using the
   * shared duplicate key (words, trailing punctuation removed, single spaces,
   * trimmed, case-insensitive).
   * @param topicId - The topic to search
   * @param sentence - The sentence as typed by the admin
   * @param excludeId - Optional item id to ignore (the item being edited)
   * @returns `{ exists }`
   */
  async checkBuildSentenceDuplicate(
    topicId: string,
    sentence: string,
    excludeId?: string,
  ): Promise<{ exists: boolean }> {
    const keys = await this.getBuildSentenceKeys(topicId, this.prisma, excludeId);
    return { exists: keys.has(buildSentenceKey(sentence)) };
  }

  /**
   * Returns the duplicate keys of all Build a Sentence items of a topic, from
   * one query.
   * @param topicId - The topic to read
   * @param client - Optional Prisma client, for example a transaction client
   * @param excludeId - Optional item id whose key is left out
   * @returns The set of keys (see `buildSentenceKey`)
   */
  async getBuildSentenceKeys(
    topicId: string,
    client: BuildSentenceReader = this.prisma,
    excludeId?: string,
  ): Promise<Set<string>> {
    const items = await client.buildSentenceItem.findMany({
      where: { topicId },
      select: { id: true, words: { select: { wordHr: true }, orderBy: { position: 'asc' } } },
    });
    const keys = new Set<string>();
    for (const item of items) {
      if (excludeId && item.id === excludeId) continue;
      keys.add(buildSentenceKey(item.words.map((w) => w.wordHr)));
    }
    return keys;
  }

  async createBuildSentenceItem(dto: CreateBuildSentenceItemDto) {
    await this.getTopicById(dto.topicId);
    const { words, topicId, ...itemData } = dto;
    const item = await this.prisma.buildSentenceItem.create({
      data: {
        ...itemData,
        topicId,
        words: {
          create: words.map((w) => ({
            wordHr: w.wordHr,
            position: w.position,
            distractors: w.distractors,
          })),
        },
      },
      include: { words: { orderBy: { position: 'asc' } } },
    });
    await this.invalidateItemsCache(topicId, ExerciseType.BUILD_SENTENCE);
    return item;
  }

  /**
   * Saves a batch of Build a Sentence items (for example a generated preview)
   * in one transaction: all items or none. `sortOrder` continues after the
   * topic's current maximum, in request order.
   * @param topicId - The topic the items belong to
   * @param dto - CreateBuildSentenceBatchDto with 1–20 items
   * @returns The created items with their words ordered by position
   * @throws NotFoundException for an unknown topic, BadRequestException naming
   *   the item index for bad positions or distractors, ConflictException with
   *   `duplicateIndexes` for sentences that already exist or repeat in the batch
   */
  async createBuildSentenceItemsBatch(topicId: string, dto: CreateBuildSentenceBatchDto) {
    await this.getTopicById(topicId);
    const items = dto.items.map((item, index) => validateBatchItem(item, index));

    const created = await this.prisma.$transaction(async (tx) => {
      const existing = await this.getBuildSentenceKeys(topicId, tx);
      const keys = items.map((item) => buildSentenceKey(item.words.map((w) => w.wordHr)));
      const duplicateIndexes = keys.flatMap((key, index) =>
        existing.has(key) || keys.some((other, j) => j !== index && other === key) ? [index] : [],
      );
      if (duplicateIndexes.length > 0) {
        throw new ConflictException({
          statusCode: 409,
          error: 'Conflict',
          message: 'Some sentences already exist in this topic or repeat in the batch',
          duplicateIndexes,
        });
      }

      const { _max } = await tx.buildSentenceItem.aggregate({
        where: { topicId },
        _max: { sortOrder: true },
      });
      const base = _max.sortOrder === null ? 0 : _max.sortOrder + 1;

      const result = [];
      for (const [index, item] of items.entries()) {
        result.push(
          await tx.buildSentenceItem.create({
            data: {
              topicId,
              translationRu: item.translationRu,
              translationUk: item.translationUk,
              translationEn: item.translationEn,
              sortOrder: base + index,
              words: {
                create: item.words.map((w) => ({
                  wordHr: w.wordHr,
                  position: w.position,
                  distractors: w.distractors,
                })),
              },
            },
            include: { words: { orderBy: { position: 'asc' } } },
          }),
        );
      }
      return result;
    });

    await this.invalidateItemsCache(topicId, ExerciseType.BUILD_SENTENCE);
    return created;
  }

  async updateBuildSentenceItem(id: string, dto: UpdateBuildSentenceItemDto) {
    const existing = await this.prisma.buildSentenceItem.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Build sentence item not found');

    const { words, ...itemData } = dto;

    if (words !== undefined) {
      await this.prisma.buildSentenceWord.deleteMany({ where: { itemId: id } });
      await this.prisma.buildSentenceWord.createMany({
        data: words.map((w) => ({
          itemId: id,
          wordHr: w.wordHr,
          position: w.position,
          distractors: w.distractors,
        })),
      });
    }

    const item = await this.prisma.buildSentenceItem.update({
      where: { id },
      data: itemData,
      include: { words: { orderBy: { position: 'asc' } } },
    });
    await this.invalidateItemsCache(existing.topicId, ExerciseType.BUILD_SENTENCE);
    return item;
  }

  async updateBuildSentenceWord(wordId: string, dto: UpdateBuildSentenceWordDto) {
    const existing = await this.prisma.buildSentenceWord.findUnique({ where: { id: wordId } });
    if (!existing) throw new NotFoundException('Build sentence word not found');
    return this.prisma.buildSentenceWord.update({
      where: { id: wordId },
      data: { distractors: dto.distractors },
    });
  }

  async deleteBuildSentenceItem(id: string) {
    const existing = await this.prisma.buildSentenceItem.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Build sentence item not found');
    await this.prisma.buildSentenceItem.delete({ where: { id } });
    await this.invalidateItemsCache(existing.topicId, ExerciseType.BUILD_SENTENCE);
  }

  // --- Generic Item Access (used by exercises/progress modules) ---

  async getItemsForTopic(
    topicId: string,
    exerciseType: ExerciseType,
  ): Promise<Record<string, unknown>[]> {
    const cacheKey = `content:topic:${topicId}:items:${exerciseType}`;
    const cached = await this.cache.get<Record<string, unknown>[]>(cacheKey);
    if (cached) return cached;

    const items = await this.queryItemsByType(topicId, exerciseType);
    await this.cache.set(cacheKey, items);

    return items;
  }

  async getItemsByIds(
    exerciseType: ExerciseType,
    itemIds: string[],
  ): Promise<Record<string, unknown>[]> {
    if (itemIds.length === 0) return [];

    switch (exerciseType) {
      case ExerciseType.TYPE_THE_ANSWER:
        return this.prisma.typeTheAnswerItem.findMany({
          where: { id: { in: itemIds } },
          orderBy: { sortOrder: 'asc' },
        });
      case ExerciseType.FLASHCARDS:
        return this.prisma.flashcardItem.findMany({
          where: { id: { in: itemIds } },
          orderBy: { sortOrder: 'asc' },
        });
      case ExerciseType.FILL_IN_BLANK:
        return this.prisma.fillInBlankItem.findMany({
          where: { id: { in: itemIds } },
          orderBy: { sortOrder: 'asc' },
        });
      case ExerciseType.BUILD_SENTENCE:
        return this.getBuildSentenceItemsWithOptions(itemIds);
    }
  }

  // --- Private Helpers ---

  private async queryItemsByType(topicId: string, exerciseType: ExerciseType) {
    switch (exerciseType) {
      case ExerciseType.TYPE_THE_ANSWER:
        return this.prisma.typeTheAnswerItem.findMany({
          where: { topicId },
          orderBy: { sortOrder: 'asc' },
        });
      case ExerciseType.FLASHCARDS:
        return this.prisma.flashcardItem.findMany({
          where: { topicId },
          orderBy: { sortOrder: 'asc' },
        });
      case ExerciseType.FILL_IN_BLANK:
        return this.prisma.fillInBlankItem.findMany({
          where: { topicId },
          orderBy: { sortOrder: 'asc' },
        });
      case ExerciseType.BUILD_SENTENCE:
        return this.prisma.buildSentenceItem.findMany({
          where: { topicId },
          orderBy: { sortOrder: 'asc' },
        });
    }
  }

  private async getBuildSentenceItemsWithOptions(
    itemIds: string[],
  ): Promise<Record<string, unknown>[]> {
    const [items, distractorSets] = await Promise.all([
      this.prisma.buildSentenceItem.findMany({
        where: { id: { in: itemIds } },
        include: { words: { orderBy: { position: 'asc' } } },
        orderBy: { sortOrder: 'asc' },
      }),
      this.prisma.distractorSet.findMany(),
    ]);

    const allWords = items.flatMap((item) => item.words.map((w) => w.wordHr));
    const uniqueWords = [...new Set(allWords)];

    return items.map((item) => ({
      ...item,
      words: item.words.map((word) => {
        const matchingSet = distractorSets.find((s) => s.words.includes(word.wordHr));
        let pool: string[];
        if (matchingSet) {
          const setOptions = matchingSet.words.filter((w) => w !== word.wordHr);
          shuffleArray(setOptions);
          pool = [word.wordHr, ...setOptions.slice(0, 5)];
        } else {
          pool = [word.wordHr, ...word.distractors];
          if (pool.length < 6) {
            const candidates = uniqueWords.filter((w) => !pool.includes(w));
            shuffleArray(candidates);
            pool.push(...candidates.slice(0, 6 - pool.length));
          }
        }
        return {
          id: word.id,
          wordHr: word.wordHr,
          position: word.position,
          options: shuffleArray([...pool.slice(0, 6)]),
        };
      }),
    }));
  }

  private async countTopicItems(topicId: string): Promise<number> {
    const [sp, fc, fib, bs] = await Promise.all([
      this.prisma.typeTheAnswerItem.count({ where: { topicId } }),
      this.prisma.flashcardItem.count({ where: { topicId } }),
      this.prisma.fillInBlankItem.count({ where: { topicId } }),
      this.prisma.buildSentenceItem.count({ where: { topicId } }),
    ]);
    return sp + fc + fib + bs;
  }

  private async invalidateItemsCache(topicId: string, exerciseType: ExerciseType) {
    await this.cache.invalidate(`content:topic:${topicId}:items:${exerciseType}`);
  }

  // --- Distractor Sets ---

  async listDistractorSets() {
    return this.prisma.distractorSet.findMany({ orderBy: { name: 'asc' } });
  }

  async createDistractorSet(dto: CreateDistractorSetDto) {
    const existing = await this.prisma.distractorSet.findUnique({ where: { name: dto.name } });
    if (existing) throw new ConflictException('Distractor set with this name already exists');
    return this.prisma.distractorSet.create({ data: { name: dto.name, words: dto.words } });
  }

  async updateDistractorSet(id: string, dto: UpdateDistractorSetDto) {
    const existing = await this.prisma.distractorSet.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Distractor set not found');
    if (dto.name && dto.name !== existing.name) {
      const nameConflict = await this.prisma.distractorSet.findUnique({
        where: { name: dto.name },
      });
      if (nameConflict) throw new ConflictException('Distractor set with this name already exists');
    }
    return this.prisma.distractorSet.update({ where: { id }, data: dto });
  }

  async deleteDistractorSet(id: string) {
    const existing = await this.prisma.distractorSet.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Distractor set not found');
    await this.prisma.distractorSet.delete({ where: { id } });
  }

  // --- LLM proxy ---

  async llmGenerate(dto: LlmGenerateDto): Promise<{ response: string }> {
    // Distractors come from a matching distractor set first, without OpenAI
    // and without an API key.
    const wordMatch =
      dto.schema === 'distractor_words' ? /^String:\s*"([^"]+)"/.exec(dto.prompt) : null;
    if (wordMatch) {
      const wordLower = wordMatch[1].toLowerCase();
      const sets = await this.prisma.distractorSet.findMany();
      const matchingSet = sets.find((s) => s.words.some((w) => w.toLowerCase() === wordLower));
      if (matchingSet) {
        const pool = matchingSet.words.filter((w) => w.toLowerCase() !== wordLower);
        shuffleArray(pool);
        return { response: JSON.stringify({ words: pool.slice(0, 5) }) };
      }
    }

    try {
      const parsed = await this.llm.generateJson(dto.prompt, LLM_PROXY_FORMATS[dto.schema]);
      return { response: JSON.stringify(parsed) };
    } catch (error) {
      // HttpExceptions, so Sentry ignores OpenAI outages and a missing key.
      if (error instanceof LlmNotConfiguredError) {
        throw new ServiceUnavailableException('LLM is not configured');
      }
      throw new BadGatewayException('LLM request failed');
    }
  }
}

/**
 * Checks the rules the DTO cannot express and returns the item with its words
 * sorted by position.
 */
function validateBatchItem(item: BuildSentenceBatchItemDto, index: number) {
  const words = [...item.words].sort((a, b) => a.position - b.position);
  if (words.some((word, position) => word.position !== position)) {
    throw new BadRequestException(`Item ${index}: word positions must be 0..${words.length - 1}`);
  }
  for (const word of words) {
    const wordKey = word.wordHr.toLowerCase();
    const distractorKeys = word.distractors.map((d) => d.toLowerCase());
    if (distractorKeys.includes(wordKey)) {
      throw new BadRequestException(
        `Item ${index}: a distractor of "${word.wordHr}" equals the word`,
      );
    }
    if (new Set(distractorKeys).size !== distractorKeys.length) {
      throw new BadRequestException(`Item ${index}: distractors of "${word.wordHr}" repeat`);
    }
  }
  return { ...item, words };
}
