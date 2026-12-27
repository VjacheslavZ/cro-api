# Plan: Grammar topic progress (per exercise type and per topic)

Spec: `spec.md` (approved 2026-12-27)

## Approach

**API: two read-only endpoints, protected by the existing guard.** Both go on `ExercisesController` (`apps/api/src/modules/exercises/exercises.controller.ts`), which already has `@UseGuards(BetterAuthGuard)`. The user id always comes from `@CurrentUser()`.

- `GET /exercises/progress` returns `TopicProgress[]`. It has one entry for every active topic, ordered by `sortOrder` like `GET /content/topics`. The topic list uses it, so all topics take one HTTP request.
- `GET /exercises/progress/:topicId` returns one `TopicProgress`. It answers 404 when the topic does not exist or `isActive = false`. There is no `ParseUUIDPipe`, so a malformed id is an unknown topic and also gets 404, as the spec requires. The id is only ever passed as a bound SQL parameter. The topic page uses this endpoint.
- Nothing is cached on the server. `ContentService.getActiveTopics`, `getTopicById` and the `content:topics` key stay untouched.

The controller injects `ProgressService`. `ExercisesModule` already imports `ProgressModule`, which exports it.

**Response shape.** It goes in `@cro/shared` (`packages/shared/src/types/index.ts`) because the web app uses it too:

```ts
export interface ExerciseTypeProgress {
  exerciseType: ExerciseType;
  done: number;    // seen items of the current cycle that still exist in this topic
  total: number;   // items of this type that exist in the topic now
  percent: number; // floor(done * 100 / total); 0 when total = 0
}
export interface TopicProgress {
  topicId: string;
  done: number;    // sum over enabled types with total > 0
  total: number;   // sum over enabled types with total > 0 (0 = show nothing)
  percent: number; // floor(done * 100 / total); 0 when total = 0
  exerciseTypes: ExerciseTypeProgress[]; // every enabled type, including total = 0; disabled types are absent
}
```

**Counting: one raw SQL aggregate through `prisma.$queryRaw(Prisma.sql\`...\`)`, plus one Prisma topic query. That is two DB queries per request, however many topics or items there are.**

`UserExerciseProgress.itemId` has no foreign key to the four item tables. So "done" must join progress rows to items that still exist. Prisma's query builder cannot do that join. There are two alternatives:

- `groupBy` + `id in [...]` filtering means loading the user's seen `itemId`s into memory first. It then sends them back as a parameter list that grows with the user's history, and Postgres has a 32k bind-parameter limit. That goes against "count in the database, not in memory".
- Count all progress rows and subtract orphans. That cannot be done without loading ids either.

Raw SQL keeps all counting in Postgres, in one statement:

```sql
SELECT t.id AS "topicId", tt."exerciseType",
       COUNT(i.id)::int AS total,
       COUNT(p.id)::int AS done
FROM "ExerciseTopic" t
JOIN "ExerciseTopicType" tt ON tt."topicId" = t.id              -- only enabled types
LEFT JOIN (
  SELECT id, "topicId", 'TYPE_THE_ANSWER'::"ExerciseType" AS "exerciseType" FROM "TypeTheAnswerItem"
  UNION ALL SELECT id, "topicId", 'FLASHCARDS'::"ExerciseType"     FROM "FlashcardItem"
  UNION ALL SELECT id, "topicId", 'FILL_IN_BLANK'::"ExerciseType"  FROM "FillInBlankItem"
  UNION ALL SELECT id, "topicId", 'BUILD_SENTENCE'::"ExerciseType" FROM "BuildSentenceItem"
) i ON i."topicId" = t.id AND i."exerciseType" = tt."exerciseType"   -- existing items only
LEFT JOIN "UserExerciseProgress" p
  ON p."userId" = ${userId}                                          -- per-user, bound parameter
 AND p."exerciseType" = i."exerciseType"
 AND p."itemId" = i.id
 AND p."topicId" = i."topicId"                                       -- item must still belong to this topic
 AND p."seenInCurrentCycle" = true
WHERE t."isActive" = true ${topicId ? Prisma.sql`AND t.id = ${topicId}` : Prisma.empty}
GROUP BY t.id, tt."exerciseType"
```

How the rules come out of the SQL:

