# Review: Grammar topic progress (per exercise type and per topic)

Reviewed diff: `origin/staging...factory/grammar-topic-progress`

Reviewers: code (`factory:code-reviewer`), security (`factory:security-reviewer`). No Terraform files changed, so there was no infra review. Neither reviewer reported a blocking or major finding.

## Findings
| # | Severity | Reviewer | Location | Finding | Resolution |
|---|---|---|---|---|---|
| 1 | minor | code | `apps/web/src/api/exercises.ts:40` (and `:54`); `apps/web/src/components/header/UserMenu.tsx:38` | The `['grammar-progress']` query keys do not include the user, and `handleLogout` does not clear the TanStack Query cache. After a logout followed by an in-page email sign-in as another student in the same tab, within the 5-minute `staleTime`, the second student can briefly see the first student's cached progress. Google sign-in reloads the page, so it is not affected. The `dictionary-*` queries have the same gap, so the gap predates this branch. The API itself is correctly isolated by session. | open: follow-up recommended. Clear the query cache on logout (`queryClient.clear()` in `handleLogout`) as a separate fix that covers every per-user query. |
| 2 | minor | code | `packages/shared/src/types/index.ts:212` | The `VocabularyExerciseType` union was reflowed onto one line by Prettier. No behaviour change. It is outside the planned scope. | open: formatter output, harmless. |
| 3 | minor | security | `apps/api/src/modules/progress/progress-summary.db.spec.ts:27,141` | The DB spec writes test rows to whatever `TEST_DATABASE_URL` points at, with no host or database-name check. If someone deliberately points it at the SSM tunnel or a shared DB, stray test users, topics and items are created there. Cleanup is scoped to the created ids. The `.env.example` warning and the spec doc comment cover it. | open: optional hardening. Skip or fail unless the host is `localhost`/`127.0.0.1`. |

Checked and found correct by the reviewers:
- **Raw SQL:** bound parameters only, `Prisma.sql` / `Prisma.empty`, no `$queryRawUnsafe`. It joins only existing items and matching `topicId`, and filters enabled types and active topics. It always runs 2 queries per request. The statement was run read-only against the local DB.
- **Routes:** both are under the class-level `BetterAuthGuard`, and the user id comes only from `@CurrentUser()`. A malformed `topicId` returns 404, not 500.
- **Shared cache:** the `content:topics` cache and `getActiveTopics` are untouched.
- **Web:** invalidation is in the `useMutation` options, so it still runs after the page unmounts. A failed progress query renders nothing and never replaces the page.
- **CI:** `TEST_DATABASE_URL` reuses the existing throwaway CI service-container URL. The `GITHUB_ACTIONS` guard was confirmed to fail when the variable is missing.

Note: the gate run skips `progress-summary.db.spec.ts` because `TEST_DATABASE_URL` is not set there. It ran green against the local Docker DB during build: 538 pass, 0 fail, 0 skipped. Its first CI run will be on GitHub Actions.

## Spec compliance
| Criterion | Met | Evidence |
|---|---|---|
| AC-1 | yes | `exercises.controller.spec.ts`: "answers 401 without a session on GET /exercises/progress and /exercises/progress/:topicId, with no progress data" |
| AC-2 | yes | `progress-summary.db.spec.ts`: "gives user A 50 of 100 and user B 0 of 100 for the same topic"; `progress.service.spec.ts`: "passes only the session userId to the SQL"; `exercises.controller.spec.ts`: session user used even with `?userId` |
| AC-3 | yes | `progress-summary.db.spec.ts`: "reports an unstarted type as 0 of N and creates no progress rows"; `progress.service.spec.ts`: "never writes progress rows" |
| AC-4 | yes | `progress-summary.db.spec.ts`: "counts added items toward total only and ignores orphans of deleted items"; `grammar-progress.spec.ts`: "clamps done to total" |
| AC-5 | yes | `grammar-progress.spec.ts`: 30/100 aggregate, "gives 99% for 199 of 200", weighted not averaged; `progress-summary.db.spec.ts`: disabled type absent, empty and typeless topics total 0; `ExercisesPage.test.tsx`: no bar when total is 0 |
| AC-6 | yes | `TopicExercisesPage.test.tsx`: "shows percent, count and progressbar per type; 0% for unstarted; none for 0 items", Start still works; `CycleProgress.test.tsx`: `aria-valuenow` |
| AC-7 | yes | `ExercisesPage.test.tsx`: "shows the aggregate on each topic card; badges and links unchanged", "renders topics without progress when the progress request fails" |
| AC-8 | yes | `exercises.test.tsx`: "finish invalidates grammar-progress keys but not topic keys"; `ExercisesPage.test.tsx`: "shows the updated count after a finished session without a reload"; `progress-summary.db.spec.ts`: markItemsSeen raises done |
| AC-9 | yes | `progress-summary.db.spec.ts`: "resetCycle sets done to 0 for that type only"; `exercises.test.tsx`: reset invalidates; `TopicExercisesPage.test.tsx` and `ExercisesPage.test.tsx`: 0% / "0 / N" after reset, aggregate drops by that type's share |
| AC-10 | yes | `i18n/locales.test.ts`: cycleProgress keys and placeholders in en, ru and uk; `CycleProgress.test.tsx`: ru and uk render translations, not keys |
| AC-11 | yes | `content.service.spec.ts`: "should keep per-user progress fields out of the shared content:topics cache"; existing `cycleExhausted` tests unchanged and green; full gate run green (`lint=pass typecheck=pass test=pass build=pass`) |

## Fix iterations
0 of 2

Verdict: PASS
