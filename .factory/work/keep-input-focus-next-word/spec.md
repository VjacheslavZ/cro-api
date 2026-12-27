# Spec: Keep the answer input focused in typed exercises

<!-- Section headings stay in English: scripts check them. Write the content in the user's language. -->

## Problem
In every exercise where the student types an answer (translate from Croatian, translate into Croatian, Type the Answer, Fill in the Blank), the answer input does not have focus when a word appears. The student has to click the input before typing, for the first word of a session and again for every next word. The user sees this on a desktop browser with the local dev server (`npm run dev`, http://localhost:5173). It has not been checked in production.

All four exercises render the same component, `TextInputExercise` (`apps/web/src/features/exercises/TextInputExercise/TextInputExercise.tsx`). The input relies on `autoFocus`. A `useLayoutEffect` cleanup calls `parkKeyboard(input)` (`apps/web/src/shared/lib/keyboard-keeper.ts`). Before the input unmounts, this moves focus to a hidden "keeper" input so the mobile on-screen keyboard stays open. The session pages arm the keeper with `useKeyboardKeeper`: `DictionaryPracticePage`, `LearnWordsSessionPage` and `SessionPage`.

Likely cause (a hypothesis the build must confirm): `apps/web/src/main.tsx` renders the app inside `React.StrictMode`. In development, StrictMode mounts each component, simulates an unmount and mounts it again. The simulated unmount runs the layout-effect cleanup, so `parkKeyboard` moves focus from the freshly autofocused input to the keeper. `autoFocus` does not run again when the component remounts, so the new input never gets focus back. This explains all three answers: it happens from the first word, locally, and on desktop. Production builds have no StrictMode and may not be affected, but the fix must work in both modes.

## Goal
Whenever a typed exercise shows a new item, the visible answer input has focus. The student can type right away without clicking. This holds with and without React StrictMode. The keyboard-keeper still keeps the mobile keyboard open from item to item.

## Non-goals
- Removing or bypassing `React.StrictMode` in `main.tsx`.
- Changing how answers are checked, hint behaviour, the auto-advance delay or the Enter/Next flow.
- Changing non-typed exercises (Letter Pick, Matching, Multiple Choice, Build a Sentence, dictionary review) or their focus behaviour.
- Server, API, database or shared-package changes.
- Redesigning the keyboard-keeper or changing its public API (`armKeyboardKeeper`, `parkKeyboard`, `releaseKeyboard`, `useKeyboardKeeper`), unless the fix strictly needs it.
- Changes to the admin panel or a mobile (Expo) app.

## Acceptance criteria
<!-- Each criterion is testable and numbered. The test engineer writes at least one test per criterion. -->
- AC-1: **Given** a typed exercise rendered inside `React.StrictMode` with the keyboard-keeper armed (Dictionary Practice word-to-translate and translate-to-word, Learn Words steps 2 and 3, grammar `TYPE_THE_ANSWER`, grammar `FILL_IN_BLANK`), **when** the first item appears, **then** `document.activeElement` is that item's visible answer input (not the hidden keeper and not `document.body`), and characters typed with no click first appear in that input.
- AC-2: **Given** a typed exercise inside `React.StrictMode` showing item N of a session with more than one item, **when** the student types the correct answer and the exercise auto-advances after the correct-answer delay, **then** item N+1's answer input is `document.activeElement` and typing with no click first goes into it.
- AC-3: **Given** a typed exercise inside `React.StrictMode` where the student gave a wrong answer on item N, **when** they move on by pressing Enter or by clicking the "Next" button, **then** item N+1's answer input is `document.activeElement` (in both cases).
- AC-4: **Given** a Learn Words session inside `React.StrictMode`, **when** the session moves from step 1 (Letter Pick) to the first word of step 2, and from the last word of step 2 through the loading spinner to the first word of step 3, **then** the first word's answer input in step 2 and in step 3 is `document.activeElement` once it renders.
- AC-5: **Given** the same scenarios as AC-1 to AC-4 rendered without `React.StrictMode` (production behaviour), **when** the first item appears or the session advances to the next item, **then** the new item's answer input is `document.activeElement`. The behaviour is the same in both render modes.
- AC-6: **Given** a keeper-armed typed session without StrictMode whose current input has focus, **when** the session advances to the next typed item, **then** focus moves from the old input to the hidden keeper while the old input is still in the DOM, and from the keeper to the new input, with no focus on `document.body` in between (checked by recording `focusin`/`focusout` targets). The new input takes focus during the same React commit that mounts it, not from a timer or a later animation frame.
- AC-7: **Given** a typed session, **when** the page switches to a non-typed screen (Learn Words matching step, Letter Pick) or to a results page, or the keeper is disarmed, **then** focus is not left on the hidden keeper. **And given** the keeper is not armed, **when** a focused `TextInputExercise` unmounts, **then** focus does not move to the keeper. All existing tests in `apps/web/src/shared/lib/keyboard-keeper.test.ts` and `TextInputExercise.test.tsx` pass, including "keeps the input focused after a wrong answer" and "keeps the input focused when the Check button is pressed".
- AC-8: **Given** an item already shown whose input the student has left on purpose (for example by opening the session's rules or stop dialog, or by focusing another control), **when** the same item re-renders (typing state changes, the check result appears), **then** focus is not pulled back to the answer input. The input takes focus only when a new item mounts.

## Constraints
- The fix must work under React 19 `StrictMode` in development and in a production build (`npm run build`), on desktop browsers. It must not regress the mobile flow: iOS Safari reopens the keyboard only for `focus()` inside a user gesture, so the hand-off input → keeper → next input must stay synchronous within React's commit phase.
- Tests use Jest + React Testing Library in `apps/web`. At least one test renders `TextInputExercise` (or a session page) wrapped in `<React.StrictMode>` and asserts `document.activeElement` is the input on mount and after moving to the next item (both auto-advance and Next/Enter).
- No new runtime dependencies.
- All gates pass: `npm run lint`, `npm run typecheck`, `npm run test`, `npm run build`.
- Keep the doc comments on `TextInputExercise` and `keyboard-keeper.ts` accurate. Update `docs/exercises.md` (the keyboard-keeper description) if the focus or parking behaviour changes.

## Affected areas
- `apps/web/src/features/exercises/TextInputExercise/TextInputExercise.tsx` (focus on mount, `parkKeyboard` layout cleanup) and `TextInputExercise.test.tsx`.
- `apps/web/src/shared/lib/keyboard-keeper.ts` and `keyboard-keeper.test.ts` (only if the fix needs it).
- `apps/web/src/shared/hooks/useKeyboardKeeper.ts` (only if the fix needs it).
- Session pages that render typed exercises and arm the keeper. Behaviour is checked here; code changes are not expected:
  - `apps/web/src/features/dictionary/DictionaryPractice/DictionaryPracticePage.tsx`
  - `apps/web/src/features/exercises/LearnWords/LearnWordsSessionPage.tsx`
  - `apps/web/src/features/exercises/SessionPage.tsx`
- Wrappers `TypeTheAnswerExercise` and `FillInBlankExercise` (not expected to change).
- `docs/exercises.md` (keyboard-keeper section).

## Open questions
- None.
