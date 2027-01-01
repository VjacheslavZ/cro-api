# cro-web — Student Web App

Vite + React + TypeScript + Tailwind CSS v4 + shadcn/ui (Base UI primitives). i18n via i18next (RU/UK/EN).

The MUI → Tailwind/shadcn migration (ADR-001, `docs/intent/adr-001-web-mui-to-tailwind-shadcn.md`) is complete: `@mui/*` and `@emotion/*` are not dependencies of this app any more. **Do not add them back** — `apps/admin` is the only app on MUI.

For exercise type definitions, payment architecture, and domain models, see `packages/shared/CLAUDE.md`.

---

## UI Stack & Conventions

| What | Where |
|------|-------|
| shadcn primitives (generated, editable source) | `src/components/ui/*` — add more with `npx shadcn@latest add <name>` from `apps/web/` |
| `cn()` class merger | `src/lib/utils.ts` (re-exports the `cn` package) |
| Design tokens (CSS variables + `@theme`) | `src/styles/globals.css` — imported once in `src/main.tsx` |
| Shared building blocks | `src/components/Spinner.tsx`, `PageContainer.tsx` (`size="sm|md|lg"` = old MUI `Container` widths), `ErrorAlert.tsx`, `EmptyState.tsx`, `SortOrderGroups.tsx` (cards of a grid with a full-width divider between neighbouring groups of different `sortOrder`; put it directly inside the grid and pass items already sorted by the API) |
| Exercise-specific blocks | `src/features/exercises/ui/`: `ExerciseCard`, `ExerciseFeedback`, `ExerciseActionButton` — use these in every exercise component instead of re-styling cards/buttons |
| Icons | `lucide-react`; brand marks lucide lacks (Google, X, YouTube, stores) in `src/assets/icons/` |
| Toasts | `toast()` from `sonner`; `<Toaster />` is mounted in `AppRouter` |
| Header / navigation | `src/components/Header.tsx`; links in `header/navLinks.ts` (shared by the desktop dropdowns and `MobileNav`). Custom breakpoint `nav` = 850px (`@theme` in `globals.css`): from `nav:` up the inline nav, below it a burger + left `Sheet` (`header/MobileNav.tsx`); below `sm` the XP / streak pills move into the sheet too. While the student has words to review, `header/DueWordsMarker.tsx` (orange dot + `sr-only` text) is shown on the "Exercises" button, on the burger and on every link with `showsDueWords: true` in `navLinks.ts`; the marked controls must take their name from their content, because an `aria-label` would hide that text |
| Review due count | `useDictionaryReviewDueCount()` in `src/api/dictionary.ts` is the only source (header, `VocabularyPage`, `HomePage`). Its key is `['dictionary-review-due-count', userId]`, so the next student in the same tab never sees the previous count. **Every mutation that changes the due count must call `refreshReviewDueCount(queryClient)` in `onSuccess`**; `invalidateQueries` alone would keep the answer of a first load that started before the action. `useRefreshStaleReviewDueCount(pathname)` refreshes a count older than 5 minutes on navigation, because the header never remounts |
| Dictionary word list (`MyDictionaryPage`) | Columns collapse by width: below `md` the Collection column moves under the translation and the progress bar hides (percentage stays); below the custom `actions` breakpoint (650px) the five row actions move into a popover behind a "more" button (`features/dictionary/WordActions.tsx`). Header column widths in `DictionaryWordList` must match the `WordRow` cells at every breakpoint |
| `@/` alias | → `src/` (vite, tsconfig, jest). Imports from `@/…` are the `internal` ESLint group and go **before** relative imports |

**Tokens** (use classes, not hex — every token has light **and** dark values, so hard-coded palette classes like `bg-blue-50` / `text-green-800` are not allowed in feature code): `primary` (brand blue), `foreground`, `muted-foreground`, `border`, `destructive`, plus project tones `info` (blue), `success` (green), `warning` (amber), `destructive` (red), each as `T` (solid / icon / strong border), `T-foreground` (text on solid), `T-muted` (tinted surface), `T-border` (subtle border), `T-muted-foreground` (text on tinted surface); `xp` / `xp-foreground` / `xp-muted` / `xp-border`, `streak` / … likewise; `bg-page-gradient` for the auth / session backdrop. One-off accents (teal, purple) keep palette classes with explicit `dark:` variants.

