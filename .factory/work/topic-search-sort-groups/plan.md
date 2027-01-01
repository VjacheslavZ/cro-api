# Plan: Name search in admin lists and sort order groups in web

Spec: `spec.md` (approved 2027-01-01)

## Approach

### Admin search (AC-1 to AC-4)

The exercise item tabs already have a client-side search: `ExerciseSearchField` (controlled input) and `useExerciseSearch` (state and filter in one hook). Both tables reuse them, with one change each:

- **Filter**: the hook keeps the search text in its own state. The tables unmount when the tab changes, so here the text must live in the page. The filter inside the hook moves, unchanged, to a pure function `filterBySearchText(items, search, getSearchText)`. The hook and both tables call it. It already trims the text, ignores case with `toLowerCase()` (this covers Cyrillic and č, ć, đ, š, ž), keeps the order, and returns all items for blank text.
- **Field**: it has only a placeholder. It also gets an `aria-label` equal to the placeholder, so it has an explicit accessible name. This needs no new prop, and nothing changes visually on the other tabs.

`TopicsPage` and `DictionaryCollectionsPage` hold `const [search, setSearch] = useState('')` and pass `search` and `onSearchChange` to their table. The text therefore survives tab switches, deletes and saved edits, and is lost when the page unmounts.

In the tables:
- The filter runs on the query data on every render, after the `QueryState` early return. It is a plain call, not a hook, so the early return stays as it is, and reloaded data is filtered automatically.
- The field is rendered above the `TableContainer`.
- When the search text is not blank and no row matches, the table body shows one row with a `colSpan` cell: "No topics found" or "No collections found". This is not part of `QueryState`, so the field stays on screen. An empty list without a search looks as it does today.

Row click, edit and delete already use the row's own object or id, not its index, so they need no change.

### Dividers in web (AC-5 to AC-7)

A new component, `SortOrderGroups`, is used by all three views. Each page keeps its own grid container and card markup:

```tsx
<div className="grid grid-cols-1 gap-6 sm:grid-cols-2 md:grid-cols-3">
  <SortOrderGroups items={topics} renderItem={(topic) => <Link …/>} />
</div>
```

It returns the cards in the given order and puts the existing `Separator` (`@/components/ui/separator`) with `col-span-full` before every card whose `sortOrder` differs from the previous one.

| Option | Result |
|---|---|
| One grid per group, with a separator between them | Every container is repeated per group, and the spacing has to be rebuilt by hand |
| **Full-width separator inside the one grid (chosen)** | The separator takes a whole row, so the next card starts on a new row by itself. The grid gap gives the space above and below. Column counts and card styles do not change |

- **Ascending order** comes from the API: `getActiveTopics` and `getCollections` both use `orderBy: { sortOrder: 'asc' }`. The web app does not sort again. Two API assertions protect this order.
- **Missing `sortOrder`** (web deployed before the API): every value is `undefined`, so all are equal and there is no divider.
- **"From Word Sets"**: the component receives the already filtered `addedWordSets`, so hidden collections add no divider.
- **Numbers and text**: the separator has no text. It has `role="separator"`, and no locale key is needed.

### API (AC-8)

`getCollections` loads full rows with `include`, so `sortOrder` is already in memory. It only has to be added to both mappings. There is no query, DTO or migration change, and the shared type already declares the field.

### Branch and PR #56

The branch starts from `origin/staging`. PR #56 (`factory/header-due-words-marker`) may not be merged. No task needs its code. Both change `apps/web/CLAUDE.md` and `docs/design-web.md`, in different sections:
- PR #56: the "Header / navigation" and "Review due count" rows; sections 2.1 and 10.1.
- This task: the "Shared building blocks" row and "Collections Page"; sections 3.4, 3.16 and 3.17.

Line numbers on staging can differ from the current working tree, so find the places by heading.

## Tasks

Write the tests of each task first, and see them fail for the expected reason.

