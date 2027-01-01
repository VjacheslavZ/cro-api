# cro-api — NestJS Backend

## Database Schema (PostgreSQL + Prisma)

### Key Entities

```
User
  id, email, name, avatarUrl, role (STUDENT|ADMIN)
  nativeLanguage (RU|UK|EN)
  theme (SYSTEM|LIGHT|DARK, default SYSTEM) — web colour scheme preference
  passwordHash, googleId, appleId, emailVerified
  xpTotal, currentStreak, longestStreak, lastPracticeDate
  expoPushToken
  isBlocked
  createdAt, updatedAt

Session / Account / Verification  <- managed by better-auth (student sessions, OAuth accounts, email verification)

SubscriptionPlan             <- configured via admin panel
  name, intervalMonths (1|12)
  priceEur, priceUsd
  stripePriceIdEur, stripePriceIdUsd
  rcProductIdIos, rcProductIdAndroid

Subscription
  userId (1:1 with User)
  planId, platform (STRIPE|APP_STORE|GOOGLE_PLAY)
  status (TRIALING|ACTIVE|PAST_DUE|CANCELED|EXPIRED)
  currency (EUR|USD)
  trialStartedAt, trialEndsAt
  currentPeriodStart, currentPeriodEnd
  stripeCustomerId, stripeSubscriptionId
  rcOriginalAppUserId
  createdAt, updatedAt

WebhookEvent                 <- idempotent processing
  source ("stripe"|"revenuecat")
  externalEventId @unique    <- idempotency key
  payload (Json)

ExerciseTopic                <- flat top-level entity (replaces Category + WordSet)
  nameHr, nameRu, nameUk, nameEn
  sortOrder, isActive
  rulesHtml (Text, nullable) <- rich-text HTML rules for the exercise topic
  createdAt, updatedAt

ExerciseTopicType            <- which exercise types are enabled for a topic
  topicId + exerciseType @unique (@@unique)
  cascade delete from ExerciseTopic

TypeTheAnswerItem            <- items for "Type the Answer" exercise
  topicId
  baseForm, answer
  translationRu, translationUk, translationEn
  sortOrder

FlashcardItem                <- items for flashcard exercise
  topicId
  frontText
  translationRu, translationUk, translationEn
  sortOrder

FillInBlankItem              <- items for fill-in-the-blank exercise
  topicId
  sentenceHr                 <- sentence with {{BLANK}} placeholder
  blankAnswer
  translationRu, translationUk, translationEn
  sortOrder

UserExerciseProgress
  userId + exerciseType + itemId @unique
  topicId                    <- for filtering by topic
  itemId (String)            <- generic ID, no FK (polymorphic across item tables)
  seenInCurrentCycle (Boolean)
  cycleNumber
  totalAttempts, correctAttempts
  lastSeenAt, lastCorrectAt

ExerciseSession
  userId, exerciseType, topicId
  status (IN_PROGRESS|COMPLETED|ABANDONED)
  totalQuestions, correctAnswers, xpEarned
  createdAt, completedAt

SessionAnswer
  sessionId, itemId (String, no FK), givenAnswer, isCorrect

StreakLog
  userId + date @unique   <- one record per day
  xpEarned

Admin
  id, email, passwordHash
  createdAt, updatedAt

DictionaryCollection
  id, name, description (nullable)
  createdByAdminId (nullable), createdByUserId (nullable)
  isPublic (Boolean, default false) <- true = admin-created, visible to all
  sortOrder, createdAt, updatedAt

PredefinedDictionaryWord          <- admin-defined template words for a collection
  id, collectionId (FK to DictionaryCollection, onDelete: Cascade)
  wordHr, translationRu, translationUk, translationEn
  sortOrder
  @@unique([collectionId, wordHr])

UserDictionaryWord
  userId, wordHr, translation
  translationLanguage (RU|UK|EN)   <- derived from user's nativeLanguage on write
  collectionId (nullable FK to DictionaryCollection, onDelete: SetNull)
  @@unique([userId, wordHr])
  @@index([wordHr, translationLanguage]) <- for shared translation pool queries

DictionaryWordProgress
  userId, wordId (unique FK to UserDictionaryWord, onDelete: Cascade)
  totalAttempts, correctAttempts
  lastPracticedAt
  speedQuizPassed (Boolean)     <- passed in the current Speed Quiz cycle
  @@unique([userId, wordId])

DictionaryPracticeSession
  userId, status (IN_PROGRESS|COMPLETED|ABANDONED)
  totalQuestions, correctAnswers, xpEarned
  isSpeedQuiz (Boolean)         <- set by the server at start, never by the client
  createdAt, completedAt

DictionaryPracticeAnswer
  sessionId, wordId, givenAnswer, isCorrect

DictionaryWordReview            <- FSRS-6 spaced-repetition card, seeded when a word becomes fully learned
  userId, wordId (unique FK to UserDictionaryWord, onDelete: Cascade)
  due, stability, difficulty, elapsedDays, scheduledDays, reps, lapses
  state (FsrsCardState: NEW|LEARNING|REVIEW|RELEARNING)
  lastReview (nullable)
  @@unique([userId, wordId]) <- via unique wordId
  @@index([userId, due])    <- for fetching due cards

DictionaryReviewSession
  userId, status (IN_PROGRESS|COMPLETED|ABANDONED)
  totalQuestions, correctAnswers, xpEarned
  createdAt, completedAt

DictionaryReviewAnswer
  sessionId, wordId, rating (1=Again 2=Hard 3=Good 4=Easy)

Lesson
  id, title, description (nullable), sortOrder, isActive
  createdAt, updatedAt

LessonItem
  id, lessonId (FK to Lesson, onDelete: Cascade)
  itemType (EXERCISE_TOPIC | DICTIONARY_COLLECTION)
  itemId (String, no FK — polymorphic)
  sortOrder
```