- **Orphans are ignored.** Progress rows only count when they join to an existing item.
- **New items count toward total, not done.** A `LEFT JOIN` gives `p.id` NULL for an item without a progress row.
- **Disabled types are absent.** The inner join on `ExerciseTopicType` drops them.
- **Enabled types with 0 items appear with total 0.** The `LEFT JOIN` on items keeps the type row.
- **done never exceeds total.** The unique constraint `(userId, exerciseType, itemId)` allows at most one progress row per item.
- **Results are numbers, not `BigInt`.** `::int` handles that.

The table and column names match `schema.prisma`, which has no `@@map`/`@map`. The existing `@@unique([userId, exerciseType, itemId])` index serves the progress join. No migration is needed.

Topic membership and ordering come from a separate Prisma query, which also produces the 404. For the list it is `exerciseTopic.findMany({ where: { isActive: true }, orderBy: { sortOrder: 'asc' }, select: { id: true } })`. For one topic it is `exerciseTopic.findFirst({ where: { id, isActive: true }, select: { id: true } })`. Topics with no enabled types get `exerciseTypes: []` and `total = 0`.

A pure helper `buildTopicProgress(topicId, rows)` handles the TypeScript side:

- maps the rows
- computes `percent` with `Math.floor`
- adds up the topic aggregate over types with `total > 0`
- applies a defensive `Math.min(done, total)`

It goes in the new file `apps/api/src/modules/progress/grammar-progress.ts` and is unit-tested without a database.

The new methods go on the existing `ProgressService` (`apps/api/src/modules/progress/progress.service.ts`), next to `markItemsSeen`/`resetCycle`, whose data they read. They do not write. `initializeProgressForTopic` is not called, so no rows are created.

**Testing the SQL.** All API tests today mock Prisma, which cannot prove the counting rules that live in SQL (orphans, new items, user isolation, reset). The plan adds one DB-backed `node:test` spec, `progress-summary.db.spec.ts`. It runs against real Postgres when `TEST_DATABASE_URL` is set and is skipped otherwise.

- **CI.** The job already runs `postgres:17` with all migrations applied. CI gets `TEST_DATABASE_URL`, and `turbo.json` passes it through. Turbo 2 is in strict env mode and would drop it otherwise.
- **Opt-in name.** It is a separate variable, not `DATABASE_URL`, so a developer's `.env` or a prod SSM tunnel is never written to by accident.
- **No silent skip in CI.** The spec fails when `process.env.CI` is set but `TEST_DATABASE_URL` is missing.
- **Its own data.** It creates its own users, topics and items with random suffixes, and deletes them in `after`. The deletes cascade to items, topic types and progress.

**Web.** Two new query hooks go in `apps/web/src/api/exercises.ts`, the exercises domain file, next to `useFinishSession`/`useResetCycle`:

- `useGrammarProgress()`, key `['grammar-progress']`, calls `GET /exercises/progress`
- `useTopicGrammarProgress(topicId)`, key `['grammar-progress', topicId]`, `enabled: !!topicId`

`useFinishSession` and `useResetCycle` get `useQueryClient()` with `onSuccess: () => queryClient.invalidateQueries({ queryKey: ['grammar-progress'] })`. The partial key match covers the list and every per-topic key. This is the pattern from `.claude/skills/web-query-patterns/SKILL.md` and `api/dictionary.ts`.

- **After finish.** `SessionPage` is mounted at that point, so the progress queries are inactive. They are marked stale and refetch when `ExercisesPage`/`TopicExercisesPage` mount again. The global `staleTime` is 5 min (`api/query-client.ts`), so without the invalidation they would show cached values.
- **After reset.** `TopicExercisesPage` is mounted, so its query refetches right away and caches `0 / N` before the auto-started session navigates away (AC-9).

`SessionPage.tsx`, `SessionResultsPage.tsx` and `CycleResetDialog.tsx` need no edits: they already go through these two hooks.

A small presentational component, `apps/web/src/features/exercises/ui/CycleProgress.tsx`, is used by both cards. It wraps the existing shadcn `Progress` (`apps/web/src/components/ui/progress.tsx`): Base UI `Progress.Root` renders `role="progressbar"` with `aria-valuenow` equal to `value`. It also shows the "N%" and "done / total" text, using token classes only (`text-muted-foreground`, `tabular-nums`, `bg-muted`/`bg-primary` from the primitive). All strings, accessible labels included, come from new `exercises.cycleProgress.*` keys in the three locale files.

