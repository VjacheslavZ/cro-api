# Plan: Header marker when there are words to review

Spec: `spec.md` (approved 2027-01-01)

## Approach

`Header` reads the existing due-count query once and passes one boolean, `hasDueWords`, to `ExercisesMenu` and `MobileNav`. Both render a small new component, `DueWordsMarker` (a dot plus screen reader text). All data rules stay in `apps/web/src/api/dictionary.ts`. There is no API change and no new dependency.

The library behaviour below was read in the installed source: `@tanstack/react-query` and `query-core` 5.102.8, the version in `package-lock.json`.

### Refresh after 5 minutes (AC-5)

- **Tab return** already works. `refetchOnWindowFocus` is not set, so it is on, and it refetches only a stale query (`shouldFetchOn` in `queryObserver.ts`). The event is `visibilitychange`.
- **Navigation** does nothing today, because the header never remounts. A new hook, `useRefreshStaleReviewDueCount(pathname)`, runs an effect on every path change:

  ```ts
  queryClient.refetchQueries(
    {
      queryKey: [REVIEW_DUE_COUNT_KEY],
      type: 'active',
      predicate: (query) => query.isStaleByTime(REVIEW_DUE_COUNT_STALE_TIME),
    },
    { cancelRefetch: false },
  );
  ```

  - `isStaleByTime` compares with the clock at that moment. The built-in `stale: true` filter reads a cached flag that a library timer updates, and that timer can be late in a background tab.
  - `cancelRefetch: false` joins a request that is already running, for example one started by the page that has just opened.
  - `type: 'active'` leaves guests out, because their query is disabled.
  - `prefetchQuery` would also work, but it is deprecated in 5.102.8, and its replacement `queryClient.query` is not guaranteed by our range `^5.90.21`.
- **After a failure** the query has no data, or is marked as invalidated (`error` case in `query.ts`). Both count as stale, so the next navigation or tab return tries again.
- **Idle app**: no `refetchInterval`. `refetchOnReconnect: false` is added, because otherwise a network reconnect in an idle app would send a request. A request paused while offline still continues after reconnect.
- The query sets its own `staleTime` of 5 minutes, equal to the global default, so the rule does not depend on `query-client.ts`.

### Refresh after actions (AC-4)

`useFinishDictionaryPractice`, `useMarkWordAsLearned`, `useDeleteWord` and `useFinishDictionaryReview` call one helper, `refreshReviewDueCount(queryClient)`. It calls `cancelQueries` and then `invalidateQueries` for the due-count key.

`invalidateQueries` alone is not enough. While the **first** load is running there is no data, and `Query.fetch` then returns the running request instead of starting a new one. The older answer would be stored as fresh for 5 minutes. `cancelQueries` drops that request first; a known count is kept, so the marker does not flicker.

Learn Words finishes four sessions, so it sends four small count requests. This is accepted: each one starts after its own finish succeeded, cancels the previous one, and the last one wins. Speed Quiz uses the same finish hook and also sends one request that is not needed. Filtering by `wordProgress` would save little, and that field can be absent.

### Change of student (AC-7)

The query key becomes `['dictionary-review-due-count', userId]`, with `enabled` only when there is a user.

| Option | Result |
|---|---|
| Clear the cache at sign-out | Needs a call in `UserMenu.tsx`, `guards.tsx` and `client.ts`, and also for `fetchMe.rejected`, which clears the user without `clearAuth`. It also drops other cached queries, and mounted observers can refetch as a guest |
| **Key by user id (chosen)** | One place. Covers every way the user is cleared or replaced. A late answer for A is stored under A's key, which B never reads |

`gcTime: 0` is added so that A's entry is deleted as soon as nobody uses it. Without it, a student who signs in again within 5 minutes would get the old count instead of a new request.

`UserMenu.tsx`, `guards.tsx` and `client.ts` do not change. Invalidation by the first key element still matches every user's key. `dictionary.ts` will import `useAppSelector` from `@/store`. This adds no import cycle, because nothing under `store/` or `api/auth.ts` imports `dictionary.ts`.

### One source (AC-3, AC-6)

Header, Vocabulary and home page call the same `useDictionaryReviewDueCount()`, so they share one cache entry and one request. The marker is shown when `!!dueCount` is true, which is the check both pages already use. No data (loading, failed, guest) means no marker.

