# Plan: Learn Words results show which words are learned, which are in progress, and their progress percent

Spec: `spec.md` (approved 2026-12-31)

## Approach

### 1. Where the progress comes from: the finish response

`POST /dictionary/practice/sessions/:id/finish` gets one additive, optional field, `wordProgress`: the state of the answered words after the answers are saved. The session page already passes finish responses to the results page through `location.state`, so no new request is needed.

| Point | Finish response (chosen) | Separate read endpoint |
|---|---|---|
| Size | One field, one query | New route, DTO, hook, query key, loading and retry states |
| AC-2 "after all four steps" | Read after the writes in the same request | Must be ordered after the last finish |
| AC-6 | Missing field means "unavailable"; there is no loading phase | Loading and error states on the page |
| AC-7 | The existing guard, plus an owner filter on the read | The same filter in a second place |
| AC-8 | `location.state` survives reload and Back, and holds the words | Only the ids survive; a refetch is needed |
| Stale cache | Nothing is cached, so nothing can be stale | Needs its own key and invalidation |

The spec allows a revisited page to show the result as it was at the end of the session.

### 2. API

**One definition.** New file `apps/api/src/modules/dictionary/word-progress.ts`, extracted from `mapWord` in `DictionaryService.getWords`:

- `WORD_PERCENTS_SELECT`: Prisma select of the four percent columns.
- `summarizeWordProgress(progress | null)`: the four percents (0 without a row), `progressPercent` (`Math.round` of the average) and `isLearned` (all four equal 100).

`getWords` and `finishSession` both use it.

**`finishSession`** (`dictionary-practice.service.ts`), after the existing `$transaction`:

- Only when `exerciseType` was sent, so Speed Quiz does no extra read.
- One `userDictionaryWord.findMany({ where: { id: { in: uniqueAnsweredIds }, userId }, select: { id, wordHr, translation, progress: { select: WORD_PERCENTS_SELECT } } })`. No query per word.
- Ownership is checked on the **word's** `userId`. The answer upsert can create a progress row with the caller's `userId` for another student's word, so `progress.userId` proves nothing.
- The read is in its own `try/catch`. On failure the service logs a warning (session id and error name only, no word text) and leaves the field out. The session is already saved, so a failed read must not turn the finish into a 500.

**Shared types** (`packages/shared/src/types/index.ts`):

```ts
/** State of one answered word after a finished practice session. */
export interface PracticeWordProgress extends DictionaryPracticeItem {
  progressPercent: number;
  isLearned: boolean;
}
// in FinishDictionaryPracticeResponse:
/** The student's own answered words. Absent for Speed Quiz or when it could not be read. */
wordProgress?: PracticeWordProgress[];
```

The standalone practice modes also send `exerciseType`, so their response gains the field too. `DictionaryPracticePage` copies named fields into its state and ignores it.

### 3. Web

- `LearnWordsSessionPage` adds `wordIds` (the chosen order) to the state it passes on. It does not pass its `words`, because they hold the percents from before the session.
- `LearnWordsResultsPage` reads `wordProgress` **only from the last finish response**; earlier steps hold intermediate values. It orders the words by `wordIds` and leaves out ids without progress. If the field is absent or no word is left, it shows the AC-6 message.
- New presentational component `LearnWords/SessionWordGroups.tsx` renders the two groups from existing `Progress` and `Badge`, following `WordRow.tsx`.

**Redirect without state.** The page now calls `navigate()` during its first render. The installed React Router ignores `navigate()` until the component has mounted (`activeRef` in `useNavigateUnstable`) and only logs a warning. From reading the source, a direct open may therefore show an empty page instead of redirecting; this was not checked in a browser. Replace the call with `<Navigate to="/exercises/vocabulary/learn" replace />`, as `app/guards.tsx` does. Destination and `replace` stay the same.

**`fetchMe()`.** `AuthGuard` unmounts its children when a session exists but `user` is null, which happens after `fetchMe` is *rejected*. The router sits above `AuthGuard`, so `location.state` survives. The order `fetchMe()` then `navigate()` does not change. No component state may hold the word list.

**TanStack Query.** No new query or key. `useFinishDictionaryPractice` already invalidates `['dictionary-words']`, so My Dictionary refetches when opened, despite the 5-minute `staleTime`. No code change; a test pins it.

### 4. Layout for AC-9

Each row has a text column (`min-w-0 flex-1 wrap-anywhere`, no `truncate`) and a `shrink-0` column with the bar and percent, or the badge. The bar has no `max-md:hidden`. There is no inner scroll area. Only colour tokens are used, so both themes work.

## Tasks