1. **API: `sortOrder` in the student collections response**
   - Files: `apps/api/src/modules/dictionary/dictionary-collections.service.ts`, `apps/api/src/modules/dictionary/dictionary-collections.service.spec.ts`, `apps/api/src/modules/content/content.service.spec.ts`
   - Change:
     - Add `sortOrder: c.sortOrder` to both mappings in `getCollections`, and add the missing JSDoc to that method.
     - In `content.service.spec.ts` only add an assertion; `content.service.ts` does not change.
   - Tests (`node:test`):
     - `should return the stored sortOrder of every collection and keep the other fields and the order` (AC-8): several predefined collections, one with 0, and a personal one with a value other than 0. Compare the whole result with `deepEqual`, and check `orderBy: { sortOrder: 'asc' }` on the predefined query.
     - In the existing `getActiveTopics` test `should query and map topicTypes into exerciseTypes, then cache the result`, also assert `args.orderBy` (AC-5, ascending order). This one passes from the start; it guards the order that the web relies on.

2. **Admin: shared filter and named search field**
   - Files:
     - new `apps/admin/src/shared/lib/filterBySearchText.ts` and `filterBySearchText.test.ts`
     - `apps/admin/src/shared/hooks/useExerciseSearch.ts`
     - `apps/admin/src/shared/components/ExerciseSearchField.tsx`, new `ExerciseSearchField.test.tsx`
   - Change:
     - Move the filter out of the hook as described above. The hook keeps its signature and its `useMemo`, so the four exercise tabs do not change.
     - Set `aria-label` through `slotProps.htmlInput`.
     - Add JSDoc to the new and changed files.
   - Tests:
     - `finds items by any of their texts and keeps the order` (AC-2)
     - `ignores case for Latin, Croatian and Cyrillic letters` (AC-2): for example `ČEST` finds `česti`, and `ГЛАГ` finds `Глаголы`
     - `ignores spaces at the start and end` (AC-2)
     - `returns all items for empty or blank text, and an empty list for missing items` (AC-3)
     - `the search field has an accessible name` (Accessibility constraint): `getByRole('textbox', { name })`

3. **Admin: Exercise Topics columns and search**
   - Files: `apps/admin/src/features/topics/TopicsTable.tsx`, `apps/admin/src/features/topics/TopicsPage.tsx`, new `apps/admin/src/features/topics/TopicsPage.test.tsx`
   - Change:
     - Column order, for headers and cells: Name (RU), Name (HR), Name (UA), Name (EN), then the other four as today.
     - Search state in the page; field, filter and "No topics found" row (`colSpan` 8) in the table. Placeholder: `Search by name (RU, HR, UA, EN)…`.
     - Add the file-level and component JSDoc that both files lack.
   - Tests (render `TopicsPage` with `apiClient` mocked, `RichTextEditor` mocked as in `CreateTopicForm.test.tsx`, and a different text for each name of each topic):
     - `shows the columns in order, each with its own value` (AC-1): header texts as a list, and the cell texts of one row
     - `filters while typing by the %s name`, for RU, HR, UA and EN (AC-2)
     - `shows all topics for a blank search` (AC-3)
     - `keeps the search field when nothing matches, and clearing it brings all topics back` (AC-3)
     - `row click, edit and delete on a filtered table use that topic` (AC-4): filter to a topic that is not the first one. Check the route with a small location probe, the values in the edit form, and the id in the DELETE URL
     - `keeps the search and filters the new list after a delete` and `… after a saved edit` (AC-4): the mocked GET returns changed data the second time. The form returns to the table after 1.5 seconds, so give the `findBy` a longer timeout
     - `keeps the search when switching to the create tab and back` (spec assumption)
   - The icon buttons have no accessible name today. Find them inside the row with the MUI icon test ids `EditIcon` and `DeleteIcon`.

