# Exercises Documentation

## Exercise Component Conventions

Each exercise type lives in a self-contained folder under `apps/web/src/features/exercises/`.

| Component | Callback | When it fires |
|-----------|----------|---------------|
| `LetterPickExercise` | `onAnswer(answer)` | Once, on "Next" button click after the word is fully assembled |
| `TextInputExercise` | `onAnswer(answer)` | Once, after the user submits and sees the result. Optional `acceptVariants` also accepts any one variant of the answer — see [Typed word answers](#typed-word-answers-translation-variants) |
| `MatchingExercise` | `onComplete(answers[])` | Once, when all word–translation pairs are matched |
| `BuildSentenceExercise` | `onAnswer(answer)` | Once, only on correct assembly (auto-fires after 1.5 s); incorrect resets to retry — `onAnswer` is never called with `isCorrect: false` |
| `DictionaryReviewExercise` | `onAnswer({ wordId, rating })` | Once per card, after the user taps to reveal the translation and picks one of 4 rating buttons (Again/Hard/Good/Easy). Does **not** use the `itemId`/`givenAnswer`/`isCorrect` shape — emits the raw FSRS `rating` directly since the caller needs it for the finish-session request, not just a boolean. `revealed` state is controlled by the parent (`DictionaryReviewPage`) so it can reset between cards. |

### Critical gotcha — `dispatch(fetchMe())` unmounts the session page

`fetchMe` sets `auth.loading = true` in the Redux auth slice. `AuthGuard` (in `AppRouter.tsx`) renders a full-screen `<CircularProgress />` when `loading = true`, which **unmounts all children** including any active exercise page. This destroys all exercise state and re-triggers the mount `useEffect`.

**Rule**: Never call `dispatch(fetchMe())` between exercise steps. Only call it on the **final step**, immediately before `navigate()` to the results page — at that point the component is about to unmount anyway.

### Mobile keyboard in typed exercises

A mobile browser closes the keyboard when the focused input is disabled or leaves the DOM, and iOS Safari reopens it only from a tap. `TextInputExercise` therefore:

- never sets `disabled` after the check — it ignores typing (`aria-readonly`) so the input keeps focus; Enter after a wrong answer is handled only by the window listener;
- focuses the input itself in its mount-only `useLayoutEffect`, not through `autoFocus`: React runs `autoFocus` only once, so after the StrictMode simulated unmount and remount (development only) the input would stay unfocused. The effect runs again on that remount and takes focus back, in the same commit phase as `autoFocus`; re-renders of the same item never call `focus()`, so they do not steal focus from a dialog or another control;
- keeps focus on the input when Check / Next / Hint is pressed (`onMouseDown` → `preventDefault`);
- in the same `useLayoutEffect`'s cleanup (before React removes the input) calls `parkKeyboard()` from `src/shared/lib/keyboard-keeper.ts`: focus moves to a hidden input, and the next input takes it over on mount, so the keyboard stays open from word to word and through the Learn Words spinner between steps 2 and 3;
- turns off keyboard suggestions, autocorrect and auto-capitalization (they would give the answer away).

Parking works only while the page has called `useKeyboardKeeper(enabled)` (`SessionPage`, `DictionaryPracticePage`, `LearnWordsSessionPage`, each enabled only for typed exercise types). Disarming — page unmount or a switch to a non-typed step such as matching — closes a parked keyboard; an unclaimed park is released after 5 s. The keyboard cannot be opened without a tap on iOS, so the first typed item after a non-typed step (step 1 letter-pick → step 2) still needs a tap on the input there; Android Chrome opens it from the input's focus on mount.

### Letter pick: Space key and error sound

`LetterPickExercise` (`LearnWordsSessionPage` step 1, `DictionaryPracticePage`) picks tiles by click or by typing: a window `keydown` listener finds the first unused tile with the typed character. A phrase such as «a b» has a space tile, typed with Space.

While the item is incomplete, a Space keydown (no Ctrl / Meta / Alt) always calls `preventDefault()`, so the page never scrolls, and then goes through the same tile lookup as any letter: it places the space when a space is expected, counts as a wrong pick when an unused space tile exists but another character is expected, and does nothing when no unused space tile is left. A focused `<button>` (the last clicked tile, Hint, Reset) is activated natively by Space, so one press could otherwise also pick that tile or apply the hint. Chromium and WebKit cancel that activation when the keydown default is prevented; Firefox activates on keyup. The component therefore also listens to `keyup` on `window` and prevents the default of the keyup that belongs to a Space keydown it consumed (`spaceHandledRef`), even if that keydown completed the word. Both listeners are removed on unmount. After completion Space is left alone, so it scrolls or activates the focused "Next" button as usual. Enter still activates the Hint, Reset and Stop buttons.

Every wrong pick (click or keyboard, including an unexpected Space) plays `apps/web/src/assets/sounds/error.mp3` through `useSound(src)` (`src/shared/hooks/useSound.ts`). The hook creates one preloaded `HTMLAudioElement` per mounted component, restarts it from 0 on each `play()` (so rapid wrong picks each give an audible start), swallows playback failures (autoplay policy, no `Audio`), and pauses and drops the element on unmount. Correct picks, the hint, Reset and characters with no tile play nothing. The sound does not depend on `preferences.speechEnabled`, which only controls text-to-speech.

Tests: Jest maps `.mp3` imports to `src/test-utils/fileMock.ts` (`'test-file-stub'`; the mapper entry must stay before `'^@/(.*)$'`), and `jest.setup.ts` stubs `HTMLMediaElement.prototype.play` / `pause`, which jsdom does not implement. Tests that assert on playback replace `window.Audio` with a fake via `jest.spyOn(window, 'Audio')`. `@testing-library/user-event` emulates only the Chromium / WebKit activation rule, so the Firefox keyup path is covered by a test that checks that the paired keyup is default-prevented.

### Typed word answers: translation variants

A dictionary word's translation (or its Croatian side) often holds several meanings in one string, for example «в настоящее время, сейчас». `TextInputExercise` takes an optional `acceptVariants` prop (default `false`). Only `DictionaryPracticePage` and `LearnWordsSessionPage` pass it, in both typed directions (word-to-translate and translate-to-word).

With `acceptVariants`:

- The answer is split into variants on `,`, `;` and `/` (`splitAnswerVariants` in `src/shared/lib/content-utils.ts`); each variant is trimmed and empty variants are ignored («сейчас, , теперь» → «сейчас», «теперь»). Parentheses get no special handling.
- The input counts as correct when, after `normalizeAnswer` (trim + lowercase + NFC), it equals one variant or the whole original string (`isAnswerAccepted`). There is no fuzzy matching: a partial variant, a typo or a reordered combination («теперь сейчас») is incorrect.
- The auto-check while typing fires on the first matching variant. When one variant is the start of another («сей, сейчас»), typing «сейчас» is already accepted at «сей», and `givenAnswer` is «сей».
- The hint (`getHintInput`) extends the variant with the longest case-insensitive matching prefix; on a tie the earlier variant wins, so with no match it starts the first variant. A hint that completes a variant auto-checks the answer as incorrect, as any hint use does.
- After a correct answer with more than one variant, the pages show `dictionary.practice.correctAllMeanings` ("Correct! All meanings: …") with the full original string; a single-variant answer keeps `dictionary.practice.correct`. The incorrect message still shows the full original string.

The grammar exercises (`TypeTheAnswerExercise`, `FillInBlankExercise`) do not pass the prop and keep exact whole-answer matching; their hint follows the whole answer. There is no server-side check: the API still takes `isCorrect` from the client.

---

## Learn Words Feature

### Overview

"Learn Words" is a structured vocabulary learning mode that guides users through all 4 exercise types for a selected set of words. A word is considered **learned** when each of the 4 exercise types reaches 100% progress.

### User Flow

```
Vocabulary Page
  └─ "Learn Words" card (highlighted)
       └─ /exercises/vocabulary/learn  (Setup)
            ├─ Select word count: 5 / 10 / 15 / 20
            ├─ Select filter: Newest / Oldest / By Progress (0%→100%)
            └─ Next
                 └─ /exercises/vocabulary/learn/preview  (Preview)
                      ├─ Shows selected words one by one (Croatian word + Translation)
                      └─ "Start Exercises"
                           └─ /exercises/vocabulary/learn/session  (Session)
                                ├─ Step 1 — Build the Word      (letter-pick)
                                ├─ Step 2 — Word → Translation  (word-to-translate)
                                ├─ Step 3 — Translation → Word  (translate-to-word)
                                └─ Step 4 — Listening Match     (matching)
                                     └─ /exercises/vocabulary/learn/results
```

### Progress Model

Each word tracks 4 independent progress values (0–100%), one per exercise type:

| Field | Exercise Type |
|-------|---------------|
| `wordToTranslatePercent` | Word → Translation |
| `translateToWordPercent` | Translation → Word |
| `letterPickPercent` | Build the Word |
| `matchingPercent` | Listening Match |

**Rules:**
- Correct answer: sets that type to `100%` — one correct answer per type is enough
- Incorrect answer: leaves that type unchanged
- Applies to Learn Words and to the four standalone practice modes
- `progressPercent` in My Dictionary = average of all 4 types
- `isLearned = true` when all 4 types are at 100%. `progressPercent` is rounded, so 100/100/100/99 shows 100% but is not learned
- Both values come from `summarizeWordProgress` (`apps/api/src/modules/dictionary/word-progress.ts`), which My Dictionary and the finish response share

### Database Schema

`DictionaryWordProgress` model (migration: `20260408210947_add_per_type_progress`):

```prisma
wordToTranslatePercent  Int @default(0)
translateToWordPercent  Int @default(0)
letterPickPercent       Int @default(0)
matchingPercent         Int @default(0)
```

### API

**`POST /dictionary/practice/sessions`** — extended request:
```json
{
  "wordIds": ["uuid1", "uuid2"],
  "exerciseType": "letter-pick",
  "filter": "newest"
}
```
- `wordIds` — pin exact words across all 4 steps
- `exerciseType` — without `wordIds` and `filter`, words that still need this type come first; the column to update is taken from the finish request
- `filter` — `newest` | `oldest` | `progress`

**`POST /dictionary/practice/sessions/:id/finish`** — extended request:
```json
{ "answers": [...], "exerciseType": "letter-pick" }
```
A correct answer sets that type's progress column to 100; an incorrect one leaves it unchanged. `totalAttempts`/`correctAttempts` are updated for every answer; without `exerciseType` no progress column is set to 100. Speed Quiz sends no `exerciseType`; what it changes besides the counters is described in [Speed Quiz](#speed-quiz).

With `exerciseType` the response also has `wordProgress`, the state of the answered words after the answers are saved:
```json
{
  "sessionId": "uuid",
  "correctAnswers": 1,
  "totalQuestions": 1,
  "xpEarned": 10,
  "newXpTotal": 130,
  "currentStreak": 2,
  "longestStreak": 4,
  "wordProgress": [
    { "wordId": "uuid1", "wordHr": "voda", "translation": "water", "progressPercent": 50, "isLearned": false }
  ]
}
```
- The field is absent without `exerciseType` (Speed Quiz) and when the progress could not be read. The session is saved by then, so a failed read is logged and does not fail the request.
- It contains only words that belong to the student. The owner is checked on the word, not on its progress row: the answer upsert can create a row with the caller's `userId` for another student's word.
- The words come in no particular order, from one query.

**`GET /dictionary/words`** — new `sort` param (`newest` | `oldest` | `progress`). Response now includes per-type progress fields and `isLearned`.

### Frontend Components

| File | Description |
|------|-------------|
| `LearnWords/LearnWordsSetupPage.tsx` | Word count + filter selection |
| `LearnWords/LearnWordsPreviewPage.tsx` | One-word-at-a-time preview before exercises |
| `LearnWords/LearnWordsSessionPage.tsx` | Orchestrates 4 sequential exercises |
| `LearnWords/LearnWordsResultsPage.tsx` | Aggregate results after all 4 steps, with the session words |
| `LearnWords/SessionWordGroups.tsx` | "Learned" and "In progress" word groups on the results page |

### Results Page

The session page passes `{ allResults, wordIds, collectionId }` in the router state; there is no extra request.

- The words come from `wordProgress` of the **last** finish response only, because earlier steps hold intermediate percents. They follow `wordIds`, the order chosen for the session.
- The session page must not pass its `words`: their percents are from before the session.
- A word goes to "Learned" by `isLearned`, not by a percent of 100. An empty group is not rendered.
- A word without progress is left out. When no word is left or the field is absent, a message replaces the groups; the score and buttons do not change.
- The router state survives a reload, the browser's Back button and `AuthGuard` unmounting the page after a failed `fetchMe()`. Component state would not survive the last one, so the words are not kept there.
- Without a finished session in the state the page redirects to the setup page.

---

## Build Sentence Exercise

### Overview

`BUILD_SENTENCE` is a word-ordering exercise where the user taps words one at a time to construct the Croatian translation of a sentence shown in their native language.

### Component files

| File | Responsibility |
|------|----------------|
| `BuildSentenceExercise/BuildSentenceExercise.tsx` | Phase state machine, handlers, card wrapper |
| `BuildSentenceExercise/WordProgressRow.tsx` | Built-so-far chips row (blue during selecting; last chip has × undo button; green/red-strikethrough after) |
| `BuildSentenceExercise/WordOptions.tsx` | Current-slot word counter + 6 option buttons in a 3-column grid; keyboard shortcuts 1–6 with numbered badge on each button |
| `BuildSentenceExercise/ResultBanner.tsx` | Correct (green) or incorrect (red + correct sentence + Next) banners |

### Phase state machine

| Phase | Trigger | UI |
|-------|---------|-----|
| `selecting` | Initial | 3-column grid of option buttons (keys 1–6); built-so-far chips blue; last chip has × undo button |
| `correct` | All words chosen, all correct | Green alert; auto-advance after 1500 ms; `speak(correctSentence)` fires |
| `incorrect` | All words chosen, ≥1 wrong | Red alert with correct sentence; **Try Again** button resets state to `selecting`; `speak(correctSentence)` fires; `onAnswer` is never called — user must retry until correct |

### Options generation (server-side, `ContentService.getBuildSentenceItemsWithOptions`)

For each word slot, the server builds a pool of 6 options: the correct `wordHr` + admin-configured distractors. If fewer than 5 distractors are configured, the pool is padded with other `wordHr` values from the same session batch. Options are Fisher-Yates shuffled before being sent in the session response.

### Data shape

```ts
interface BuildSentenceWordOption {
  id: string;
  wordHr: string;
  position: number;   // 0-based slot index
  options: string[];  // 6 shuffled choices (correct + distractors)
}
interface BuildSentenceItem {
  id: string;
  topicId: string;
  translationRu: string;
  translationUk: string;
  translationEn: string;
  sortOrder: number;
  words: BuildSentenceWordOption[];
}
```

---

### Collection Support

If the user accesses Vocabulary from a filtered dictionary view (`?collectionId=xxx`), the Learn Words flow passes that `collectionId` through to the preview and session, restricting words to that collection.

### My Dictionary Changes

- `progressPercent` is now the average of 4 per-type values (was `correctAttempts/totalAttempts`)
- Words with `isLearned=true` show a green "Learned" chip instead of the progress bar

---

## Speed Quiz

### Overview

A timed multiple-choice quiz over fully learned words (all 4 percents at 100): 5 seconds per question, one retry after the first mistake. Two mistakes on a word set its 4 percents to 0.

### Cycle rules

| Term | Meaning |
|------|---------|
| Learned word | All 4 percents are 100 |
| Passed word | Has a correct answer, on the first try or on the retry, in a Speed Quiz **finished** in the current cycle |
| Unpassed word | Any other learned word |

- A quiz contains up to 30 unpassed words, picked at random. When fewer are left, it contains only those, even one.
- A student needs at least 12 learned words in total, passed or not. This is checked first.
- An unfinished quiz (Stop, closed tab, reload) passes nothing.
- A word that becomes learned later is unpassed, so it is served before the cycle can end.
- A passed word stays passed until the cycle reset, even if it is edited, or its progress is reset and it is learned again.
- Only a Speed Quiz passes words; Learn Words, the practice modes and Revision do not.
- When every learned word is passed, the next launch offers a reset. The reset changes only the cycle: percents, attempts, review cards, XP and streak stay the same.

### Database Schema

Migration: `20261229000000_add_speed_quiz_cycle`.

```prisma
model DictionaryWordProgress    { speedQuizPassed Boolean @default(false) }
model DictionaryPracticeSession { isSpeedQuiz     Boolean @default(false) }
```

`isSpeedQuiz` is written by the server at start. `finishSession` reads it to decide whether to mark words, so a request cannot turn another session into a Speed Quiz.

### API

**`POST /dictionary/practice/sessions`** with `{ "learnedOnly": true }`. Other fields are ignored.

| Result | Response |
|--------|----------|
| Quiz started | 201 `{ cycleExhausted: false, sessionId, items, totalQuestions, distractorPool }` |
| Every learned word is passed | 201 `{ cycleExhausted: true }`, no session is created |
| Fewer than 12 learned words | 404 `{ statusCode, error, message, code: "SPEED_QUIZ_NOT_ENOUGH_WORDS" }` |

**`POST /dictionary/practice/sessions/:id/finish`** with `answers` (both answers of a retried word) and `speedQuizOutcomes` (`progressTarget: 0` for words failed twice). Passed words are marked in the same transaction that completes the session, and only when they belong to the student.

**`POST /dictionary/practice/speed-quiz/cycle-reset`**: no body, 204. Makes all passed words of the session user unpassed.

### Wrong options

`distractorPool` has up to 30 different translations from **all** learned words, passed ones included. `buildOptions` removes the correct translation and takes two others at random. Translations that differ only in case, surrounding spaces or Unicode form (`normalizeAnswer`) count as the same. If the learned words have fewer than three different translations, a question shows fewer options, but never two identical ones.

### Frontend Components

| File | Description |
|------|-------------|
| `VocabularyPage.tsx` | Launch, errors, restart after a reset |
| `SpeedQuiz/SpeedQuizResetDialog.tsx` | Offers the reset when the cycle is exhausted |
| `SpeedQuiz/SpeedQuizPage.tsx` | Quiz page (route `/exercises/vocabulary/speed-quiz`) |
| `SpeedQuiz/useSpeedQuiz.ts` | Queue, countdown, retry, finish request |
| `SpeedQuiz/buildOptions.ts` | Answer options of one question |

---

## Dictionary Revision (FSRS) Exercise

### Overview

Long-term retention exercise for words the user has already learned, using the FSRS-6 spaced-repetition algorithm (`ts-fsrs` npm package). A word enters the review pool automatically the moment it becomes fully learned (all 4 Learn Words percents at 100%) — there is no separate opt-in step.

### User Flow

```
Vocabulary Page
  └─ "Revision" card (always shown; has a due-count badge when due count > 0)
       └─ POST /dictionary/review/sessions
            └─ /dictionary/review/:sessionId  (Session)
                 ├─ Shows Croatian word, tap to reveal translation
                 ├─ 4 rating buttons: Again / Hard / Good / Easy, each labeled with
                 │  the predicted next-review interval (day count, formatted client-side)
                 └─ POST /dictionary/review/sessions/:id/finish (on last item)
                      └─ /dictionary/review/results/:sessionId
```

### Scheduling model

- Scheduler: `fsrs(generatorParameters({ request_retention: 0.9, enable_short_term: false }))` — short-term (minute-level) learning steps are disabled, so ts-fsrs uses its `LongTermScheduler`. In practice this means a card only ever reaches `NEW` (before its first review) or `REVIEW` (after) — **every** rating, including "Again", sets `state = REVIEW`; a lapse only increments `lapses` and shortens the next interval. `LEARNING`/`RELEARNING` in `FsrsCardState` are kept for schema completeness but are never actually reached with this configuration (verified against the real scheduler, not just the docs).
- `DictionaryReviewService.seedIfLearned(userId, wordId)` creates the initial card (`createEmptyCard()`) the first time a word's 4 drill percents are all 100 — called from both `DictionaryPracticeService.finishSession` (Learn Words branch) and `DictionaryService.markWordAsLearned` (manual shortcut).
- `startSession` fetches cards where `due <= now`, ordered by `due` ascending, and previews all 4 rating outcomes per card via `scheduler.repeat(card, now)`.
- `finishSession` applies the chosen rating via `scheduler.next(card, now, rating)` and persists the resulting `due`/`stability`/`difficulty`/`elapsedDays`/`scheduledDays`/`reps`/`lapses`/`state`/`lastReview` onto `DictionaryWordReview`.
- XP/streak: `Hard`/`Good`/`Easy` count as a correct answer, `Again` counts as incorrect, fed into the existing `GamificationService.awardXpAndUpdateStreak` unchanged.

### Database Schema

Migration: `20260726000000_add_dictionary_word_review`.

```prisma
enum FsrsCardState { NEW LEARNING REVIEW RELEARNING }

model DictionaryWordReview {
  userId, wordId (unique FK to UserDictionaryWord, onDelete: Cascade)
  due, stability, difficulty, elapsedDays, scheduledDays, reps, lapses
  state FsrsCardState @default(NEW)
  lastReview DateTime?
  @@index([userId, due])
}

model DictionaryReviewSession {
  userId, status, totalQuestions, correctAnswers, xpEarned, createdAt, completedAt
}

model DictionaryReviewAnswer {
  sessionId, wordId, rating  // 1=Again 2=Hard 3=Good 4=Easy
}
```

### API

```
GET  /dictionary/review/due-count               # { dueCount }
POST /dictionary/review/sessions                # { count? } -> { sessionId, items, totalQuestions }
POST /dictionary/review/sessions/:id/finish     # { answers: [{ wordId, rating }] } -> same shape as FinishDictionaryPracticeResponse
```

Each `items[]` entry is `{ wordId, wordHr, translation, intervals: { again, hard, good, easy } }` — `intervals` are **day counts**, not pre-formatted strings; the frontend formats them with i18next pluralization (`dictionary.review.intervalDay_one/_few/_many/_other`) so the interval text is correctly localized in ru/uk/en.

### Frontend Components

| File | Description |
|------|-------------|
| `exercises/DictionaryReviewExercise/DictionaryReviewExercise.tsx` | Tap-to-reveal card + 4-tier rating buttons with interval labels |
| `dictionary/Review/DictionaryReviewPage.tsx` | Session orchestrator (route `/dictionary/review/:sessionId`) |
| `dictionary/Review/DictionaryReviewResultsPage.tsx` | Results screen (route `/dictionary/review/results/:sessionId`) |

Entry point: a "Revision" card on `VocabularyPage.tsx`. The card is always shown; its badge with the number appears only when `useDictionaryReviewDueCount()` is greater than 0. `HomePage.tsx` has a "Revision" card with the same badge.

Second sign of due words: an orange dot without a number in the header (`components/header/DueWordsMarker.tsx`), on every page. It marks the "Exercises" button (from 850 px) or the burger button (below 850 px), and the "Vocabulary" item in both menus.

The header and both pages share one query, so they always agree and send one request. The count is requested again:

- after a finished review or practice session (including Learn Words and Speed Quiz), after marking a word as learned, and after deleting a word;
- when the student opens another page or returns to the browser tab, if the count is more than 5 minutes old or its last request failed.

An idle app sends no due-count requests. If a refresh fails, the last known count stays.

### Deliberately out of scope (MVP)

- Example sentences on the review card
- A per-review audit log (for future FSRS parameter optimization)
- Push/reminder notifications for due cards
- Admin-configurable FSRS parameters (request retention, etc.)

---

## Grammar Topic Progress

### Overview

Students see how far they are through the **current cycle** of a grammar topic: on every exercise-type card of `/exercises/:topicId` ("50%", "50 / 100", progress bar) and, as one figure across the topic's enabled types, on every topic card of `/exercises/grammar`. Correct and incorrect answers count the same (no mastery); only finished sessions mark items as seen (`markItemsSeen`), as before. The cycle logic itself is unchanged.

### API

Both routes are on `ExercisesController` behind `BetterAuthGuard`; the user always comes from the session (no user id parameter). Nothing is cached on the server, and the shared `content:topics` cache and the `GET /content/topics` shape are unchanged.

```
GET /exercises/progress            # TopicProgress[]: every active topic, ordered by sortOrder
GET /exercises/progress/:topicId   # TopicProgress; 404 for an unknown, inactive or malformed id
```

Both answer 401 without a valid student session. Response types (`@cro/shared`):

```ts
interface ExerciseTypeProgress { exerciseType; done; total; percent }
interface TopicProgress {
  topicId; done; total; percent;          // aggregate over enabled types with total > 0
  exerciseTypes: ExerciseTypeProgress[];  // every enabled type, including total = 0
}
```

### Counting rules

For a user, topic and exercise type T (`ProgressService.getAllTopicProgress` / `getTopicProgress`):

- **total(T)** = items of type T that exist in the topic's item table now.
- **done(T)** = those existing items with a `UserExerciseProgress` row for this user and type with `seenInCurrentCycle = true` and the same `topicId`. Progress rows of deleted items (orphans) or of items moved to another topic are ignored, never cleaned up. Added items count toward total, not done.
- **percent** = `floor(done * 100 / total)`, 0 when total is 0; 100 only when done = total.
- **Topic aggregate**: only enabled types (`ExerciseTopicType`) with total > 0 count; done and total are sums (weighted by items, not an average of percents). Disabled types are absent from `exerciseTypes`. total = 0 means "show nothing".
- Reading creates no progress rows (`initializeProgressForTopic` is not called).

`UserExerciseProgress.itemId` has no foreign key, so the counts come from one raw SQL aggregate (`prisma.$queryRaw` with bound parameters): enabled types `LEFT JOIN` a `UNION ALL` of the four item tables `LEFT JOIN` the user's seen progress rows, grouped by topic and type. Each request is two DB queries (the topic lookup + the aggregate) however many topics or items exist. The rules are covered against real PostgreSQL by `apps/api/src/modules/progress/progress-summary.db.spec.ts`, which runs only when `TEST_DATABASE_URL` is set (CI sets it; locally point it at the Docker DB only).

### Frontend

| File | Description |
|------|-------------|
| `api/exercises.ts` | `useGrammarProgress()` (key `['grammar-progress']`) and `useTopicGrammarProgress(topicId)` (key `['grammar-progress', topicId]`) |
| `features/exercises/ui/CycleProgress.tsx` | Shadcn `Progress` (`role="progressbar"`, `aria-valuenow` = percent, translated `aria-valuetext`) with "N%" and "done / total" below it; strings from `exercises.cycleProgress.*` |
| `features/exercises/TopicExercisesPage/ExerciseTypeCard.tsx` | Renders `CycleProgress` under the description when the type has total > 0 |
| `features/exercises/ExercisesPage.tsx` | Renders the topic aggregate at the bottom of each topic card when total > 0 |

The progress queries are independent of the topic queries: while loading or on error the cards render without progress, no skeleton or error alert. `useFinishSession` and `useResetCycle` invalidate `['grammar-progress']` on success (partial match covers every per-topic key), so the cards are up to date when the student returns without a reload, despite the global 5-minute `staleTime`. After a reset, `TopicExercisesPage` is still mounted and refetches immediately, so "0 / N" is cached before the auto-started session opens.