- `ExerciseTypeCard` gets an optional `progress?: ExerciseTypeProgress` and renders `CycleProgress` under the description when `progress.total > 0`. `ExerciseTypeList` passes a per-type lookup from `TopicExercisesPage`.
- `ExercisesPage` renders `CycleProgress` at the bottom of each topic `Link` card when the topic's aggregate `total > 0`.
- The progress queries are independent of the topic queries. Their loading or error state never replaces the page: no skeleton and no `ErrorAlert`, the cards just render without progress.

`renderWithProviders` (`apps/web/src/test-utils/renderWithProviders.tsx`) gets a `QueryClientProvider`, with an optional injected client and `retry: false`, so page tests can use the real hooks.

## Tasks

1. **Shared progress types and the pure aggregation helper**
   - Files:
     - `packages/shared/src/types/index.ts`: add `ExerciseTypeProgress` and `TopicProgress` as in Approach
     - `apps/api/src/modules/progress/grammar-progress.ts` (new)
     - `apps/api/src/modules/progress/grammar-progress.spec.ts` (new)
   - Change: export `progressPercent(done, total)`, which floors and returns 0 when total is 0. Export `buildTopicProgress(topicId, rows: { exerciseType; done; total }[])`, which returns a `TopicProgress`. The topic aggregate is the sum of done/total over types with total > 0, its percent is floored, and done is clamped to total.
   - Tests (`node:test`) in `grammar-progress.spec.ts`:
     - 30/40 TYPE_THE_ANSWER + 0/60 FILL_IN_BLANK + 0/0 FLASHCARDS → aggregate 30/100/30%, FLASHCARDS entry kept with total 0 (AC-5)
     - 199/200 → 99 and 200/200 → 100 (AC-5)
     - 50/100 → 50 (AC-2)
     - no rows → total 0, percent 0, `exerciseTypes: []` (AC-5)
     - done > total input is clamped (AC-4)
     - weighted aggregate, not an average of the per-type percents: 1/1 + 0/99 → 1% (AC-5)

2. **`ProgressService` read methods (raw SQL aggregate)**
   - Files:
     - `apps/api/src/modules/progress/progress.service.ts`
     - `apps/api/src/modules/progress/progress.service.spec.ts`
   - Change: add `getAllTopicProgress(userId): Promise<TopicProgress[]>` and `getTopicProgress(userId, topicId): Promise<TopicProgress>`. The second throws `NotFoundException('Topic not found')` when `findFirst({ where: { id, isActive: true } })` is null. A private `countProgressRows(userId, topicId?)` runs the single `this.prisma.$queryRaw<Row[]>(Prisma.sql\`...\`)` from Approach, imports `Prisma` from `@prisma/client`, and has a JSDoc that explains why raw SQL. Rows are grouped by `topicId` and passed to `buildTopicProgress`. Active topics without rows get an empty progress. Existing methods are unchanged.
   - Tests (mocked Prisma, extending `createMockPrisma` with `$queryRaw`, `exerciseTopic.findMany`, `exerciseTopic.findFirst`):
     - The list with 3 topics and with 30 topics makes exactly 1 `findMany` + 1 `$queryRaw` call each (fixed query count). The result follows `findMany` order, and a topic missing from the SQL rows has total 0 (AC-5).
     - The `Prisma.Sql` passed to `$queryRaw` has the session `userId` in `.values` and no other user id (AC-2).
     - `getTopicProgress` for an inactive or unknown topic rejects with `NotFoundException` and never calls `$queryRaw`.
     - Neither method calls `createMany`/`updateMany` (AC-3).
     - Existing `resetCycle`/`markItemsSeen`/`getNextItems` tests still pass (AC-11).