4. **Admin: Dictionary Collections columns and search**
   - Files: `apps/admin/src/features/dictionary-collections/CollectionsTable.tsx`, `apps/admin/src/features/dictionary-collections/DictionaryCollectionsPage.tsx`, new `apps/admin/src/features/dictionary-collections/DictionaryCollectionsPage.test.tsx`
   - Change:
     - Column order: Name (RU), Name (UA), Name (EN), Description, Words, Sort Order, Actions. "Name (UK)" becomes "Name (UA)" in the table only.
     - The same search as in task 3. Placeholder: `Search by name (RU, UA, EN)…`; message "No collections found" (`colSpan` 7).
     - Update the existing JSDoc, including the new props.
   - Tests: the same list as in task 3, for collections (AC-1 to AC-4). Search by RU, UA and EN. Also `does not search the description` (non-goal).

5. **Web: `SortOrderGroups` and the grammar topics page**
   - Files: new `apps/web/src/components/SortOrderGroups.tsx` and `SortOrderGroups.test.tsx`, new `apps/web/src/test-utils/cardSequence.ts`, `apps/web/src/features/exercises/ExercisesPage.tsx`, `apps/web/src/features/exercises/ExercisesPage.test.tsx`
   - Change:
     - The component takes `items` (`{ id: string; sortOrder: number }` or wider) and `renderItem`, and sets the React key itself. A short comment says that the items must already be sorted, and why a missing `sortOrder` is safe.
     - `cardSequence(grid, names)` is a test helper. It returns the children of a grid in order, for example `['A', 'B', '|', 'C', '|', 'D']`, where `|` is a separator. Tasks 5 and 6 share it.
     - `ExercisesPage` renders its cards through the component. The `<Link>` markup does not change. Update the file JSDoc.
   - Tests:
     - Component: `puts one divider between neighbouring groups` for 1, 1, 2, 5; `has no divider for %s`, for one item, equal values and no items; `renders one group when sortOrder is missing`; `the divider spans the whole grid row` (class `col-span-full`) (AC-5, AC-7)
     - Page: `divides topics with sort orders 1, 1, 2, 5 after the second and the third card` (AC-5); `has no divider when all topics have the same sort order, or there is only one` (AC-7); `has no divider in the loading, error and empty states` (AC-7); `does not show sort order numbers` with unusual values such as 701 and 802, searched in text and `aria-label` (constraint)
     - The existing progress tests stay unchanged and must pass.

6. **Web: dividers on both word set views**
   - Files: `apps/web/src/features/dictionary/WordSetsPage.tsx`, `apps/web/src/features/dictionary/CollectionsPage.tsx`, new `WordSetsPage.test.tsx` and `CollectionsPage.test.tsx` in the same folder
   - Change: render `predefined` and `addedWordSets` through `SortOrderGroups`. The personal section does not change. Update the JSDoc of both pages.
   - Tests (`apiClient` mocked):
     - `WordSetsPage`: `divides word sets with sort orders 1, 1, 2, 5` (AC-6); `has no divider for one group or one set` (AC-7); `shows word sets without dividers when the API sends no sortOrder` (compatibility); `keeps the loading, error and empty states` (AC-7); `does not show sort order numbers`
     - `CollectionsPage`: `divides only the shown word sets` (AC-6), with sort orders 1, 2 and 5 where the set with 2 has no added words, so there is exactly one divider; `has no dividers between personal collections` with different sort orders (AC-6); `has no divider for one group` (AC-7); `a card still opens the filtered dictionary`

7. **Documentation**
   - Files: `apps/admin/CLAUDE.md`, `apps/web/CLAUDE.md`, `apps/api/CLAUDE.md`, `docs/design-web.md`
   - Change:
     - `apps/admin/CLAUDE.md`: columns and search of the topic and collection list views, and where the search text lives.
     - `apps/web/CLAUDE.md`: `SortOrderGroups` in the "Shared building blocks" row. In "Collections Page", describe the dividers and correct the old route and section name (`/dictionary/my-collections`, "From Word Sets").
     - `apps/api/CLAUDE.md`: `GET /dictionary/collections` returns `sortOrder`, and predefined collections come in ascending sort order.
     - `docs/design-web.md`, sections 3.4, 3.16 (Section 1 only) and 3.17: the divider, the new grid row, and when there is none.
   - Tests: none; checked in review.

