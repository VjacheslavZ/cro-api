# Spec: Accept any one translation variant when typing a word

<!-- Section headings stay in English: scripts check them. -->

## Problem
A dictionary word's translation often holds several meanings in one string, for example `Trenutno` — «в настоящее время, сейчас». In the typed modes (Dictionary Practice and Learn Words, directions word-to-translate and translate-to-word), `TextInputExercise` accepts an answer only if the typed text, after normalization (trim + lowercase + NFC), equals the whole string. A student who knows the meaning and types «сейчас» gets "Incorrect", and the word is not counted. The hint (lightbulb) also leads only to the full string.

## Goal
In word exercises, typing any one variant of the translation (or of the Croatian word), where variants are separated in the original string by a comma, `;` or `/`, is enough for the answer to count as correct and for the session to move to the next word; after a correct answer the student sees all variants.

## Non-goals
- The grammar exercises Type the Answer and Fill in the Blank do not change: they still require the exact whole answer.
- Modes without typing do not change: letter-pick, matching, speed quiz, FSRS review flashcards and others.
- No migration or reformatting of translations in the DB, no admin panel changes.
- No server-side answer validation: the API and DB schema do not change; the server keeps accepting `isCorrect` from the client.
- No fuzzy matching: typos, missing diacritics (č/c), extra spaces inside a variant, a different order or a subset of several variants («сейчас, в настоящее время») are not accepted (unless it is exactly one variant or the whole original string).
- Parentheses get no special handling: «(разг.) сейчас» is one whole variant.
- The mobile app is not affected (it is not in the monorepo yet).

## Acceptance criteria
- AC-1: **Given** Dictionary Practice or Learn Words in the word-to-translate direction and a word with the translation «в настоящее время, сейчас», **when** the student types «сейчас» (any case, with surrounding spaces), **then** the answer is accepted automatically without waiting for Enter or the "Check" button: the success message is shown, `onAnswer` is called with `isCorrect: true` and `givenAnswer` equal to the typed text, and after `CORRECT_DELAY` the next word opens. The same holds for typing «в настоящее время» and for the separators `;` and `/` (for example «сейчас; теперь», «сейчас/теперь»).
- AC-2: **Given** the same word, **when** the student types the whole original string «в настоящее время, сейчас» (ignoring case and surrounding spaces), **then** the answer is accepted as correct, as today.
- AC-3: **Given** a translation without separators (for example «дом») or a translation with empty variants (for example «сейчас,» or «сейчас, , теперь»), **when** the student types an answer, **then** only non-empty variants count: «дом» and «сейчас»/«теперь» are correct; empty input cannot be submitted (the "Check" button is disabled, Enter does nothing), as today; an answer that matches no variant (for example «сейч» or «теперь сейчас») counts as incorrect after Enter/"Check", and the current message "Incorrect. Correct answer: {full original string}" is shown with the "Next" button.
- AC-4: **Given** the translate-to-word direction and a Croatian side with several variants (for example `wordHr` = «sada, trenutno»), **when** the student types «trenutno», **then** the answer is accepted as correct by the same rules as in AC-1–AC-3.
- AC-5: **Given** a word with several variants, **when** the answer is accepted as correct, **then** the success block shows a localized message with all variants as the original string, for example en "Correct! All meanings: в настоящее время, сейчас" (with matching texts in `ru` and `uk`); **given** a translation with a single variant, **then** the existing "Correct!" message is shown.
- AC-6: **Given** a word with the variants «в настоящее время, сейчас», **when** the student has typed «се» and presses the lightbulb, **then** the input becomes «сей» (the hint leads to the variant with the longest matching prefix, case-insensitive); **when** the typed text matches the start of no variant (for example an empty input or «х»), **then** the hint leads to the first variant («в»). On equal prefix length the variant that comes first in the string wins. When the hint completes a whole variant, the answer is checked automatically and counts as incorrect (`isCorrect: false`), as today for any hint use.
- AC-7: **Given** variants where one is the start of another (for example «сей, сейчас»), **when** the student types «сейчас», **then** it is acceptable that the answer is accepted already at «сей» (auto-check fires on the first match with any variant); `givenAnswer` is then «сей».
- AC-8: **Given** the grammar exercise Type the Answer or Fill in the Blank with a correct answer that contains a separator (for example «sam, si»), **when** the student types only «sam», **then** the answer is not accepted automatically and counts as incorrect after "Check"; only the full string is accepted, and the hint and messages work as today.

## Constraints
- Frontend-only change in `apps/web`; the API, Prisma schema and data do not change.
- Each variant is compared with the same normalization as today (`normalizeAnswer`: trim, lowercase, NFC); the separators are only `,`, `;`, `/`.
- The current `TextInputExercise` flow is kept: auto-check while typing, Enter to check and to advance, focus and the mobile keyboard, speech via `wordToSpeak`, auto-advance after `CORRECT_DELAY`.
- The new message text is added to all three locales (`ru`, `uk`, `en`) in `apps/web/src/i18n/locales/`.
- Tests with Jest + React Testing Library: at least one per AC; the existing tests of `TextInputExercise`, Type the Answer and Fill in the Blank keep passing without changed expectations.
- The gates `npm run lint`, `npm run typecheck`, `npm run test`, `npm run build` pass.

## Affected areas
- `apps/web/src/features/exercises/TextInputExercise/TextInputExercise.tsx` (+ `TextInputExercise.test.tsx`): answer check, auto-check, hint, success message.
- `apps/web/src/features/dictionary/DictionaryPractice/DictionaryPracticePage.tsx`: the word-to-translate and translate-to-word directions.
- `apps/web/src/features/exercises/LearnWords/LearnWordsSessionPage.tsx`: the same two directions.
- `apps/web/src/shared/lib/content-utils.ts`: next to `normalizeAnswer` (if needed).
- `apps/web/src/features/exercises/TypeTheAnswerExercise/`, `FillInBlankExercise/`: behaviour does not change; regression tests for AC-8.
- `apps/web/src/i18n/locales/{ru,uk,en}.json`: a new success message string with all variants (section `dictionary.practice`).
- `docs/exercises.md`: describe the new answer-acceptance rule for words.

## Open questions
- None