1. **Shared progress definition**
   - Files: `apps/api/src/modules/dictionary/word-progress.ts` (new), `word-progress.spec.ts` (new), `dictionary.service.ts`, `dictionary.service.spec.ts` (same folder)
   - Change: add the helper from Approach 2 and use it in `getWords` (select and `mapWord`). The `getWords` response does not change.
   - Tests (`node:test`):
     - `word-progress.spec.ts`: no row gives 0% and not learned; two passed give 50; three give 75; four give 100 and learned; 100/100/100/99 gives 100 and **not** learned (AC-2, AC-4).
     - `dictionary.service.spec.ts`: existing tests stay green; add the 100/100/100/99 word to `getWords` (AC-4).

2. **`wordProgress` in the finish response**
   - Files: `packages/shared/src/types/index.ts`, `apps/api/src/modules/dictionary/dictionary-practice.service.ts`, `dictionary-practice.service.spec.ts`, `dictionary.controller.ts`, `dictionary.controller.spec.ts` (same folder)
   - Change: the types and the read from Approach 2. Update the JSDoc and the `@ApiOperation` description. In the service spec, make the `userDictionaryWord.findMany` mock return `[]` by default.
   - Tests, `dictionary-practice.service.spec.ts`:
     - Returns id, text, percent and learned state; the existing fields keep their values.
     - The read runs after the last upsert and the transaction (AC-2).
     - 20 answers cause one `findMany`, with unique ids and `where.userId` of the session user (AC-7, performance).
     - The read rejects: the finish resolves, the session is completed, `wordProgress` is absent (AC-6).
     - Without `exerciseType` there is no read and no field.
   - Tests, `dictionary.controller.spec.ts` (real guard and practice service, mocked Prisma that applies `where.userId`):
     - Finish without a session gives 401 and reads or writes no word (AC-7).
     - Finish with one own and one foreign word id: the response has the own word only, and the raw JSON contains neither the foreign id nor its text or translation (AC-7).

3. **Database-backed check**
   - Files: `apps/api/src/modules/dictionary/learn-words-progress.db.spec.ts` (new)
   - Change: test only. Follow `speed-quiz-cycle.db.spec.ts`: runs only with `TEST_DATABASE_URL`, fails on GitHub Actions without it, uses a random `learn-words-test-` suffix, deletes its users in `after`.
   - Tests:
     - A full four-step session with words passing 4, 2 and 0 exercises: the last response gives learned, 50% and 0% (AC-1, AC-2).
     - Letter-pick and matching at 100 before the session: passing the other two gives learned; passing one gives 75%, even with letter-pick and matching answered wrongly (AC-3).
     - For every session word, plus one at 100/100/100/99, the percent and learned state equal those from `DictionaryService.getWords` (AC-4).
     - Another student's word, with and without an existing progress row, is absent from the response (AC-7).
   - Local run: use a separate scratch database, created empty and migrated with `prisma migrate deploy`. **Never the development database.** CI runs this spec on its throwaway database.

4. **Word groups component and translations**
   - Files: `apps/web/src/features/exercises/LearnWords/SessionWordGroups.tsx` (new), `SessionWordGroups.test.tsx` (new), `apps/web/src/i18n/locales/{en,ru,uk}.json`, `apps/web/src/i18n/locales.test.ts`
   - Change: prop `words: PracticeWordProgress[]`, already ordered. For each non-empty group, "Learned" first, render a `<section>` labelled by its `<h2>` and a `<ul>`. The bar gets `value`, an `aria-label` with the Croatian word, and `getAriaValueText` returning the same `N%` as the visible number (the default follows the browser locale).

     In the table, `<word>` stands for the i18next interpolation variable `word` (double curly braces in the JSON files).

     The "Learned" heading and badge reuse `exercises.learnWords.learned`. New keys under `exercises.learnWords`:

     | Key | en | ru | uk |
     |---|---|---|---|
     | `inProgress` | In progress | В процессе изучения | У процесі вивчення |
     | `wordProgressLabel` | Progress: <word> | Прогресс: <word> | Прогрес: <word> |
     | `wordProgressUnavailable` | Word progress could not be loaded. You can check it in My Dictionary. | Не удалось загрузить прогресс слов. Его можно посмотреть в словаре. | Не вдалося завантажити прогрес слів. Його можна переглянути у словнику. |

   - Tests:
     - Mixed words: two groups in the right order, each word once with its translation, badge without a bar for learned words, one bar and one number for the others (AC-1, AC-2).
     - A 100% word with `isLearned: false` is in "In progress" with 100% (AC-4).
     - All learned, and none learned: the other heading and list are absent (AC-5).
     - 20 long words: 20 list items, text has `wrap-anywhere` and no `truncate`, no bar has a hiding class (AC-9, classes only).
     - `it.each` over en, ru and uk: level-2 headings, lists, bar name with the word, `aria-valuenow` and `aria-valuetext` matching the visible percent, and "Learned" as text (AC-10). Restore the language afterwards.
     - `locales.test.ts`: the three new keys and `learned` in all three files with equal placeholders (AC-10).

