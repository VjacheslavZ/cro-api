# Review: Speed Quiz does not repeat passed words, and offers a reset when all words are passed

Reviewed diff: `origin/staging...factory/speed-quiz-word-cycle`

## Findings
| # | Severity | Reviewer | Location | Finding | Resolution |
|---|---|---|---|---|---|
| 1 | major (raised from minor in triage) | code | `apps/web/src/features/exercises/SpeedQuiz/useSpeedQuiz.ts` | The header counted retries: a one-word quiz could show "2 / 1" and 200%. Quizzes of 1-2 words are new with this feature | fixed in 6c2cbe8 |
| 2 | major | code | `apps/web/src/features/exercises/SpeedQuiz/useSpeedQuiz.ts` | Regression from the fix for #3: Stop then Cancel while the finish request was pending submitted the quiz twice, which could award XP twice | fixed in adc6bba |
| 3 | minor | code | `apps/web/src/features/exercises/SpeedQuiz/useSpeedQuiz.ts` | The quiz could submit itself behind the open Stop dialog after the last answer | fixed in 6c2cbe8 |
| 4 | minor | code | `apps/web/src/features/exercises/SpeedQuiz/SpeedQuizResetDialog.tsx`, `VocabularyPage.tsx` | A double click on the reset button could launch two quizzes | fixed in e0f4649 |
| 5 | minor | code | `apps/web/src/features/exercises/VocabularyPage.tsx` | An old Revision warning stayed after a Speed Quiz launch | fixed in e0f4649 |
| 6 | minor | security | `apps/api/src/modules/dictionary/dictionary-practice.service.ts` | `speedQuizOutcomes: null` caused a 500 after XP was awarded and left the session replayable | fixed in 492a73a |
| 7 | minor | code | `apps/web/src/features/exercises/VocabularyPage.tsx` | Concurrent launches could hide a practice failure or show two alerts | fixed in fd0931b |
| 8 | minor | code | `apps/web/src/features/exercises/VocabularyPage.tsx:262` | Learn Words stays enabled during a launch, so a slow quiz start can pull the student out of it. `docs/design-web.md:485` says all other cards are disabled. The navigation predates the branch | open |
| 9 | minor | code | `apps/web/src/features/exercises/SpeedQuiz/SpeedQuizPage.tsx:81` | Confirming Stop while the finish request is pending leads to the results page once it succeeds. Predates the branch | open |
| 10 | minor | code | `apps/web/src/api/dictionary.ts:259` | Offline, TanStack Query pauses a launch, so the card spins without an error until the connection returns. App-wide default | open |

Known issue outside this task (see plan.md, Risks): `finishSession` updates attempts and percents by `wordId` without an owner check. The security reviewer confirmed that this branch does not make it worse. It needs its own task.

## Spec compliance
| Criterion | Met | Evidence |
|---|---|---|
| AC-1 | yes | `dictionary-practice.service.spec.ts` and `speed-quiz-cycle.db.spec.ts`: 70 words give 30, 30 and 10 without overlap |
| AC-2 | yes | `dictionary-practice.service.spec.ts`: first try and retry are marked, two mistakes are not; `speed-quiz-cycle.db.spec.ts`: relearned word |
| AC-3 | yes | `dictionary-practice.service.spec.ts`: start and failed finish mark nothing; `SpeedQuizPage.test.tsx`: Stop sends no finish request. No browser-level test for closing the tab |
| AC-4 | yes | `speed-quiz.spec.ts`, `buildOptions.test.ts`, `SpeedQuizPage.test.tsx`: three different options with 1 and 2 words, retry included |
| AC-5 | yes | `dictionary.controller.spec.ts`: 201 with `cycleExhausted`; `VocabularyPage.test.tsx`: dialog, no warning |
| AC-6 | yes | `VocabularyPage.test.tsx`: one confirmation resets and opens the quiz |
| AC-7 | yes | `VocabularyPage.test.tsx`, `SpeedQuizResetDialog.test.tsx`: back and Escape |
| AC-8 | yes | `speed-quiz-cycle.db.spec.ts`: only the caller's cycle changes; `dictionary.controller.spec.ts`: 401 |
| AC-9 | yes | `dictionary-practice.service.spec.ts` and `speed-quiz-cycle.db.spec.ts`: newly learned word is served |
| AC-10 | yes | `dictionary.controller.spec.ts`: 404 with the code; `VocabularyPage.test.tsx`: warning, no dialog |
| AC-11 | yes | `VocabularyPage.test.tsx`: 500, network error, 404 without the code, failed start after a reset; `SpeedQuizResetDialog.test.tsx` |
| AC-12 | yes | `dictionary-practice.service.spec.ts` and `speed-quiz-cycle.db.spec.ts`: other modes and another student's word |
| AC-13 | yes | `locales.test.ts`, `SpeedQuizResetDialog.test.tsx`: en, ru and uk |

Gates after the last fix: lint, typecheck, test and build pass. The API suite with the database specs passed on a scratch database (575 of 575) after fix round 1; round 2 changed only web files. The feature was not tried in a browser.

## Fix iterations
2 of 2

Verdict: PASS
