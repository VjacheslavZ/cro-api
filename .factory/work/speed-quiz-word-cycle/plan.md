# Plan: Speed Quiz does not repeat passed words, and offers a reset when all words are passed

Spec: `spec.md` (approved 2026-12-29)

## Approach

### 1. Where the state is stored

Two additive columns in `apps/api/src/prisma/schema.prisma`:

| Column | Meaning |
|---|---|
| `DictionaryWordProgress.speedQuizPassed Boolean @default(false)` | The word is passed in the student's current cycle. Same idea as `UserExerciseProgress.seenInCurrentCycle`. |
| `DictionaryPracticeSession.isSpeedQuiz Boolean @default(false)` | The server started this session as a Speed Quiz. |

- A learned word always has a `DictionaryWordProgress` row (four percents at 100 live there), so the flag needs no new table. The row cascades when the word or the account is deleted, so the cycle state goes with it.
- **Word edited** (`DictionaryService.updateWord`): it writes only `UserDictionaryWord`, so passed stays passed.
- **Progress reset or relearned** (`resetWordProgress`, `markWordAsLearned`): these upserts name their columns explicitly and do not name the new one, so passed stays passed until the cycle reset, as the spec assumes. No code change in `dictionary.service.ts`; a test pins this.
- **Newly learned word**: the default `false` makes it unpassed (AC-9).

### 2. How `finishSession` knows it is a Speed Quiz

It reads `session.isSpeedQuiz`, which only the server writes, at start. The request cannot set it.

A missing `exerciseType` is not a safe signal. `LearnWordsSessionPage` always sends it, but `DictionaryPracticePage` sends `state.direction`, which is optional in its type.

**Sessions in flight at deploy time** have `isSpeedQuiz = false`. They finish normally (XP, percents) but mark nothing as passed, so their words can appear once more. This matches the spec rule that past quizzes are not counted.

### 3. Marking words as passed

At the end of `finishSession`, for a Speed Quiz session only:

- Passed ids = unique `wordId`s with at least one `isCorrect` answer, minus any word with `progressTarget: 0` in `speedQuizOutcomes`. A word failed twice has no correct answer, so the real client never sends both; the subtraction only guards against a contradictory request.
- One statement: `dictionaryWordProgress.updateMany({ where: { wordId: { in: ids }, word: { userId } }, data: { speedQuizPassed: true } })`.
- The owner is checked through **`word.userId`, not `progress.userId`**. The existing answer upsert can create a progress row that has the caller's `userId` for another student's word, so `progress.userId` is not proof of ownership.
- It runs in one `$transaction([...])` with the update that sets the session to `COMPLETED`. If anything fails earlier, the session is not finished and no word is passed (AC-3).

**Double submit and concurrent finishes**: setting the flag is idempotent, so repeating it changes nothing. A second finish after completion still gets the existing 403. If a quiz from another tab finishes after a reset, its words are passed in the new cycle, which is what the spec's definition says ("finished in the current cycle").

### 4. Start: selection and response contract

The endpoint stays `POST /dictionary/practice/sessions` with `{ learnedOnly: true }`. The `learnedOnly` branch moves out of `startSession` into `startSpeedQuiz(userId)`, and the controller picks the method. `startSession` keeps its return type, so the other modes' response shape cannot change.

`startSpeedQuiz`:

1. One `userDictionaryWord.findMany` for all learned words of the user, selecting `id`, `wordHr`, `translation` and `progress.speedQuizPassed`. No `take`. No query per word.
2. Fewer than 12 learned words in total: throw the "not enough" error. This check is first (AC-10).
3. No unpassed words: return `{ cycleExhausted: true }`, create no session (AC-5).
4. Otherwise pick up to 30 unpassed words at random with `shuffleArray` (`apps/api/src/modules/content/shuffle.ts`), create the session with `isSpeedQuiz: true`, and return it.

Shared types (`packages/shared/src/types/index.ts`):

```ts
export interface SpeedQuizSessionResponse extends DictionaryPracticeSessionResponse {
  cycleExhausted: false;
  distractorPool: string[];
}
export interface SpeedQuizCycleExhaustedResponse {
  cycleExhausted: true;
}
export type StartSpeedQuizResponse = SpeedQuizSessionResponse | SpeedQuizCycleExhaustedResponse;
```

An exhausted cycle is a normal 2xx result with a discriminator, like `cycleExhausted` in grammar sessions. It is not an error.