3. **DB-backed integration spec for the counting rules, plus the CI env wiring**
   - Files:
     - `apps/api/src/modules/progress/progress-summary.db.spec.ts` (new)
     - `turbo.json`: add `"passThroughEnv": ["TEST_DATABASE_URL"]` to `test` and `test:coverage`
     - `.github/workflows/ci.yml`: add the job-level env `TEST_DATABASE_URL`, the same URL as `DATABASE_URL`
     - `apps/api/.env.example`: a commented `TEST_DATABASE_URL` line pointing at the local Docker DB, with a warning never to point it at a shared or prod DB
   - Change: the spec creates a `PrismaClient` with `datasources.db.url = TEST_DATABASE_URL` and builds `new ProgressService(prisma as never, {} as never)`. It seeds two users and topics with random suffixes. The `after` hook deletes the seeded topics and users (cascade), and `$disconnect()` closes the client. Without the variable it is `describe(..., { skip })`. With `CI` set and the variable missing, it fails.
   - Tests:
     - **AC-2:** 100 FLASHCARDS, 50 seen for user A → A gets 50/100/50%, user B gets 0/100/0%.
     - **AC-3:** an enabled type with no progress rows → 0/N/0%, and the `userExerciseProgress.count()` for the user is unchanged after the call.
     - **AC-4:** 10 of 10 seen → add 5 items and delete 2 seen items (their progress rows stay as orphans) → 13 total, 8 done.
     - **AC-5:** the mixed topic → 30/100/30%. BUILD_SENTENCE items exist but the type is disabled, so it is absent from `exerciseTypes`. A topic with no enabled types and a topic whose only enabled type has 0 items → total 0.
     - **AC-9 API side:** `resetCycle` on a complete type → done 0 for that type, while the other type of the topic and another topic keep their values.
     - **AC-8 API side:** `markItemsSeen` for 3 items → done +3.
     - **Topics in scope:** an inactive topic is absent from `getAllTopicProgress`, and `getTopicProgress` answers 404 for it.
     - **Orphans across topics:** a progress row whose `topicId` differs from its item's topic is not counted.

4. **Endpoints, Swagger and the controller spec**
   - Files:
     - `apps/api/src/modules/exercises/exercises.controller.ts`
     - `apps/api/src/modules/exercises/dto/grammar-progress.response.dto.ts` (new: `@ApiProperty` classes `ExerciseTypeProgressDto` and `TopicProgressDto` implementing the shared interfaces)
     - `apps/api/src/modules/exercises/exercises.controller.spec.ts` (new)
     - `apps/api/src/modules/content/content.service.spec.ts`
   - Change: inject `ProgressService` into `ExercisesController`. Add `@Get('progress')`, which returns `progressService.getAllTopicProgress(user.id)`, and `@Get('progress/:topicId')`, which returns `getTopicProgress(user.id, topicId)`. Both have `@ApiOperation`, `@ApiOkResponse({ type })`, `@ApiUnauthorizedResponse` and, on the second, `@ApiNotFoundResponse`.
   - Tests:
     - `exercises.controller.spec.ts` follows the `build-sentence-batch.controller.spec.ts` pattern. It uses `Test.createTestingModule` + `app.listen(0)` + `fetch`, the real `BetterAuthGuard` with `mock.method(authModule, 'getAuth', ...)` as in `better-auth.guard.spec.ts`, and mocked `PrismaService.user.findUnique`, `ExercisesService` and `ProgressService`.
       - **AC-1:** no session → 401 on both routes, the body has no `topics`/`done`/`total`/`percent`, and `ProgressService` is never called.
       - **AC-2:** with a session, 200 returns the service result, and the service gets the session user id even when `?userId=other` is in the query.
       - When the service throws `NotFoundException` → 404.
     - `content.service.spec.ts` gets one new assertion (AC-11): the `getActiveTopics` result items have no `done`/`total`/`percent`/`exerciseTypes[].done` fields, and `cache.set` is called with `'content:topics'`.
     - The existing `exercises.service.spec.ts` `cycleExhausted` tests stay green (AC-11).

5. **Web query hooks and invalidation after finish and reset**
   - Files:
     - `apps/web/src/api/exercises.ts`
     - `apps/web/src/test-utils/renderWithProviders.tsx`: wrap in `QueryClientProvider`, with an optional `queryClient` in `options` (default: a new client with `retry: false`)
     - `apps/web/src/api/exercises.test.tsx` (new)
   - Change: add `useGrammarProgress()` and `useTopicGrammarProgress(topicId?)`, typed with `apiClient.get<TopicProgress[]>` / `get<TopicProgress>`. Add `useQueryClient()` + `onSuccess` invalidation of `['grammar-progress']` to `useFinishSession` and `useResetCycle`. `useCreateSession` is unchanged.
   - Tests (Jest, `renderHook` with a real `QueryClient` whose `staleTime` is 5 min, as in production; `apiClient` mocked):
     - **AC-8 / AC-9:** the cache is seeded with `['grammar-progress']` and `['grammar-progress', 't1']`, then a successful finish, and separately a successful reset, marks both `isInvalidated`, while `['topics']` and `['topic', 't1']` are not invalidated. A rejected finish invalidates nothing.
     - The hooks call the right URLs.
     - The existing `SessionPage.test.tsx`, which mocks `../../api/exercises`, still passes (AC-11).