**Theming** (System / Light / Dark): the `dark` class on `<html>` drives every `dark:` utility (`@custom-variant dark` in `globals.css`). Source of truth is `state.preferences.theme` (`'SYSTEM' | 'LIGHT' | 'DARK'`, persisted in `localStorage` `cro_preferences`); `src/app/ThemeEffect.tsx` applies it and follows `prefers-color-scheme` while SYSTEM. An inline script in `index.html` reads the same key before the first paint (no light flash) — keep it in sync with `src/lib/theme.ts`. For signed-in users the choice is also stored on the profile (`User.theme`) and **the server value wins** whenever the profile is loaded (`fetchMe`) or updated (`setUser`); logout does *not* reset the local theme. All switchers (`ThemeToggleGroup` in Settings and on `/language-select`, `ThemeMenu` for guests, the `UserMenu` submenu) go through `useThemeSetting()` — apply locally first, then `PATCH /users/me { theme }`. `useResolvedTheme()` gives the on-screen `'light' | 'dark'` (used by `Toaster`). Known limitation: a guest who picks Dark and then registers gets the account default (`SYSTEM`) back — hence the switcher on the language-select screen.

**Typography recipe** (no `Typography` component): page title `text-3xl font-semibold`, section `text-2xl font-semibold`, card title `text-lg font-medium`, body `text-sm`, hint `text-xs text-muted-foreground`.

**Base UI composition**: primitives have no `asChild`. Use `render={<Link to="…" />}` on `DropdownMenuItem` / triggers; for plain navigation links use `<Link className={cn(buttonVariants({ variant }), extra)}>` so they keep `role="link"` — always wrap in `cn()`: `cva` does not merge conflicting classes, so `outline` would lose its border to the base `border-transparent`.

**Tests**: query by role / label / text. jsdom does not compute Tailwind styles — assert `toHaveClass` or `data-*` attributes, never `toHaveStyle` for class-driven colours. `src/test-utils/jest.setup.ts` shims `Element.prototype.matches` for `:modal` / `:popover-open` (Floating UI probe that is pathologically slow in jsdom).

Historical MUI → shadcn mapping table (useful when porting admin patterns): `docs/plan-web-tailwind-migration.md`.

---

## Architecture

- **State**: Redux Toolkit (auth, UI state) + TanStack Query (server data)
- **Folder structure**: feature-based (`src/features/auth`, `src/features/exercises`, etc.)
- **API client**: axios with interceptors for JWT access/refresh token flow (`src/api/`)
- **Routing**: React Router in `src/app/`

---

## Dictionary UI

### My Dictionary Page (`/dictionary/my`)

- **Top bar**: search input + "Add Word" button + (when checkboxes selected) "Assign to Collection" dropdown + "Practice" button
- **Word list**: infinite scroll with cursor-based pagination (loads on scroll via `IntersectionObserver`)
- **Each row**:
  ```
  checkbox | word          | collection name (or empty) | progress % | delete icon
             translation
  ```
- **Progress %** = average of the 4 per-exercise-type percents; one correct answer in practice sets that type to 100, an incorrect one changes nothing

### Collections Page (`/dictionary/my-collections`)

- Two sections: "From Word Sets" (admin-created sets the user has added words from; hidden when there are none) and "My Collections" (user-created)
- "From Word Sets" is divided into sort order groups with `SortOrderGroups`, built only from the sets shown there. "My Collections" has no dividers
- Clicking a collection navigates to `/dictionary/my?collectionId=xxx` (filtered view)

### Dictionary Practice

- Reuses existing `TextInputExercise` component
- Show Croatian word (`wordHr`) → user types translation

### Speed Quiz

