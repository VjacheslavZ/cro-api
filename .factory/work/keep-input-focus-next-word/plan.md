# Plan: Keep the answer input focused in typed exercises

Spec: `spec.md` (approved 2026-12-27)

## Approach

**Root cause (to be confirmed by Task 1).** `TextInputExercise` (`apps/web/src/features/exercises/TextInputExercise/TextInputExercise.tsx`) takes focus only through `autoFocus` on `<Input>`. React handles `autoFocus` itself. It calls `input.focus()` once, during the layout phase of the commit that mounts the host node, and does not call it again when StrictMode simulates an unmount and remount: `reappearLayoutEffects` runs without work-in-progress effects, so `commitHostMount` is skipped. The StrictMode double invoke runs after the passive effects of the commit. At that point the page's `useKeyboardKeeper` (a passive effect) has already armed the keeper. React then runs:
1. The layout cleanup `parkKeyboard(input)`. The input has focus and the keeper is armed, so focus moves to the hidden keeper.
2. Only when the page mounts in the same commit (DictionaryPracticePage, SessionPage on first render): the passive cleanup disarms, and `releaseKeyboard()` blurs the keeper to `document.body`.
3. The layout setup runs again. It only captures the input, so nothing takes focus back.

So in dev the input loses focus on the first item (to body or the keeper) and on every next item (to the keeper). This matches the reported symptoms: it happens from the first word, locally, on desktop.

**Fix: focus the input explicitly in the existing mount-only `useLayoutEffect`. Do not rely on `autoFocus`.**
```ts
useLayoutEffect(() => {
  const input = inputRef.current;
  input?.focus();               // mount (and StrictMode remount) takes focus
  return () => parkKeyboard(input);
}, []);
```
Drop `autoFocus` from `<Input>`, so the effect is the only place that takes focus. Why this design fits:
- **Production (no StrictMode), AC-5/AC-6.** Timing is the same as `autoFocus` today. Both run synchronously in the layout phase of the commit that mounts the new input. The old input's layout cleanup (`parkKeyboard`) runs first, in the mutation phase, while the old input is still in the DOM. The sequence stays old input → keeper → new input, with no body in between and no timer or rAF. iOS keyboard behaviour does not change.
- **StrictMode, AC-1 to AC-4.** The simulated remount runs the setup again, so `input.focus()` takes focus back from the keeper (next item) or from body (page mounted together with the exercise). That second case is why the narrower idea "take focus back only when it is parked on the keeper" does not work. By the time the setup runs again, the page's passive disarm has already blurred the keeper to body. So that idea would need a new keeper export and would still miss DictionaryPracticePage and SessionPage on first render. Focusing unconditionally on mount is what `autoFocus` does already, so it adds no new behaviour.
- **AC-8.** Deps are `[]`. The effect runs only when a new item mounts (items are keyed by `itemId`/`wordId` in every page). StrictMode runs it a second time right after mount, before any user input. Later re-renders (typing, check result, dialog state in the page) never call `focus()`.
- **AC-7.** `parkKeyboard`, `armKeyboardKeeper`, `releaseKeyboard` and `useKeyboardKeeper` (`apps/web/src/shared/hooks/useKeyboardKeeper.ts`) do not change. Parking still needs an armed keeper. Disarming, on page unmount or a non-typed step, still releases the keeper.

No public API changes and no new export from `apps/web/src/shared/lib/keyboard-keeper.ts`. Only its file-level doc comment changes: it says "the next input's `autoFocus` takes focus over". Under the JSDoc rules (`.claude/skills/jsdoc-rules/SKILL.md`), an edit to that file must also add the missing `@usedBy`.

Tests reuse `renderWithProviders` (`apps/web/src/test-utils/renderWithProviders.tsx`) and wrap the UI under test in `<StrictMode>` or `<Fragment>` through `describe.each`, so every scenario runs in both modes. A small test helper, `apps/web/src/test-utils/focus.ts`, holds the shared pieces:
- `RENDER_MODES`, a list of `[label, Wrapper]` pairs for StrictMode and Fragment;
- `isKeyboardKeeper(el)`, true for an `INPUT` with `aria-hidden="true"`;
- `recordFocusEvents()`, which attaches `focusin`/`focusout` listeners on `document` and records `{ type, target, relatedTarget, connected }`. It returns the log and a dispose function.

"Typed with no click" is checked with `user.keyboard(...)`, which types into `document.activeElement`. Do not use `user.type(...)`: it clicks the element first.

