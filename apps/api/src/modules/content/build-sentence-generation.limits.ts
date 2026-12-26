import { ValueProvider } from '@nestjs/common';

/** Injection token of the Build a Sentence generation limits. */
export const BUILD_SENTENCE_GENERATION_LIMITS = Symbol('BUILD_SENTENCE_GENERATION_LIMITS');

/** Time, size and concurrency limits of one generate request. */
export interface BuildSentenceGenerationLimits {
  /** The whole request must end within this time (below the 60 s ALB idle timeout). */
  deadlineMs: number;
  /** Time kept free for the distractor phase: sentence rounds end by `deadline − reserve`. */
  distractorReserveMs: number;
  /** Rounds 2 and 3 start only with at least this much sentence time left. */
  minRoundMs: number;
  /** Timeout of one distractor call, cut further by the deadline. */
  distractorCallTimeoutMs: number;
  /** Sentence rounds per request: the initial one plus the extra ones. */
  maxRounds: number;
  /** Collection words sent to the model at most; more are sampled at random. */
  maxCollectionWords: number;
  /** Distractor calls running at the same time at most. */
  distractorConcurrency: number;
}

export const DEFAULT_BUILD_SENTENCE_GENERATION_LIMITS: BuildSentenceGenerationLimits = {
  deadlineMs: 50_000,
  distractorReserveMs: 10_000,
  minRoundMs: 12_000,
  distractorCallTimeoutMs: 15_000,
  maxRounds: 3,
  maxCollectionWords: 300,
  distractorConcurrency: 10,
};

export const buildSentenceGenerationLimitsProvider: ValueProvider<BuildSentenceGenerationLimits> = {
  provide: BUILD_SENTENCE_GENERATION_LIMITS,
  useValue: DEFAULT_BUILD_SENTENCE_GENERATION_LIMITS,
};
