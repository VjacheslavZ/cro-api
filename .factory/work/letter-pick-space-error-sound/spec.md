# Spec: LetterPickExercise: Space does not scroll the page, and a wrong letter plays an error sound

<!-- Section headings stay in English: scripts check them. Write the content in the user's language. -->

## Problem
`LetterPickExercise` (used by `LearnWordsSessionPage` and `DictionaryPracticePage`) lets the user build a Croatian word from letter tiles, by clicking or by typing. A word that contains a space (for example a two-word phrase) has a space tile in the pool. To type it, the user presses Space. Right now that press also scrolls the page, because the browser's default action for Space is not blocked. If a tile button has focus (focus stays on the last clicked tile), the same press also activates that button natively. One key press can then pick two tiles, or record a mistake the user did not make.

A wrong pick gives only visual feedback: the tile flashes red and the item is marked as having errors. There is no sound, so a user who is looking at the keyboard can miss the mistake.

## Goal
While a LetterPick item is not complete, Space never scrolls the page, and one Space press counts as exactly one typed space character. Each wrong tile pick, by click or by keyboard, plays `apps/web/src/assets/icons/error.mp3`.

## Non-goals
- No error sound in any other exercise (TextInput, MultipleChoice, Build a Sentence, grammar session exercises, dictionary review). A reusable hook is allowed but is used only by `LetterPickExercise` in this task.
- No sound for correct picks, for completing the word, for the hint, or for Reset.
- No change to what happens when the user types a character that has no matching unused tile (for example "z"): still nothing happens, no error and no sound.
- No change to the scoring rules: when `hasError` is set, when `isCorrect` is true, the hint counting as an error, and the `onAnswer({ itemId, givenAnswer, isCorrect })` contract and when it is called.
- No change to how other keys behave (Enter, Tab, arrow keys, letter keys with modifiers), and no change to Space after the item is complete.
- No new user setting or volume control for the error sound. The existing "auto-play pronunciation" setting (`preferences.speechEnabled`) controls text-to-speech only and does not mute the error sound.
- No other changes to the layout or styling of the exercise.

## Acceptance criteria
- AC-1: **Given** an incomplete LetterPick item (whether or not the word contains a space), **when** the user presses Space (keydown `key === ' '`, no Ctrl/Meta/Alt) with focus anywhere on the page, **then** the keydown event's default action is prevented (`defaultPrevented === true`), so the page does not scroll.
- AC-2: **Given** an incomplete item whose next expected character is a space and an unused space tile is in the pool, and a tile button has focus (for example right after the user clicked a correct tile), **when** the user presses and releases Space once, **then** exactly one tile is placed (the space), no other tile is picked, no error is recorded, and the focused button is not activated by that press.
- AC-3: **Given** an incomplete item whose next expected character is not a space and an unused space tile is in the pool, **when** the user presses Space once, **then** this counts as one wrong pick: the space tile flashes red, the item is marked as having errors (the item later completes with the "with errors" feedback and `isCorrect: false`), the error sound plays once, and the page does not scroll.
- AC-4: **Given** an incomplete item with no unused space tile in the pool (the word has no space, or its space is already placed), **when** the user presses Space, **then** no tile is placed, no error is recorded, no sound plays, and the default action is still prevented (no scroll).
- AC-5: **Given** an incomplete item, **when** the user picks a wrong tile by clicking it or by typing its character, **then** `error.mp3` starts playing from the beginning. **And when** the user makes another wrong pick while the sound is still playing, **then** playback restarts from the start, so each wrong pick gives one audible start and none is skipped.
- AC-6: **Given** an incomplete item, **when** the user picks a correct tile, uses the hint, presses Reset, or types a character that has no unused tile (for example "z"), **then** no error sound plays, and the scoring for each action is the same as before.
- AC-7: **Given** that audio playback fails (for example the browser rejects `play()` under its autoplay policy, or `Audio` is not available), **when** the user picks a wrong tile, **then** the exercise still works: the tile flashes, the error is recorded, later picks and completion work, and nothing throws or causes an unhandled promise rejection.
- AC-8: **Given** a completed item (correct or with errors), **when** the user presses Space, **then** the exercise does not prevent the default action and no sound plays, so the browser's normal behaviour applies (page scroll, or activating the focused "Next" button).

## Constraints
- The fix must work in current Chrome, Safari and Firefox on desktop. Native Space activation of a focused `<button>` happens on keyup, so blocking the keydown default alone may not be enough to meet AC-2. The plan has to handle this.
- The window keydown listener must still be removed on unmount. Sound playback must not continue to cause errors after unmount or after `itemId` changes. One audio element per mounted exercise is enough. Do not create a new `Audio` object for every press if that leaks.
- Unit tests must be able to mock audio. jsdom does not implement media playback, and Jest has no `moduleNameMapper` entry for `.mp3` today. Importing the asset must work in Jest (add a mapper or stub), in `npm run typecheck` (`vite/client` types already declare `*.mp3` modules through `tsconfig.app.json`), and in `npm run build` (Vite emits the asset).
- Do not add new runtime dependencies. Use the browser's `HTMLAudioElement`.
- Commit `apps/web/src/assets/icons/error.mp3` (currently untracked) with the change. It may be moved to a more fitting assets folder (for example `src/assets/sounds/`) if all references are updated.
- Accessibility: Space works as "type a space character" only while the item is incomplete. Keyboard users can still activate the hint, Reset and Stop buttons with Enter. After completion, Space activates focused buttons as usual (AC-8).
- Update the component's JSDoc header and `docs/exercises.md` if it describes LetterPick keyboard or feedback behaviour (see the api-doc-maintenance skill).
- All gates pass: `npm run lint`, `npm run typecheck`, `npm run test`, `npm run build`.

## Affected areas
- `apps/web/src/features/exercises/LetterPickExercise/LetterPickExercise.tsx`: keydown handling and the wrong-pick branch of `processLetter`.
- `apps/web/src/features/exercises/LetterPickExercise/LetterPickExercise.test.tsx`: new tests for AC-1 to AC-8.
- Optionally a small hook, for example under `apps/web/src/shared/hooks/`, that wraps sound playback.
- `apps/web/src/assets/icons/error.mp3` (new tracked asset, possibly moved).
- `apps/web/jest.config.cjs` (stub for `.mp3` imports) and, if needed, a file mock under `apps/web/src/test-utils/`.
- `docs/exercises.md` and the JSDoc header of the component.
- Consumers whose behaviour changes without code changes: `LearnWordsSessionPage`, `DictionaryPracticePage`.

## Open questions
- None
