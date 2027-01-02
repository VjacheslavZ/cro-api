# Plan: Keep the Generate items form open after "Save selected"

Spec: `spec.md` (approved 2027-01-02)

## Approach
The panel closes because `handleSave` in `GenerateItemsPanel` clears the whole preview and calls `onClose`, and `BuildSentenceTab` then unmounts the panel. The form state lives in the panel's `useForm`, so keeping the panel mounted is enough to keep Prompt, Amount and Dictionary Collections. Two things change: the success path of the save, and how the tab reacts to a failed refresh of the items table. No new files, hooks or abstractions.

**After a successful save** (`GenerateItemsPanel.tsx`, `handleSave`, `onSuccess`):
- Remove the saved examples with a functional update that filters by `sentIds`. `handleSave` already captures `sentIds` before the request, so checkbox changes during the save have no effect on what is removed. When every example was sent, the list becomes `[]`, and the existing `examples.length > 0` check hides the cards and the button.
- Clear the shortfall warning, but only if it still belongs to the run that was on screen when the save started: `setResult((current) => (current === result ? null : current))`.
- Set a new `savedCount` state to `sentIds.length`.
- Do not call `onClose`. The prop is removed.

**Success message.** `savedCount: number | null` is separate from `notice`, which is rendered as an info Alert. When it is not null, a dismissible `<Alert severity="success">` shows "Saved N items" / "Saved 1 item", next to the existing error and notice Alerts. `handleGenerate`, `handleRegenerate` and `handleSave` already clear `error` and `notice` when they start; each also calls `setSavedCount(null)` there.

**Table refresh.** `useSaveGeneratedItems` already invalidates `['build-sentence-items', topicId]` in the hook itself, so it does not depend on the panel and is not changed.

