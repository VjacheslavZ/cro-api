export enum UserRole {
  STUDENT = 'STUDENT',
  ADMIN = 'ADMIN',
}

export enum NativeLanguage {
  RU = 'RU',
  UK = 'UK',
  EN = 'EN',
}

export enum Theme {
  SYSTEM = 'SYSTEM',
  LIGHT = 'LIGHT',
  DARK = 'DARK',
}

export enum ExerciseType {
  TYPE_THE_ANSWER = 'TYPE_THE_ANSWER',
  FLASHCARDS = 'FLASHCARDS',
  FILL_IN_BLANK = 'FILL_IN_BLANK',
  BUILD_SENTENCE = 'BUILD_SENTENCE',
}

export enum SessionStatus {
  IN_PROGRESS = 'IN_PROGRESS',
  COMPLETED = 'COMPLETED',
  ABANDONED = 'ABANDONED',
}

export enum SubscriptionStatus {
  TRIALING = 'TRIALING',
  ACTIVE = 'ACTIVE',
  PAST_DUE = 'PAST_DUE',
  CANCELED = 'CANCELED',
  EXPIRED = 'EXPIRED',
}

export enum Platform {
  STRIPE = 'STRIPE',
  APP_STORE = 'APP_STORE',
  GOOGLE_PLAY = 'GOOGLE_PLAY',
}

export enum Currency {
  EUR = 'EUR',
  USD = 'USD',
}

export interface UserProfile {
  id: string;
  email: string;
  name: string;
  avatarUrl: string | null;
  role: UserRole;
  nativeLanguage: NativeLanguage | null;
  theme: Theme;
  xpTotal: number;
  currentStreak: number;
}

export interface ExerciseTopic {
  id: string;
  nameHr: string;
  nameRu: string;
  nameUk: string;
  nameEn: string;
  sortOrder: number;
  isActive: boolean;
  exerciseTypes: ExerciseType[];
  rulesHtmlHr: string | null;
  rulesHtmlRu: string | null;
  rulesHtmlUk: string | null;
  rulesHtmlEn: string | null;
}

export interface TypeTheAnswerItem {
  id: string;
  topicId: string;
  baseForm: string;
  answer: string;
  translationRu: string;
  translationUk: string;
  translationEn: string;
  sortOrder: number;
}

export interface FlashcardItem {
  id: string;
  topicId: string;
  frontText: string;
  translationRu: string;
  translationUk: string;
  translationEn: string;
  sortOrder: number;
}

export interface FillInBlankItem {
  id: string;
  topicId: string;
  sentenceHr: string;
  blankAnswer: string;
  translationRu: string;
  translationUk: string;
  translationEn: string;
  sortOrder: number;
}

export interface BuildSentenceWordOption {
  id: string;
  wordHr: string;
  position: number;
  options: string[];
}

export interface BuildSentenceItem {
  id: string;
  topicId: string;
  translationRu: string;
  translationUk: string;
  translationEn: string;
  sortOrder: number;
  words: BuildSentenceWordOption[];
}

export type ExerciseItem =
  | ({ type: ExerciseType.TYPE_THE_ANSWER } & TypeTheAnswerItem)
  | ({ type: ExerciseType.FLASHCARDS } & FlashcardItem)
  | ({ type: ExerciseType.FILL_IN_BLANK } & FillInBlankItem)
  | ({ type: ExerciseType.BUILD_SENTENCE } & BuildSentenceItem);

export interface CreateSessionRequest {
  topicId: string;
  exerciseType: ExerciseType;
}

export interface SessionResponse {
  id: string;
  exerciseType: ExerciseType;
  topicId: string;
  status: SessionStatus;
  items: ExerciseItem[];
  totalQuestions: number;
  rulesHtmlHr: string | null;
  rulesHtmlRu: string | null;
  rulesHtmlUk: string | null;
  rulesHtmlEn: string | null;
}

export interface FinishSessionRequest {
  answers: {
    itemId: string;
    givenAnswer: string;
    isCorrect: boolean;
  }[];
}

export interface FinishSessionResponse {
  sessionId: string;
  correctAnswers: number;
  totalQuestions: number;
  xpEarned: number;
  newXpTotal: number;
  currentStreak: number;
  longestStreak: number;
}

export interface ResetCycleRequest {
  topicId: string;
  exerciseType: ExerciseType;
}

/**
 * A student's progress through the current cycle of one exercise type in a grammar topic.
 * Returned inside {@link TopicProgress} by `GET /exercises/progress` and `GET /exercises/progress/:topicId`.
 */
export interface ExerciseTypeProgress {
  exerciseType: ExerciseType;
  /** Items seen in the current cycle that still exist in this topic. */
  done: number;
  /** Items of this type that exist in the topic now. */
  total: number;
  /** `floor(done * 100 / total)`; 0 when `total` is 0. */
  percent: number;
}

/**
 * A student's progress through the current cycle of a grammar topic, aggregated over
 * its enabled exercise types that have at least one item (weighted by items).
 */
export interface TopicProgress {
  topicId: string;
  /** Sum of `done` over enabled types with `total > 0`. */
  done: number;
  /** Sum of `total` over enabled types with `total > 0`; 0 means "show no progress". */
  total: number;
  /** `floor(done * 100 / total)`; 0 when `total` is 0. */
  percent: number;
  /** Every enabled type, including ones with `total = 0`. Disabled types are absent. */
  exerciseTypes: ExerciseTypeProgress[];
}

export interface GamificationStats {
  xpTotal: number;
  currentStreak: number;
  longestStreak: number;
  lastPracticeDate?: string | null;
}

// --- Dictionary types ---

export type VocabularyExerciseType =
  'word-to-translate' | 'translate-to-word' | 'letter-pick' | 'matching';