6. **`CycleProgress` component and i18n keys**
   - Files:
     - `apps/web/src/features/exercises/ui/CycleProgress.tsx` (new)
     - `apps/web/src/features/exercises/ui/CycleProgress.test.tsx` (new)
     - `apps/web/src/i18n/locales/en.json`, `ru.json`, `uk.json`
     - `apps/web/src/i18n/locales.test.ts` (new)
   - Change: the props are `{ done, total, percent, label }`. It renders `<Progress value={percent} aria-label={label} getAriaValueText={() => t('exercises.cycleProgress.valueText', { percent, done, total })} />` plus a `flex justify-between gap-2 text-xs text-muted-foreground tabular-nums` row with `t('exercises.cycleProgress.percent', { percent })` and `t('exercises.cycleProgress.count', { done, total })`. It has `min-w-0` and no fixed widths, and token classes only. New keys go under `exercises.cycleProgress`:
     (Below, `<name>` stands for the i18next interpolation placeholder `name` wrapped in double curly braces.)
     - `percent`: "<percent>%"
     - `count`: "<done> / <total>"
     - `valueText`, for example "<percent>%, <done> of <total> done"
     - `typeLabel`, for example "Progress: <type>"
     - `topicLabel`, for example "Topic progress: <topic>"

     Each has a translation in ru and uk.
   - Tests:
     - `CycleProgress.test.tsx`: 50/100 → text "50%" and "50 / 100", `getByRole('progressbar', { name: label })` has `aria-valuenow="50"` (AC-6 / AC-7). With `i18n.changeLanguage('ru')` and `'uk'` the valuetext and the rendered strings are not the raw keys (AC-10).
     - `locales.test.ts`: each of the 5 `exercises.cycleProgress.*` keys is a non-empty string in en, ru and uk, with the same interpolation placeholders as in en (AC-10). This is needed because `fallbackLng: 'en'` would hide a missing ru/uk key at runtime.

7. **Progress on the exercise-type cards (`/exercises/:topicId`)**
   - Files:
     - `apps/web/src/features/exercises/TopicExercisesPage/TopicExercisesPage.tsx`
     - `apps/web/src/features/exercises/TopicExercisesPage/ExerciseTypeList.tsx`
     - `apps/web/src/features/exercises/TopicExercisesPage/ExerciseTypeCard.tsx`
     - `apps/web/src/features/exercises/TopicExercisesPage/TopicExercisesPage.test.tsx` (new)
   - Change:
     - `TopicExercisesPage` calls `useTopicGrammarProgress(topicId)` and passes `progressByType` (a `Partial<Record<ExerciseType, ExerciseTypeProgress>>` built from `data?.exerciseTypes`) to `ExerciseTypeList`. Its loading or error state does not affect the skeleton or the error branch.
     - `ExerciseTypeList` forwards `progress={progressByType?.[type]}`.
     - `ExerciseTypeCard` renders `<CycleProgress label={t('exercises.cycleProgress.typeLabel', { type: label })} …/>` under the description when `progress && progress.total > 0`.
     - The Start button, the `CycleResetDialog` wiring and the auto-start logic are unchanged.
   - Tests (`renderWithProviders` + routes; `apiClient` mocked by URL):
     - **AC-6:** for a topic with FLASHCARDS 50/100, TYPE_THE_ANSWER 0/40 and FILL_IN_BLANK 0/0, the FLASHCARDS card shows "50%", "50 / 100" and a progressbar with `aria-valuenow="50"`, TYPE_THE_ANSWER shows "0%" and "0 / 40", and the FILL_IN_BLANK card has no progressbar.
     - **AC-11:** clicking Start still POSTs `/exercises/sessions` and navigates.
     - When the progress GET rejects, the cards and Start still render with no progressbar and no error alert.
     - **AC-9 UI:** progress is 10/10. Start → `cycleExhausted: true` → the dialog opens → confirm → `POST /exercises/cycle-reset` → the auto-started session navigates to a stub session route → navigate back to `/exercises/t1` with the same `QueryClient` → that type shows "0%" and "0 / 10" while the other type keeps its value. The progress GET mock returns post-reset data after the reset POST.