### Markup and accessible names (AC-1, AC-2, AC-8)

- `DueWordsMarker` renders an `aria-hidden` dot and an `sr-only` text: a comma, a space and `t('header.wordsToReview')`. The comma is in the component, so the name reads "Exercises, you have words to review".
- The "Exercises" button and the "Vocabulary" items take their name from their content, so the text is simply added to it.
- The burger has an `aria-label`, which would hide the new text. The label moves into an `sr-only` span inside the button. Its name without due words stays "Open menu".
- The "Vocabulary" entry in `navLinks.ts` gets `showsDueWords: true`, so both menus mark the same item.

### Appearance (AC-9)

The dot is `size-2` (8 px), `rounded-full` and absolutely positioned, so it takes no space and nothing moves:
- **Text controls**: the label is always wrapped in `<span className="relative">`, with the dot at its top right corner (`-top-0.5 -right-2`). In the dropdown there are 10 px to the right of the text (6 px item padding and 4 px popup padding), so the 8 px dot is not clipped, even beside a label that fills the row.
- **Burger**: the button gets `relative`, with the dot at `top-0.5 right-0.5`. By calculation this leaves about 2 px to the nearest icon line.

Colour: **`bg-streak-foreground`**. Contrast computed from `globals.css` with the WCAG formula:

| Token | Light: value | On white | On `muted` / `accent` | Dark: value | On background | On popover | On `muted` / `accent` |
|---|---|---|---|---|---|---|---|
| `streak` | #f97316 | 2.8 | 2.6 | #fb923c | 8.7 | 7.9 | 6.7 |
| `warning` | #d97706 | 3.2 | **2.9** | #fbbf24 | 11.9 | 10.7 | 9.1 |
| **`streak-foreground`** | #c2410c | 5.2 | 4.7 | #fdba74 | 11.7 | 10.6 | 9.0 |

`warning` fails in one resting state: in the burger menu, the "Vocabulary" item has a `bg-muted` background while the student is on that page. It is also closer to yellow in the dark theme. `streak-foreground` passes in every state.

## Tasks

1. **Due-count query per student**
   - Files: `apps/web/src/api/dictionary.ts`, `apps/web/src/api/dictionary.test.tsx`
   - Change:
     - Add the constants `REVIEW_DUE_COUNT_KEY` and `REVIEW_DUE_COUNT_STALE_TIME`.
     - In `useDictionaryReviewDueCount`, read the user id from the store and set the key, `enabled`, `staleTime`, `gcTime: 0` and `refetchOnReconnect: false`.
     - Explain `gcTime: 0` and `refetchOnReconnect: false` in short comments.
   - Tests (wrapper with a Redux store and a `QueryClient`; `get` mocked with promises that the test resolves itself):
     - `due count: sends no request for a guest` (AC-2)
     - `due count: a late answer for student A is never shown to student B` (AC-7)
     - `due count: requests again when a student signs in again in the same tab` (AC-7): wait until the old entry has left the cache before the second sign-in
     - `due count: does not refetch on reconnect` (AC-5)

2. **Refresh the count after the student's actions**
   - Files: `apps/web/src/api/dictionary.ts`, `apps/web/src/api/dictionary.test.tsx`
   - Change: add `refreshReviewDueCount` and call it in `onSuccess` of the four mutations. Do not return its promise, so a finish does not wait for the count. Keep all current invalidations.
   - Tests (add `patch` and `delete` to the client mock):
     - `due count: is requested again after %s`, a table of the four mutations, with a count that is still fresh (AC-4)
     - `due count: an answer requested before the action does not win`, for the first load and for a later refresh (AC-4)
     - `due count: a failed action does not request it` (AC-4)

3. **Refresh a stale count on navigation**
   - Files: `apps/web/src/api/dictionary.ts`, `apps/web/src/api/dictionary.test.tsx`
   - Change: add `useRefreshStaleReviewDueCount(pathname)`. The path is a parameter, so the API layer does not depend on the router.
   - Tests (`renderHook` with `pathname` as a prop):
     - `stale due count: is requested once when the path changes` (AC-5)
     - `stale due count: a fresh count is not requested when the path changes` (AC-5)
     - `stale due count: a failed request is tried again on the next path change`, without data and with a known count (AC-3, AC-5)
   - Ageing the data: mount with a fresh count, then in `act` call `setQueryData` with `updatedAt` a little over 5 minutes ago. Ageing before the mount would test the mount refetch instead.