**"Not enough learned words" error.** Today the API answers 404 with `{ statusCode, message, error }`. The status alone is ambiguous and the message is free text. Axios exposes the body as `error.response.data`, and the interceptor in `apps/web/src/api/client.ts` rejects with the original error. The plan keeps the 404 and those three fields and adds `code: 'SPEED_QUIZ_NOT_ENOUGH_WORDS'`, a constant in `@cro/shared`. The web shows the 12-word warning only for that code; everything else gets the general error (AC-11). Precedent for an object body: the `ConflictException` with `duplicateIndexes` in `content.service.ts`.

### 5. Distractors

The API returns `distractorPool`: up to 30 translations chosen at random from **all** learned words, passed ones included, with duplicates removed by `normalizeAnswer` (`@cro/shared`: trim, lowercase, NFC).

The web builds each question from the pool: drop entries equal to the correct translation after `normalizeAnswer`, shuffle, take two. If the learned words have at least three different translations, the pool has at least three, so every question and retry has at least two valid wrong options, even with a remainder of one word. If there are fewer than three, the question shows fewer options but never two identical ones (spec assumption). Removing duplicates also fixes repeated React keys in `SpeedQuizCard`, which uses the option text as the key.

### 6. Reset

`POST /dictionary/practice/speed-quiz/cycle-reset`, no body, 204. The class-level `BetterAuthGuard` gives 401 without a session; the user comes from `@CurrentUser()`.

One call: `dictionaryWordProgress.updateMany({ where: { word: { userId }, speedQuizPassed: true }, data: { speedQuizPassed: false } })`. It touches no other column. It also clears words that are passed but not learned right now, so they start clean in the new cycle.

### 7. Web

- `apps/web/src/api/dictionary.ts` gets `useStartSpeedQuiz()`, `useResetSpeedQuizCycle()` and `isNotEnoughLearnedWordsError(err)`. A separate start hook gives a typed response and stops Speed Quiz failures from mixing with `startPractice.isError`.
- `SpeedQuizResetDialog` follows `CycleResetDialog.tsx`: same `AlertDialog` primitives, owns its reset mutation, calls `onReset` on success. If the reset fails, the dialog stays open with `ErrorAlert` inside and the button works again, because an alert on the page would be hidden behind the dialog. While the reset is running, "back" and Escape do nothing, so a cancelled dialog can never start a quiz.
- `VocabularyPage` runs one `launchSpeedQuiz()` for both the card click and the restart after a reset. If the reset succeeds and the start fails, the dialog is closed and the general error is on the page; the next click starts a quiz.

## Tasks

1. **Schema and additive migration**
   - Files: `apps/api/src/prisma/schema.prisma`, `apps/api/src/prisma/migrations/<timestamp>_add_speed_quiz_cycle/migration.sql` (new; the timestamp must sort after `20261221000000`)
   - Change: add the two columns from Approach 1. The SQL must be exactly two statements:
     ```sql
     ALTER TABLE "DictionaryPracticeSession" ADD COLUMN "isSpeedQuiz" BOOLEAN NOT NULL DEFAULT false;
     ALTER TABLE "DictionaryWordProgress" ADD COLUMN "speedQuizPassed" BOOLEAN NOT NULL DEFAULT false;
     ```
   - How: follow `/migrate` (`.claude/commands/migrate.md`): generate, review, apply. **Local databases have drifted** (for example an extra `DictionaryWordProgress.progressPercent` column), so `prisma migrate dev` may offer a reset or put unrelated statements in the file. Never accept a reset, never run `migrate reset` or `db push`, and remove anything beyond the two statements above. If `migrate dev` cannot run:
     - generate the SQL without a database, using `prisma migrate diff` from the old schema file to the new one with `--script`;
     - ask the user before touching their local database. With consent, apply only this file with `prisma db execute --file`, then `prisma migrate resolve --applied <name>`.
   - Then run `npm run prisma:generate`, which the later tasks and the typecheck gate need.
   - Tests: CI applies all migrations to an empty database and fails on schema drift (`.github/workflows/ci.yml`). Existing tests stay green. Supports AC-2, AC-9 and AC-12.