8. **Gates and browser check**
   - Files: none. The result is recorded in the review.
   - Run `npm run lint`, `npm run typecheck`, `npm run test` and `npm run build`.
   - Check what jsdom cannot, with the API answers mocked in the browser:
     - Web: the three views at 320, 768 and 1280 px, in the light and dark themes. The line is visible and spans the grid, each group starts on a new row, and there is no horizontal scrolling.
     - Admin: both tables with a search, without a match, and after clearing.

## Acceptance criteria coverage

| Criterion | Task(s) | Test |
|---|---|---|
| AC-1 | 3, 4 | `TopicsPage.test.tsx` and `DictionaryCollectionsPage.test.tsx`: "shows the columns in order, each with its own value" |
| AC-2 | 2, 3, 4 | `filterBySearchText.test.ts`: "finds items by any of their texts…", "ignores case…", "ignores spaces…"; both page tests: "filters while typing by the %s name" |
| AC-3 | 2, 3, 4 | `filterBySearchText.test.ts`: "returns all items for empty or blank text…"; both page tests: "shows all … for a blank search", "keeps the search field when nothing matches…" |
| AC-4 | 3, 4 | Both page tests: "row click, edit and delete on a filtered table use that …", "keeps the search and filters the new list after a delete / a saved edit" |
| AC-5 | 1, 5, 8 | `ExercisesPage.test.tsx`: "divides topics with sort orders 1, 1, 2, 5…"; `SortOrderGroups.test.tsx`: "the divider spans the whole grid row"; `content.service.spec.ts`: `orderBy` in the `getActiveTopics` test |
| AC-6 | 1, 6, 8 | `WordSetsPage.test.tsx`: "divides word sets with sort orders 1, 1, 2, 5"; `CollectionsPage.test.tsx`: "divides only the shown word sets", "has no dividers between personal collections" |
| AC-7 | 5, 6 | `SortOrderGroups.test.tsx`: "has no divider for %s"; `ExercisesPage.test.tsx`, `WordSetsPage.test.tsx` and `CollectionsPage.test.tsx`: the tests for one group; the first two also cover the loading, error and empty states |
| AC-8 | 1 | `dictionary-collections.service.spec.ts`: "should return the stored sortOrder of every collection and keep the other fields and the order" |

## Risks and rollback

- **Many dividers**: if every topic or word set has its own sort order, each card gets its own row with a line between them. This follows the spec. Look at the real sort orders before the release, because on desktop such a page becomes one column of cards with empty space beside it.
- **Shared filter**: task 2 changes code that the four exercise tabs use. The logic moves without changes, and the new unit tests cover it, but those tabs have no search test of their own.
- **Layout has no automated test**: jsdom has no layout, so the tests check the order of elements and the `col-span-full` class. The new grid row, the visibility of the line and the 320 px width are checked only in task 8.
- **Dark theme**: the `border` token is white at 10% opacity. Cards use the same token, so the line is as strong as a card border. If it is too weak in the browser check, change only the class in `SortOrderGroups`, to another existing token.
- **Deploy order**: any order is safe. Until the new API is live, word sets show without dividers.
- **Merge conflicts**: possible only in the two documentation files shared with PR #56.
- **Infrastructure**: none. No migration, no Terraform, no new dependency.
- **Rollback**: revert the PR. Nothing is stored, and the extra API field can be removed without harm.

## Out of scope

- Search that ignores diacritics ("c" finds "č", "е" finds "ё").
- Accessible names for the edit and delete icon buttons in the admin tables.
- A second sort key for cards with the same sort order; the database still decides their order.
- Search in the lessons, collection words and distractor set tables.
- Group titles in web, and dividers on the home page or in dropdowns.
- "Name (UK)" in the create and edit topic form.
- The design mockups in `docs/design/`.