## Tasks
1. **Reproduce the bug with a failing StrictMode test (confirm the root cause)**
   - Files: `apps/web/src/test-utils/focus.ts` (new: `RENDER_MODES`, `isKeyboardKeeper`, `recordFocusEvents`), `apps/web/src/features/exercises/TextInputExercise/TextInputExercise.test.tsx`
   - Change: Add a test harness `KeeperSession` in the test file. It is a component that calls `useKeyboardKeeper()`, holds an item index in state, and renders `<TextInputExercise key={item.id} … onAnswer={() => setIndex(i => i + 1)} />` over a list of 2 or 3 items. It renders "Done" after the last item. Add `describe.each(RENDER_MODES)('focus on a new item (%s)')` with these tests:
     - "focuses the first item's input on mount and typing goes into it";
     - "focuses the next item's input after a correct answer auto-advances" (fake timers, `act(() => jest.advanceTimersByTime(1000))`);
     - "focuses the next item's input after a wrong answer and Enter";
     - "focuses the next item's input after a wrong answer and the Next button".

     Each asserts `document.activeElement` is the current input (`getByPlaceholderText`) and is not the keeper. It then types with `user.keyboard` and expects the input value. Do not change any source file in this task. Run the file and record the result in the task's commit or build notes. Expected: the StrictMode cases fail, with `activeElement` being the keeper on advance and body or keeper on the first item. The Fragment cases pass.
     **If the StrictMode cases pass (no reproduction), stop before Task 2 and report back. Do not guess a fix.** Investigate in this order:
     1. Check that Jest runs React's development build (StrictMode double invoke is dev-only): `NODE_ENV` and the jest config in `apps/web`.
     2. Check whether `@base-ui/react/input` (`apps/web/src/components/ui/input.tsx`) forwards `autoFocus` and the ref to the native input, and whether it moves focus itself.
     3. Reproduce in the browser: run `npm run dev` and log `document.activeElement` and `focusin`/`focusout` in DevTools on DictionaryPracticePage. Then try the production preview (`npm run build` + `vite preview` in `apps/web`). If the bug also happens without StrictMode, the cause is something else.
     4. Look for other focus takers that mount with the exercise: `ExerciseProgressHeader`, `StopExerciseDialog`/`ExerciseRulesDialog` focus return, the `Header`, and `AuthGuard` re-mounts (`fetchMe`).
   - Tests: these tests fail before the fix (StrictMode) and become the regression tests for AC-1, AC-2, AC-3 and AC-5 at the component level.

2. **Focus the input on mount in the layout effect**
   - Files: `apps/web/src/features/exercises/TextInputExercise/TextInputExercise.tsx`, `apps/web/src/features/exercises/TextInputExercise/TextInputExercise.test.tsx`
   - Change:
     - In the existing `useLayoutEffect(() => …, [])`, call `input?.focus()` before returning the `parkKeyboard(input)` cleanup.
     - Remove `autoFocus` from `<Input>`.
     - Rewrite the inline comment: focus is taken on mount here because `autoFocus` does not run again on a StrictMode remount, and the cleanup parks focus before removal.
     - Update the file-level `@description` "Mobile keyboard" sentence: the input takes focus when it mounts (including the StrictMode remount), only on mount, and parks it on unmount.

     Add tests in the same file:
     - **AC-6.** "hands focus from the old input to the keeper and then to the new input with no body in between", without StrictMode and with real timers. Use `recordFocusEvents()`, then answer wrong and press Next with `user.click`; Next keeps focus via `onMouseDown` `preventDefault`. Assert right after that call returns, with no timer or rAF advanced:
       - the focusin targets are exactly [keeper, new input];
       - when the keeper gets focusin, the old input is still connected;
       - every `focusout` has a non-null `relatedTarget`;
       - `document.activeElement` is the new input.
       If jsdom leaves `relatedTarget` empty, assert instead that no `focusout` is followed by a state where `document.activeElement === document.body` before the next `focusin`. Check this with a snapshot taken inside each handler.
     - **AC-7.** `describe.each(RENDER_MODES)` "does not move focus to the keeper when a focused input unmounts and the keeper is not armed": render the plain `TextInputExercise` with no keeper, check it has focus, `unmount()`, and expect `document.activeElement` to be body and not the keeper. Also "releases the keeper when the session ends": the harness reaches "Done" and is then unmounted, and focus is not on the keeper.
     - **AC-8.** `describe.each(RENDER_MODES)` "does not pull focus back when the same item re-renders": render the harness next to an external `<button>Other</button>`, focus Other, `fireEvent.change` the input to a wrong value, `fireEvent.click` Check (the check result re-renders the item), then `rerender` with a new `prompt` for the same `itemId`. Expect Other to keep focus each time.

     Keep all existing tests unchanged, including "keeps the input focused after a wrong answer and advances once on Enter" and "keeps the input focused when the Check button is pressed".
   - Tests: the Task 1 tests now pass in both modes (AC-1, AC-2, AC-3, AC-5). The new tests cover AC-6, AC-7 and AC-8. The existing `keyboard-keeper.test.ts` and `TextInputExercise.test.tsx` tests pass (AC-7).

