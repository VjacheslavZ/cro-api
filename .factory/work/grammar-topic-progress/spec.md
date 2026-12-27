# Spec: Grammar topic progress (per exercise type and per topic)

<!-- Section headings stay in English: scripts check them. Write the content in the user's language. -->

## Problem
In grammar exercises (`/exercises/grammar` and `/exercises/:topicId`), a student cannot see how far they are through a topic. Items are served in cycles: each session takes up to `ITEMS_PER_SESSION` items that are still unseen in the current cycle. The student only finds out they have finished when every item is done and starting another session shows the "cycle exhausted" dialog ("Вы прошли все задания в этой теме!"). Until then, nothing shows whether they are at 10% or 90% of a topic, or how many items are left.

The API already tracks per-item cycle state in `UserExerciseProgress` (`seenInCurrentCycle`, `cycleNumber`, keyed by user + exercise type + item, with `topicId`). That data is never shown to the student.

## Goal
Show each student their progress through the current cycle. The topic page shows it on every exercise-type card ("50%", "50 / 100"). The topic list shows it on every topic card, as one figure across all enabled exercise types of the topic. Both views must be accurate right after a session is finished or a cycle is reset.

## Non-goals
- No mastery or accuracy-based progress: correct and incorrect answers count the same. `correctAttempts` / `totalAttempts` are not used.
- No progress for the dictionary, Learn Words / vocabulary, FSRS review or lessons.
- No mobile app work (`apps/mobile` does not exist) and no admin panel changes.
- No change to the cycle logic itself. Session size, item order, when items are marked seen, `markItemsSeen`, `resetCycle` and `initializeProgressForTopic` semantics all stay as they are.
- No counting of items from abandoned or unfinished sessions. Only finished sessions mark items as seen, as today.
- No per-user data in the shared, Redis-cached `GET /content/topics` / `GET /content/topics/:id` responses.
- No Prisma schema migration unless the plan shows that one is strictly required. The existing tables are enough to compute the numbers.
- No progress history, no per-cycle statistics, and no display of the cycle number.
- No change to the text or flow of the existing "cycle exhausted" dialog or the session results page.

## Acceptance criteria
<!-- Each criterion is testable and numbered. The test engineer writes at least one test per criterion. -->
Definitions used below, for a given user, topic and exercise type T:
- **total(T)** is the number of items of type T that currently exist in that topic's item table (`TypeTheAnswerItem`, `FlashcardItem`, `FillInBlankItem` or `BuildSentenceItem`, filtered by `topicId`).
- **done(T)** is the number of those existing items that have a `UserExerciseProgress` row for this user and type with `seenInCurrentCycle = true`. Progress rows whose item no longer exists, or no longer belongs to this topic, are not counted. A row from one user never counts for another.
- **percent(T)** = `floor(done(T) * 100 / total(T))`. 100% appears only when done = total.
- **Topic aggregate**: only enabled exercise types (`ExerciseTopicType` rows) with total > 0 count. The topic's done = the sum of done(T), its total = the sum of total(T), and percent = `floor(done * 100 / total)`. The aggregate is weighted by items, not an average of per-type percents.

- AC-1: **Given** a request with no valid student session, **when** it calls the new grammar-progress endpoint(s), **then** the response is HTTP 401 and contains no progress data.
- AC-2: **Given** a signed-in student and an active topic with 100 FLASHCARDS items, of which 50 have a progress row for this student with `seenInCurrentCycle = true`, **when** the student requests progress for that topic, **then** the FLASHCARDS entry has `done = 50`, `total = 100`, `percent = 50`. **And** given a second student with no progress rows for the topic, **when** that student requests the same topic, **then** their FLASHCARDS entry is `done = 0`, `total = 100`, `percent = 0`. Each student's progress never affects the other's.
- AC-3: **Given** an enabled exercise type that the student has never started (no `UserExerciseProgress` rows for it), **when** progress is requested, **then** that type is returned with `done = 0`, `total = N` (the number of items in the topic) and `percent = 0`. The request does not create any `UserExerciseProgress` rows.
- AC-4: **Given** a student whose current cycle for a type had 10 of 10 items done, **when** an admin adds 5 items to that type and deletes 2 of the previously done items, **then** the next progress request returns `total = 13` and `done = 8`. Added items count toward total but not done, even without progress rows yet. Orphan progress rows of the deleted items are ignored. done never exceeds total.
- AC-5: **Given** a topic with TYPE_THE_ANSWER enabled (done 30 of 40), FILL_IN_BLANK enabled (done 0 of 60), FLASHCARDS enabled with 0 items, and BUILD_SENTENCE items present but the type not enabled, **when** progress is requested, **then** the topic aggregate is `done = 30`, `total = 100`, `percent = 30`. The 0-item type and the disabled type are excluded from the aggregate. **And** a topic where every enabled type has 0 items, or no type is enabled, is reported with `total = 0` and the web app shows no progress for it. **And** a type with done 199 of 200 gives `percent = 99`, not 100.
- AC-6: **Given** a student on `/exercises/:topicId`, **when** the page loads, **then** every enabled exercise-type card that has at least one item shows that type's percent ("50%"), the count in the form "done / total" ("50 / 100"), and a progress bar with an accessible value equal to the percent (`role="progressbar"` with `aria-valuenow`, or equivalent). An unstarted type shows "0%" and "0 / N". A type with 0 items shows no progress element. The Start button and the cycle-reset dialog behave as before.
- AC-7: **Given** a student on `/exercises/grammar`, **when** the topic list loads, **then** every topic card whose aggregate total is greater than 0 shows the aggregate percent, the count "done / total" and a progress bar (with the same accessible value rule as AC-6). A topic the student has never practised shows "0%" and "0 / N". The exercise-type badges and the link to the topic stay as they are. **And** if the progress request fails, the topic list and the exercise-type cards still render and work, just without progress, and no error screen replaces the page.
- AC-8: **Given** a student finishes a session of type T in a topic (`POST /exercises/sessions/:id/finish` succeeds), **when** they go back to `/exercises/:topicId` or `/exercises/grammar` in the same browser session without a full page reload, **then** the type card and the topic card show the updated done count and percent, without stale cached values.
- AC-9: **Given** a student whose current cycle for type T is complete (100%, "N / N"), **when** they confirm the reset in the cycle-reset dialog (`POST /exercises/cycle-reset`), **then** the API reports `done = 0`, `percent = 0` for T. If the user returns to the topic page or topic list without finishing the session that starts automatically after the reset, the web app shows "0%" and "0 / N" for T, and the topic aggregate drops by T's share. Other exercise types of the topic and other topics keep their values.
- AC-10: **Given** the web app in Russian, Ukrainian or English, **when** a progress element is rendered, **then** every new user-facing string (accessible labels included) comes from i18n keys present in `ru.json`, `uk.json` and `en.json` under `apps/web/src/i18n/locales/`. No new string is hard-coded and none falls back to its key.
- AC-11: **Given** the existing grammar flow, **when** a student starts a session, answers items, finishes it, reaches the end of a cycle and resets it, **then** the existing behaviour is unchanged: `GET /content/topics` and `GET /content/topics/:id` return the same shape as before with no per-user fields, the `content:topics` cache stays shared, session creation still returns `cycleExhausted: true` when every item is seen, and the existing API and web test suites pass.

