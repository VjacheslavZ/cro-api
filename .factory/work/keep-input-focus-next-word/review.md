# Review: Keep the typed answer input focused when moving to the next item

Reviewed diff: `origin/staging...factory/keep-input-focus-next-word`

Reviewers: code-reviewer, security-reviewer (no infra reviewer: the diff touches no Terraform files).

## Findings
| # | Severity | Reviewer | Location | Finding | Resolution |
|---|---|---|---|---|---|
| 1 | major | code | `apps/web/src/features/exercises/TextInputExercise/TextInputExercise.test.tsx:503-532` | The AC-6 hand-off test advanced with `await user.click`, whose async wrapper awaits a `setTimeout(0)`, so a `focus()` deferred to a timer would still pass; the comment claimed otherwise. Production code was correct; only the regression guard was missing. | Fixed in 9fc955a: advance with synchronous `fireEvent.mouseDown`/`fireEvent.click` and assert with nothing awaited. Verified to fail with a `setTimeout(0)` focus. Re-reviewed: resolved. |
| 2 | minor | code | `apps/web/src/features/dictionary/DictionaryPractice/DictionaryPracticePage.test.tsx` ("opening the stop dialog does not pull focus back to the input") | The page test does not isolate re-render focus stealing, because the alert dialog moves focus into itself anyway. | Fixed in 9fc955a: comment points to the component test that guards AC-8. Re-reviewed: resolved. |
| 3 | minor | test-engineer | AC-7, Letter Pick | No focus assertion for the Letter Pick screen; the non-typed case is covered by the Learn Words matching step and the results pages. | Open (low risk: the keeper is not armed during Letter Pick). |
| 4 | note | plan | iOS Safari | jsdom cannot show the mobile keyboard. | Open: manual check on an iPhone recommended (Dictionary Practice, the keyboard should stay open on the next word). |

Security: no findings (no input handling, HTML sinks, network, secrets or dependency changes; the new `test-utils/focus.ts` is imported only by test files and is not in the production bundle).

Root cause confirmed by tests that failed before the fix (commit f152478): under StrictMode the layout-effect cleanup parked focus on the keeper during the simulated unmount, and `autoFocus` did not run again on the remount, so focus ended on `body` (first item) or the keeper (next items).

## Spec compliance
| Criterion | Met | Evidence |
|---|---|---|
| AC-1 | yes | "focuses the first item's input on mount and typing goes into it" (TextInputExercise), first-word focus tests in DictionaryPracticePage (both directions), LearnWordsSessionPage (steps 2 and 3), SessionPage (TYPE_THE_ANSWER, FILL_IN_BLANK) |
| AC-2 | yes | "focuses the next item's input after a correct answer auto-advances" and its page counterparts |
| AC-3 | yes | "focuses the next item's input after a wrong answer and Enter" / "…and the Next button" and page counterparts |
| AC-4 | yes | LearnWordsSessionPage "focuses the first word of step 2 after letter pick", "focuses the first word of step 3 after the last word of step 2 and the spinner" |
| AC-5 | yes | Every scenario runs in both `RENDER_MODES` (StrictMode at the root and without) |
| AC-6 | yes | "hands focus from the old input to the keeper and then to the new input with no body in between" (synchronous since 9fc955a) |
| AC-7 | yes | "does not move focus to the keeper when a focused input unmounts and the keeper is not armed", "releases the keeper when the session ends", Learn Words matching, SessionPage results page, existing keyboard-keeper tests |
| AC-8 | yes | "does not pull focus back when the same item re-renders" (both modes) |

Gates (fresh run at the end of review): lint=pass, typecheck=pass, test=pass, build=pass.

## Fix iterations
1 of 2

Verdict: PASS