- `VocabularyPage` starts it with `useStartSpeedQuiz()` (not `useStartDictionaryPractice`, so its failures do not mix with the practice modes) and passes `items`, `totalQuestions`, `sessionId` and `distractorPool` to `/exercises/vocabulary/speed-quiz` in `location.state`
- `cycleExhausted: true` in the response opens `SpeedQuizResetDialog`. The dialog owns the reset mutation and shows a failed reset inside itself; after a successful reset the page starts a new quiz without another click
- The 12-word warning is shown only when `isNotEnoughLearnedWordsError(err)` is true (it checks the error `code`, not the 404 status); every other failure shows `common.error`
- Only the alert of the last launch (Speed Quiz, practice mode or Revision) is visible
- Wrong options come from `distractorPool` through `buildOptions`, never from the quiz words, because a quiz can have only one or two words
- Cycle rules and API contract: [docs/exercises.md](../../docs/exercises.md#speed-quiz)

---

## Exercise Component Conventions

See [docs/exercises.md](../../docs/exercises.md) for component callback contracts, the Learn Words feature, and the critical `fetchMe` / `AuthGuard` unmount gotcha.

**Grammar topic progress**: `features/exercises/ui/CycleProgress.tsx` (shadcn `Progress` + "N%" and "done / total", strings from `exercises.cycleProgress.*`) is shown on each exercise-type card of `TopicExercisesPage` (`useTopicGrammarProgress(topicId)`, key `['grammar-progress', topicId]`) and as the topic aggregate on each `ExercisesPage` card (`useGrammarProgress()`, key `['grammar-progress']`), only when total > 0. These queries never block the page: on loading or error the cards render without progress. `useFinishSession` and `useResetCycle` invalidate `['grammar-progress']` on success, so returning to either page shows fresh numbers without a reload. `renderWithProviders` wraps tests in a `QueryClientProvider` (pass `options.queryClient` to share one across renders).

**Doc maintenance**: See `.claude/skills/api-doc-maintenance/SKILL.md` — auto-loads when editing `src/features/exercises/` files and prompts to update `docs/exercises.md` when behavior or contracts change.

---

## Redux Store

**Coding rules**: See `.claude/skills/modern-redux-rules/SKILL.md` — auto-loads when editing `src/store/`. Defines what Redux owns, required RTK patterns, and forbidden anti-patterns.

Two slices in `src/store/`:

| Slice | File | Owns |
|-------|------|------|
| `auth` | `auth.slice.ts` | `user: UserProfile \| null`, `loading: boolean`. Populated by `fetchMe` thunk. Cleared on logout or expired refresh token. |
| `preferences` | `preferences.slice.ts` | `speechEnabled: boolean`, `theme: 'SYSTEM' \| 'LIGHT' \| 'DARK'`. Persisted to `localStorage` (`cro_preferences` key). Device preferences — never in TanStack Query. `theme` is mirrored to the profile for signed-in users (see Theming); the slice must stay free of imports from `auth.slice` / `api/*` to avoid an import cycle. |

---

## API Client & TanStack Query Patterns

**Axios client** (`src/api/client.ts`): base URL from `VITE_API_URL`, attaches `Authorization: Bearer <accessToken>` via request interceptor, handles 401 → refresh token → retry via response interceptor.

**Coding patterns**: See `.claude/skills/web-query-patterns/SKILL.md` — auto-loads when editing `src/api/` files. Covers `useQuery`, `useMutation`, `useInfiniteQuery`, response typing, and query key conventions.

API files by domain: `src/api/auth.ts`, `src/api/content.ts`, `src/api/exercises.ts`, `src/api/dictionary.ts`, `src/api/lessons.ts`.

---

## Route Structure

`src/app/AppRouter.tsx` holds top-level routes and mounts feature sub-routers from `src/app/routes/` (`ExercisesRoutes` at `/exercises/*`, `DictionaryRoutes` at `/dictionary/*`; paths inside are relative). Route guards live in `src/app/guards.tsx`:
- `AuthGuard` — wraps entire app; calls `fetchMe` on route change if token exists but user not loaded
- `PrivateRoute` — redirects to `/login` if not authenticated
- `GuestRoute` — redirects to `/` if already authenticated (used on `/login`)
- `LanguageGuard` — redirects to `/language-select` if user has no `nativeLanguage` set
- `ProtectedLayout` — layout route (`<Route element={<ProtectedLayout />}>`) = `PrivateRoute` + `LanguageGuard` + `<Outlet />`; wrap new private routes in it instead of nesting guards per route

| Route | Component | Notes |
|-------|-----------|-------|
| `/login` | `LoginPage` | GuestRoute |
| `/language-select` | `LanguageSelectPage` | PrivateRoute only |
| `/exercises/grammar` | `ExercisesPage` | Topics list |
| `/exercises/vocabulary` | `VocabularyPage` | |
| `/exercises/vocabulary/learn` | `LearnWordsSetupPage` | |
| `/exercises/vocabulary/learn/preview` | `LearnWordsPreviewPage` | |
| `/exercises/vocabulary/learn/session` | `LearnWordsSessionPage` | |
| `/exercises/vocabulary/learn/results` | `LearnWordsResultsPage` | |
| `/exercises/:topicId` | `TopicExercisesPage` | |
| `/exercises/session/:sessionId` | `SessionPage` | Active exercise session |
| `/exercises/results/:sessionId` | `SessionResultsPage` | |
| `/dictionary/my` | `MyDictionaryPage` | Supports `?collectionId=xxx` filter |
| `/dictionary/my-collections` | `CollectionsPage` | |
| `/dictionary/recommended-word-sets` | `WordSetsPage` | |
| `/dictionary/collections/:collectionId` | `CollectionPreviewPage` | |
| `/dictionary/practice/:sessionId` | `DictionaryPracticePage` | |
| `/dictionary/practice/results/:sessionId` | `DictionaryPracticeResultsPage` | |
| `/dictionary/review/:sessionId` | `DictionaryReviewPage` | FSRS revision session |
| `/dictionary/review/results/:sessionId` | `DictionaryReviewResultsPage` | |
| `/lessons` | `LessonsPage` | Lesson list with item chips |
| `/settings` | `SettingsPage` | |

---

## i18n

Languages: Russian (`ru`), Ukrainian (`uk`), English (`en`). Locale files in `src/i18n/`.

**Adding a new translation key**:
1. Add the key to all three locale files: `src/i18n/ru.json`, `src/i18n/uk.json`, `src/i18n/en.json`
2. Use in component: `const { t } = useTranslation(); t('my.key')`
3. Admin panel (`cro-admin`) does **not** use i18n — English only.
