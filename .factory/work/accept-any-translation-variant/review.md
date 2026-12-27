# Review: Accept any one translation variant when typing a word

Reviewed diff: `origin/staging...factory/accept-any-translation-variant`

Reviewers: code-reviewer, security-reviewer (no infra reviewer: the diff touches no Terraform files).

## Findings
No blocking, major or minor findings from either reviewer. The rows below are behaviour notes for the PR reviewer: they follow from the approved spec and are not defects.

| # | Severity | Reviewer | Location | Finding | Resolution |
|---|---|---|---|---|---|
| 1 | note | orchestrator | `apps/web/src/shared/lib/content-utils.ts` (`splitAnswerVariants`) | A translation meant as one phrase that contains a separator (e.g. «да, конечно») now also accepts each part on its own. | Accepted by spec (separators `,` `;` `/`, no DB reformatting). Open for content editors to keep in mind. |
| 2 | note | orchestrator | `apps/web/src/features/exercises/TextInputExercise/TextInputExercise.tsx` (auto-check in `onChange`) | When one variant is a prefix of another («сей, сейчас»), typing the longer one is accepted at the shorter one. | Accepted by spec (AC-7), documented in `docs/exercises.md`. |
| 3 | note | security | `apps/web/src/features/exercises/TextInputExercise/TextInputExercise.tsx` | The server still trusts `isCorrect` from the client. Pre-existing; the diff does not make it worse. | Out of scope per spec non-goals. |

Security checks with no finding: new regex `/[,;/]/` is a single character class (no ReDoS); `correctAllMeanings` interpolates the stored answer into a plain string rendered as a React text node (no HTML sink); no secrets, config, dependency or API changes.

## Spec compliance
| Criterion | Met | Evidence |
|---|---|---|
| AC-1 | yes | `TextInputExercise.test.tsx` "accepts one variant automatically, then calls onAnswer after the delay" and `it.each` "accepts the variant «%s» of «%s»"; `content-utils.test.ts` "accepts any one variant ignoring case and surrounding spaces when variants are enabled"; `DictionaryPracticePage.test.tsx` "word-to-translate: typing one meaning shows all meanings and opens the next word after the delay"; `LearnWordsSessionPage.test.tsx` "word-to-translate step accepts one meaning and shows all meanings" |
| AC-2 | yes | `TextInputExercise.test.tsx` "accepts the whole original string pasted in another case with surrounding spaces"; `content-utils.test.ts` "accepts the whole original string" |
| AC-3 | yes | `TextInputExercise.test.tsx` "accepts a single-variant answer and non-empty variants around empty ones", "keeps Check disabled and ignores Enter for an empty input", "rejects an input that matches no variant and shows the incorrect message with Next", "rejects a reordered combination of variants pasted at once"; `content-utils.test.ts` "drops empty variants…", "rejects a partial variant, a reordered combination and an empty input" |
| AC-4 | yes | `TextInputExercise.test.tsx` "accepts a Croatian variant"; `DictionaryPracticePage.test.tsx` and `LearnWordsSessionPage.test.tsx` "translate-to-word … accepts one Croatian variant" |
| AC-5 | yes | `DictionaryPracticePage.test.tsx` "word-to-translate: typing one meaning shows all meanings…" and "single-meaning translation shows the plain Correct! message"; `LearnWordsSessionPage.test.tsx` both step tests |
| AC-6 | yes | `content-utils.test.ts` three `getHintInput` tests; `TextInputExercise.test.tsx` "hint extends the variant with the longest matching prefix", "hint falls back to the first variant", "hint that completes a variant auto-checks as incorrect" |
| AC-7 | yes | `TextInputExercise.test.tsx` "accepts at the first matching variant when one variant is a prefix of another" |
| AC-8 | yes | `content-utils.test.ts` "requires the whole string when variants are disabled"; `TextInputExercise.test.tsx` "without acceptVariants a single variant is not accepted"; `TypeTheAnswerExercise.test.tsx` and `FillInBlankExercise.test.tsx` "does not accept one part of an answer that contains a separator", "hint follows the whole answer" |

Gates (fresh run at the end of review): lint=pass, typecheck=pass, test=pass, build=pass.

## Fix iterations
0 of 2

Verdict: PASS