4. **Marker in the header and both menus**
   - Files:
     - new `apps/web/src/components/header/DueWordsMarker.tsx`
     - `apps/web/src/components/Header.tsx`, `header/ExercisesMenu.tsx`, `header/MobileNav.tsx`, `header/navLinks.ts`
     - `apps/web/src/i18n/locales/en.json`, `ru.json`, `uk.json`, and `apps/web/src/i18n/locales.test.ts`
     - `apps/web/src/components/Header.test.tsx`, new `apps/web/src/components/Header.dueWords.test.tsx`
   - Change:
     - Build the component and markup described above. `Header` calls `useDictionaryReviewDueCount()` and `useRefreshStaleReviewDueCount(useLocation().pathname)` before any condition.
     - Add `header.wordsToReview`: en "you have words to review", ru "есть слова для повторения", uk "є слова для повторення".
   - Existing tests: only `Header.test.tsx` renders `Header`. Its tests with a signed-in user would now send a real GET, so mock `../api/client` there and answer with a count of 0. Their assertions stay as they are, which also proves the unchanged names. `VocabularyPage.test.tsx` renders without a user, so it stops sending the count request; it does not assert it and needs no change.
   - Tests in `Header.dueWords.test.tsx`:
     - `marks the Exercises button and the burger when words are due` (AC-1): both are in the DOM; check the `nav:hidden` and `nav:flex` classes
     - `marks only Vocabulary in the %s menu and keeps its link`, for the dropdown and the slide-out menu (AC-1)
     - `has no marker and keeps the names when nothing is due` (AC-2)
     - `has no marker and sends no request for a guest` (AC-2)
     - `has no marker while the first request runs or after it failed, and both menus open` (AC-3)
     - `keeps the marker when a later refresh fails` (AC-3)
     - `navigating and returning to the tab request only a count older than 5 minutes` (AC-5): dispatch `visibilitychange` on `window`
     - `an idle header sends no requests` (AC-5): fake timers, advance one hour; restore real timers after `cleanup()`
     - `adds the text to every marked control in %s`, for en, ru and uk (AC-8): restore the language after each test
     - `hides the dot from screen readers and takes it out of the layout` (AC-8, AC-9): check `aria-hidden`, `absolute` and `bg-streak-foreground`
   - Test in `locales.test.ts`: add `header.wordsToReview` to the list of checked keys (AC-8).

5. **Header together with the pages, and logout**
   - Files: `apps/web/src/components/Header.dueWords.test.tsx` (tests only; a failure here means a defect in tasks 1 to 4)
   - Tests (answer `get` by URL):
     - `the header and the %s page send one due-count request and agree`, for Vocabulary and home, with a count, with 0, and after a refresh that changes the count (AC-6)
     - `the marker and the home page never show the count of the previous student` (AC-7): log out through the user menu with `signOut` mocked, sign in B in the same store, then resolve A's request
     - `a finished review removes the marker, and keeps it if words are left` (AC-4): a small test component calls the real mutation next to `Header`

6. **Documentation**
   - Files: `docs/design-web.md`, `docs/exercises.md`, `apps/web/CLAUDE.md`
   - Change:
     - `docs/design-web.md`: the marker in section 2.1 and in "Header — Mobile" (where it appears, colour, no number, no animation).
     - `docs/exercises.md`, Revision: the header marker as a second sign of due words, and when the count is refreshed. Also correct two lines that say the "Revision" card is shown only when words are due: the page always shows the card, and only the badge depends on the count.
     - `apps/web/CLAUDE.md`, "Header / navigation": `DueWordsMarker`, `showsDueWords`, the key with the user id, and the rule that a mutation which changes the due count calls `refreshReviewDueCount`.
   - Tests: none; checked in review.

7. **Gates and browser check**
   - Files: none. The result is recorded in the review.
   - Run `npm run lint`, `npm run typecheck`, `npm run test` and `npm run build`.
   - Start Vite on a free port with API answers mocked in the browser. Port 3000 belongs to another project on this machine and must not be used. Check in both themes, and in Russian, which has the longest "Vocabulary" label:
     - at 320, 849, 850 and 1280 px, the right control has the dot
     - the sizes and positions of the header, buttons and menu items are equal with a count of 0 and 3 (`getBoundingClientRect`)
     - the dot is visible at rest, on hover, on focus, with the menu open, and on the current page's item in the burger menu
     - at 320 px the icon is readable, the dot is not cut off, and there is no horizontal scrolling
     - the dot does not cover the label text
   - If the dot needs to move by a pixel or two, change only the offset classes in task 4.

