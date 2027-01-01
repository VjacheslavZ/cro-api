## Summary
Admins could find a topic or a dictionary collection only by scrolling the table. Exercise Topics and Dictionary Collections now have a search field that filters while typing by part of the name in any language it has. Name (RU) is the first column in both tables.

In the web app, a thin line now separates cards with different sort orders, and each group starts on a new row. This applies to grammar topics, recommended word sets and the "From Word Sets" section of My Collections. Students do not see the numbers.

`/dictionary/my-collections` also scrolled sideways at 320 px, because of its header and long word set names. Both are fixed here.

## Acceptance criteria
- [x] AC-1: column order in both admin tables (`TopicsPage.test.tsx`, `DictionaryCollectionsPage.test.tsx`)
- [x] AC-2: search by part of any name, ignoring case and outer spaces (`filterBySearchText.test.ts`, both page tests)
- [x] AC-3: blank search shows all rows; no match shows a message and keeps the field (both page tests)
- [x] AC-4: row click, edit and delete on a filtered table; the search text is kept (both page tests)
- [x] AC-5: dividers between grammar topic groups (`ExercisesPage.test.tsx`, `SortOrderGroups.test.tsx`)
- [x] AC-6: dividers on both word set views, none for personal collections (`WordSetsPage.test.tsx`, `CollectionsPage.test.tsx`)
- [x] AC-7: no divider for one group; loading, error and empty states unchanged (the web tests above)
- [x] AC-8: `GET /dictionary/collections` returns `sortOrder` (`dictionary-collections.service.spec.ts`)

## How it was built
- Spec and plan approved by the repository owner; full text in `.factory/work/topic-search-sort-groups/`.
- Gates: lint=pass, typecheck=pass, test=pass, build=pass.
- Review: 1 minor finding, fixed; 0 blocking, 0 major. See `.factory/work/topic-search-sort-groups/review.md`.

## Good to know
- If most topics or word sets have their own sort order, each card gets its own row with a line between them. Check the real sort orders before the release.
- The search compares letters as typed: "c" does not find "č", and "е" does not find "ё".
- The API and web can be deployed in any order. Until the API is live, word sets show without lines.
- Not verified: the real API and database, and browsers other than Chromium. No automated test covers the layout; it was checked once in a browser with a mocked API.

## Infrastructure impact
None. No migration or new dependency.

## Reviewer checklist
- [ ] The change matches the approved spec
- [ ] With real data, the lines on `/exercises/grammar` and `/dictionary/recommended-word-sets` group the cards as intended

🤖 Generated with [Claude Code](https://claude.com/claude-code)
