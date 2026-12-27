# Review: LetterPickExercise: Space does not scroll the page, and a wrong letter plays an error sound

Reviewed diff: `origin/staging...factory/letter-pick-space-error-sound`

Reviewers: code (correctness + spec compliance), security. No infra reviewer: the diff touches no Terraform files.

## Findings
| # | Severity | Reviewer | Location | Finding | Resolution |
|---|---|---|---|---|---|
| 1 | minor | code | `apps/web/src/features/exercises/LetterPickExercise/LetterPickExercise.tsx:117-122` | The window keydown listener also prevents Space while `StopExerciseDialog` is open over an incomplete item (DictionaryPracticePage keeps the exercise mounted under the dialog). Space then no longer activates the dialog's Cancel/Stop buttons (Enter still works), and the press is still processed by the exercise behind the dialog, so it can record an error and play the error sound. Letter keys already leaked to the background before this change; the lost Space activation and the sound are new. Possible fix: return early in `handleKeyDown`/`handleKeyUp` when `e.target` is inside `[role="dialog"],[role="alertdialog"]`, or pass an `active` prop from the page while the dialog is open. | open (minor, non-blocking; for the PR reviewer) |

Security review: no findings. The sound source is a bundled asset URL only, the key handlers send nothing to the network or the DOM, and there are no dependency changes.

## Spec compliance
| Criterion | Met | Evidence |
|---|---|---|
| AC-1 | yes | `LetterPickExercise.test.tsx` > Space key > "prevents the default of Space keydown while incomplete, wherever focus is" |
| AC-2 | yes | `LetterPickExercise.test.tsx` > Space key > "Space with a focused tile places exactly one space and does not activate the tile", "Space with the Hint button focused does not apply the hint", "cancels the keyup default of a handled Space press (Firefox activation path)". Real-browser activation still needs the manual Chrome/Safari/Firefox check from plan.md Risks. |
| AC-3 | yes | `LetterPickExercise.test.tsx` > Space key > "Space when a space tile exists but is not expected counts as a wrong pick" |
| AC-4 | yes | `LetterPickExercise.test.tsx` > Space key > "Space with no unused space tile does nothing but still prevents scroll" |
| AC-5 | yes | `useSound.test.ts` > "creates one audio element and restarts playback from 0 on every play"; `LetterPickExercise.test.tsx` > error sound > click, typed key, and "restarts the sound from the beginning on each wrong pick" |
| AC-6 | yes | `LetterPickExercise.test.tsx` > error sound > "does not play for a correct pick, hint, Reset, or a character with no tile"; existing scoring tests still pass |
| AC-7 | yes | `useSound.test.ts` > rejected `play()`, synchronous throw, throwing constructor, no `Audio`; `LetterPickExercise.test.tsx` > error sound > "keeps working when playback fails" |
| AC-8 | yes | `LetterPickExercise.test.tsx` > Space key > "after completion Space is left to the browser" |

Gates (fresh run at the end of review): lint=pass typecheck=pass test=pass build=pass.

## Fix iterations
0 of 2

Verdict: PASS
