# Plan: Accept any one translation variant when typing a word

Spec: `spec.md` (approved 2026-12-26)

## Approach
The change is frontend-only, in `apps/web`. It is opt-in, so the grammar exercises do not change (AC-8).

1. **Pure helpers in `apps/web/src/shared/lib/content-utils.ts`**, next to the existing `normalizeAnswer` (which stays unchanged):
   - `splitAnswerVariants(answer: string): string[]`: splits on `/[,;/]/`, trims each part and drops empty parts. `"сейчас, , теперь"` gives `["сейчас", "теперь"]`, and `"дом"` gives `["дом"]`.
   - `isAnswerAccepted(input: string, correctAnswer: string, acceptVariants: boolean): boolean`: returns `true` when `normalizeAnswer(input) === normalizeAnswer(correctAnswer)`, which is today's rule and covers AC-2. When `acceptVariants` is set, it also returns `true` if the input equals `normalizeAnswer(v)` for any `v` from `splitAnswerVariants(correctAnswer)`. An empty or blank input never matches, because every variant is non-empty.
   - `getHintInput(input: string, targets: string[]): string | null`: gives the next hint input. For each target, it counts the matching prefix one character at a time, comparing with `.normalize('NFC').toLowerCase()` as `handleHint` does today. It picks the target with the longest matching prefix; on a tie, the earlier target wins, so when nothing matches the first target is used. It returns `target.slice(0, prefix + 1)`, or `null` when the target is already fully typed. This moves today's inline prefix loop out of `TextInputExercise.handleHint` without changing it. With a single target `[correctAnswer]`, the result is the same as today.

2. **`TextInputExercise` gets one new optional prop, `acceptVariants?: boolean` (default `false`).**
   - The three exact-match checks use `isAnswerAccepted(value, correctAnswer, acceptVariants)`: the auto-check in `onChange`, the check in `handleCheck` and the hint auto-check in `handleHint`.
   - The hint targets are `acceptVariants ? splitAnswerVariants(correctAnswer) : [correctAnswer]`. If the split gives an empty list, the targets fall back to `[correctAnswer]`.
   - Nothing else changes in the flow: auto-check while typing, Enter and the window listener, `hintUsedRef` (a hint still forces `isCorrect: false`), `CORRECT_DELAY`, focus and `parkKeyboard`, `wordToSpeak`.
   - The component stays i18n-agnostic for feedback text: `correctMessage` and `incorrectMessage` remain props.
   - `TypeTheAnswerExercise` and `FillInBlankExercise` do not pass the prop, so they keep exact whole-string matching. This gives AC-8 with no change to their code.

3. **The two word pages opt in.** `DictionaryPracticePage.tsx` and `LearnWordsSessionPage.tsx` pass `acceptVariants` in both typed directions. They already compute `correctAnswer` from `wordHr` or `translation`, so translate-to-word (AC-4) needs nothing extra.
   - For AC-5, each page picks the success message: `splitAnswerVariants(correctAnswer).length > 1 ? t('dictionary.practice.correctAllMeanings', { answer: correctAnswer }) : t('dictionary.practice.correct')`.
   - `incorrectMessage` stays `t('dictionary.practice.incorrect', { answer: correctAnswer })` with the full original string (AC-3).
   - The i18n config has `escapeValue: false` (`apps/web/src/i18n/index.ts`), so `/` and `;` in the answer show as typed.

4. **Tests.**
   - Unit tests for the helpers.
   - Component tests for `TextInputExercise` with and without `acceptVariants`.
   - Regression tests in the Type the Answer and Fill in the Blank suites.
   - Two new page tests prove the opt-in wiring and the AC-5 message in both pages. They mock the API hooks the way `DeleteWordDialog.test.tsx` does and seed router state the way `SessionResultsPage.test.tsx` does.
   - `renderWithProviders` gets an optional, backward-compatible `initialEntries` argument, so page tests can pass `location.state` while keeping the Redux store that `useAppDispatch` needs.

Typing is checked on every `onChange`, so a test that types a multi-variant string one key at a time is accepted as soon as the first variant is complete. Tests for the whole string (AC-2) and for "matches no variant" inputs that contain a variant (`теперь сейчас`) therefore use `user.paste` (a single change event) and not `user.type`.