5. **Results page**
   - Files: `apps/web/src/features/exercises/LearnWords/LearnWordsResultsPage.tsx`, `LearnWordsResultsPage.test.tsx` (new)
   - Change: Approach 3. The groups, or the message in a neutral `Alert` with `AlertTitle`, go between the score card and the buttons. Replace the render-time `navigate()` with `<Navigate>`. `wordIds` is optional in the state type; without it, keep the response order. Update the module comment.
   - Tests:
     - Score, XP, streak, both groups and both buttons are shown; each button goes to its current target, with and without `collectionId` (AC-1).
     - Words follow `wordIds`, not the response order (AC-1).
     - The four responses hold different percents for one word: only the last is shown (AC-2, AC-6).
     - `wordProgress` absent, empty, or present only in earlier steps: the message is shown, there are no groups, and the score and buttons work (AC-6).
     - Progress missing for one of three words: the other two are shown, without the message (AC-6).
     - Everything is present on the first render, without waiting: there is no loading phase (AC-6).
     - Reload: under a real `BrowserRouter`, navigate with state, unmount the whole tree and render it again; the same words, groups and percents appear (AC-8).
     - Leave through "Back to Dictionary" and return with history back: the same content (AC-8).
     - No state, and empty `allResults`: the setup route opens on the first render, and the redirect replaces the history entry (AC-8).
     - Inside the real `AuthGuard` (mocked `authClient.useSession` and `apiClient`): `fetchMe` fails, the page unmounts, the next `fetchMe` succeeds, and the word list is back (`fetchMe` constraint).

6. **Session page passes the word order**
   - Files: `apps/web/src/features/exercises/LearnWords/LearnWordsSessionPage.tsx`, `LearnWordsSessionPage.results.test.tsx` (new), `apps/web/src/api/dictionary.test.tsx`
   - Change: add `wordIds` to the state of the final `navigate()`. Nothing else in the flow changes.
   - Tests:
     - `LearnWordsSessionPage.results.test.tsx` (exercise components replaced by a "finish" button, real results page on its route): after four steps the results page shows the chosen words in the chosen order with the percents of the fourth response. The session `words` carry different old percents, which never appear (AC-1, AC-2, AC-6).
     - Same flow with a last response without `wordProgress`: score and message (AC-6).
     - A separate file keeps the module mocks away from the focus tests in `LearnWordsSessionPage.test.tsx`.
     - `dictionary.test.tsx`: finishing a session marks a cached `['dictionary-words', …]` query as invalidated (AC-4).

7. **Browser checks with Playwright**
   - Files: `apps/e2e/tests/learn-words-results.spec.ts` (new), `apps/e2e/tests/dictionary-practice.spec.ts`
   - Change: test only.
   - Tests:
     - `learn-words-results.spec.ts`, viewport 320 × 640: register a student, put a results state with 20 long words (Croatian up to 100 and translations up to 200 characters, the DTO limits; some without spaces) into `history.state`, and reload. Check that the document is not wider than the viewport, every bar has a non-zero width and lies with its percent inside the viewport, and the last word can be scrolled into view (AC-9). React Router keeps the state under the internal key `usr`; note this in a comment.
     - `dictionary-practice.spec.ts`: after the existing one-word session, the word is under "Learned"; it is still there after a reload, and after going to My Dictionary and back (AC-1, AC-8).
   - Limits: Playwright is not part of the gates or of `ci.yml`, so it is an on-demand run. It needs the full stack, and its teardown deletes `e2e-` users and `E2E Topic` topics. For verification, stop any running dev servers (the config reuses them) and set `DATABASE_URL` to the scratch database, so that both the API and the teardown use it.

8. **Documentation (in English)**
   - Files: `docs/exercises.md`, `docs/design-web.md`, `docs/user-stories.md`, `apps/api/CLAUDE.md`
   - Change:
     - `docs/exercises.md`, Learn Words: the `wordProgress` field, when it is absent, the owner filter, the shared helper, and the results page rules.
     - `docs/design-web.md`, section 3.12: the two groups, the message and the 320 px behaviour.
     - `docs/user-stories.md`, US-4.5: English bullets for the groups and the message. The Russian text is not edited.
     - `apps/api/CLAUDE.md`: the finish endpoint note, `word-progress.ts`, and the new `*.db.spec.ts` file with its suffix.
   - Tests: none of its own. Finish with all four gates: lint, typecheck, test, build.