2. **Shared contract and selection helpers**
   - Files: `packages/shared/src/types/index.ts`, `packages/shared/src/constants/index.ts`, `apps/api/src/modules/dictionary/speed-quiz.ts` (new), `apps/api/src/modules/dictionary/speed-quiz.spec.ts` (new)
   - Change: add the types from Approach 4 and `SPEED_QUIZ_NOT_ENOUGH_WORDS`. In `speed-quiz.ts` add the limits (12 minimum, 30 words, 30 pool entries) and two pure functions that do not modify their input: `pickQuizWords(unpassed)` and `buildDistractorPool(learnedWords)`.
   - Tests (`speed-quiz.spec.ts`):
     - `pickQuizWords`: 70 words give 30 unique ones from the input; 1, 2 and 12 words give all of them; two different stubs of `Math.random` give different sets (AC-1, AC-4).
     - `buildDistractorPool`: 12 words where 10 share one translation and 2 differ give 3 entries; translations that differ only in case or spaces count as one; the size is capped at 30 (AC-4).

3. **Start a quiz from unpassed words**
   - Files: `apps/api/src/modules/dictionary/dictionary-practice.service.ts`, `apps/api/src/modules/dictionary/dictionary-practice.service.spec.ts`, `apps/api/src/modules/dictionary/dictionary.controller.ts`
   - Change: add `startSpeedQuiz(userId): Promise<StartSpeedQuizResponse>` (Approach 4) and remove the `learnedOnly` branch from `startSession`. `startPractice` in the controller calls `startSpeedQuiz(user.id)` when `dto.learnedOnly` is set, otherwise `startSession`. Update its `@ApiOperation` description. `StartPracticeDto` does not change.
   - Tests (move the two existing Speed Quiz tests to `startSpeedQuiz`, then add):
     - 14 learned words with 1 and with 2 unpassed: only those are served, and the pool has at least 3 different translations (AC-4).
     - 12 learned, all passed: exactly `{ cycleExhausted: true }`, no `create` call (AC-5).
     - 11 learned, all passed, and 11 with some unpassed: `NotFoundException` whose body has the code, no `create` call (AC-10).
     - 12 learned and passed plus one new unpassed word: a quiz with that one word (AC-9).
     - Starting twice without finishing: nothing is marked, and the same unpassed words are available (AC-3).
     - With 12 and with 200 words there is one `findMany` and one `create`; `create` gets `isSpeedQuiz: true`.
     - `startSession` for the default and `wordIds` flows returns exactly the keys `sessionId`, `items`, `totalQuestions`, and its `create` data has no `isSpeedQuiz: true` (AC-12).

4. **Mark words as passed on finish**
   - Files: `apps/api/src/modules/dictionary/dictionary-practice.service.ts`, `apps/api/src/modules/dictionary/dictionary-practice.service.spec.ts`, `apps/api/src/modules/dictionary/dictionary.service.spec.ts`
   - Change: Approach 3. The rest of `finishSession` (attempts, percents, FSRS seeding, XP, response) is unchanged. Add `updateMany` and `$transaction` to the Prisma mock.
   - Tests:
     - Speed Quiz with one word correct at once, one wrong then correct, one wrong twice with target 0: `updateMany` gets the first two ids only, once each, and `where.word.userId` is the session user (AC-2, AC-12).
     - All answers wrong: no word is marked (AC-2).
     - `isSpeedQuiz: false`, with an `exerciseType` and without one: `updateMany` is never called (AC-12, sessions in flight).
     - XP step rejects: no word is marked and the session is not completed (AC-3).
     - Stateful in-memory Prisma fake with 70 learned words, start and finish repeated with correct answers: 30, 30, 10 words, no overlap, then `cycleExhausted` (AC-1, AC-5).
     - `dictionary.service.spec.ts`: the write data of `resetWordProgress`, `markWordAsLearned` and `updateWord` has no `speedQuizPassed` (passed stays passed; AC-9 relies on the default).

5. **Reset endpoint and controller tests**
   - Files: `apps/api/src/modules/dictionary/dictionary-practice.service.ts`, `apps/api/src/modules/dictionary/dictionary-practice.service.spec.ts`, `apps/api/src/modules/dictionary/dictionary.controller.ts`, `apps/api/src/modules/dictionary/dictionary.controller.spec.ts` (new)
   - Change: add `resetSpeedQuizCycle(userId): Promise<void>` and the route from Approach 6 with `@HttpCode(HttpStatus.NO_CONTENT)` and `@ApiOperation`.
   - Tests:
     - Service: exactly one `updateMany`, limited to the user through `word.userId`, with `data` equal to `{ speedQuizPassed: false }` and nothing else (AC-6, AC-8).
     - Controller, using the pattern of `apps/api/src/modules/exercises/exercises.controller.spec.ts` (real guard, `app.listen(0)`, `fetch`):
       - reset without a session gives 401 and the service is not called; with a session it gives 204 and passes the session user even when the body contains another `userId` (AC-8);
       - with the real practice service over a mocked Prisma, 5 learned words give HTTP 404 whose JSON has `code`, `message` and `statusCode` (AC-10), and an exhausted cycle gives 201 with `{ cycleExhausted: true }` (AC-5).