8. **Aggregate progress on the topic cards (`/exercises/grammar`)**
   - Files:
     - `apps/web/src/features/exercises/ExercisesPage.tsx`
     - `apps/web/src/features/exercises/ExercisesPage.test.tsx` (new)
   - Change: call `useGrammarProgress()` and build a `topicId → TopicProgress` map. Inside each topic `Link`, below the badges, render `<CycleProgress className="mt-4" label={t('exercises.cycleProgress.topicLabel', { topic: name })} …/>` when `progress.total > 0`. The topic query's loading, error and empty branches are unchanged. The progress error is ignored. The badges and the `to` link are unchanged.
   - Tests:
     - **AC-7:** with topics A (30/100), B (0/25) and C (total 0), A shows "30%", "30 / 100" and progressbar 30, B shows "0%" and "0 / 25", C has no progressbar, every card still has its badges and `href="/exercises/<id>"`. When `GET /exercises/progress` rejects, all topic cards render and there is no error alert or retry button.
     - **AC-8 UI:** with a shared 5-min-`staleTime` `QueryClient`, the page shows 5/10 → unmount → a `useFinishSession` mutation succeeds (`renderHook` on the same client) → the server mock now returns 7/10 → remount → "7 / 10" and "70%".
     - **AC-9 aggregate:** the same flow with `useResetCycle`: a topic at 30/100 whose reset type had 20 done goes to "10 / 100", while another topic keeps its value.

9. **Documentation**
   - Files:
     - `apps/api/CLAUDE.md`: Key API Endpoints → Exercises gets both routes with the response shape, 401/404 and "no server cache, per user". Item Cycle Logic gets a note on how done/total are counted (orphans ignored, raw SQL, 2 queries).
     - `apps/web/CLAUDE.md`: an exercises note on `CycleProgress`, the `['grammar-progress']` keys and the invalidation on finish/reset.
     - `docs/exercises.md`: a new "Grammar topic progress" section (API, counting rules, frontend components, invalidation), as the api-doc-maintenance skill asks.
     - `.claude/skills/web-query-patterns/SKILL.md`: add `['grammar-progress']` and `['grammar-progress', topicId]` to the key table, with the invalidation rule.
     - `apps/api/CLAUDE.md` "Prisma Commands"/testing note: how to run the DB spec locally (`TEST_DATABASE_URL=postgresql://cro:cro_dev_password@localhost:5666/cro_grammar?schema=public npm test -w cro-api`).
   - Tests: no code changes. This is covered by the lint/typecheck/test gates. The verify stage should run the API tests once with `TEST_DATABASE_URL` set to the local Docker DB, so task 3 runs and is not skipped.

## Acceptance criteria coverage