---

## NestJS Modules

> **Doc/code drift (flagged 2026-08-13, test coverage PRD phase 8):** `SubscriptionsModule`, `PaymentsModule`, `RevenueCatModule`, `NotificationsModule`, and `AnalyticsModule` below are not implemented — there is no corresponding directory under `src/modules/`. Only `admin`, `admin-auth`, `auth`, `content`, `dictionary`, `exercises`, `gamification`, `lessons`, `progress`, `users` exist in code today. Not resolved here — this note only records the gap; see `docs/prd-test-coverage-plan.md`.

| Module                | Responsibility                                                 |
| --------------------- | -------------------------------------------------------------- |
| `AuthModule`          | better-auth (students: Google OAuth2 + email/password, session cookies, 30-day expiry); separate `AdminAuthModule` for admins (email/password + bcrypt, JWT access 15m + refresh 30d in Redis) |
| `UsersModule`         | profile, language, push token, account deletion (GDPR)         |
| `ContentModule`       | CRUD for topics + per-type exercise items (write — admin only) |
| `ExercisesModule`     | sessions, results processing                                   |
| `ProgressModule`      | `UserExerciseProgress`, item cycle logic                       |
| `SubscriptionsModule` | subscription status, plan list with currency                   |
| `PaymentsModule`      | Stripe Checkout, Customer Portal, webhook                      |
| `RevenueCatModule`    | RevenueCat webhook (HMAC verification)                         |
| `GamificationModule`  | XP, streak, StreakLog                                          |
| `NotificationsModule` | BullMQ producer/consumer for Expo push                         |
| `AnalyticsModule`     | aggregations for admin (registrations, subscriptions)          |
| `AdminModule`         | `AdminGuard` + admin-only endpoints, admin user management (add new admins) |
| `DictionaryModule`    | personal dictionary CRUD, collections (user + admin), predefined word sets, bulk add-set, shared translation suggestions, practice sessions (Type the Answer) |
| `LessonsModule`       | admin CRUD for lessons + lesson items (topics/collections); public read for active lessons |

---

## Key API Endpoints

### Auth

