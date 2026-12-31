## Summary
Speed Quiz always served the first 30 learned words the database returned, so a student with more words saw the same ones every time. It now works in cycles: a word answered correctly in a finished quiz does not come back until the cycle is reset. When every learned word is passed, the next launch opens a dialog that offers a reset and starts a new quiz at once. The reset does not change learning progress, review cards, XP or streak.

## Acceptance criteria
- [x] AC-1: No word repeats within a cycle; 70 words give quizzes of 30, 30 and 10 (`dictionary-practice.service.spec.ts`, `speed-quiz-cycle.db.spec.ts`)
- [x] AC-2: A correct first try or retry passes a word; a word never answered correctly stays in the cycle (`dictionary-practice.service.spec.ts`)
- [x] AC-3: An interrupted quiz passes nothing (`SpeedQuizPage.test.tsx`, `dictionary-practice.service.spec.ts`)
- [x] AC-4: A small remainder is served alone, still with three different options (`buildOptions.test.ts`, `SpeedQuizPage.test.tsx`)
- [x] AC-5: An exhausted cycle opens the reset dialog and creates no session (`dictionary.controller.spec.ts`, `VocabularyPage.test.tsx`)
- [x] AC-6: Confirming resets the cycle and opens a new quiz (`VocabularyPage.test.tsx`)
- [x] AC-7: Back and Escape change nothing (`VocabularyPage.test.tsx`, `SpeedQuizResetDialog.test.tsx`)
- [x] AC-8: A reset affects only the current student's cycle; 401 without a session (`speed-quiz-cycle.db.spec.ts`, `dictionary.controller.spec.ts`)
- [x] AC-9: A word learned mid-cycle is served (`speed-quiz-cycle.db.spec.ts`)
- [x] AC-10: Fewer than 12 learned words shows the existing warning (`VocabularyPage.test.tsx`)
- [x] AC-11: Other failures show a general error and can be retried (`VocabularyPage.test.tsx`)
- [x] AC-12: Other modes and other students' word ids never pass a word (`speed-quiz-cycle.db.spec.ts`)
- [x] AC-13: Texts exist in en, ru and uk (`locales.test.ts`, `SpeedQuizResetDialog.test.tsx`)

## How it was built
- Spec and plan approved by the user; full text in `.factory/work/speed-quiz-word-cycle/`.
- Gates: lint=pass typecheck=pass test=pass build=pass. The API suite with the database specs also passed on a scratch database.
- Review: 10 findings, 0 blocking. 7 fixed, including both major ones; 3 minor ones are open (below). See `.factory/work/speed-quiz-word-cycle/review.md`.

### Also changed
- **Existing bug fixed:** a first mistake on the last question ended the quiz without its retry. With quizzes of 1-2 words this would have happened all the time.
- **Vocabulary page:** only one mode can be launched at a time.

### Open minor findings
- Learn Words stays enabled while another mode is starting, so a slow start can pull the student out of it. `docs/design-web.md` says all other cards are disabled.
- Confirming Stop while the finish request is pending still leads to the results page.
- When the browser is offline, a launch card spins without an error until the connection returns.

### Known issue, not part of this PR
`finishSession` updates attempts and percents by `wordId` without checking the owner. This predates the branch, which does not make it worse. It needs its own fix.

### Manual check before merge
The feature was not tried in a browser. With at least 12 learned words: finish quizzes until all words are passed, launch again, check Back and then the reset, and make a mistake in a quiz of 1-2 words.

## Infrastructure impact
No Terraform changes. One additive database migration, `20261229000000_add_speed_quiz_cycle`, adds two boolean columns with a default of `false`; the deploy pipeline applies it before the API rollout. For a rollback, revert the API and web together and leave the columns in place.

## Reviewer checklist
- [ ] The change matches the approved spec
- [ ] Nothing in "Infrastructure impact" surprises you

🤖 Generated with [Claude Code](https://claude.com/claude-code)
