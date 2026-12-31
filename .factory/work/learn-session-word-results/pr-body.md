## Summary
After a Learn Words session the results page showed only the score, XP and streak. It now also lists the words of that session in two groups, "Learned" and "In progress", with the overall progress percent of each word in progress.

The finish endpoint returns the state of the answered words in a new optional field, `wordProgress`, limited to the student's own words. The percent and the learned state come from the same helper as My Dictionary. The page uses only the response of the last step, so there is no extra request.

Opening the results URL directly used to show an empty page; it now redirects to the setup page as intended.

## Acceptance criteria
- [x] AC-1: two groups, each session word once, in the chosen order (`SessionWordGroups.test.tsx`, `LearnWordsSessionPage.results.test.tsx`)
- [x] AC-2: percent after all four steps, badge for learned words (`learn-words-progress.db.spec.ts`)
- [x] AC-3: earlier progress counts and is not lowered by a mistake (`learn-words-progress.db.spec.ts`)
- [x] AC-4: agrees with My Dictionary (`learn-words-progress.db.spec.ts`, `word-progress.spec.ts`)
- [x] AC-5: an empty group is not shown (`SessionWordGroups.test.tsx`)
- [x] AC-6: score and buttons stay when progress is unavailable (`LearnWordsResultsPage.test.tsx`)
- [x] AC-7: own words only, 401 without a session (`dictionary.controller.spec.ts`)
- [x] AC-8: reload and Back keep the results (`LearnWordsResultsPage.test.tsx`)
- [x] AC-9: 20 long words at 320 px (`SessionWordGroups.test.tsx`, plus a one-off browser check with a mocked API, see `review.md`)
- [x] AC-10: headings, lists, bar names; ru, uk and en (`SessionWordGroups.test.tsx`, `locales.test.ts`)

## How it was built
- Spec and plan approved by the repository owner; full text in `.factory/work/learn-session-word-results/`.
- Gates: lint=pass, typecheck=pass, test=pass, build=pass. API suite with database specs: 594 of 594.
- Review: 6 findings, 0 blocking, 1 major (missing layout check, since done), 5 minor. See `.factory/work/learn-session-word-results/review.md`.

## Not verified
- The two Playwright specs in `apps/e2e` (one new, one extended) have not been run, and the flow has not been tried in a browser against the real API.

## Open minor findings
- If one student logs out and another signs in in the same tab, Back can open the first student's results page with their words.
- The finish request has no limit on the number of answers (existed before).

## Infrastructure impact
None. No migration and no new dependencies.

## Reviewer checklist
- [ ] The change matches the approved spec
- [ ] Finish a Learn Words session in a browser, then try reload and Back

🤖 Generated with [Claude Code](https://claude.com/claude-code)