## Tasks
1. **Variant helpers**
   - Files: `apps/web/src/shared/lib/content-utils.ts`, new `apps/web/src/shared/lib/content-utils.test.ts`
   - Change: add `splitAnswerVariants`, `isAnswerAccepted` and `getHintInput` with JSDoc, as described in Approach. `normalizeAnswer` does not change.
   - Tests (`content-utils.test.ts`):
     - `splitAnswerVariants`:
       - "splits on comma, semicolon and slash and trims each variant" (AC-1)
       - "drops empty variants and keeps a single-variant string whole" (AC-3)
     - `isAnswerAccepted`:
       - "accepts any one variant ignoring case and surrounding spaces when variants are enabled" (AC-1, AC-4)
       - "accepts the whole original string" (AC-2)
       - "rejects a partial variant, a reordered combination and an empty input" (`сейч`, `теперь сейчас`, `""`, `"   "`) (AC-3)
       - "requires the whole string when variants are disabled" (`sam` vs `sam, si`) (AC-8)
     - `getHintInput`:
       - "extends the variant with the longest matching prefix" (`се` gives `сей`) (AC-6)
       - "falls back to the first variant when nothing matches" (`""` and `х` give `в`) (AC-6)
       - "prefers the earlier variant on equal prefix length" (`со` with `сок, сон` gives `сок`) (AC-6)
       - "returns null when the target is fully typed"
2. **Opt-in variant matching in TextInputExercise**
   - Files: `apps/web/src/features/exercises/TextInputExercise/TextInputExercise.tsx`, `apps/web/src/features/exercises/TextInputExercise/TextInputExercise.test.tsx`
   - Change: add the `acceptVariants?: boolean` prop. Use `isAnswerAccepted` in the `onChange` auto-check, in `handleCheck` and in the `handleHint` auto-check. Use `getHintInput(input, hintTargets)` in `handleHint` in place of the inline prefix loop. Update the module JSDoc and the `@param` list: document `acceptVariants`, and that a hint leads to the variant with the longest matching prefix.
   - Tests: existing tests stay unchanged. Add a `describe('with acceptVariants')`; all of its tests use `correctAnswer` «в настоящее время, сейчас» unless noted.
     - "accepts one variant automatically, then calls onAnswer after the delay": fake timers, `user.type('  СЕЙЧАС')`. Expects the correct message, `onAnswer` not called yet, then after `advanceTimersByTime(1000)` `{ givenAnswer: '  СЕЙЧАС', isCorrect: true }`. (AC-1)
     - `it.each` "accepts the variant «%s» of «%s»" for «в настоящее время», «сейчас; теперь» typing «теперь», and «сейчас/теперь» typing «теперь». (AC-1)
     - "accepts the whole original string pasted in another case with surrounding spaces": `user.paste('  В НАСТОЯЩЕЕ ВРЕМЯ, СЕЙЧАС  ')`. (AC-2)
     - "accepts a single-variant answer and non-empty variants around empty ones" (`дом`; `сейчас,` with `сейчас`; `сейчас, , теперь` with `теперь`). (AC-3)
     - "keeps Check disabled and ignores Enter for an empty input" (no feedback, `onAnswer` not called). (AC-3)
     - "rejects an input that matches no variant and shows the incorrect message with Next": `сейч{Enter}`, and pasting `теперь сейчас` then Check with `сейчас, , теперь`. Expects `incorrectMessage` and the Next button. (AC-3)
     - "accepts a Croatian variant" (`sada, trenutno`, typing `trenutno`). (AC-4)
     - "hint extends the variant with the longest matching prefix" (`се` gives `сей`), and "hint falls back to the first variant" (empty input and `х` give `в`). (AC-6)
     - "hint that completes a variant auto-checks as incorrect" (`да, нет`, type `не`, Hint): expects the incorrect feedback, then Next calls `onAnswer` with `isCorrect: false`. (AC-6)
     - "accepts at the first matching variant when one variant is a prefix of another" (`сей, сейчас`, typing `сейчас`): `onAnswer` gets `givenAnswer: 'сей'`, `isCorrect: true`. (AC-7)
     - Without the prop: "without acceptVariants a single variant is not accepted" (`sam, si`, typing `sam`: no correct feedback, then Check shows incorrect). (AC-8)
3. **Success message with all meanings (i18n)**
   - Files: `apps/web/src/i18n/locales/en.json`, `apps/web/src/i18n/locales/ru.json`, `apps/web/src/i18n/locales/uk.json`
   - Change: add `dictionary.practice.correctAllMeanings`:
     - (`<answer>` stands for the i18next interpolation of `answer` in double curly braces, as in the existing `dictionary.practice.incorrect` string.)
     - en: "Correct! All meanings: <answer>"
     - ru: "Правильно! Все значения: <answer>"
     - uk: "Правильно! Усі значення: <answer>"
   - Tests: covered by the page tests in tasks 4 and 5 (AC-5). The en text is asserted literally.