6. **Database-backed cycle spec**
   - Files: `apps/api/src/modules/dictionary/speed-quiz-cycle.db.spec.ts` (new)
   - Change: test only. Follow `apps/api/src/modules/progress/progress-summary.db.spec.ts`: it runs only with `TEST_DATABASE_URL`, fails on GitHub Actions when that is missing, uses a random `speed-quiz-test-` suffix and deletes its users in `after`. It uses real `DictionaryPracticeService`, `GamificationService` and `DictionaryReviewService`.
   - Tests:
     - 70 learned words give quizzes of 30, 30 and 10 without overlap, then the exhausted result (AC-1, AC-5).
     - Students A and B both have passed words; A resets: only A's flags change. For both, the percents, attempt counters, `lastPracticedAt`, review cards, `xpTotal` and streak are identical before and after (AC-6, AC-8).
     - A finishes a quiz with B's word id in the answers: B's flag stays `false`, both when B's word already has a progress row and when it has none (AC-12).
     - A word failed twice and then marked as learned is served again in the same cycle; a passed word that is reset and relearned is not (AC-2).
     - Deleting a word deletes its progress row with the flag.
   - Local run: point `TEST_DATABASE_URL` at a separate scratch database in the Docker Postgres, created by `prisma migrate deploy` on an empty database, not at the drifted development database.

7. **Web API hooks**
   - Files: `apps/web/src/api/dictionary.ts`, `apps/web/src/api/dictionary.test.tsx` (new)
   - Change: the two hooks and the error check from Approach 7. The error check reads `response.data.code` structurally, as `EditWordModal.tsx` reads the status, and accepts `unknown`. The reset invalidates no query, because no cached query contains the passed state.
   - Tests (pattern of `exercises.test.tsx`): both hooks call the right URL, and the reset sends no user id; the error check is true only for the code and false for a 404 without it, a 500, a network error without `response`, and `undefined` (AC-10, AC-11).

8. **Wrong options from the pool**
   - Files: `apps/web/src/features/exercises/SpeedQuiz/buildOptions.ts` (new), `buildOptions.test.ts` (new), `useSpeedQuiz.ts`, `SpeedQuizPage.tsx`, `SpeedQuizPage.test.tsx` (new), all in the same folder
   - Change: move `buildOptions` out of the hook and make it `buildOptions(correct, pool)` (Approach 5). Reuse `shuffle` from `../LetterPickExercise/helpers` and delete the local copy. `useSpeedQuiz` takes `distractorPool` as a third argument. `SpeedQuizPage` reads it from `location.state` and falls back to the translations of the quiz words when it is missing (a page state saved before the release). Timers, retry, finish payload and results navigation do not change.
   - Tests:
     - `buildOptions.test.ts`: always three different options including the correct one; duplicates of the correct answer in another case or with spaces are never offered; a pool with only one other translation gives two options, never a repeated one (AC-4).
     - `SpeedQuizPage.test.tsx` (fake timers), with one and with two words: three different options on the first question and on the retry (AC-4); the finish request has the same shape as before, with both answers of a retried word (AC-2); Stop and confirm sends no finish request (AC-3).

