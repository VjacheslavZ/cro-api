## Summary
In the admin panel, on the Build a Sentence tab, the "Generate items" panel closed after every successful "Save selected". The admin lost the examples they had left unchecked, the amount and the selected collections, and had to fill in the form again for the next batch.

The panel now stays open with its form values. Only the saved examples leave the preview, and a dismissible "Saved N items" message confirms the save.

A failed refresh of the items table also no longer replaces the whole tab: the loaded rows and the panel stay, and "Failed to load items" shows above the table. A failed first load still shows only the error.

## Acceptance criteria
Tests are in `GenerateItemsPanel.test.tsx` unless another file is named.

- [x] AC-1: the panel stays open after a save ("keeps the generator open after Save selected" in `BuildSentenceTab.test.tsx`)
- [x] AC-2: Prompt, Amount and Dictionary Collections keep their values ("keeps the form values after a save and can generate again")
- [x] AC-3: only the saved examples disappear; the others keep their order and edits ("keeps unchecked examples in order with their edits, and can save them later")
- [x] AC-4: only the form is left when every example was saved ("shows only the form when every example was saved")
- [x] AC-5: dismissible "Saved N items" message ("shows how many items were saved and can be dismissed", "uses the singular for one saved item")
- [x] AC-6: a new generate, regenerate or save clears the message ("clears the saved message as soon as a new %s starts")
- [x] AC-7: a save clears the shortfall warning ("hides the shortfall warning after a save")
- [x] AC-8: a failed save behaves as before ("marks the examples a 409 names as duplicates and keeps the panel open")

## How it was built
- Spec and plan approved by the repository owner; full text in `.factory/work/keep-generate-form-open/`.
- Gates: lint=pass, typecheck=pass, test=pass, build=pass.
- Review: 1 minor finding, left open; 0 blocking, 0 major. See `.factory/work/keep-generate-form-open/review.md`.

## Good to know
- Open minor finding: if an example is saved while its own Regenerate is still running, and that request then fails or returns nothing, a message appears about a card that is gone. Regenerate on the other cards stays disabled until the request settles. No data is lost.
- The table refresh fix applies to every refetch of this tab, for example after a manual add or delete.
- Not verified in a browser; covered by component tests with a mocked API.

## Infrastructure impact
None. No API, database or dependency change.

## Reviewer checklist
- [ ] The change matches the approved spec
- [ ] In the admin panel: generate several examples, uncheck one, save, and generate again

🤖 Generated with [Claude Code](https://claude.com/claude-code)
