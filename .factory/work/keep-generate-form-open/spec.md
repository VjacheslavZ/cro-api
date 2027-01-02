# Spec: Keep the Generate items form open after "Save selected"

## Problem
In the admin panel, on the Build a Sentence tab of a topic, an admin opens "Generate items", generates examples with the LLM and presses "Save selected". After a successful save the whole panel closes. The admin loses the examples they left unchecked, the amount and the selected dictionary collections, and has to reopen the panel and fill in the form again for the next batch. Closing the panel is also the only sign that the save worked.

## Goal
After a successful "Save selected", the Generate items panel stays open with its form values, only the saved examples leave the preview, and a message in the panel says how many items were saved.

## Non-goals
- No change to the manual "Add Item" / edit form or to the other exercise type tabs.
- No change to the API, the database or `packages/shared`.
- No change to how examples are generated, regenerated, edited or validated.
- No change to how a failed save behaves.
- No persistence of the preview, amount or collections when the admin closes the panel, switches tabs or reloads the page. The prompt is still remembered per topic, as today.
- No locking of the preview while a save runs.

## Acceptance criteria
- AC-1: **Given** the panel shows generated examples with at least one checked, **when** "Save selected" succeeds, **then** the panel stays open on the Build a Sentence tab: the form is still visible and the toolbar button still reads "Close generator".
- AC-2: **Given** the form has a prompt, an amount other than the default and at least one selected collection, **when** "Save selected" succeeds, **then** Prompt, Amount and Dictionary Collections keep their values and "Generate" is enabled, so the admin can generate again at once.
- AC-3: **Given** some examples are checked and others are not, **when** "Save selected" succeeds, **then** only the saved examples disappear. The unchecked examples stay in their original order, still unchecked and with their edits, and can be checked and saved later.
- AC-4: **Given** every example in the preview is checked, **when** "Save selected" succeeds, **then** no example cards and no "Save selected" button are shown, and the form stays.
- AC-5: **Given** a save of N examples, **when** it succeeds, **then** a green success message in the panel reads "Saved N items" ("Saved 1 item" when N is 1), and the admin can dismiss it.
- AC-6: **Given** the success message is shown, **when** the admin starts a new generate, regenerate or save, **then** the message disappears as soon as that action starts.
- AC-7: **Given** the "Generated X of N" shortfall warning is shown, **when** "Save selected" succeeds, **then** the warning disappears, because it describes the finished run.
- AC-8: **Given** a save fails, **when** the error arrives, **then** the panel behaves as today: the error is shown, the form values and all examples stay, a 409 marks the named examples as duplicates, and no success message appears.

## Constraints
- Admin UI only, in English (the admin panel has no i18n). Use the existing MUI `Alert` pattern of the panel.
- The batch request is unchanged, and a successful save must still refresh the items table (invalidate `['build-sentence-items', topicId]`).
- "Saved examples" means the examples sent in the request, not those checked when the response arrives. Examples stay editable during a save, so a box checked or unchecked meanwhile must not change which examples are removed or the number in the message. Edits made to a sent example during the save are dropped with it.
- The toolbar button "Close generator" stays the way to close the panel.
- The existing test "saves only the checked examples, then closes and refreshes the items" asserts the old behaviour and must be updated. Its checks of the request body and the table refresh must stay.

## Affected areas
- `apps/admin/src/features/exercise/BuildSentence/GenerateItems/GenerateItemsPanel.tsx`: what happens after a successful save, and the success message.
- `apps/admin/src/features/exercise/BuildSentence/index.tsx`: the panel's `onClose` prop has no other use and is no longer needed.
- Tests: `GenerateItemsPanel.test.tsx` and `GenerateItemsForm.test.tsx` (both pass `onClose`), and `BuildSentenceTab.test.tsx` if AC-1 is checked at tab level.
- `apps/admin/CLAUDE.md`: the "Save selected" bullet says "On success the panel closes" and must describe the new behaviour.

## Open questions
- None