Rules for all new tests: wait until a control is enabled before clicking it, use no fixed delays, and call `cleanup()` before removing a prototype stub. Before asserting that no request was sent, flush pending work in `act`, and include a positive case in the same test.

## Acceptance criteria coverage

| Criterion | Task(s) | Test |
|---|---|---|
| AC-1 | 4, 7 | `Header.dueWords.test.tsx`: "marks the Exercises button and the burger when words are due", "marks only Vocabulary in the %s menu and keeps its link"; browser check at 849 and 850 px |
| AC-2 | 1, 4 | `Header.dueWords.test.tsx`: "has no marker and keeps the names when nothing is due", "has no marker and sends no request for a guest"; `dictionary.test.tsx`: "sends no request for a guest"; existing `Header.test.tsx` |
| AC-3 | 3, 4 | `Header.dueWords.test.tsx`: "has no marker while the first request runs or after it failed, and both menus open", "keeps the marker when a later refresh fails"; `dictionary.test.tsx`: "a failed request is tried again on the next path change" |
| AC-4 | 2, 5 | `dictionary.test.tsx`: "is requested again after %s", "an answer requested before the action does not win"; `Header.dueWords.test.tsx`: "a finished review removes the marker, and keeps it if words are left" |
| AC-5 | 1, 3, 4 | `Header.dueWords.test.tsx`: "navigating and returning to the tab request only a count older than 5 minutes", "an idle header sends no requests"; `dictionary.test.tsx`: the "stale due count" tests and "does not refetch on reconnect" |
| AC-6 | 5 | `Header.dueWords.test.tsx`: "the header and the %s page send one due-count request and agree" |
| AC-7 | 1, 5 | `dictionary.test.tsx`: "a late answer for student A is never shown to student B", "requests again when a student signs in again in the same tab"; `Header.dueWords.test.tsx`: "the marker and the home page never show the count of the previous student" |
| AC-8 | 4 | `Header.dueWords.test.tsx`: "adds the text to every marked control in %s", "hides the dot from screen readers and takes it out of the layout"; `locales.test.ts` with `header.wordsToReview` |
| AC-9 | 4, 7 | Automated: "hides the dot from screen readers and takes it out of the layout" (classes only, because jsdom has no layout). Contrast: the computed table above. Sizes, clipping, hover and 320 px: the browser check in task 7 |

## Risks and rollback

- **Shade of orange**: `streak-foreground` is a dark, slightly reddish orange in the light theme and a pale orange in the dark theme. If a brighter dot is preferred, `warning` is the alternative, but it has 2.9:1 on the current page's item in the burger menu, so AC-9 would have to allow that.
- **Layout has no automated test**: a later change of button or menu padding could clip the dot, and no test would fail. A Playwright test is not added, because the e2e suite cannot run on this machine now, so the test could not be checked before merging.
- **Extra requests**: one small count request when the app opens on any page, one after each practice or Speed Quiz session, and one when `fetchMe` fails and the header is mounted again.
- **Late 401**: a request of student A that ends with a 401 after B has signed in would sign B out. This is how `client.ts` treats any late request today, and this change does not fix it. It does not show A's count.
- **Another tab**: if student B signs in from a second tab, the first tab still believes it is A until its profile is loaded again. AC-7 covers one tab only.
- **Not verified**: the points above about library behaviour come from reading the source, not from running it. The tests in tasks 1 to 3 are the proof. The accessible names are tested in jsdom, not with a real screen reader.
- **Infrastructure**: none. No migration, no API change, no Terraform.
- **Rollback**: revert the PR. Nothing is stored on the server or in `localStorage`.

## Out of scope

- Keying or clearing other cached queries at logout (for example the learned word count and the word list). They can still show the previous student's data for a short time, as today.
- A Playwright test for the marker, once the e2e suite can run again.
- Skipping the count request after Speed Quiz, or after practice that did not complete any word.
- Adding the due-count key to the key table in `.claude/skills/web-query-patterns/SKILL.md`. The table already lacks this key.
- A number in the header, markers on other items, animation, push notifications.
