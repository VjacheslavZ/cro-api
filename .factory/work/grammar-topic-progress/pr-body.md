## Summary
Students could not see how far they were through a grammar topic. The only signal was the "cycle exhausted" dialog shown once every item had been answered. This PR adds the current-cycle progress for each student. Each exercise-type card on `/exercises/:topicId` shows "50%", "50 / 100" and a progress bar, and each topic card on `/exercises/grammar` shows one item-weighted figure across the topic's enabled types. Both refresh after a session is finished or a cycle is reset.

- **API:** `GET /exercises/progress` covers all active topics and `GET /exercises/progress/:topicId` covers one, with 404 for an unknown or inactive topic. Both sit behind `BetterAuthGuard` and take the user from the session. They are not cached and use 2 DB queries per request. Counting is one bound-parameter `$queryRaw` that only counts items that still exist, so orphan progress rows of deleted items are ignored. `/content/topics` and its shared `content:topics` cache are unchanged.
- **Web:** new `useGrammarProgress` / `useTopicGrammarProgress` hooks. `useFinishSession` and `useResetCycle` invalidate `['grammar-progress']`. A new `CycleProgress` component wraps the shadcn `Progress`. New strings are in en, ru and uk.
- **Tests:** the repo's first DB-backed spec (`progress-summary.db.spec.ts`) runs only when `TEST_DATABASE_URL` is set. CI sets it to the existing service-container DB. On GitHub Actions the spec fails if the variable is missing, and locally it is skipped.

## Acceptance criteria
- [x] AC-1: The new endpoints answer 401 without a session and return no data (`exercises.controller.spec.ts`)
- [x] AC-2: 50 of 100 seen gives 50/100/50% for that student, while another student gets 0/100/0% (`progress-summary.db.spec.ts`, `progress.service.spec.ts`, `exercises.controller.spec.ts`)
- [x] AC-3: An unstarted type gives 0/N/0%, and the request writes no rows (`progress-summary.db.spec.ts`, `progress.service.spec.ts`)
- [x] AC-4: Added items count toward the total and orphans of deleted items are ignored, so 10/10 becomes 8/13 (`progress-summary.db.spec.ts`, `grammar-progress.spec.ts`)
- [x] AC-5: The topic figure is weighted by items over enabled types that have items, 199/200 shows 99%, and a topic with total 0 shows no progress (`grammar-progress.spec.ts`, `progress-summary.db.spec.ts`, `ExercisesPage.test.tsx`)
- [x] AC-6: Exercise-type cards show the percent, "done / total" and a progress bar with `aria-valuenow`, and Start is unchanged (`TopicExercisesPage.test.tsx`, `CycleProgress.test.tsx`)
- [x] AC-7: Topic cards show the topic figure, and the page still works if the progress request fails (`ExercisesPage.test.tsx`)
- [x] AC-8: Progress is updated after a finished session without a reload (`exercises.test.tsx`, `ExercisesPage.test.tsx`, `progress-summary.db.spec.ts`)
- [x] AC-9: A cycle reset puts that type at 0% and "0 / N", and other types and topics keep their values (`progress-summary.db.spec.ts`, `exercises.test.tsx`, `TopicExercisesPage.test.tsx`, `ExercisesPage.test.tsx`)
- [x] AC-10: All new strings are in en, ru and uk (`i18n/locales.test.ts`, `CycleProgress.test.tsx`)
- [x] AC-11: Existing behaviour is unchanged: `/content/topics` has the same shape and shared cache, and `cycleExhausted` still works (`content.service.spec.ts`, existing suites)

## How it was built
- Spec and plan were approved by the user. The full text is in `.factory/work/grammar-topic-progress/`.
- Gates: lint=pass, typecheck=pass, test=pass, build=pass. The gate run skips the DB spec because it has no `TEST_DATABASE_URL`. That spec passed against the local Docker DB: 538 API tests pass, 0 fail, 0 skipped.
- Review: 3 findings, 0 blocking, 0 major, 3 minor left open for the reviewer. See `.factory/work/grammar-topic-progress/review.md`.
  - **Pre-existing:** the query cache is not cleared on logout. After an in-page email sign-in as another user, that user may see cached per-user data, including the dictionary queries, for up to 5 minutes. A follow-up should call `queryClient.clear()` in `handleLogout`.
  - **Formatting only:** Prettier reflowed `VocabularyExerciseType` in `@cro/shared`.
  - **Optional hardening:** the DB spec could refuse a `TEST_DATABASE_URL` that does not point at localhost.

## Infrastructure impact
None. There is no migration and no Terraform change. CI only gains a `TEST_DATABASE_URL` env that points at the existing Postgres service container, and `turbo.json` passes it through to `test`.

## Reviewer checklist
- [ ] The change matches the approved spec
- [ ] Nothing in "Infrastructure impact" surprises you

🤖 Generated with [Claude Code](https://claude.com/claude-code)
