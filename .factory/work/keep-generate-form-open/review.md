# Review: Keep the Generate items form open after "Save selected"

Reviewed diff: `origin/staging...factory/keep-generate-form-open`

## Findings
| # | Severity | Reviewer | Location | Finding | Resolution |
|---|---|---|---|---|---|
| 1 | minor | code | `apps/admin/src/features/exercise/BuildSentence/GenerateItems/GenerateItemsPanel.tsx:109` | If an example is saved while its own Regenerate is still running, and that request then fails or returns nothing, the panel shows an error or a "left unchanged" notice about a card that is gone. Regenerate on the other cards stays disabled until the request settles. No data is lost. | open (does not block) |

The security reviewer reported no findings.

## Spec compliance
Tests are in `GenerateItemsPanel.test.tsx` unless another file is named.

| Criterion | Met | Evidence |
|---|---|---|
| AC-1 | yes | `BuildSentenceTab.test.tsx`: "keeps the generator open after Save selected"; "keeps the generator and the old rows when the refresh after a save fails" |
| AC-2 | yes | "keeps the form values after a save and can generate again" |
| AC-3 | yes | "saves only the checked examples, keeps the others and refreshes the items"; "keeps unchecked examples in order with their edits, and can save them later"; "ignores checkbox changes made while the save runs"; "keeps a preview generated while the save runs" |
| AC-4 | yes | "shows only the form when every example was saved" |
| AC-5 | yes | "shows how many items were saved and can be dismissed"; "uses the singular for one saved item" |
| AC-6 | yes | "clears the saved message as soon as a new %s starts" (generate, regenerate, save) |
| AC-7 | yes | "hides the shortfall warning after a save"; "keeps a preview generated while the save runs" |
| AC-8 | yes | "marks the examples a 409 names as duplicates and keeps the panel open" |

## Fix iterations
0 of 2

Verdict: PASS
