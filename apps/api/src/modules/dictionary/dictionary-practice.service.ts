/**
 * @module DictionaryPracticeService
 * @description Starts and finishes dictionary practice sessions: Learn Words, the four practice
 * modes and Speed Quiz. Speed Quiz runs in cycles: a word answered correctly in a finished quiz
 * is not served again until the student resets the cycle.
 * @usedBy DictionaryController
 */
import { ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import {
  DICTIONARY_PRACTICE_ITEMS,
  FinishDictionaryPracticeResponse,
  PracticeWordProgress,
  SessionStatus,
  SPEED_QUIZ_NOT_ENOUGH_WORDS,
  StartSpeedQuizResponse,
} from '@cro/shared';

import { PrismaService } from '../../prisma/prisma.service';
import { GamificationService } from '../gamification/gamification.service';
import { DictionaryReviewService } from './dictionary-review.service';
import { StartPracticeDto } from './dto/start-practice.dto';
import { FinishPracticeDto } from './dto/finish-practice.dto';
import { buildDistractorPool, pickQuizWords, SPEED_QUIZ_MIN_LEARNED_WORDS } from './speed-quiz';
import { summarizeWordProgress, WORD_PERCENTS_SELECT } from './word-progress';

type ProgressColumn =
  'wordToTranslatePercent' | 'translateToWordPercent' | 'letterPickPercent' | 'matchingPercent';

function getProgressColumn(exerciseType: string): ProgressColumn {
  const map: Record<string, ProgressColumn> = {
    'word-to-translate': 'wordToTranslatePercent',
    'translate-to-word': 'translateToWordPercent',
    'letter-pick': 'letterPickPercent',
    matching: 'matchingPercent',
  };
  return map[exerciseType];
}

/** Words with a correct answer on the first try or the retry, except those reset to 0. */
function getPassedWordIds({ answers, speedQuizOutcomes }: FinishPracticeDto): string[] {
  // `??` and not a default value: @IsOptional() also lets null through
  const failed = new Set(
    (speedQuizOutcomes ?? []).filter((o) => o.progressTarget === 0).map((o) => o.wordId),
  );
  const passed = answers.filter((a) => a.isCorrect && !failed.has(a.wordId)).map((a) => a.wordId);
  return [...new Set(passed)];
}

@Injectable()
export class DictionaryPracticeService {
  private readonly logger = new Logger(DictionaryPracticeService.name);

  constructor(
    private prisma: PrismaService,
    private gamificationService: GamificationService,
    private reviewService: DictionaryReviewService,
  ) {}

  /**
   * Starts a Learn Words session (`dto.wordIds`) or a practice mode session.
   * @param userId - The authenticated user's ID
   * @param dto - StartPracticeDto with the collection, count, exercise type, filter or word ids
   * @returns The session id, its words and their number
   * @throws NotFoundException when no word is available
   */
  async startSession(userId: string, dto: StartPracticeDto) {
    const count = dto.count ?? DICTIONARY_PRACTICE_ITEMS;

    // When wordIds are provided, use them all directly (Learn Words flow).
    // No progress filter — the user explicitly chose these words, so all must appear in every step.
    if (dto.wordIds && dto.wordIds.length > 0) {
      const words = await this.prisma.userDictionaryWord.findMany({
        where: { id: { in: dto.wordIds }, userId },
      });

      if (words.length === 0) {
        throw new NotFoundException('No words available for practice');
      }

      const session = await this.prisma.dictionaryPracticeSession.create({
        data: { userId, totalQuestions: words.length },
      });

      return {
        sessionId: session.id,
        items: words.map((w) => ({
          wordId: w.id,
          wordHr: w.wordHr,
          translation: w.translation,
        })),
        totalQuestions: words.length,
      };
    }

    const words = await this.prisma.userDictionaryWord.findMany({
      where: {
        userId,
        ...(dto.collectionId ? { collectionId: dto.collectionId } : {}),
        NOT: {
          progress: {
            wordToTranslatePercent: 100,
            translateToWordPercent: 100,
            letterPickPercent: 100,
            matchingPercent: 100,
          },
        },
      },
      include: {
        progress: {
          select: {
            totalAttempts: true,
            correctAttempts: true,
            wordToTranslatePercent: true,
            translateToWordPercent: true,
            letterPickPercent: true,
            matchingPercent: true,
          },
        },
      },
    });

    if (words.length === 0) {
      throw new NotFoundException('No words available for practice');
    }

    let sorted = [...words];

    if (dto.filter === 'newest') {
      sorted.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    } else if (dto.filter === 'oldest') {
      sorted.sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
    } else if (dto.filter === 'progress') {
      sorted.sort((a, b) => {
        const avgA = a.progress
          ? (a.progress.wordToTranslatePercent +
              a.progress.translateToWordPercent +
              a.progress.letterPickPercent +
              a.progress.matchingPercent) /
            4
          : 0;
        const avgB = b.progress
          ? (b.progress.wordToTranslatePercent +
              b.progress.translateToWordPercent +
              b.progress.letterPickPercent +
              b.progress.matchingPercent) /
            4
          : 0;
        return avgA - avgB;
      });
    } else {
      // Default: words that still need this exercise type first, then least-known first
      const column = dto.exerciseType ? getProgressColumn(dto.exerciseType) : null;
      const isTypeDone = (word: (typeof words)[number]) =>
        column && word.progress?.[column] === 100 ? 1 : 0;

      sorted.sort((a, b) => {
        const doneDiff = isTypeDone(a) - isTypeDone(b);
        if (doneDiff !== 0) return doneDiff;

        const ratioA =
          a.progress && a.progress.totalAttempts > 0
            ? a.progress.correctAttempts / a.progress.totalAttempts
            : -1;
        const ratioB =
          b.progress && b.progress.totalAttempts > 0
            ? b.progress.correctAttempts / b.progress.totalAttempts
            : -1;
        return ratioA - ratioB;
      });
    }

    const selectedWords = sorted.slice(0, count);

    const session = await this.prisma.dictionaryPracticeSession.create({
      data: { userId, totalQuestions: selectedWords.length },
    });

    return {
      sessionId: session.id,
      items: selectedWords.map((w) => ({
        wordId: w.id,
        wordHr: w.wordHr,
        translation: w.translation,
      })),
      totalQuestions: selectedWords.length,
    };
  }

  /**
   * Starts a Speed Quiz with random learned words not passed in the current cycle.
   * @param userId - The authenticated user's ID
   * @returns The session with its words and a pool of wrong options, or only
   *   `cycleExhausted: true`, without a session, when every learned word is passed
   * @throws NotFoundException with `code: SPEED_QUIZ_NOT_ENOUGH_WORDS` when the student has too
   *   few learned words in total, passed or not
   */
  async startSpeedQuiz(userId: string): Promise<StartSpeedQuizResponse> {
    const learnedWords = await this.prisma.userDictionaryWord.findMany({
      where: {
        userId,
        progress: {
          wordToTranslatePercent: 100,
          translateToWordPercent: 100,
          letterPickPercent: 100,
          matchingPercent: 100,
        },
      },
      select: {
        id: true,
        wordHr: true,
        translation: true,
        progress: { select: { speedQuizPassed: true } },
      },
    });

    if (learnedWords.length < SPEED_QUIZ_MIN_LEARNED_WORDS) {
      throw new NotFoundException({
        statusCode: 404,
        error: 'Not Found',
        message: 'Not enough learned words',
        code: SPEED_QUIZ_NOT_ENOUGH_WORDS,
      });
    }

    const unpassed = learnedWords.filter((w) => !w.progress?.speedQuizPassed);
    if (unpassed.length === 0) return { cycleExhausted: true };

    const words = pickQuizWords(unpassed);
    const session = await this.prisma.dictionaryPracticeSession.create({
      data: { userId, totalQuestions: words.length, isSpeedQuiz: true },
    });

    return {
      cycleExhausted: false,
      sessionId: session.id,
      items: words.map((w) => ({
        wordId: w.id,
        wordHr: w.wordHr,
        translation: w.translation,
      })),
      totalQuestions: words.length,
      distractorPool: buildDistractorPool(learnedWords),
    };
  }

  /**
   * Finishes a practice session: saves the answers, updates word progress, awards XP and, for a
   * Speed Quiz, marks the words answered correctly as passed in the current cycle.
   * @param userId - The authenticated user's ID
   * @param sessionId - The session to finish
   * @param dto - FinishPracticeDto with the answers, exercise type and Speed Quiz outcomes
   * @returns The session result with the earned XP and the current streak. With an exercise type
   *   it also has `wordProgress`, the state of the student's own answered words after this
   *   session, unless that could not be read
   * @throws NotFoundException for an unknown session, ForbiddenException for another user's or an
   *   already completed session
   */
  async finishSession(
    userId: string,
    sessionId: string,
    dto: FinishPracticeDto,
  ): Promise<FinishDictionaryPracticeResponse> {
    const { answers, exerciseType } = dto;

    const session = await this.prisma.dictionaryPracticeSession.findUnique({
      where: { id: sessionId },
    });

    if (!session) throw new NotFoundException('Session not found');
    if (session.userId !== userId) throw new ForbiddenException();
    if (session.status !== SessionStatus.IN_PROGRESS) {
      throw new ForbiddenException('Session already completed');
    }

    const correctAnswers = answers.filter((a) => a.isCorrect).length;

    // Save answers
    await this.prisma.dictionaryPracticeAnswer.createMany({
      data: answers.map((a) => ({
        sessionId,
        wordId: a.wordId,
        givenAnswer: a.givenAnswer,
        isCorrect: a.isCorrect,
      })),
    });

    // One correct answer completes the exercise type for the word; an incorrect answer
    // leaves its progress unchanged. Speed Quiz sends no exerciseType, so it only counts attempts.
    const column = exerciseType ? getProgressColumn(exerciseType) : null;

    for (const answer of answers) {
      const progress = {
        ...(column && answer.isCorrect ? { [column]: 100 } : {}),
        lastPracticedAt: new Date(),
      };

      await this.prisma.dictionaryWordProgress.upsert({
        where: { wordId: answer.wordId },
        create: {
          userId,
          wordId: answer.wordId,
          totalAttempts: 1,
          correctAttempts: answer.isCorrect ? 1 : 0,
          ...progress,
        },
        update: {
          totalAttempts: { increment: 1 },
          ...(answer.isCorrect ? { correctAttempts: { increment: 1 } } : {}),
          ...progress,
        },
      });

      if (column) await this.reviewService.seedIfLearned(userId, answer.wordId);
    }

    // Speed Quiz: apply final progress targets (only words that failed twice send progressTarget: 0)
    if (dto.speedQuizOutcomes?.length) {
      for (const { wordId, progressTarget } of dto.speedQuizOutcomes) {
        await this.prisma.dictionaryWordProgress.upsert({
          where: { wordId },
          create: {
            userId,
            wordId,
            wordToTranslatePercent: progressTarget,
            translateToWordPercent: progressTarget,
            letterPickPercent: progressTarget,
            matchingPercent: progressTarget,
            lastPracticedAt: new Date(),
          },
          update: {
            wordToTranslatePercent: progressTarget,
            translateToWordPercent: progressTarget,
            letterPickPercent: progressTarget,
            matchingPercent: progressTarget,
            lastPracticedAt: new Date(),
          },
        });
      }
    }

    // Award XP and update streak
    const gamification = await this.gamificationService.awardXpAndUpdateStreak(
      userId,
      correctAnswers,
    );

    // Only the server sets isSpeedQuiz, so the request cannot choose to mark words as passed
    const passedWordIds = session.isSpeedQuiz ? getPassedWordIds(dto) : [];

    // Complete the session and mark its passed words together: an unfinished quiz passes nothing
    await this.prisma.$transaction([
      ...(passedWordIds.length > 0
        ? [
            this.prisma.dictionaryWordProgress.updateMany({
              // Checked through the word: the upsert above can create a progress row with the
              // caller's userId for another student's word
              where: { wordId: { in: passedWordIds }, word: { userId } },
              data: { speedQuizPassed: true },
            }),
          ]
        : []),
      this.prisma.dictionaryPracticeSession.update({
        where: { id: sessionId },
        data: {
          status: SessionStatus.COMPLETED,
          correctAnswers,
          xpEarned: gamification.xpEarned,
          completedAt: new Date(),
        },
      }),
    ]);

    const wordProgress = exerciseType
      ? await this.readWordProgress(
          userId,
          sessionId,
          answers.map((a) => a.wordId),
        )
      : undefined;

    return {
      sessionId,
      correctAnswers,
      totalQuestions: session.totalQuestions,
      xpEarned: gamification.xpEarned,
      newXpTotal: gamification.xpTotal,
      currentStreak: gamification.currentStreak,
      longestStreak: gamification.longestStreak,
      ...(wordProgress ? { wordProgress } : {}),
    };
  }

  /**
   * Reads the current state of the answered words in one query. A failure is only logged: the
   * session is already saved, so it must not turn the finish into an error.
   */
  private async readWordProgress(
    userId: string,
    sessionId: string,
    wordIds: string[],
  ): Promise<PracticeWordProgress[] | undefined> {
    try {
      const words = await this.prisma.userDictionaryWord.findMany({
        // The owner of the word, not of its progress row: the answer upsert can create a row with
        // the caller's userId for another student's word
        where: { id: { in: [...new Set(wordIds)] }, userId },
        select: {
          id: true,
          wordHr: true,
          translation: true,
          progress: { select: WORD_PERCENTS_SELECT },
        },
      });

      return words.map((word) => {
        const { progressPercent, isLearned } = summarizeWordProgress(word.progress);
        return {
          wordId: word.id,
          wordHr: word.wordHr,
          translation: word.translation,
          progressPercent,
          isLearned,
        };
      });
    } catch (error) {
      const reason = error instanceof Error ? error.name : 'unknown error';
      this.logger.warn(`Word progress of finished session ${sessionId} was not read: ${reason}`);
      return undefined;
    }
  }

  /**
   * Starts a new Speed Quiz cycle: every word of the student becomes unpassed. Percents,
   * attempts, review cards, XP and streak do not change.
   * @param userId - The authenticated user's ID
   */
  async resetSpeedQuizCycle(userId: string): Promise<void> {
    await this.prisma.dictionaryWordProgress.updateMany({
      where: { word: { userId }, speedQuizPassed: true },
      data: { speedQuizPassed: false },
    });
  }
}