| Criterion | Task(s) | Test |
|---|---|---|
| AC-1 | 4 | `apps/api/src/modules/exercises/exercises.controller.spec.ts`: "answers 401 without a session on GET /exercises/progress and /exercises/progress/:topicId, with no progress data" |
| AC-2 | 1, 2, 3, 4 | `progress-summary.db.spec.ts`: "50 of 100 for user A, 0 of 100 for user B"; `progress.service.spec.ts`: "passes only the session userId to the SQL"; `exercises.controller.spec.ts`: "uses the session user, ignores ?userId"; `grammar-progress.spec.ts`: 50/100 → 50 |
| AC-3 | 2, 3 | `progress-summary.db.spec.ts`: "unstarted type is 0/N and creates no progress rows"; `progress.service.spec.ts`: "never calls createMany/updateMany" |
| AC-4 | 1, 3 | `progress-summary.db.spec.ts`: "5 added, 2 deleted → 13 total, 8 done; orphans ignored"; `grammar-progress.spec.ts`: "clamps done to total" |
| AC-5 | 1, 2, 3, 6, 8 | `grammar-progress.spec.ts`: "30/100 aggregate excluding the empty type", "199/200 → 99", "weighted not averaged"; `progress-summary.db.spec.ts`: "disabled type absent, topics with no or empty enabled types have total 0"; `ExercisesPage.test.tsx`: "no progress for a topic with total 0" |
| AC-6 | 6, 7 | `TopicExercisesPage.test.tsx`: "shows percent, count and progressbar per type; 0% for unstarted; none for 0 items"; `CycleProgress.test.tsx`: `aria-valuenow` |
| AC-7 | 6, 8 | `ExercisesPage.test.tsx`: "shows aggregate per topic card, badges and links unchanged", "renders topics without progress when the progress request fails" |
| AC-8 | 3, 5, 8 | `apps/web/src/api/exercises.test.tsx`: "finish invalidates grammar-progress keys"; `ExercisesPage.test.tsx`: "shows updated count after finish without reload"; `progress-summary.db.spec.ts`: "markItemsSeen raises done" |
| AC-9 | 3, 5, 7, 8 | `progress-summary.db.spec.ts`: "resetCycle sets done 0 for that type only"; `exercises.test.tsx`: "reset invalidates grammar-progress keys"; `TopicExercisesPage.test.tsx`: "after reset and back, type shows 0% and 0 / N, other type unchanged"; `ExercisesPage.test.tsx`: "aggregate drops by the reset type's share" |
| AC-10 | 6 | `apps/web/src/i18n/locales.test.ts`: "cycleProgress keys exist in en/ru/uk with matching placeholders"; `CycleProgress.test.tsx`: "renders translated strings in ru and uk, not keys" |
| AC-11 | 2, 4, 5, 7 | `content.service.spec.ts`: "getActiveTopics has no progress fields and uses the shared content:topics key"; existing `exercises.service.spec.ts` `cycleExhausted` tests; `TopicExercisesPage.test.tsx`: "Start still creates a session"; existing `SessionPage.test.tsx`; full `npm test` gate |

## Risks and rollback

- **Raw SQL is checked at runtime, not compile time.** A later rename of a table, column or enum value in `schema.prisma` would compile and only fail when the query runs. Mitigations: `progress-summary.db.spec.ts` runs in CI against the migrated schema, and the CI schema-drift step already catches schema/migration mismatches. All values are bound parameters through `Prisma.sql`, with no string concatenation, so there is no injection surface. The optional topic filter uses `Prisma.empty`.
- **The DB-backed test writes to a real database.** It only runs with the separate opt-in `TEST_DATABASE_URL`, never with `DATABASE_URL`. It uses random-suffixed users, topics and `baseForm`s (`TypeTheAnswerItem.baseForm` is globally unique) and deletes them in `after`. `.env.example` and the docs warn never to point it at a shared DB or the prod SSM tunnel. If a run crashes before `after`, leftover rows with an `progress-test-` prefix are possible on a local DB. They are harmless, and CI's DB is ephemeral.
- **Turbo strict env mode.** Without `passThroughEnv`, the DB spec would silently skip in CI. The guard "fail when `CI` is set and the variable is missing" turns that into a red build.
- **Query cost.** There is a `UNION ALL` scan over the four item tables, and they have no `topicId` index. Postgres does not index FKs automatically, and the spec rules out migrations. At current content size (hundreds to low thousands of items) this is negligible, and it is still a single statement. A `topicId` index per item table is a follow-up if needed.
- **Admin edits between requests.** The web progress query has the 5-min global `staleTime`. If an admin adds or deletes items, a student may see the old total until the next finish/reset or the stale time ends. The API itself is always exact (AC-4 is about the next request).
- **Invalidation lives in the mutation hooks.** Any future component test that uses `useFinishSession`/`useResetCycle` without mocking them needs a `QueryClientProvider`. `renderWithProviders` now provides one, and the current `SessionPage.test.tsx` mocks the module, so it is unaffected.
- **No infrastructure changes.** No Terraform, no Prisma migration, no change to existing rows (the feature is read-only), no change to the `content:topics` cache.
- **Rollback:** revert the PR. The change is purely additive: two GET routes, new shared types, UI elements, test and CI env lines. No data migration and no cleanup are needed.

## Out of scope

- A `topicId` index on the four item tables (needs a migration, which the spec rules out unless strictly required).
- Showing progress inside the session, on the results page or in the "cycle exhausted" dialog.
- Mastery or accuracy progress (`correctAttempts`), the cycle number and history (spec non-goals).
- Dictionary, Learn Words, FSRS review and lessons progress. Admin panel and mobile.
- A `Cache-Control: private` header or other HTTP cache tuning for the new routes.
- Cleaning up orphaned `UserExerciseProgress` rows. They are ignored, not deleted.