9. **Reset dialog and translations**
   - Files: `apps/web/src/features/exercises/SpeedQuiz/SpeedQuizResetDialog.tsx` (new), `SpeedQuizResetDialog.test.tsx` (new, same folder), `apps/web/src/i18n/locales/en.json`, `ru.json`, `uk.json`, `apps/web/src/i18n/locales.test.ts`
   - Change: the dialog from Approach 7 with props `open`, `onReset`, `onClose`. It clears a previous reset error when it closes. New keys, both under `exercises.speedQuiz`:

     | Key | en | ru | uk |
     |---|---|---|---|
     | `cycleExhaustedTitle` | All learned words passed | Все выученные слова пройдены | Усі вивчені слова пройдено |
     | `cycleExhausted` | You've gone through all your learned words in Speed Quiz. Reset and go through them again? Their learning progress won't change. | Вы прошли в Быстром тесте все выученные слова. Сбросить и пройти их заново? Прогресс изучения слов не изменится. | Ви пройшли у Швидкому тесті всі вивчені слова. Скинути й пройти їх знову? Прогрес вивчення слів не зміниться. |

     The buttons reuse `exercises.cycle.resetAndStart` and `exercises.cycle.back`, and the error reuses `common.error`. These exist in all three files and do not mention a topic.
   - Tests:
     - Role `alertdialog` with its title and description, and focus inside the dialog (AC-5).
     - Confirm sends one reset request and then calls `onReset`; "back" and Escape call `onClose` and send nothing; both do nothing while the reset is running (AC-6, AC-7).
     - Failed reset: the general error is shown in the dialog, `onReset` is not called, and a second confirm works (AC-11).
     - In en, ru and uk the dialog and its error show that language's strings, not keys (AC-13).
     - `locales.test.ts`: the two new keys and the three reused ones exist in all three files with matching placeholders (AC-13).

10. **Launch flow on the Vocabulary page**
    - Files: `apps/web/src/features/exercises/VocabularyPage.tsx`, `apps/web/src/features/exercises/VocabularyPage.test.tsx` (new)
    - Change: use `useStartSpeedQuiz`. Replace the boolean `speedQuizError` with `'notEnoughWords' | 'general' | null`. `launchSpeedQuiz()` navigates with `items`, `totalQuestions`, `sessionId` and `distractorPool`, or opens the dialog when `cycleExhausted` is true. `onReset` closes the dialog and calls `launchSpeedQuiz()`. Starting any mode clears the other mode's old alert, so only one is shown. Update the module comment.
    - Tests (pattern of `TopicExercisesPage.test.tsx`: mocked `apiClient`, stub quiz route):
      - Normal start opens the quiz route with the pool in its state.
      - Exhausted: the page stays, the dialog opens, no 12-word warning (AC-5).
      - Confirm: one reset request, then one start request, and the quiz opens with no other click (AC-6).
      - "Back" and Escape: the dialog closes, no reset request; the next click opens it again (AC-7).
      - 404 with the code: the warning is shown, no dialog (AC-10).
      - 500, network error and 404 without the code: the general error, no warning, no navigation, and a second click works; the same when the start after a successful reset fails (AC-11).
      - A practice mode still starts and shows its own `noWords` alert when it fails (AC-12).

11. **Documentation (in English)**
    - Files:
      - `apps/api/CLAUDE.md`: the two columns, the start and reset endpoints, a design note on the cycle and ownership check, the new `*.db.spec.ts` file
      - `apps/web/CLAUDE.md`: the Speed Quiz launch, dialog and errors
      - `packages/shared/CLAUDE.md`: the response union, the error code, the cycle rule
      - `docs/exercises.md`: a Speed Quiz section with the cycle rules, API contract, distractors and reset; correct the sentence that says only counters change without `exerciseType`
      - `docs/design-web.md`: sections 3.8 (card and errors table), 3.12a (wrong options, session end) and 5 (new dialog)
      - `docs/user-stories.md`: new bullets under US-4.6 for no repeats, the reset dialog and the general error. The existing Russian text and the known issues list are not edited.
    - Tests: none of its own. Finish by running all four gates: lint, typecheck, test, build.

## Acceptance criteria coverage

