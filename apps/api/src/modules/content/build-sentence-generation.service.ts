/**
 * @module BuildSentenceGenerationService
 * @description Generates a preview batch of Build a Sentence items with OpenAI
 * for the admin. Sentence rounds run as a bounded function-calling
 * conversation with a DB-backed `check_sentence_exists` tool; the server then
 * re-checks every sentence (shape, shared duplicate key, collection words) and
 * asks only for the missing number, at most `maxRounds` times, within a hard
 * request deadline. Every word then gets exactly 5 distractors when enough
 * exist: Distractor Set words first, LLM suggestions for the rest. Nothing is
 * written to the database.
 * @usedBy AdminContentController
 */
import {
  BadGatewayException,
  BadRequestException,
  Inject,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';

import { PrismaService } from '../../prisma/prisma.service';
import { LlmNotConfiguredError, LlmRequestError } from '../../llm/llm.errors';
import {
  LlmFunctionTool,
  LlmService,
  MAX_TOOL_TURNS,
  StructuredOutputFormat,
} from '../../llm/llm.service';
import { ContentService } from './content.service';
import { buildSentenceKey, tokenizeBuildSentence } from './build-sentence-text';
import { shuffleArray } from './shuffle';
import { LLM_PROXY_FORMATS } from './llm-proxy.formats';
import {
  assignDistractors,
  cleanDistractors,
  DISTRACTORS_PER_WORD,
  findDistractorSet,
} from './build-sentence-distractors';
import {
  BUILD_SENTENCE_BATCH_FORMAT,
  BUILD_SENTENCE_DISTRACTORS_FORMAT,
  CHECK_SENTENCE_EXISTS_PARAMETERS,
  CHECK_SENTENCE_EXISTS_TOOL,
  batchMaxOutputTokens,
  buildSentenceInstructions,
  distractorPrompt,
  singleWordDistractorPrompt,
} from './build-sentence-generation.formats';
import {
  BUILD_SENTENCE_GENERATION_LIMITS,
  BuildSentenceGenerationLimits,
} from './build-sentence-generation.limits';

/** The generate request body (validated by GenerateBuildSentenceItemsDto). */
export interface GenerateBuildSentenceItemsInput {
  prompt: string;
  amount: number;
  collectionIds?: string[];
  excludeSentences?: string[];
}

/** One word of a generated sentence with its distractors. */
export interface GeneratedBuildSentenceWord {
  wordHr: string;
  position: number;
  distractors: string[];
  distractorSetName: string | null;
  distractorOptions: string[];
}

/** A collection word a generated sentence uses: dictionary form and the form used. */
export interface GeneratedCollectionWord {
  wordHr: string;
  usedAs: string;
  collectionId: string;
  collectionName: string;
}

/** One preview item. */
export interface GeneratedBuildSentenceItem {
  sentenceHr: string;
  translationRu: string;
  translationUk: string;
  translationEn: string;
  words: GeneratedBuildSentenceWord[];
  collectionWords: GeneratedCollectionWord[];
}

/** The generate response: `items.length + duplicates + invalid == requested`. */
export interface GenerateBuildSentenceItemsResult {
  requested: number;
  items: GeneratedBuildSentenceItem[];
  shortfall: { duplicates: number; invalid: number };
}

interface VocabularyWord {
  wordHr: string;
  collectionId: string;
  collectionName: string;
}

interface ModelItem {
  sentenceHr: string;
  translationRu: string;
  translationUk: string;
  translationEn: string;
  collectionWords: { wordHr: string; usedAs: string }[];
}

interface AcceptedSentence {
  words: string[];
  translationRu: string;
  translationUk: string;
  translationEn: string;
  collectionWords: GeneratedCollectionWord[];
}

/** Sentences listed as "do not return" in rounds 2 and 3, at most. */
const MAX_AVOID_LISTED = 100;

@Injectable()
export class BuildSentenceGenerationService {
  private readonly logger = new Logger(BuildSentenceGenerationService.name);

  constructor(
    private prisma: PrismaService,
    private contentService: ContentService,
    private llm: LlmService,
    @Inject(BUILD_SENTENCE_GENERATION_LIMITS) private limits: BuildSentenceGenerationLimits,
  ) {}

  /**
   * Generates up to `amount` new Build a Sentence items for a topic, without
   * saving them. Sentences that duplicate the topic's items, `excludeSentences`
   * or each other, or that break the collection-word rule, are asked for again
   * within the round and time limits; what is still missing is reported in
   * `shortfall`.
   * @param topicId - The topic the items are for
   * @param input - Prompt, amount, optional collection ids and sentences to exclude
   * @returns The preview items and the shortfall counts
   * @throws NotFoundException for an unknown topic, BadRequestException for an
   *   unknown or non-admin collection, ServiceUnavailableException without an
   *   API key, BadGatewayException when the first sentence round fails
   */
  async generate(
    topicId: string,
    input: GenerateBuildSentenceItemsInput,
  ): Promise<GenerateBuildSentenceItemsResult> {
    const deadline = Date.now() + this.limits.deadlineMs;
    const sentenceDeadline = deadline - this.limits.distractorReserveMs;

    await this.contentService.getTopicById(topicId);
    const vocabularyPool = await this.loadVocabulary(input.collectionIds ?? []);
    if (!this.llm.isConfigured) throw new ServiceUnavailableException('LLM is not configured');

    const vocabulary = shuffleArray(vocabularyPool).slice(0, this.limits.maxCollectionWords);
    const vocabularyByKey = new Map(vocabulary.map((v) => [v.wordHr.toLowerCase(), v]));
    const excludeSentences = (input.excludeSentences ?? []).map((s) => s.trim()).filter(Boolean);

    const blockedKeys = await this.contentService.getBuildSentenceKeys(topicId);
    for (const sentence of excludeSentences) blockedKeys.add(buildSentenceKey(sentence));
    blockedKeys.delete('');

    const accepted: AcceptedSentence[] = [];
    const acceptedKeys = new Set<string>();
    const rejectedSentences: string[] = [];
    let lastRoundDuplicates = 0;

    const checkTool: LlmFunctionTool = {
      name: CHECK_SENTENCE_EXISTS_TOOL,
      description:
        'Checks whether a candidate Croatian sentence already exists or must be avoided. Returns {"exists": true} for a sentence you must not return.',
      parameters: CHECK_SENTENCE_EXISTS_PARAMETERS,
      handler: async (args) => {
        if (typeof args.sentence !== 'string') return { error: 'invalid_arguments' };
        const key = buildSentenceKey(args.sentence);
        return { exists: key !== '' && (blockedKeys.has(key) || acceptedKeys.has(key)) };
      },
    };

    for (let round = 1; round <= this.limits.maxRounds && accepted.length < input.amount; round++) {
      const remaining = sentenceDeadline - Date.now();
      if (round > 1 && remaining < this.limits.minRoundMs) break;
      if (remaining <= 0) throw new BadGatewayException('LLM request failed');

      const missing = input.amount - accepted.length;
      const avoid =
        round === 1
          ? excludeSentences
          : [
              ...excludeSentences,
              ...accepted.map((a) => a.words.join(' ')),
              ...rejectedSentences,
            ].slice(0, MAX_AVOID_LISTED);

      let modelItems: ModelItem[];
      try {
        const answer = await this.llm.generateJsonWithTools({
          instructions: buildSentenceInstructions({
            missing,
            avoid,
            vocabulary: vocabulary.map((v) => v.wordHr),
          }),
          prompt: input.prompt,
          format: {
            ...BUILD_SENTENCE_BATCH_FORMAT,
            maxOutputTokens: batchMaxOutputTokens(missing),
          },
          tools: [checkTool],
          maxTurns: MAX_TOOL_TURNS,
          options: { timeoutMs: remaining, maxRetries: 0, signal: AbortSignal.timeout(remaining) },
        });
        modelItems = this.parseBatch(answer);
      } catch (error) {
        if (error instanceof LlmNotConfiguredError) {
          throw new ServiceUnavailableException('LLM is not configured');
        }
        if (error instanceof LlmRequestError) {
          // The first round decides whether there is anything to return.
          if (round === 1) throw new BadGatewayException('LLM request failed');
          break;
        }
        throw error;
      }

      let duplicates = 0;
      for (const item of modelItems) {
        if (accepted.length >= input.amount) break;
        const words = tokenizeBuildSentence(item.sentenceHr);
        const translations = [item.translationRu, item.translationUk, item.translationEn].map((t) =>
          t.trim(),
        );
        if (words.length === 0 || translations.some((t) => t === '')) continue;

        const key = buildSentenceKey(words);
        if (blockedKeys.has(key) || acceptedKeys.has(key)) {
          duplicates += 1;
          rejectedSentences.push(words.join(' '));
          continue;
        }

        const collectionWords = resolveCollectionWords(item, words, vocabularyByKey);
        if (collectionWords === null) continue;

        acceptedKeys.add(key);
        accepted.push({
          words,
          translationRu: translations[0],
          translationUk: translations[1],
          translationEn: translations[2],
          collectionWords,
        });
      }
      lastRoundDuplicates = duplicates;
    }

    const missing = input.amount - accepted.length;
    const duplicates = Math.min(missing, lastRoundDuplicates);
    const items = await this.assignDistractors(accepted, deadline);

    return {
      requested: input.amount,
      items,
      shortfall: { duplicates, invalid: missing - duplicates },
    };
  }

  private async loadVocabulary(collectionIds: string[]): Promise<VocabularyWord[]> {
    const ids = [...new Set(collectionIds)];
    if (ids.length === 0) return [];

    const collections = await this.prisma.dictionaryCollection.findMany({
      where: { id: { in: ids }, isPublic: true },
      select: { id: true, nameEn: true, predefinedWords: { select: { wordHr: true } } },
    });
    if (collections.length !== ids.length) {
      throw new BadRequestException('Unknown dictionary collection');
    }

    // One entry per word (case-insensitive), so the sample holds distinct words.
    const byKey = new Map<string, VocabularyWord>();
    for (const collection of collections) {
      for (const { wordHr } of collection.predefinedWords) {
        const trimmed = wordHr.trim();
        const key = trimmed.toLowerCase();
        if (trimmed && !byKey.has(key)) {
          byKey.set(key, {
            wordHr: trimmed,
            collectionId: collection.id,
            collectionName: collection.nameEn,
          });
        }
      }
    }
    return [...byKey.values()];
  }

  private parseBatch(answer: unknown): ModelItem[] {
    const items = (answer as { items?: unknown }).items;
    if (!Array.isArray(items) || !items.every(isModelItem)) {
      this.logger.warn(`OpenAI answer for ${BUILD_SENTENCE_BATCH_FORMAT.name} has the wrong shape`);
      throw new LlmRequestError('invalid_json');
    }
    return items;
  }

  /**
   * Gives every word of the accepted sentences its distractors: set words
   * first, then LLM suggestions from one `build_sentence_distractors` call per
   * sentence (only for words that need them), then one `distractor_words` call
   * per word still under 5. Calls run in parallel, at most
   * `distractorConcurrency` at a time, bound to the request deadline. A failed
   * or cut call only leaves the word with fewer distractors.
   */
  private async assignDistractors(
    accepted: AcceptedSentence[],
    deadline: number,
  ): Promise<GeneratedBuildSentenceItem[]> {
    if (accepted.length === 0) return [];
    const sets = await this.prisma.distractorSet.findMany();

    const sentences = accepted.map((sentence) => ({
      sentence,
      sentenceHr: sentence.words.join(' '),
      words: sentence.words.map((wordHr, position) => {
        const set = findDistractorSet(sets, wordHr);
        return { wordHr, position, set, suggestions: [] as string[] };
      }),
    }));
    const isShort = (word: (typeof sentences)[number]['words'][number]) =>
      (word.set?.others.length ?? 0) + word.suggestions.length < DISTRACTORS_PER_WORD;

    // One call per sentence for the words its sets do not cover.
    await mapWithConcurrency(sentences, this.limits.distractorConcurrency, async (entry) => {
      const needing = entry.words.filter(isShort);
      if (needing.length === 0) return;
      const answer = await this.distractorCall(
        distractorPrompt(entry.sentenceHr, needing),
        BUILD_SENTENCE_DISTRACTORS_FORMAT,
        deadline,
      );
      const answered = (answer as { words?: unknown } | null)?.words;
      if (answer !== null && !Array.isArray(answered)) {
        this.logger.warn(
          `OpenAI answer for ${BUILD_SENTENCE_DISTRACTORS_FORMAT.name} has the wrong shape`,
        );
        return;
      }
      for (const suggestion of Array.isArray(answered) ? answered : []) {
        const { position, distractors } = (suggestion ?? {}) as Record<string, unknown>;
        const word = needing.find((w) => w.position === position);
        if (!word || !Array.isArray(distractors)) continue;
        word.suggestions.push(
          ...cleanDistractors(word.wordHr, distractors, [
            ...(word.set?.others ?? []),
            ...word.suggestions,
          ]),
        );
      }
    });

    // One extra call per word that is still short.
    const shortWords = sentences.flatMap((entry) =>
      entry.words.filter(isShort).map((word) => ({ entry, word })),
    );
    await mapWithConcurrency(
      shortWords,
      this.limits.distractorConcurrency,
      async ({ entry, word }) => {
        const already = [...(word.set?.others ?? []), ...word.suggestions];
        const answer = await this.distractorCall(
          singleWordDistractorPrompt(entry.sentenceHr, word.wordHr, already),
          LLM_PROXY_FORMATS.distractor_words,
          deadline,
        );
        const answered = (answer as { words?: unknown } | null)?.words;
        if (Array.isArray(answered)) {
          word.suggestions.push(...cleanDistractors(word.wordHr, answered, already));
        }
      },
    );

    return sentences.map(({ sentence, sentenceHr, words }) => ({
      sentenceHr,
      translationRu: sentence.translationRu,
      translationUk: sentence.translationUk,
      translationEn: sentence.translationEn,
      words: words.map((word) => ({
        wordHr: word.wordHr,
        position: word.position,
        ...assignDistractors(word.wordHr, word.set, word.suggestions),
      })),
      collectionWords: sentence.collectionWords,
    }));
  }

  // Returns null when the call fails or there is no time left; LlmService has
  // already logged the failure without upstream details.
  private async distractorCall(
    prompt: string,
    format: StructuredOutputFormat,
    deadline: number,
  ): Promise<unknown> {
    const remaining = deadline - Date.now();
    if (remaining <= 0) return null;
    try {
      return await this.llm.generateJson(prompt, format, {
        timeoutMs: Math.min(this.limits.distractorCallTimeoutMs, remaining),
        maxRetries: 0,
        signal: AbortSignal.timeout(remaining),
      });
    } catch (error) {
      if (error instanceof LlmRequestError || error instanceof LlmNotConfiguredError) return null;
      throw error;
    }
  }
}

/** Runs `fn` for every entry with at most `limit` calls in flight. */
async function mapWithConcurrency<T>(
  entries: T[],
  limit: number,
  fn: (entry: T) => Promise<void>,
): Promise<void> {
  let next = 0;
  const worker = async () => {
    while (next < entries.length) {
      const entry = entries[next];
      next += 1;
      await fn(entry);
    }
  };
  await Promise.all(Array.from({ length: Math.min(Math.max(1, limit), entries.length) }, worker));
}

function isString(value: unknown): value is string {
  return typeof value === 'string';
}

function isModelItem(value: unknown): value is ModelItem {
  if (typeof value !== 'object' || value === null) return false;
  const item = value as Record<string, unknown>;
  return (
    isString(item.sentenceHr) &&
    isString(item.translationRu) &&
    isString(item.translationUk) &&
    isString(item.translationEn) &&
    Array.isArray(item.collectionWords) &&
    item.collectionWords.every(
      (entry) =>
        typeof entry === 'object' &&
        entry !== null &&
        isString((entry as Record<string, unknown>).wordHr) &&
        isString((entry as Record<string, unknown>).usedAs),
    )
  );
}

/**
 * Applies the collection-word rule. Without a vocabulary the model's entries
 * are ignored. With one, the item needs at least one entry, and every entry
 * must name a sampled word (`wordHr`, case-insensitive) and a word of the
 * sentence (`usedAs`, case-insensitive), which allows inflected forms.
 * @returns The resolved entries, or null when the item breaks the rule
 */
function resolveCollectionWords(
  item: ModelItem,
  words: string[],
  vocabularyByKey: Map<string, VocabularyWord>,
): GeneratedCollectionWord[] | null {
  if (vocabularyByKey.size === 0) return [];
  if (item.collectionWords.length === 0) return null;

  const wordsByKey = new Map(words.map((w) => [w.toLowerCase(), w]));
  const resolved: GeneratedCollectionWord[] = [];
  const seen = new Set<string>();
  for (const entry of item.collectionWords) {
    const vocabularyWord = vocabularyByKey.get(entry.wordHr.trim().toLowerCase());
    const usedAsKey = tokenizeBuildSentence(entry.usedAs).join(' ').toLowerCase();
    const usedAs = wordsByKey.get(usedAsKey);
    if (!vocabularyWord || usedAs === undefined) return null;

    const key = `${vocabularyWord.wordHr.toLowerCase()}\u0000${usedAs.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    resolved.push({
      wordHr: vocabularyWord.wordHr,
      usedAs,
      collectionId: vocabularyWord.collectionId,
      collectionName: vocabularyWord.collectionName,
    });
  }
  return resolved;
}