**Rules for the web tests** (CI is slow):

- Before each click, wait until the control exists and is enabled (`findByRole`, then `await waitFor(() => expect(button).toBeEnabled())`). Do not rely on fixed delays.
- If a test stubs a prototype method, unmount first (`cleanup()`) and only then remove the stub.
- Query by role and name. "Learned" is both a heading and a badge, so use `getByRole('heading', { level: 2 })` and `within(list)`.

## Acceptance criteria coverage

| Criterion | Task(s) | Test |
|---|---|---|
| AC-1 | 3, 4, 5, 6, 7 | `SessionWordGroups.test.tsx`: two groups, each word once; `LearnWordsResultsPage.test.tsx`: score, buttons, chosen order; `LearnWordsSessionPage.results.test.tsx`: full flow |
| AC-2 | 1, 2, 3, 4, 5, 6 | `learn-words-progress.db.spec.ts`: learned, 50% and 0% after four steps; `SessionWordGroups.test.tsx`: bar and number or badge; `LearnWordsResultsPage.test.tsx`: only the last response is shown |
| AC-3 | 3 | `learn-words-progress.db.spec.ts`: letter-pick and matching at 100 before the session gives learned or 75% |
| AC-4 | 1, 3, 4, 6 | `learn-words-progress.db.spec.ts`: equal to `getWords`; `word-progress.spec.ts`: 100/100/100/99 is not learned; `dictionary.test.tsx`: `['dictionary-words']` invalidated on finish |
| AC-5 | 4 | `SessionWordGroups.test.tsx`: all learned, none learned |
| AC-6 | 2, 5, 6 | `dictionary-practice.service.spec.ts`: failed read still finishes; `LearnWordsResultsPage.test.tsx`: message, partial progress, first render; `LearnWordsSessionPage.results.test.tsx`: old percents never shown |
| AC-7 | 2, 3 | `dictionary.controller.spec.ts`: 401 and no foreign text; `learn-words-progress.db.spec.ts`: foreign word absent |
| AC-8 | 5, 7 | `LearnWordsResultsPage.test.tsx`: reload under `BrowserRouter`, Back, redirect without state; `dictionary-practice.spec.ts` (Playwright, on demand) |
| AC-9 | 4, 7 | `SessionWordGroups.test.tsx`: 20 items, wrapping classes, bar not hidden; `learn-words-results.spec.ts` (Playwright, on demand): real layout at 320 px; manual check below |
| AC-10 | 4 | `SessionWordGroups.test.tsx`: headings, lists, bar name and value in en, ru and uk; `locales.test.ts`: keys and placeholders |

**AC-9, automated and manual.** jsdom has no layout, so Jest proves only the markup and classes. The real layout is proven by the Playwright spec when someone runs it. In the verify stage, also open the results page at 320 px with 20 words in the light and dark themes, and check wrapping, visible bars and percents, page scrolling to the last word, no horizontal scrolling, and readable colours. If Playwright cannot run, this manual check is required, and the verify report must say so.

## Risks and rollback

- **Lost response on the last step.** If the server saves step 4 but the response never arrives, the session page shows its error alert, as today, and the results page does not open. AC-6 covers the case where the page opens. Making finish safe to retry is a separate change.
- **Extra read on each finish.** One query by primary keys, for Learn Words steps and the practice modes. The steps before the last do not need the result; a request flag to skip it would add contract for little gain.
- **Existing write gap.** `finishSession` still updates progress of words the caller does not own (spec non-goal). This plan only guarantees that such words are never returned.
- **Brief old values in My Dictionary.** After invalidation, TanStack Query can show the cached list until the refetch ends, and keeps it if the refetch fails. This exists today for every practice mode and does not affect the results page.
- **Deploy order.** New web with the old API, or a results page saved in history before the release: no `wordProgress`, so the score and the message are shown. Old web with the new API ignores the field.
- **Refactoring `getWords`.** My Dictionary uses the extracted helper. The existing `getWords` tests and the comparison in task 3 protect it.
- **Rollback.** Revert the PR and redeploy. There is no migration, stored data, new dependency or infrastructure change; no Terraform resource is created, changed, replaced or destroyed.

## Out of scope

- The ownership check on writes in `finishSession`, and retrying a finish after a lost response.
- Using the shared helper in `DictionaryReviewService.seedIfLearned` and in the repeated "all four at 100" filters.
- The same render-time `navigate()` in `LearnWordsPreviewPage` and `LearnWordsSessionPage`.
- Invalidating the learned-word count on the home page (`['dictionary-word-count', 'learned']`) after a session.
- Correcting the `AuthGuard` description in `docs/exercises.md`, which says the guard unmounts on `loading`.
- Adding Playwright to CI.