## Constraints
- **Caching**: per-user progress must not be stored in or mixed into the shared Redis `content:topics` cache, or any other cache key shared between users. It needs its own authenticated endpoint (or endpoints), behind `BetterAuthGuard` like `/exercises/*`, and the user id comes from the session, never from a request parameter. The exact route and response shape are for the plan to decide, and must be documented in `apps/api/CLAUDE.md` (Key API Endpoints) and Swagger.
- **Performance**: the topic list must get progress for all active topics in a fixed number of HTTP requests, not one per topic. On the server, the number of DB queries must not grow with the number of topics or items (no per-topic or per-item query loops). Counting must be done in the database (count / groupBy / joins), not by loading item rows into memory.
- **Topics in scope**: only active topics (`isActive = true`) are reported, the same set as `GET /content/topics`. For an unknown or inactive topic id, a per-topic request answers 404 rather than returning numbers.
- **Freshness on the web**: after `finishSession` and `cycle-reset` succeed, the web app must invalidate or refetch the progress queries (TanStack Query) so that AC-8 and AC-9 hold without a reload.
- **UI**: use existing design tokens and the existing shadcn `Progress` component (`apps/web/src/components/ui/progress.tsx`), no hard-coded palette classes, and keep it readable in light and dark themes. Topic cards in the 1/2/3-column grid must not overflow on narrow screens.
- **Shared types**: if the response type is shared with the web app, it goes in `@cro/shared`.
- **Tests**: backend tests use `node:test` and cover the counting rules (orphans, new items, disabled and empty types, user isolation, reset, floor rounding). Frontend tests use Jest + React Testing Library and assert text and `aria-valuenow`, not computed styles.
- **Docs**: update `docs/exercises.md` (per the api-doc-maintenance skill) and `apps/web/CLAUDE.md` / `apps/api/CLAUDE.md` where behaviour or endpoints are described.
- **Data safety**: no destructive data changes. Existing `UserExerciseProgress` rows must not be modified or deleted by this feature. Orphans are ignored, not cleaned up.

## Affected areas
- API: `apps/api/src/modules/progress/` (`ProgressService` or a new read method, and a new or extended controller), `apps/api/src/modules/exercises/exercises.controller.ts` (if the endpoint lives under `/exercises`), and read access to `ExerciseTopic`, `ExerciseTopicType`, the four item tables and `UserExerciseProgress` in `apps/api/src/prisma/schema.prisma` (no changes expected).
- API, unchanged but must not regress: `apps/api/src/modules/content/content.service.ts` / `content.controller.ts` (`getActiveTopics`, the `content:topics` cache) and `apps/api/src/modules/exercises/exercises.service.ts` (`createSession`, `finishSession`, `resetCycle`).
- Shared: `packages/shared/src/types/` (progress response type).
- Web: `apps/web/src/api/` (new progress query hook(s) and invalidation in `exercises.ts` finish and reset mutations), `apps/web/src/features/exercises/ExercisesPage.tsx` (topic cards), `apps/web/src/features/exercises/TopicExercisesPage/TopicExercisesPage.tsx`, `ExerciseTypeList.tsx`, `ExerciseTypeCard.tsx`, `apps/web/src/features/exercises/CycleResetDialog.tsx` and `SessionResultsPage.tsx` / `SessionPage.tsx` (only where invalidation is triggered).
- i18n: `apps/web/src/i18n/locales/ru.json`, `uk.json`, `en.json`.
- Docs: `apps/api/CLAUDE.md`, `apps/web/CLAUDE.md`, `docs/exercises.md`.

## Open questions
- None.
