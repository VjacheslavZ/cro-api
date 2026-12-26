## Summary
A dictionary translation often holds several meanings in one string (`Trenutno` → «в настоящее время, сейчас»), but typed word answers were accepted only when the whole string matched. Now, in Dictionary Practice and Learn Words (both typed directions), typing any one variant separated by `,`, `;` or `/` counts as correct and moves on to the next word, and the success message lists all meanings. Grammar exercises (Type the Answer, Fill in the Blank) keep exact matching via an opt-in `acceptVariants` prop on `TextInputExercise`.

## Acceptance criteria
- [x] AC-1: One variant typed in word-to-translate is accepted automatically and advances after the delay; works with `,` `;` `/` (`TextInputExercise.test.tsx` "accepts one variant automatically…", page tests)
- [x] AC-2: The whole original string is still accepted (`TextInputExercise.test.tsx` "accepts the whole original string pasted…")
- [x] AC-3: Single-variant translations behave as before, empty variants are ignored, non-matching input is incorrect with the full answer shown (`TextInputExercise.test.tsx` AC-3 tests)
- [x] AC-4: Same rules in translate-to-word for a multi-variant Croatian side (`TextInputExercise.test.tsx` "accepts a Croatian variant", page tests)
- [x] AC-5: Multi-variant words show "Correct! All meanings: …" in en/ru/uk; single-variant words show "Correct!" (`DictionaryPracticePage.test.tsx`, `LearnWordsSessionPage.test.tsx`)
- [x] AC-6: Hint extends the variant with the longest matching prefix, falls back to the first variant, and still scores as incorrect (`content-utils.test.ts`, `TextInputExercise.test.tsx` hint tests)
- [x] AC-7: When one variant is a prefix of another, acceptance at the shorter one is allowed (`TextInputExercise.test.tsx` "accepts at the first matching variant…")
- [x] AC-8: Type the Answer and Fill in the Blank still require the whole answer (`TypeTheAnswerExercise.test.tsx`, `FillInBlankExercise.test.tsx` "does not accept one part of an answer that contains a separator")

## How it was built
- Spec and plan approved by the user; full text in `.factory/work/accept-any-translation-variant/`.
- Gates: lint=pass, typecheck=pass, test=pass, build=pass
- Review: 0 findings, 0 blocking (code and security reviewers). Behaviour notes for the reviewer are in `.factory/work/accept-any-translation-variant/review.md`.
- Frontend-only (`apps/web` + `docs/exercises.md`): no API, Prisma schema or data changes.

## Infrastructure impact
None

## Reviewer checklist
- [ ] The change matches the approved spec
- [ ] Nothing in "Infrastructure impact" surprises you
- [ ] Translations that contain a comma inside one meaning (e.g. «да, конечно») now also accept each part — acceptable for current content

🤖 Generated with [Claude Code](https://claude.com/claude-code)
