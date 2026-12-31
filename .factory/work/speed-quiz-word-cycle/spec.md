# Spec: Speed Quiz does not repeat passed words, and offers a reset when all words are passed

## Problem
Speed Quiz (on `/exercises/vocabulary`) tests fully learned words, meaning words with all four progress percents at 100. When a quiz starts, the API takes up to 30 learned words with no defined order and keeps no record of what it served before. A student with more than 30 learned words therefore gets practically the same 30 every time, and the rest are never tested.

The student also has no way to know that they have been through all their learned words, and no way to start a new round. Grammar exercises already have this: a cycle, a "you've completed everything" dialog and a reset.

## Goal
Speed Quiz works in cycles. A word answered correctly in a finished quiz does not appear again until the cycle is reset, so repeated quizzes cover all learned words. When every learned word is passed, the next launch tells the student and offers a reset that starts a new quiz at once.

**Terms**
- *Learned word*: a word in the student's dictionary with all four progress percents at 100 (unchanged).
- *Passed word*: a word with at least one correct answer, on the first try or on the retry, in a Speed Quiz finished in the current cycle.
- *Unpassed word*: any other learned word.

## Non-goals
- No change to the quiz mechanics: 5 seconds per question, one retry after the first mistake, all four percents set to 0 after two mistakes on a word, XP and streak rules, the results page.
- No change to the limits: up to 30 words per quiz, at least 12 learned words in total to start.
- No cycle for other modes: Learn Words, the four practice modes, Revision (FSRS) and grammar exercises behave as before.
- No cycle progress indicator (such as "40 of 100 passed") and no way to reset before all words are passed.
- No "all words passed" message on the results page. The student is told on the next launch.
- No resuming of an interrupted quiz.
- No fixes for the other known Speed Quiz text issues listed in `docs/user-stories.md`.