4. **Dictionary Practice opts in**
   - Files: `apps/web/src/features/dictionary/DictionaryPractice/DictionaryPracticePage.tsx`, `apps/web/src/test-utils/renderWithProviders.tsx`, new `apps/web/src/features/dictionary/DictionaryPractice/DictionaryPracticePage.test.tsx`
   - Change:
     - Pass `acceptVariants` to `TextInputExercise`.
     - Pick `correctMessage` as in Approach, using `splitAnswerVariants` imported from `@/shared/lib/content-utils.ts`.
     - Add an optional third argument `options?: { initialEntries?: InitialEntry[] }` to `renderWithProviders` and forward it to `MemoryRouter`. Existing callers do not change.
   - Tests (`DictionaryPracticePage.test.tsx`): mock `useFinishDictionaryPractice` with `jest.mock` on the specifier the page imports, `../../../api/dictionary.ts`. Router state is `{ items, direction }`.
     - "word-to-translate: typing one meaning shows all meanings and opens the next word after the delay". Items: `trenutno` / «в настоящее время, сейчас», then a second word. Steps: fake timers, type `сейчас`. Expects "Correct! All meanings: в настоящее время, сейчас", then after 1000 ms the second word's prompt. (AC-1, AC-5)
     - "single-meaning translation shows the plain Correct! message" (`kuća` / `дом`). (AC-5)
     - "translate-to-word accepts one Croatian variant" (`wordHr` «sada, trenutno», typing `trenutno`): correct feedback. (AC-4)
5. **Learn Words opts in**
   - Files: `apps/web/src/features/exercises/LearnWords/LearnWordsSessionPage.tsx`, new `apps/web/src/features/exercises/LearnWords/LearnWordsSessionPage.test.tsx`
   - Change: the same two edits as in task 4: pass `acceptVariants` and pick `correctMessage` with `splitAnswerVariants`.
   - Tests (`LearnWordsSessionPage.test.tsx`):
     - Setup:
       - Mock `useStartDictionaryPractice` and `useFinishDictionaryPractice` with `jest.mock('../../../api/dictionary', ...)`. `mutateAsync` resolves with `{ sessionId, items }`.
       - Stub `../LetterPickExercise/LetterPickExercise` with a button that calls `onAnswer`, so the test can finish step 1.
       - Router state is `{ words: [...] }`.
     - "word-to-translate step accepts one meaning and shows all meanings": complete the stubbed step 1, wait for the step 2 input, type `сейчас`. Expects "Correct! All meanings: в настоящее время, сейчас". (AC-1, AC-5)
     - "translate-to-word step accepts one Croatian variant": continue to step 3 with `wordHr` «sada, trenutno» and type `trenutno`. Expects correct feedback and the plain "Correct!" for a single-variant translation in step 2. (AC-4, AC-5)
6. **Grammar regression tests**
   - Files: `apps/web/src/features/exercises/TypeTheAnswerExercise/TypeTheAnswerExercise.test.tsx`, `apps/web/src/features/exercises/FillInBlankExercise/FillInBlankExercise.test.tsx`
   - Change: tests only. No component code changes.
   - Tests: in each file, use an item whose answer is `sam, si`:
     - "does not accept one part of an answer that contains a separator": type `sam`, expect no "Correct!" and the Check button still present; click Check, expect "Incorrect. The correct answer is: sam, si". (AC-8)
     - "hint follows the whole answer": type `sa`, Hint gives `sam` with no feedback shown, because it is not auto-checked. (AC-8)
7. **Documentation**
   - Files: `docs/exercises.md`
   - Change: add a subsection "Typed word answers: translation variants" under "Exercise Component Conventions". It covers:
     - the `acceptVariants` opt-in, used only by `DictionaryPracticePage` and `LearnWordsSessionPage` in both typed directions;
     - the separators `,` `;` `/`, empty variants ignored, per-variant `normalizeAnswer`, the whole string still accepted;
     - auto-check on the first matching variant;
     - the hint picks the variant with the longest matching prefix, falling back to the first;
     - the `correctAllMeanings` success message;
     - grammar exercises keep exact matching;
     - no server-side check: `isCorrect` still comes from the client.
   - In the convention table, mention `acceptVariants` next to `TextInputExercise`. `apps/web/CLAUDE.md` needs no change: it already points to `docs/exercises.md`, and its Dictionary Practice lines stay accurate.
   - Tests: none (docs). The gates `npm run lint`, `npm run typecheck`, `npm run test` and `npm run build` must pass.