Handled by `better-auth`, mounted directly on Express at `/api/auth/*` (bypasses Nest's global pipes/guards — see `apps/api/src/main.ts` + `apps/api/src/auth.ts`). Session cookie based; protected Nest routes use `BetterAuthGuard`.

```
POST /api/auth/sign-in/social       # Google OAuth2
POST /api/auth/sign-in/email        # email/password
POST /api/auth/sign-up/email
GET  /api/auth/session
POST /api/auth/sign-out
```

### Admin Auth

```
POST /admin/auth/login
POST /admin/auth/refresh
POST /admin/auth/logout
```

### Users

```
GET    /users/me
PATCH  /users/me            body: { name?, nativeLanguage?, theme? }
DELETE /users/me
```

### Content (public read)

```
GET /content/topics                          # list active topics with exercise types
GET /content/topics/:id                      # single topic with exercise types
GET /content/topics/:topicId/items/:exerciseType  # items for a specific exercise type
```

### Exercises (protected by SubscriptionGuard)

```
POST /exercises/sessions              # create session, get items + correct answers
POST /exercises/sessions/:id/finish  # submit results, award XP
GET  /exercises/sessions/:id         # get session data (includes correct answers)
POST /exercises/cycle-reset          # { topicId, exerciseType } start a new cycle
GET  /exercises/progress             # TopicProgress[] for every active topic (sortOrder), current user only
GET  /exercises/progress/:topicId    # TopicProgress for one active topic; 404 unknown/inactive/malformed id
```

`TopicProgress` (`@cro/shared`) is `{ topicId, done, total, percent, exerciseTypes: [{ exerciseType, done, total, percent }] }`. `exerciseTypes` lists every enabled type (including ones with 0 items); the topic figures sum only enabled types with total > 0, and `percent = floor(done * 100 / total)` (0 when total is 0). Both progress routes need a student session (`BetterAuthGuard`, 401 otherwise), take the user from the session only, and are not cached on the server (per user; the shared `content:topics` cache never holds progress).

**Session resume strategy**: If the app closes mid-session, the session is restarted from scratch. No partial progress is persisted server-side. The `GET /exercises/sessions/:id` endpoint returns session metadata and correct answers, but not prior user responses. Abandoned sessions (status = `IN_PROGRESS` with no activity) can be cleaned up via a scheduled job.

### Subscriptions & Payments

```
GET  /subscriptions/plans            # prices in currency by IP
GET  /subscriptions/me
POST /payments/stripe/checkout
POST /payments/stripe/portal
POST /payments/stripe/webhook        # raw body, no auth guard
POST /revenuecat/webhook             # HMAC verification
```

### Admin (protected by AdminGuard)

```
POST /admin/admins                    # add new admin
GET  /admin/admins                    # list all admins
POST/PATCH/DELETE /admin/topics
PATCH /admin/topics/:id/exercise-types
POST/PATCH/DELETE /admin/type-the-answer-items
POST/PATCH/DELETE /admin/flashcard-items
POST/PATCH/DELETE /admin/fill-in-blank-items
GET  /admin/topics/:topicId/{type}-items  # list items by topic
GET  /admin/topics/:topicId/build-sentence-items/check?sentence=&excludeId=  # { exists }: shared duplicate key (words, trailing .,!?;: removed, single spaces, case-insensitive)
POST /admin/topics/:topicId/build-sentence-items/generate  # LLM preview, nothing saved; body { prompt (≤2000), amount (1–20), collectionIds? (≤10 admin collection UUIDs), excludeSentences? (≤20, ≤300 chars) }; 200 { requested, items: [{ sentenceHr, translationRu/Uk/En, words: [{ wordHr, position, distractors (5 when enough), distractorSetName, distractorOptions }], collectionWords: [{ wordHr, usedAs, collectionId, collectionName }] }], shortfall: { duplicates, invalid } } (items + duplicates + invalid = requested); 400 invalid body or unknown/non-admin collection, 404 topic, 503 no OPENAI_API_KEY, 502 first sentence round failed; own throttle 10 req/min
POST /admin/topics/:topicId/build-sentence-items/batch     # save 1–20 items in one transaction { items: [{ translationRu/Uk/En, words: [{ wordHr (≤50), position (0..n-1), distractors (exactly 5, ≤50 chars, ≠ word, no repeats, case-insensitive) }] }] }; sortOrder = topic max + 1, +2…; 201 created items (words by position); 400 invalid, 404 topic, 409 { duplicateIndexes } for existing or in-batch duplicates; no OpenAI key needed
POST/PATCH        /admin/subscription-plans
GET  /admin/users
PATCH /admin/users/:id/block
GET  /admin/analytics/overview
POST/PATCH/DELETE /admin/dictionary-collections  # manage predefined collections
GET  /admin/dictionary-collections
GET  /admin/dictionary-collections/:id/words     # list predefined words in collection
POST /admin/dictionary-collections/:id/words     # add predefined word to collection
POST /admin/dictionary-collections/:id/words/import  # bulk-import a CSV batch { words: [{ wordHr, translationRu, translationUk, translationEn }] } (≤1000 rows, trimmed); existing + in-batch duplicate words skipped, new words appended after max sortOrder; returns { created, skipped }; own throttle 1000 req/min
PATCH  /admin/dictionary-collections/words/:wordId  # update predefined word
DELETE /admin/dictionary-collections/words/:wordId  # delete predefined word
```

### Lessons (admin endpoints protected by AdminGuard; public endpoint by BetterAuthGuard)

```
GET    /admin/lessons                       # list all lessons (incl. inactive)
POST   /admin/lessons                       # create lesson { title, description?, sortOrder?, isActive? }
PATCH  /admin/lessons/:id                   # update lesson (partial)
DELETE /admin/lessons/:id                   # delete lesson (cascades to items)
POST   /admin/lessons/:id/items             # add item { itemType: EXERCISE_TOPIC|DICTIONARY_COLLECTION, itemId, sortOrder? }
DELETE /admin/lessons/:id/items/:itemId     # remove item from lesson

GET    /lessons                             # list active lessons with resolved item names (student-facing)
```

Lesson items use a polymorphic `itemId` (no FK) referencing either `ExerciseTopic.id` or `DictionaryCollection.id`. Item names are resolved server-side in a batched `Promise.all` query (no N+1).

### Dictionary (protected by BetterAuthGuard)

```
GET    /dictionary/words                    # paginated (cursor-based), supports ?search, ?collectionId
POST   /dictionary/words                    # add word (translation + optional collectionId)
DELETE /dictionary/words/:id                # remove word
PATCH  /dictionary/words/:id/collection     # assign/unassign collection
PATCH  /dictionary/words/batch              # batch assign to collection { wordIds, collectionId }
GET    /dictionary/suggestions?word=X       # shared translation pool (filtered by user's nativeLanguage)
GET    /dictionary/collections              # predefined (ascending sortOrder) + personal collections, each with sortOrder; the web app groups word sets by it
POST   /dictionary/collections              # create personal collection
PATCH  /dictionary/collections/:id          # update personal collection
DELETE /dictionary/collections/:id          # delete personal collection
POST   /dictionary/collections/:id/add-set  # bulk-add predefined words to user's dictionary
POST   /dictionary/practice/sessions        # start practice session; { learnedOnly: true } starts a Speed Quiz
POST   /dictionary/practice/sessions/:id/finish  # submit results, award XP; with exerciseType also returns wordProgress
POST   /dictionary/practice/speed-quiz/cycle-reset  # 204; make all passed words available again
GET    /dictionary/review/due-count         # count of words due for FSRS revision
POST   /dictionary/review/sessions          # start an FSRS revision session
POST   /dictionary/review/sessions/:id/finish  # apply ratings, reschedule cards, award XP
```

### Dictionary — Design Notes

- **Cursor-based pagination** for word list (not offset) — handles inserts/deletes during scrolling without skipping/duplicating items
- **No Redis cache** for dictionary data — per-user, write-heavy; TanStack Query handles frontend caching
- **`translationLanguage`** is derived server-side from `user.nativeLanguage`, not sent by client — prevents shared pool corruption
- **Shared translation pool**: `groupBy` query on `UserDictionaryWord` where `wordHr` matches and `translationLanguage` = user's language, ordered by popularity (count desc), top 5 suggestions
- **Practice sessions** use separate models from `ExerciseSession` (not tied to ExerciseTopic/ExerciseType)
- **Progress %** = average of the 4 per-exercise-type percents; one correct answer in practice sets that type to 100, an incorrect one changes nothing. A word is learned when all 4 are at 100. `word-progress.ts` is the one definition of both; `getWords` and `finishSession` use it
- **`wordProgress` in the finish response**: with an `exerciseType`, `finishSession` reads the answered words in one query after the transaction and returns their text, percent and learned state. The query filters by the word's `userId`, so another student's word is never returned. A failed read is logged and the field is left out, because the session is already saved. Contract: [docs/exercises.md](../../docs/exercises.md#learn-words-feature)
- **Speed Quiz cycle**: `startSpeedQuiz` picks up to 30 random learned words with `speedQuizPassed = false`. It checks the 12-word minimum first (404 with `code: SPEED_QUIZ_NOT_ENOUGH_WORDS`) and then answers `{ cycleExhausted: true }` without a session when no unpassed word is left. `finishSession` marks words with a correct answer in the same transaction that completes the session, only when `session.isSpeedQuiz` is true. Mark and reset check the owner through `word.userId`, not `progress.userId`: the answer upsert can create a progress row with the caller's `userId` for another student's word. `resetWordProgress`, `markWordAsLearned` and `updateWord` must not write `speedQuizPassed`; only the cycle reset clears it. Rules and API contract: [docs/exercises.md](../../docs/exercises.md#speed-quiz)
- **Collection deletion** sets words' `collectionId` to null — words are preserved, not deleted
- **FSRS revision** (`DictionaryReviewService`, using `ts-fsrs`): a word is seeded into the review pool the moment it becomes fully learned (all 4 drill percents at 100). Scheduler uses `generatorParameters({ request_retention: 0.9, enable_short_term: false })` — day-granularity only, no minute-level learning steps. `startSession` previews all 4 rating outcomes per due card via `scheduler.repeat()`; `finishSession` applies the chosen rating via `scheduler.next()` and persists the updated card. `Hard`/`Good`/`Easy` count as correct for XP/streak purposes, `Again` counts as incorrect. With `enable_short_term: false`, `FsrsCardState.LEARNING`/`RELEARNING` are never actually reached — every rating keeps the card in `REVIEW` (or `NEW` before its first review); a lapse only increments `lapses` and shortens the next interval (verified against the real scheduler).

---

## Item Cycle Logic

```
getNextItems(userId, exerciseType, topicId, count):

1. Find items with seenInCurrentCycle = false in UserExerciseProgress
2. If enough -> fetch actual items from type-specific table, return them
3. If items are exhausted -> offer user to reset:
     UPDATE UserExerciseProgress
     SET seenInCurrentCycle = false,
         cycleNumber = cycleNumber + 1
     WHERE userId AND exerciseType AND topicId
4. If user agrees, return first N items from the reset cycle

On session finish -> bulk markItemsSeen() -> seenInCurrentCycle = true for all answered items
```

**New users**: On first session for a topic+exerciseType — create `UserExerciseProgress` records for all items with `seenInCurrentCycle = false`. Uses two-query pattern: progress table for unseen itemIds, then fetch items from the correct type-specific table.

**Note**: `itemId` in `UserExerciseProgress` is a generic string (no FK) since items live in different tables per exercise type. Validation happens at the application layer.

**Progress counts** (`ProgressService.getAllTopicProgress` / `getTopicProgress`, read-only): `total` = items of the type that exist in the topic now; `done` = those of them with a progress row for the user with `seenInCurrentCycle = true` and the same `topicId`. Orphaned rows (deleted items, items moved to another topic) are ignored, never deleted; new items count toward total only. Because `itemId` has no FK, this is one raw SQL aggregate (`$queryRaw` with bound parameters: enabled types → `UNION ALL` of the four item tables → user's seen progress rows) plus one topic query: two DB queries per request regardless of topic or item count. See `docs/exercises.md` → Grammar Topic Progress.

---

## Prisma Commands

```bash
npx prisma format --schema=src/prisma/schema.prisma
npx prisma validate --schema=src/prisma/schema.prisma
npx prisma generate --schema=src/prisma/schema.prisma
npx prisma migrate dev --schema=src/prisma/schema.prisma
npx prisma studio --schema=src/prisma/schema.prisma
```

Or from monorepo root:

```bash
npm run -w cro-api prisma:migrate
npm run -w cro-api prisma:generate
npm run -w cro-api seed
```

### Database-backed tests

`*.db.spec.ts` files (`src/modules/progress/progress-summary.db.spec.ts`, `src/modules/dictionary/speed-quiz-cycle.db.spec.ts`, `src/modules/dictionary/learn-words-progress.db.spec.ts`) run against a real PostgreSQL only when `TEST_DATABASE_URL` is set, and are skipped otherwise (on GitHub Actions a missing variable fails the run). They create rows with a random `progress-test-`, `speed-quiz-test-` or `learn-words-test-` suffix and delete them afterwards. Run them locally against the Docker DB only, never a shared or production database or the `infra/db/tunnel.sh` tunnel:

```bash
TEST_DATABASE_URL=postgresql://cro:cro_dev_password@localhost:5666/cro_grammar?schema=public npm test -w cro-api
```

### Migration Safety Rules

Always use the `/migrate` command — it enforces the two-phase (generate SQL → review → apply) workflow and contains all safety rules and destructive-pattern detection. Never run `prisma migrate reset`, `prisma db push`, or raw `DROP TABLE`/`TRUNCATE` directly.

---

## Critical Files

- `src/prisma/schema.prisma` — full data schema; migrate before any module development
- `src/modules/content/content.service.ts` — topics + per-type item CRUD
- `src/modules/progress/progress.service.ts` — item cycle logic; most critical business logic
- `src/modules/payments/payments.service.ts` — webhook + idempotency; bugs = financial losses
- `src/modules/dictionary/dictionary.service.ts` — dictionary word CRUD, shared translation pool, cursor pagination
- `src/modules/dictionary/dictionary-practice.service.ts` — dictionary practice sessions, progress tracking
- `src/llm/` — **LLM (OpenAI)**: `LlmService` makes every OpenAI call (Responses API, Structured Outputs with strict JSON schemas only: every property in `required`, `additionalProperties: false`; `reasoning: { effort: 'none' }`; no sampling parameters). `generateJson(prompt, format, options?)` is one call; without `options` it uses the client defaults from `openai-client.provider.ts` (15 s timeout, 1 retry), which the dictionary AI translations and the admin proxy rely on. `generateJsonWithTools({ instructions, prompt, format, tools, maxTurns, options })` is a bounded function-calling loop: strict function tools, at most `MAX_TOOL_TURNS` (5) model turns, the last one with `tool_choice: 'none'`, so the model must give its structured answer; bad tool arguments get `{"error":"invalid_arguments"}`, a tool handler's own error is re-thrown unchanged. Per-call `options` (`timeoutMs`, `maxRetries`, `signal`) are used only by the Build a Sentence generate endpoint. Failures are logged as warnings with the format name, reason and HTTP status only (no key, prompt or upstream body). Each feature keeps its `StructuredOutputFormat` next to its code (`dictionary/ai-translation.formats.ts`, `content/llm-proxy.formats.ts`, `content/build-sentence-generation.formats.ts`). `OPENAI_API_KEY` is optional: without it the dictionary AI translations return empty values and the admin proxy and generate endpoint answer 503 (502 when an OpenAI call fails). `OPENAI_MODEL` defaults to `DEFAULT_OPENAI_MODEL` in `src/config/env.validation.ts`. `POST /admin/llm/generate` takes `{ prompt, schema: sentence_translation | distractor_words }` and returns `{ response: string }` (JSON text)
- `src/modules/content/build-sentence-generation.service.ts` — **Build a Sentence batch generation**: up to 3 sentence rounds (`build_sentence_batch` format + DB-backed `check_sentence_exists` tool over topic items, `excludeSentences` and already accepted sentences), then a server re-check (shape, shared duplicate key from `build-sentence-text.ts`, collection words: ≥1 per item, `wordHr` from a random sample of ≤300 collection words, `usedAs` one of the sentence words) that asks only for the missing number. Distractors: Distractor Set words first (`build-sentence-distractors.ts`), then one `build_sentence_distractors` call per sentence and at most one `distractor_words` call per word still under 5, at most 10 in parallel; a failed distractor call only leaves the word short. Limits come from `BUILD_SENTENCE_GENERATION_LIMITS` (`build-sentence-generation.limits.ts`): a 50 s request deadline because the production ALB idle timeout is assumed to be the AWS default of 60 s, sentence rounds end 10 s before it, rounds 2–3 start only with ≥12 s left, every call has `maxRetries: 0` and a timeout bound to the deadline

**Doc maintenance**: See `.claude/skills/api-doc-maintenance/SKILL.md` — auto-loads when editing `src/modules/dictionary/` or `src/modules/exercises/` files and prompts to update `docs/exercises.md` when API shape or behavior changes.