## Acceptance criteria
- AC-1 (no repeats): **Given** a student with 70 learned words, all unpassed, **when** they finish quizzes one after another and answer every word correctly, **then** the quizzes contain 30, 30 and 10 words, and no word appears in more than one of them.
- AC-2 (what counts as passed): **Given** a quiz in progress, **when** the student finishes it, **then** a word answered correctly on the first try or on the retry is passed and is not served again in this cycle. A word with no correct answer stays unpassed: its percents drop to 0 as today, and once it is learned again it can be served in the same cycle.
- AC-3 (interrupted quiz): **Given** a quiz in which some words were already answered correctly, **when** the student leaves without finishing it (Stop, closing the tab, reloading), **then** no word becomes passed and all of its words can still be served.
- AC-4 (quiz from the remainder): **Given** a student with at least 12 learned words, of which N are unpassed (1 ≤ N < 30, including N = 1 and N = 2), **when** they start Speed Quiz, **then** the quiz contains exactly those N words and no passed words. Every question, including retries, shows three different options: the correct translation and two translations of the student's other learned words, which may be passed words.
- AC-5 (all passed): **Given** a student with at least 12 learned words, all passed, **when** they click Speed Quiz, **then** the API reports that the cycle is exhausted, in a form distinct from the "not enough learned words" error, and creates no practice session. The page stays on `/exercises/vocabulary` and opens a dialog that says all learned words are passed and offers "reset and start" and "back". The "not enough words" warning is not shown.
- AC-6 (reset and start): **Given** the dialog from AC-5, **when** the student confirms, **then** all their learned words become unpassed and a new quiz of up to 30 words opens at once, with no second click on Speed Quiz.
- AC-7 (cancel): **Given** the dialog from AC-5, **when** the student clicks "back" or closes it with Escape, **then** the dialog closes, no quiz starts and nothing is reset. The next click on Speed Quiz opens the dialog again.
- AC-8 (reset scope): **Given** two students with passed words, **when** one of them resets the cycle, **then** only that student's cycle changes. For both students the four progress percents, the attempt counters, the FSRS review cards, XP and streak stay the same. A reset request without a student session gets 401.
- AC-9 (words learned mid-cycle): **Given** a student whose learned words are all passed, **when** another word becomes learned (through practice or "mark as learned"), **then** it is unpassed, and the next launch starts a quiz with that word instead of the reset dialog.
- AC-10 (not enough words): **Given** a student with fewer than 12 learned words in total, whether passed or not, **when** they click Speed Quiz, **then** they see the existing "at least 12 fully learned words" warning, the reset dialog does not open and no session is created.
- AC-11 (failures): **Given** the reset or the quiz start fails for any reason other than "not enough learned words" (for example a network error or a 500), **when** the student clicks Speed Quiz or confirms the reset, **then** they see a general error message, not the "at least 12 words" warning. No quiz opens, and they can try again.
- AC-12 (other modes and other users' words): **Given** a finished session of Learn Words or of one of the four practice modes, **when** the student then starts Speed Quiz, **then** the correct answers from that session have not made any word passed. **And given** a finish request that contains the id of another student's word, **then** that word's passed state does not change.
- AC-13 (languages): **Given** the interface in Russian, Ukrainian or English, **when** the dialog or the general error is shown, **then** all of its text is in that language and talks about learned words, not about a "topic" as the grammar dialog does. The new keys exist in all three locale files.

## Constraints
- **Data safety**: any schema change is additive and goes through the project's `/migrate` workflow (generate, review, apply). No existing dictionary, progress, review or session data is deleted or rewritten. No `prisma migrate reset` or `prisma db push`.
- **Existing students**: after the release every learned word is unpassed. Past quizzes are not counted, because stored sessions do not record that they were Speed Quizzes.
- **Persistence**: the cycle is stored on the server per student, so it survives a reload, a new login and a change of device. Deleting a word or an account also removes its cycle state.
- **Security**: the start, finish and reset operations take the student from the session, never from the request body. As today, the server trusts the client's `isCorrect` for the student's own words.
- **API compatibility**: responses for other practice modes keep their current shape. Shared request and response types live in `@cro/shared`.
- **Performance**: starting and resetting must not run one query per word.
- **Accessibility**: the dialog uses the same accessible alert dialog pattern as the grammar reset dialog (role, focus, Escape).
- **Dependencies**: no new runtime dependencies.
- **Documentation language**: all documentation for this task is in English: the spec, plan, review, PR description, code comments and the project docs listed under Affected areas. Only the ru and uk locale strings are in other languages.
- **Gates**: `npm run lint`, `npm run typecheck`, `npm run test` and `npm run build` pass.

**Assumptions** (defaults chosen for this spec; correct them at approval if they are wrong)
- When more than 30 words are unpassed, the 30 are picked at random, so an interrupted quiz or a new cycle does not always bring the same set in the same order.
- A passed word stays passed until the cycle is reset, even if the student resets its learning progress and learns it again in the meantime.
- The 12-word minimum is checked first. If double mistakes bring the total below 12 mid-cycle, the student sees the "not enough words" warning even though unpassed words remain. The cycle is kept and continues once there are 12 learned words again.
- If fewer than three different translations exist among all the student's learned words, a question may show fewer than three options, but never two identical ones.

## Affected areas
- **API**, `apps/api/src/modules/dictionary/`: Speed Quiz start (the `learnedOnly` branch) and finish in `dictionary-practice.service.ts`, a new reset operation in `dictionary.controller.ts`, DTOs, `dictionary-practice.service.spec.ts`.
- **Data**: `apps/api/src/prisma/schema.prisma` and one additive migration for the per-word cycle state.
- **Shared types**: `packages/shared/src/types/index.ts` (practice session start response).
- **Web**: `apps/web/src/features/exercises/VocabularyPage.tsx` (launch, dialog, errors), `apps/web/src/features/exercises/SpeedQuiz/` (source of the wrong options), `apps/web/src/api/dictionary.ts`, a reset dialog modelled on `CycleResetDialog.tsx`, and tests for these.
- **Translations**: `apps/web/src/i18n/locales/{ru,uk,en}.json`.
- **Docs**: `apps/api/CLAUDE.md`, `apps/web/CLAUDE.md`, `packages/shared/CLAUDE.md`, `docs/exercises.md`, `docs/design-web.md` (Speed Quiz sections), `docs/user-stories.md` (US-4.6).

## Open questions
- None