3. **Dictionary Practice page focus tests (both modes)**
   - Files: `apps/web/src/features/dictionary/DictionaryPractice/DictionaryPracticePage.test.tsx`
   - Change: Add `describe.each(RENDER_MODES)('focus (%s)')` and render `<Wrapper><DictionaryPracticePage /></Wrapper>` through the existing `renderPractice` helper (extend it with an optional wrapper). Tests:
     - "word-to-translate: first word input is focused and typing goes into it";
     - "translate-to-word: first word input is focused and typing goes into it";
     - "focuses the next word after a correct answer auto-advances";
     - "focuses the next word after a wrong answer and Enter";
     - "focuses the next word after a wrong answer and Next";
     - "opening the stop dialog does not pull focus back to the input": `user.click` the Stop button in the progress header. Focus leaves the input, to the button or into the dialog. The page re-renders the same item with the dialog open. Expect the input not to have focus.

     Assert `activeElement` is not the keeper wherever the input is expected.
   - Tests: AC-1 and AC-5 (Dictionary Practice, both directions), AC-2, AC-3 and AC-8.

4. **Learn Words session focus tests (both modes)**
   - Files: `apps/web/src/features/exercises/LearnWords/LearnWordsSessionPage.test.tsx`
   - Change: Extend `renderSession` with an optional wrapper and add `describe.each(RENDER_MODES)('focus (%s)')` with 2 items and fake timers. Flush promises with `await act(async () => …)`.
     - "focuses the first word of step 2 after letter pick": click "Finish letter pick" twice. Expect the 'Enter translation...' input to be `activeElement`, and typing with `user.keyboard` to go into it.
     - "focuses the next word inside step 2 after auto-advance".
     - "focuses the first word of step 3 after the last word of step 2 and the spinner": expect the 'Enter Croatian word...' input to be `activeElement`.
     - "does not leave focus on the keeper when step 3 ends and matching starts": after both step 3 words, the matching step renders and `activeElement` is not the keeper.
   - Tests: AC-1 and AC-5 (Learn Words steps 2 and 3), AC-2, AC-4 and AC-7.

5. **Grammar SessionPage focus tests (both modes)**
   - Files: `apps/web/src/features/exercises/SessionPage.test.tsx` (new)
   - Change:
     - Mock `../../api/exercises` (`useFinishSession` → `{ mutateAsync, isError: false }`) and `../../api/client` (`{ apiClient: {} }`), as `DictionaryPracticePage.test.tsx` does.
     - Render `<Routes>` with `/exercises/session/:sessionId` → `<Wrapper><SessionPage /></Wrapper>` and `/exercises/results/:sessionId` → a "Results" stub. Pass `initialEntries` state `{ items, exerciseType, totalQuestions, rulesHtml: null }`.
     - Use fixtures of 2 items for `TYPE_THE_ANSWER` and for `FILL_IN_BLANK`. Follow the shapes in `TypeTheAnswerExercise.test.tsx` and `FillInBlankExercise.test.tsx`.

     Run `describe.each(RENDER_MODES)` × `it.each` over both exercise types:
     - "focuses the first item's input and typing goes into it";
     - "focuses the next item after a correct answer auto-advances";
     - "focuses the next item after a wrong answer and Enter / Next";
     - "does not leave focus on the keeper on the results page": answer the last item, wait for "Results", and check `activeElement` is not the keeper.
   - Tests: AC-1 and AC-5 (grammar `TYPE_THE_ANSWER`, `FILL_IN_BLANK`), AC-2, AC-3 and AC-7.

6. **Docs**
   - Files: `apps/web/src/shared/lib/keyboard-keeper.ts` (doc comment only), `docs/exercises.md`
   - Change:
     - `keyboard-keeper.ts`: in the file block, replace "the next input's `autoFocus` takes focus over from it" with "the next input takes focus over from it when it mounts", and add `@usedBy TextInputExercise, useKeyboardKeeper`. No code change.
     - `docs/exercises.md`, section "Mobile keyboard in typed exercises":
       - add a bullet: the input focuses itself in its mount-only `useLayoutEffect`, not through `autoFocus`, so it also gets focus back after the StrictMode simulated remount, and re-renders never steal focus;
       - change the `parkKeyboard` bullet to "the next input takes it over on mount";
       - change "Android Chrome opens it from `autoFocus`" to "from the input's focus on mount".
   - Tests: none (docs). The gates `npm run lint`, `npm run typecheck`, `npm run test` and `npm run build` must pass.

