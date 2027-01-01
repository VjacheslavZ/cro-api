# Spec: Name search in admin lists and sort order groups in web

## Problem
Admins find a topic on the Exercise Topics page, or a collection on the Dictionary Collections page, only by scrolling the whole table. The name columns also come in a different order on each page, and neither starts with Russian.

In the web app, topics and word sets are ordered by sort order, but all cards form one continuous grid. Students cannot see where one group of related cards ends and the next begins.

## Goal
Admins find a topic or collection by typing part of its name in any language it has, in tables whose first column is Name (RU). Students see a thin line between groups of topics or word sets that have different sort orders.

**Terms**
- *Group*: all displayed cards that have the same `sortOrder`.
- *Divider*: a thin horizontal line across the full width of the grid, with spacing above and below.

## Non-goals
- No divider or other grouping in the admin tables.
- No database change, and no Croatian name for dictionary collections.
- No search in the web app, and no search in other admin tables (lessons, collection words, exercise items).
- No search by description, exercise type, sort order or status, and no column sorting or pagination.
- No group titles, and no sort order numbers shown to students.
- No change to personal collections, to the home page, or to places that list collections in a dropdown.
- No change to how sort order is edited, or to the order of cards within a group.

## Acceptance criteria
- AC-1 (admin columns): **Given** a signed-in admin, **when** the Exercise Topics table is shown, **then** its columns are, in order: Name (RU), Name (HR), Name (UA), Name (EN), Exercise Types, Sort Order, Active, Actions. **And when** the Dictionary Collections table is shown, **then** its columns are: Name (RU), Name (UA), Name (EN), Description, Words, Sort Order, Actions. Each cell shows the value named by its header.
- AC-2 (admin search): **Given** either table is loaded, **when** the admin types in the search field above it, **then** only rows where at least one name contains the text remain, in their original order and without pressing a button. Topics are searched by the RU, HR, UA and EN names, collections by the RU, UA and EN names. Case is ignored, including for Cyrillic and Croatian letters, and so are spaces at the start and end of the text.
- AC-3 (empty search and no matches): **Given** either table, **when** the search field is empty or contains only spaces, **then** all rows are shown. **And when** no row matches, **then** a message says that nothing was found, the search field stays available, and clearing it brings all rows back.
- AC-4 (actions on a filtered table): **Given** a filtered table, **when** the admin clicks a row, its edit button or its delete button, **then** the action applies to that row's topic or collection, as it does today. **And when** the list reloads after a delete or a saved edit, **then** the search text is still there and the filter applies to the new data.
- AC-5 (topics in web): **Given** active topics with different sort orders, **when** a student opens `/exercises/grammar`, **then** there is one divider between each two neighbouring groups, each group starts on a new grid row, and groups follow in ascending sort order. For sort orders 1, 1, 2, 5 there are exactly two dividers: after the second card and after the third. There is none before the first group or after the last.
- AC-6 (word sets in web): **Given** predefined collections with different sort orders, **when** a student opens `/dictionary/recommended-word-sets`, or the "From Word Sets" section of `/dictionary/my-collections`, **then** the cards are divided as in AC-5. In "From Word Sets", groups are built only from the collections shown there, so a sort order with no shown collection adds no divider. The personal collections section has no dividers.
- AC-7 (nothing to divide): **Given** all displayed cards on one of these three web views have the same sort order, or there is only one card, **when** it is shown, **then** there is no divider. The existing loading, error and empty states do not change.
- AC-8 (collections API): **Given** a signed-in student, **when** `GET /dictionary/collections` is called, **then** every collection in the response has a numeric `sortOrder` equal to its stored value. All other fields and the order of the collections are unchanged.

## Constraints
- **Search**: both admin endpoints already return the full list, so no API change is needed for search.
- **API compatibility**: the only API change is the added `sortOrder` field in AC-8. The shared `DictionaryCollection` type already declares it as required. If the web app is deployed before the API and the field is missing, word sets must render as one group without errors.
- **Students do not see the numbers**: sort order values must not appear in visible text or in text for screen readers.
- **Appearance**: the divider is visible in the light and dark themes, uses the existing design tokens, and causes no horizontal scrolling on phones. Card look, click behaviour and column counts do not change.
- **Languages**: new admin text is in English only. If the web app needs any new text, it has keys in all three locale files.
- **Accessibility**: the admin search field has an accessible name.
- **Dependencies**: no new runtime dependencies.
- **Documentation language**: task artifacts, documentation, code comments and PR text are in English.
- **Gates**: `npm run lint`, `npm run typecheck`, `npm run test` and `npm run build` pass.

**Assumptions** (defaults chosen for this spec; correct them at approval if they are wrong)
- Search compares letters as typed: "c" does not find "č", and "е" does not find "ё".
- The search text survives switching to the create or edit tab and back. It is cleared when the admin leaves the page or reloads it.
- For collections, "Name (UK)" is renamed to "Name (UA)" in the table only. The create and edit forms do not change.
- Sort order 0, the default, is a group like any other.
- Personal collections also return their stored `sortOrder` in AC-8, so the response matches the shared type. The web app does not use it.

## Affected areas
- **Admin**: `apps/admin/src/features/topics/` (`TopicsTable.tsx`, `TopicsPage.tsx`) and `apps/admin/src/features/dictionary-collections/` (`CollectionsTable.tsx`, `DictionaryCollectionsPage.tsx`).
- **Web**: `apps/web/src/features/exercises/ExercisesPage.tsx`, and `WordSetsPage.tsx` and `CollectionsPage.tsx` in `apps/web/src/features/dictionary/`.
- **API**: `getCollections` in `apps/api/src/modules/dictionary/dictionary-collections.service.ts` and its spec file.
- **Docs**: `apps/admin/CLAUDE.md` (topic and collection list views), `apps/web/CLAUDE.md`, `apps/api/CLAUDE.md` (`GET /dictionary/collections`), `docs/design-web.md` (sections 3.4, 3.16 and 3.17).
- **Data**: none. No migration.

## Open questions
- None