| Criterion | Task(s) | Test |
|---|---|---|
| AC-1 | 2, 4, 6 | `dictionary-practice.service.spec.ts`: 70 words give 30, 30, 10 without overlap; the same in `speed-quiz-cycle.db.spec.ts` |
| AC-2 | 4, 6, 8 | `dictionary-practice.service.spec.ts`: first try and retry are marked, two mistakes are not; `speed-quiz-cycle.db.spec.ts`: failed word relearned and served again; `SpeedQuizPage.test.tsx`: finish payload |
| AC-3 | 3, 4, 8 | `dictionary-practice.service.spec.ts`: start marks nothing, failed finish marks nothing; `SpeedQuizPage.test.tsx`: Stop sends no finish request |
| AC-4 | 2, 3, 8 | `dictionary-practice.service.spec.ts`: remainder of 1 and 2 words; `speed-quiz.spec.ts`: pool with duplicates; `buildOptions.test.ts` and `SpeedQuizPage.test.tsx`: three different options, retry included |
| AC-5 | 3, 5, 9, 10 | `dictionary-practice.service.spec.ts`: exhausted result, no session; `dictionary.controller.spec.ts`: 201 with `cycleExhausted`; `VocabularyPage.test.tsx`: dialog, no warning |
| AC-6 | 5, 6, 9, 10 | `VocabularyPage.test.tsx`: confirm resets and opens the quiz with no second click; `speed-quiz-cycle.db.spec.ts`: all words unpassed after reset |
| AC-7 | 9, 10 | `VocabularyPage.test.tsx`: "back" and Escape send no reset, next click reopens the dialog; `SpeedQuizResetDialog.test.tsx` |
| AC-8 | 5, 6 | `speed-quiz-cycle.db.spec.ts`: only student A's flags change, everything else identical; `dictionary.controller.spec.ts`: 401 without a session |
| AC-9 | 3, 4 | `dictionary-practice.service.spec.ts`: new learned word gives a quiz, not the exhausted result; `dictionary.service.spec.ts`: `markWordAsLearned` does not set the flag |
| AC-10 | 3, 5, 7, 10 | `dictionary-practice.service.spec.ts`: 11 words, passed or not, no session; `dictionary.controller.spec.ts`: 404 body with the code; `VocabularyPage.test.tsx`: warning, no dialog |
| AC-11 | 7, 9, 10 | `VocabularyPage.test.tsx`: 500, network error, 404 without the code, start failing after a reset; `SpeedQuizResetDialog.test.tsx`: failed reset and retry |
| AC-12 | 3, 4, 6, 10 | `dictionary-practice.service.spec.ts`: other sessions never mark words, response keys unchanged; `speed-quiz-cycle.db.spec.ts`: another student's word is not marked |
| AC-13 | 9 | `locales.test.ts`: keys in en, ru and uk; `SpeedQuizResetDialog.test.tsx`: dialog and error in each language |

## Risks and rollback

- **Local migration drift.** The main practical risk. `prisma migrate dev` may propose a reset that deletes local data. Task 1 has the safe path; the user decides about their own database.
- **Production migration.** Adding a `NOT NULL` column with a constant default does not rewrite the table on PostgreSQL 17; it needs only a short lock. No existing row changes meaning, and all learned words start as unpassed.
- **Deploy order.** `buildspec.yml` runs `scripts/deploy/api.sh` first (migration, then API rollout) and `scripts/deploy/frontends.sh` second. The order needs no change. Compatibility in between:

  | Combination | Result |
  |---|---|
  | Old API, new columns (during rollout) | Works. The defaults fill the columns. A quiz started or finished by an old task marks nothing, so its words may repeat once. |
  | New API, old web (until the page is reloaded) | A normal quiz works. With a remainder of 1-2 words the old page shows fewer than three options. With an exhausted cycle it returns to the Vocabulary page without a message. No crash. |
  | New web, old API (only after an API-only rollback) | Quizzes work through the fallback options. Too few words shows the general error, because the old API sends no code. Roll both back together. |

- **Loading all learned words on start.** One query with four small fields per word. The default practice flow already loads the whole dictionary, with more fields.
- **Database spec is skipped locally** without `TEST_DATABASE_URL`. The unit tests cover the same rules with mocks, and CI always runs the database spec. The verify stage should run it once against a scratch database.
- **Existing security gap, not fixed here.** `finishSession` updates progress by `wordId` without checking the owner. A crafted request can change another student's attempt counters and, through `speedQuizOutcomes`, set their percents to 0. This plan protects only the new passed flag, as AC-12 requires. It should get its own task soon.
- **Rollback.** Revert the PR and redeploy. Leave the two columns in place: the old code ignores them, and dropping them would need a destructive migration.
- **Infrastructure.** No Terraform changes; no resources are created, changed, replaced or destroyed.

## Out of scope

- The ownership check for attempts and percents in `finishSession` (see Risks), and the duplicate-answer limits described in `docs/prd-api-security-hardening-and-test-coverage.md`.
- Making the whole of `finishSession` atomic, which would also stop double XP from two simultaneous finishes. That behaviour exists today.
- A cycle progress indicator, an early reset, and a message on the results page (spec non-goals).
- The known Speed Quiz text issues in `docs/user-stories.md`.
- Removing the other local copies of `shuffle`, and cleaning up abandoned practice sessions.