## Acceptance criteria coverage
| Criterion | Task(s) | Test |
|---|---|---|
| AC-1 | 1, 2, 3, 4, 5 | `TextInputExercise.test.tsx` › "focus on a new item (with StrictMode)" › "focuses the first item's input on mount and typing goes into it"; `DictionaryPracticePage.test.tsx` › "focus (with StrictMode)" › "word-to-translate: first word input is focused…" and "translate-to-word: first word input is focused…"; `LearnWordsSessionPage.test.tsx` › "focus (with StrictMode)" › "focuses the first word of step 2 after letter pick" and "focuses the first word of step 3 after…"; `SessionPage.test.tsx` › "(with StrictMode)" › "focuses the first item's input and typing goes into it" [TYPE_THE_ANSWER, FILL_IN_BLANK] |
| AC-2 | 1, 2, 3, 4, 5 | `TextInputExercise.test.tsx` › "focuses the next item's input after a correct answer auto-advances"; `DictionaryPracticePage.test.tsx` › "focuses the next word after a correct answer auto-advances"; `LearnWordsSessionPage.test.tsx` › "focuses the next word inside step 2 after auto-advance"; `SessionPage.test.tsx` › "focuses the next item after a correct answer auto-advances" (all run with StrictMode) |
| AC-3 | 1, 2, 3, 5 | `TextInputExercise.test.tsx` › "focuses the next item's input after a wrong answer and Enter" and "…and the Next button"; `DictionaryPracticePage.test.tsx` › "focuses the next word after a wrong answer and Enter" and "…and Next"; `SessionPage.test.tsx` › "focuses the next item after a wrong answer and Enter / Next" |
| AC-4 | 4 | `LearnWordsSessionPage.test.tsx` › "focus (with StrictMode)" › "focuses the first word of step 2 after letter pick" and "focuses the first word of step 3 after the last word of step 2 and the spinner" |
| AC-5 | 1, 2, 3, 4, 5 | The same tests as AC-1 to AC-4 in their "(without StrictMode)" `describe.each` variant (`RENDER_MODES` Fragment) in all four test files |
| AC-6 | 2 | `TextInputExercise.test.tsx` › "hands focus from the old input to the keeper and then to the new input with no body in between" |
| AC-7 | 2, 4, 5 | `TextInputExercise.test.tsx` › "does not move focus to the keeper when a focused input unmounts and the keeper is not armed" and "releases the keeper when the session ends"; `LearnWordsSessionPage.test.tsx` › "does not leave focus on the keeper when step 3 ends and matching starts"; `SessionPage.test.tsx` › "does not leave focus on the keeper on the results page"; existing `keyboard-keeper.test.ts` (all) and `TextInputExercise.test.tsx` › "keeps the input focused after a wrong answer and advances once on Enter" and "keeps the input focused when the Check button is pressed" |
| AC-8 | 2, 3 | `TextInputExercise.test.tsx` › "does not pull focus back when the same item re-renders" (both modes); `DictionaryPracticePage.test.tsx` › "opening the stop dialog does not pull focus back to the input" |

## Risks and rollback
- **The root cause is not confirmed until Task 1 runs.** If the StrictMode tests do not fail before the fix, the build stops after Task 1 and reports, following the investigation list in Task 1, instead of shipping a guess.
- **iOS keyboard regression.** Unlikely: `input.focus()` in the layout effect runs in the same commit phase as React's `autoFocus` focus, and parking does not change. jsdom cannot prove iOS behaviour, so a manual check on an iPhone (Dictionary Practice: next word keeps the keyboard open) is recommended before release.
- **Dev-only focus blips.** Under StrictMode the input briefly focuses, parks on the keeper (and is blurred to body on a page's first mount), then focuses again. Only dev is affected, and nothing user-visible changes. The new tests record focus events only without StrictMode (AC-6).
- **Focus moves away from an open dialog (behaviour unchanged).** If the student opens the Stop dialog in the 1 s auto-advance window, the next item mounts and takes focus, as `autoFocus` does today. This is not a regression. It is listed under Out of scope.
- **Test fragility in jsdom.** `focusout.relatedTarget` support and Base UI dialog focus handling. Task 2 has a fallback assertion, and the Task 3 dialog test only asserts that the input is not focused, which holds whether focus lands on the Stop button or inside the dialog.
- **Rollback.** Revert the Task 2 commit, which restores `autoFocus` and removes the `focus()` call. All other changes are tests and docs. No infrastructure, API or data is involved.

## Out of scope
- Holding the next item's focus or the auto-advance while a Stop or rules dialog is open.
- Opening the iOS keyboard on the first typed item after a non-typed step (step 1 → step 2). iOS needs a tap for that, as already documented.
- Removing `React.StrictMode` and changing non-typed exercises, the keyboard-keeper API, answer checking or timings.