## Acceptance criteria coverage
| Criterion | Task(s) | Test |
|---|---|---|
| AC-1 | 1, 2, 4, 5 | `content-utils.test.ts`:<br>- "splits on comma, semicolon and slash and trims each variant"<br>- "accepts any one variant ignoring case and surrounding spaces when variants are enabled"<br><br>`TextInputExercise.test.tsx`:<br>- "accepts one variant automatically, then calls onAnswer after the delay"<br>- `it.each` "accepts the variant «%s» of «%s»"<br><br>`DictionaryPracticePage.test.tsx`:<br>- "word-to-translate: typing one meaning shows all meanings and opens the next word after the delay"<br><br>`LearnWordsSessionPage.test.tsx`:<br>- "word-to-translate step accepts one meaning and shows all meanings" |
| AC-2 | 1, 2 | `content-utils.test.ts`:<br>- "accepts the whole original string"<br><br>`TextInputExercise.test.tsx`:<br>- "accepts the whole original string pasted in another case with surrounding spaces" |
| AC-3 | 1, 2 | `content-utils.test.ts`:<br>- "drops empty variants and keeps a single-variant string whole"<br>- "rejects a partial variant, a reordered combination and an empty input"<br><br>`TextInputExercise.test.tsx`:<br>- "accepts a single-variant answer and non-empty variants around empty ones"<br>- "keeps Check disabled and ignores Enter for an empty input"<br>- "rejects an input that matches no variant and shows the incorrect message with Next" |
| AC-4 | 1, 2, 4, 5 | `TextInputExercise.test.tsx`:<br>- "accepts a Croatian variant"<br><br>`DictionaryPracticePage.test.tsx`:<br>- "translate-to-word accepts one Croatian variant"<br><br>`LearnWordsSessionPage.test.tsx`:<br>- "translate-to-word step accepts one Croatian variant" |
| AC-5 | 3, 4, 5 | `DictionaryPracticePage.test.tsx`:<br>- "word-to-translate: typing one meaning shows all meanings…"<br>- "single-meaning translation shows the plain Correct! message"<br><br>`LearnWordsSessionPage.test.tsx`:<br>- "word-to-translate step accepts one meaning and shows all meanings"<br>- "translate-to-word step accepts one Croatian variant" (plain "Correct!") |
| AC-6 | 1, 2 | `content-utils.test.ts`:<br>- the three `getHintInput` tests<br><br>`TextInputExercise.test.tsx`:<br>- "hint extends the variant with the longest matching prefix"<br>- "hint falls back to the first variant"<br>- "hint that completes a variant auto-checks as incorrect" |
| AC-7 | 2 | `TextInputExercise.test.tsx`:<br>- "accepts at the first matching variant when one variant is a prefix of another" |
| AC-8 | 1, 2, 6 | `content-utils.test.ts`:<br>- "requires the whole string when variants are disabled"<br><br>`TextInputExercise.test.tsx`:<br>- "without acceptVariants a single variant is not accepted"<br><br>`TypeTheAnswerExercise.test.tsx` and `FillInBlankExercise.test.tsx`:<br>- "does not accept one part of an answer that contains a separator"<br>- "hint follows the whole answer" |

## Risks and rollback
- **Grammar exercises change by accident.** The variant logic must run only when `acceptVariants` is true. Mitigations:
  - the default is `false`;
  - the existing `TextInputExercise`, Type the Answer and Fill in the Blank tests stay unchanged;
  - the new AC-8 tests in task 6 fail if the default leaks.
- **Hint refactor regression.** Extracting the prefix loop into `getHintInput` could change single-target behaviour. The existing test "reveals the next character of the answer when the hint button is used" and the `getHintInput` unit tests guard it.
- **Early auto-accept for prefix variants (AC-7)** is accepted behaviour, but a student may be surprised when «сей» completes before they finish «сейчас». The spec accepts this, and it is documented in `docs/exercises.md`.
- **Translations that use `,` inside a single meaning**, for example «да, конечно» meant as one phrase, now also accept each part. This follows the spec's rule: no DB reformatting, no special cases.
- **Page tests are new and depend on mocks.** The LearnWords test stubs `LetterPickExercise` and the TanStack mutation hooks. If the page's step flow changes, the tests need updating. They assert user-visible text only (role, placeholder and text queries, as `apps/web/CLAUDE.md` requires).
- **Test timing.** Combining fake timers and `userEvent` follows the existing pattern (`userEvent.setup({ advanceTimers: jest.advanceTimersByTime })`). Async page transitions use `findBy*`.
- **No infrastructure, API, Prisma or data changes**, so there is nothing to migrate. Rollback is reverting the commits. Because the server keeps accepting the client's `isCorrect`, progress already written during the feature's lifetime stays valid.

## Out of scope
- Server-side answer validation and any API or Prisma change.
- Fuzzy matching: typos, missing diacritics, variant subsets, different order, inner whitespace.
- Special handling of parentheses or other separators, and reformatting translations in the DB or the admin panel.
- Variant acceptance in non-typed modes (letter-pick, matching, speed quiz, FSRS review) and in grammar exercises.
- Mobile app (not in the monorepo yet).
- Highlighting which variant the student typed in the success message.