export interface DictionaryWord {
  id: string;
  wordHr: string;
  translation: string;
  translationLanguage: NativeLanguage;
  collectionId: string | null;
  collectionName: string | null;
  progressPercent: number;
  wordToTranslatePercent: number;
  translateToWordPercent: number;
  letterPickPercent: number;
  matchingPercent: number;
  isLearned: boolean;
  createdAt: string;
}

export interface DictionaryCollection {
  id: string;
  name: string;
  description: string | null;
  isPublic: boolean;
  sortOrder: number;
  wordCount?: number;
  predefinedWordCount?: number;
  type: 'predefined' | 'personal';
}

export interface PredefinedDictionaryWord {
  id: string;
  collectionId: string;
  wordHr: string;
  translationRu: string;
  translationUk: string;
  translationEn: string;
  sortOrder: number;
}

export interface AddSetRequest {
  wordIds?: string[];
}

export interface AddSetResponse {
  addedCount: number;
  skippedCount: number;
}

export interface TranslationSuggestion {
  translation: string;
  count: number;
}

export interface PaginatedResponse<T> {
  items: T[];
  nextCursor: string | null;
  total: number;
}

export interface DictionaryPracticeItem {
  wordId: string;
  wordHr: string;
  translation: string;
}

export interface DictionaryPracticeSessionResponse {
  sessionId: string;
  items: DictionaryPracticeItem[];
  totalQuestions: number;
}

/**
 * A started Speed Quiz: the session plus translations to build wrong options from.
 * Used by: API Speed Quiz start, web Speed Quiz.
 */
export interface SpeedQuizSessionResponse extends DictionaryPracticeSessionResponse {
  cycleExhausted: false;
  /** Different translations of the student's learned words, passed ones included. */
  distractorPool: string[];
}

/**
 * Every learned word is passed in the current cycle, so no session was created.
 * Used by: API Speed Quiz start, web Speed Quiz reset dialog.
 */
export interface SpeedQuizCycleExhaustedResponse {
  cycleExhausted: true;
}

/** Result of starting a Speed Quiz, discriminated by `cycleExhausted`. */
export type StartSpeedQuizResponse = SpeedQuizSessionResponse | SpeedQuizCycleExhaustedResponse;

/**
 * State of one answered word after a finished practice session.
 * Used by: API practice finish, web Learn Words results.
 */
export interface PracticeWordProgress extends DictionaryPracticeItem {
  /** Rounded average of the four exercise percents, as in My Dictionary. */
  progressPercent: number;
  /** All four exercise percents are 100; a `progressPercent` of 100 alone does not mean that. */
  isLearned: boolean;
}

/**
 * Result of a finished practice session.
 * Used by: API practice finish, web Learn Words, practice modes and Speed Quiz.
 */
export interface FinishDictionaryPracticeResponse {
  sessionId: string;
  correctAnswers: number;
  totalQuestions: number;
  xpEarned: number;
  newXpTotal: number;
  currentStreak: number;
  longestStreak: number;
  /** The student's own answered words. Absent for Speed Quiz or when it could not be read. */
  wordProgress?: PracticeWordProgress[];
}

export interface SpeedQuizOutcome {
  wordId: string;
  progressTarget: 0 | 100;
}

export interface StartDictionaryPracticeRequest {
  collectionId?: string;
  count?: number;
  wordIds?: string[];
  exerciseType?: VocabularyExerciseType;
  filter?: 'newest' | 'oldest' | 'progress';
  learnedOnly?: boolean;
}

export interface FinishDictionaryPracticeRequest {
  answers: { wordId: string; givenAnswer: string; isCorrect: boolean }[];
  exerciseType?: VocabularyExerciseType;
  speedQuizOutcomes?: SpeedQuizOutcome[];
}

// --- Dictionary Revision (FSRS-6) types ---

export enum FsrsRating {
  AGAIN = 1,
  HARD = 2,
  GOOD = 3,
  EASY = 4,
}

/** Predicted interval in whole days for each rating, formatted client-side (i18n pluralization). */
export interface DictionaryReviewInterval {
  again: number;
  hard: number;
  good: number;
  easy: number;
}

export interface DictionaryReviewItem {
  wordId: string;
  wordHr: string;
  translation: string;
  intervals: DictionaryReviewInterval;
}

export interface DictionaryReviewSessionResponse {
  sessionId: string;
  items: DictionaryReviewItem[];
  totalQuestions: number;
}

export interface StartDictionaryReviewRequest {
  count?: number;
}

export interface FinishDictionaryReviewRequest {
  answers: { wordId: string; rating: FsrsRating }[];
}

export interface FinishDictionaryReviewResponse {
  sessionId: string;
  correctAnswers: number;
  totalQuestions: number;
  xpEarned: number;
  newXpTotal: number;
  currentStreak: number;
  longestStreak: number;
}

export interface DictionaryReviewDueCountResponse {
  dueCount: number;
}

// --- Lesson types ---

export enum LessonItemType {
  EXERCISE_TOPIC = 'EXERCISE_TOPIC',
  DICTIONARY_COLLECTION = 'DICTIONARY_COLLECTION',
}

export interface LessonItem {
  id: string;
  lessonId: string;
  itemType: LessonItemType;
  itemId: string;
  itemName: string;
  sortOrder: number;
}

export interface Lesson {
  id: string;
  titleHr: string;
  titleRu: string;
  titleUk: string;
  titleEn: string;
  descriptionHr: string | null;
  descriptionRu: string | null;
  descriptionUk: string | null;
  descriptionEn: string | null;
  sortOrder: number;
  isActive: boolean;
  items: LessonItem[];
  createdAt: string;
}