**Failed table refresh** (`index.tsx`; added at the user's request when reviewing the first draft). Today `BuildSentenceTab` passes the query's `error` to `QueryState` and returns its full-tab Alert, also when only a background refetch failed. That would unmount the panel right after a successful save.
- TanStack Query keeps the loaded `data` when a refetch fails, so the tab can tell the two cases apart: pass `error: items ? null : error` to `QueryState`. A failed first load has no `items` and still shows the full-tab error. The shared `QueryState` is not changed.
- When `items` are loaded and `error` is set, show `<Alert severity="error">` with the same "Failed to load items" text directly above `ContentTable`. The old rows and the panel stay. The Alert disappears by itself when a later refetch succeeds, because the query then clears its error.

**What happens when the preview changes while a save runs** (the spec does not lock it):

| During the save the admin... | When the save succeeds |
|---|---|
| checks or unchecks boxes | The sent examples are removed, the others stay as they are now. N is the number sent. |
| edits a sent example | The example is removed and the edit is dropped (spec constraint). |
| regenerates a sent example | Same as an edit: `replaceExample` keeps the example's id, so it is removed. If the regenerate response arrives after the save, `replaceExample` finds no matching id and changes nothing. |
| runs a new Generate that finishes first | `fromResponseItem` gives every new example a new id, so nothing is removed from the new preview. The message still shows N, and the new run's shortfall warning stays. |
| closes the panel | As today: the panel's callbacks do not run, and the table still refreshes. |

## Tasks
Each task is test-first: change or add the tests, see them fail, then change the code.

1. **Keep the panel open and remove only the saved examples**
   - Files:
     - `apps/admin/src/features/exercise/BuildSentence/GenerateItems/GenerateItemsPanel.tsx`
     - `apps/admin/src/features/exercise/BuildSentence/index.tsx`
     - `apps/admin/src/features/exercise/BuildSentence/GenerateItems/GenerateItemsPanel.test.tsx`
     - `apps/admin/src/features/exercise/BuildSentence/GenerateItems/GenerateItemsForm.test.tsx`
     - `apps/admin/src/features/exercise/BuildSentence/BuildSentenceTab.test.tsx`
   - Change:
     - Panel: new `onSuccess` in `handleSave` (filter by `sentIds`, guarded `setResult`). Remove `onClose` from `Props`, from the signature and from the `@param` JSDoc. Update the module JSDoc: after a save the panel stays open and only the saved examples leave the preview.
     - `index.tsx`: render `<GenerateItemsPanel topicId={topicId} />`. The toolbar button keeps toggling `showGenerate`.
     - Both panel-level test files: stop passing `onClose`. `renderAndGenerate` no longer creates or returns it.
   - Tests in `GenerateItemsPanel.test.tsx`:
     - Rename "saves only the checked examples, then closes and refreshes the items" to **"saves only the checked examples, keeps the others and refreshes the items"**. Keep the request body and `invalidateQueries` checks. Wait for the saved example to leave instead of `onClose`, and expect "Ja sam student" to remain (AC-3).
     - **"keeps unchecked examples in order with their edits, and can save them later"**: three examples, edit the English text of the third, save only the second. The first and third remain in order and unchecked, with the edit. Check the edited one and save it; the third POST contains only that example with the edited text (AC-3).
     - **"keeps the form values after a save and can generate again"**: mock one collection, and after the first generate set Amount to 3 and select the collection. After the save, Prompt, Amount and the collection chip are unchanged and Generate is enabled. Clicking it sends `amount: 3` and the collection id (AC-2).
     - **"shows only the form when every example was saved"**: no example cards, no "Save selected" button, Prompt still visible (AC-4).
     - **"hides the shortfall warning after a save"**: the default `renderAndGenerate` response shows "Generated 2 of 3: ..."; it is gone after the save (AC-7).
     - **"ignores checkbox changes made while the save runs"**: three examples, send only the first with a deferred response. While it is pending, uncheck the first and check the other two, then resolve. Only the first is removed, and the other two stay checked (AC-3, constraint on "saved examples").
     - **"keeps a preview generated while the save runs"**: deferred save, then a new Generate with a shortfall, then resolve the save. All new examples and the new warning stay (AC-3, AC-7).
     - Existing 409 test "marks the examples a 409 names as duplicates and keeps the panel open": replace the `onClose` assertion with checks that Prompt keeps its value and both examples are still shown (AC-8).
   - Test in `BuildSentenceTab.test.tsx`:
     - **"keeps the generator open after Save selected"**: put a prompt in localStorage `bsa_prompt_t1`, open the panel, generate one valid example and save it. The example leaves, Prompt is visible, the toolbar button reads "Close generator", and the items table was fetched a second time (AC-1).

2. **Show how many items were saved**
   - Files:
     - `apps/admin/src/features/exercise/BuildSentence/GenerateItems/GenerateItemsPanel.tsx`
     - `apps/admin/src/features/exercise/BuildSentence/GenerateItems/GenerateItemsPanel.test.tsx`
     - `apps/admin/CLAUDE.md`
   - Change:
     - Panel: `savedCount` state, the success Alert, and `setSavedCount(null)` at the start of generate, regenerate and save. Mention the message in the module JSDoc.
     - `apps/admin/CLAUDE.md`, "Save selected" bullet: replace "On success the panel closes and `['build-sentence-items', topicId]` is invalidated" with "On success the panel stays open with its form values, the saved examples leave the preview (unchecked ones stay), a "Saved N items" message is shown and `['build-sentence-items', topicId]` is invalidated". The rest of the bullet stays.
   - Tests in `GenerateItemsPanel.test.tsx`:
     - **"shows how many items were saved and can be dismissed"**: save two examples, a success Alert reads "Saved 2 items", and its Close button removes it (AC-5).
     - **"uses the singular for one saved item"**: "Saved 1 item" (AC-5).
     - **"clears the saved message as soon as a new %s starts"**, `it.each` over generate, regenerate and save: save one of two examples, then start the action with a response that never resolves. The message is gone while the request is pending (AC-6).
     - Extend the two "while the save runs" tests from task 1: the message shows the number sent (AC-5). In the checkbox test that is "Saved 1 item" although two examples are checked when the response arrives.
     - Extend the 409 test: no "Saved ..." message (AC-8).

3. **Keep the tab when a table refresh fails**
   - Files:
     - `apps/admin/src/features/exercise/BuildSentence/index.tsx`
     - `apps/admin/src/features/exercise/BuildSentence/BuildSentenceTab.test.tsx`
   - Change:
     - `index.tsx`: pass `error: items ? null : error` to `QueryState`, and render the error Alert above `ContentTable` when `error` is set. Both use one shared message constant in this file. Add to the module JSDoc that a failed refetch keeps the tab and shows the error above the table.
   - Tests in `BuildSentenceTab.test.tsx`. Mock `apiClient.get` by path, so the items request can fail while `/admin/dictionary-collections` still works. `renderWithProviders` sets `retry: false`, and the tab's query sets no `retry` of its own, so the error appears at once and no fake timers are needed.
     - **"keeps the generator and the old rows when the refresh after a save fails"**: the first items request returns one row. Set Amount to 3, generate two examples, uncheck one and save the other; the next items request fails. "Failed to load items" and "Saved 1 item" are visible. Prompt and Amount keep their values, the unchecked example and the old row stay, and the toolbar button reads "Close generator" (AC-1, AC-2, AC-3).
     - **"shows only the error when the first load fails"**: "Failed to load items" is visible and there is no "Generate items" button. This guards today's behaviour, so it passes before the change too.

Run `npm run lint`, `npm run typecheck` and `npm run test` after each task.

## Acceptance criteria coverage
All tests are in `GenerateItemsPanel.test.tsx` unless another file is named.

| Criterion | Task(s) | Test |
|---|---|---|
| AC-1 | 1, 3 | `BuildSentenceTab.test.tsx`: "keeps the generator open after Save selected"; "keeps the generator and the old rows when the refresh after a save fails" |
| AC-2 | 1, 3 | "keeps the form values after a save and can generate again"; `BuildSentenceTab.test.tsx`: "keeps the generator and the old rows when the refresh after a save fails" |
| AC-3 | 1, 3 | "saves only the checked examples, keeps the others and refreshes the items"; "keeps unchecked examples in order with their edits, and can save them later"; "ignores checkbox changes made while the save runs"; "keeps a preview generated while the save runs"; `BuildSentenceTab.test.tsx`: "keeps the generator and the old rows when the refresh after a save fails" |
| AC-4 | 1 | "shows only the form when every example was saved" |
| AC-5 | 2 | "shows how many items were saved and can be dismissed"; "uses the singular for one saved item"; the count in both "while the save runs" tests |
| AC-6 | 2 | "clears the saved message as soon as a new %s starts" (generate, regenerate, save) |
| AC-7 | 1 | "hides the shortfall warning after a save"; "keeps a preview generated while the save runs" |
| AC-8 | 1, 2 | "marks the examples a 409 names as duplicates and keeps the panel open" (extended) |

## Risks and rollback
- **Task 3 affects every refetch of this tab, not only the one after a batch save.** A failed refetch after a manual add, edit or delete, or when the window regains focus, now also keeps the tab and shows the Alert above possibly outdated rows. This is intended: the rows were loaded and the error stays visible.
- **The refresh error can appear with a delay.** The app's query client retries a failed query once (`retry: 1`), so "Saved N items" is shown shortly before "Failed to load items". The items are saved in that case; only the table is outdated.
- **Examples are renumbered after a save.** "Example N" comes from the list position, so a remaining "Example 2" can become "Example 1". Tests must identify remaining examples by their sentence, not their old number.
- **Slow tests on CI.** `GenerateItemsPanel.test.tsx` already allows 20 s per test. `BuildSentenceTab.test.tsx` uses Jest's default 5 s, so its new tests read the prompt from localStorage instead of typing it. If they are still slow with coverage, add the same `jest.setTimeout(20_000)`.
- **Rollback:** revert the commits. Admin UI only: no API, database, shared package or infrastructure change.

## Out of scope
- The same full-tab error on a failed refetch in other places that use `QueryState`. The shared component stays as it is.
- A "Retry" button for a failed table refresh.
- The edit request in `index.tsx` that sends an empty PATCH body. It is unrelated to this change.
- Locking the preview during a save, and persisting the preview, amount or collections (spec non-goals).
