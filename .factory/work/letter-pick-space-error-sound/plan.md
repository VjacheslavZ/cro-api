# Plan: LetterPickExercise: Space does not scroll the page, and a wrong letter plays an error sound

Spec: `spec.md` (approved 2026-12-27)

## Approach

**Space handling (AC-1, AC-2, AC-4, AC-8).** `LetterPickExercise` already has one window `keydown` listener. It is registered in a mount-only `useEffect` and calls the `useEffectEvent` handler `handleKeyDown`. The plan extends that pattern rather than adding a new abstraction:

- In `handleKeyDown`, after the existing `isComplete` and modifier checks, a keydown with `e.key === ' '` calls `e.preventDefault()` and sets a new ref, `spaceHandledRef.current = true`. It then goes through the existing `pool.find(...)` and `processLetter(...)` path unchanged. So the space is typed when it is the expected character, it is a wrong pick when an unused space tile exists but is not expected (AC-3), and nothing happens when there is no unused space tile (AC-4). The default is prevented in all three cases.
- A new `useEffectEvent` handler `handleKeyUp` is registered as a window `keyup` listener in the same mount effect. The cleanup removes both listeners. When `e.key === ' '` and `spaceHandledRef.current` is true, it clears the ref and calls `e.preventDefault()`. The keyup decision is tied to the matching keydown, not to the current `isComplete`. A Space press that the component consumed has its keyup cancelled too, even if that keydown completed the word. A press that started after completion is never touched (AC-8).

Why keydown and keyup both: a focused `<button>` is activated natively by Space on **keyup**. In Chromium and WebKit, keydown puts the button into an "active" state and keyup dispatches the click only if that state is set. So preventing keydown is enough there. Firefox runs its activation in the keyup post-handler, and some versions do not honour a prevented keydown. Preventing the keyup default cancels the click in every engine. Base UI's own `useButton` (`node_modules/@base-ui/react/internals/use-button/useButton.js`) relies on both rules. Its comments say "preventing the keydown's default cancels activation" and "calling preventDefault in keyUp on a `<button>` will not dispatch a click event if Space is pressed". For native buttons (all our `Button`s) Base UI adds no Space handling of its own and never stops propagation, so the window bubble-phase listeners run before the browser's default action. Rejected alternatives:
- (a) Blurring the focused element on Space would take focus away from keyboard users.
- (b) Ignoring clicks with `event.detail === 0` in the tile `onClick` would also block Enter activation, which the spec keeps unchanged.

**Error sound (AC-3, AC-5, AC-6, AC-7).** Add a small reusable hook `useSound(src)` in `apps/web/src/shared/hooks/useSound.ts`, next to `useSpeech.ts`. It follows the same "hook returns a stable `play`/`speak` callback" shape. The hook works like this:
- A `useEffect` keyed on `src` creates **one** `HTMLAudioElement` per mounted component: `new Audio(src)` with `preload = 'auto'`, guarded by `typeof Audio !== 'undefined'` and try/catch. It stores the element in a ref. The cleanup calls `pause()` and sets the ref to `null`. Creating the element on mount avoids a load delay on the first wrong pick. Because the cleanup clears the ref, `play()` after unmount is a no-op. Both consumers mount the exercise with `key={currentItem.wordId}`, so a new `itemId` also means a new element.
- `play()` is wrapped in `useCallback`. When the ref is null it does nothing. Otherwise it sets `audio.currentTime = 0` and calls `audio.play()`, attaching `.catch(() => {})` to the returned promise when there is one. The whole body sits in try/catch. This gives "restart from the start on every wrong pick" (AC-5) and no thrown errors or unhandled rejections (AC-7).
- The hook does not read `preferences.speechEnabled` (spec non-goal).

`LetterPickExercise` imports the asset as `import errorSoundUrl from '@/assets/sounds/error.mp3'`. It calls `const { play: playErrorSound } = useSound(errorSoundUrl)` and calls `playErrorSound()` in the wrong-pick `else` branch of `processLetter`, and nowhere else. Clicks and keyboard picks both go through `processLetter`, so both play the sound. Correct picks, the hint (`handleHint`), Reset and typed characters with no tile never reach that branch (AC-6). Scoring code is untouched.

**Asset and test infrastructure.** Move the untracked `apps/web/src/assets/icons/error.mp3` to `apps/web/src/assets/sounds/error.mp3`. `icons/` holds TSX brand icons only. The typecheck already works through `vite/client` types, and Vite emits the asset on build. For Jest, add a `moduleNameMapper` entry `'\\.(mp3)$'` pointing to a new `src/test-utils/fileMock.ts` (`export default 'test-file-stub';`). The entry must come **before** `'^@/(.*)$'` because Jest uses the first matching pattern. jsdom does not implement media playback, and `pause()` and `play()` log "Not implemented" errors. So `src/test-utils/jest.setup.ts` gets stubs for `HTMLMediaElement.prototype.play` (resolves) and `pause` (no-op). Then any suite that mounts and unmounts the exercise stays quiet. Tests that need to make assertions replace `window.Audio` with a fake via `jest.spyOn(window, 'Audio')`.

**What jsdom can and cannot prove for AC-2.** jsdom has no native button activation. `@testing-library/user-event` v14 emulates one rule only: in `system/keyboard.js` and `event/behavior/keyup.js`, Space keyup on a focused `<button>` dispatches `click` unless the keydown or keyup default was prevented. This is the Chromium/WebKit rule. Two kinds of test cover AC-2:
1. An end-to-end `user.keyboard(' ')` test with a tile (and, separately, the Hint button) focused. Before the fix it fails: the keyup click picks the focused tile, or applies the hint. After the fix exactly one space is placed.
2. A low-level `fireEvent.keyDown` / `fireEvent.keyUp` test on the focused button. It asserts that the keyup returns `false` (default prevented). This proves that the keyup half that Firefox needs is in place.

The tests cannot prove how each real browser maps prevented events to activation. A manual check in desktop Chrome, Safari and Firefox covers that (see Risks).

## Tasks

1. **`useSound` hook (test-first)**
   - Files: `apps/web/src/shared/hooks/useSound.ts` (new), `apps/web/src/shared/hooks/useSound.test.ts` (new).
   - Change: implement `useSound(src: string): { play: () => void }` as described in Approach (one element per mount, created in a `useEffect([src])` with `preload = 'auto'`; `play` resets `currentTime` to 0, calls `play()`, attaches `.catch`; everything in try/catch; the cleanup pauses and clears the ref). Write a JSDoc header in the style of `useKeyboardKeeper.ts`.
   - Tests (`renderHook` with a fake `Audio` installed by `jest.spyOn(window, 'Audio')`, whose fake `play` records `currentTime` at call time and then sets it to 0.4 to simulate progress):
     - "creates one audio element and restarts playback from 0 on every play": two `play()` calls mean the constructor is called once with `src`, `play` is called twice, and `currentTime` is 0 at both calls (AC-5).
     - "does not throw and handles the rejection when play() rejects": `play` returns `Promise.reject(new DOMException('', 'NotAllowedError'))`. A spy on that promise's `catch` is called and `result.current.play()` does not throw (AC-7).
     - "does not throw when play() throws synchronously, when the Audio constructor throws, or when Audio is undefined" (`delete window.Audio`, restored in `afterEach`) (AC-7).
     - "pauses on unmount and ignores play() afterwards": after `unmount()`, `pause` is called and a stale `play()` neither constructs nor plays (spec constraint on unmount).

2. **Commit the asset, Jest stub, and play the error sound on wrong picks (test-first)**
   - Files: move `apps/web/src/assets/icons/error.mp3` to `apps/web/src/assets/sounds/error.mp3` (it is untracked, so a plain move is enough; it gets committed with this task). New `apps/web/src/test-utils/fileMock.ts`. Edit `apps/web/jest.config.cjs` (add the `'\\.(mp3)$'` mapper first in `moduleNameMapper`), `apps/web/src/test-utils/jest.setup.ts` (stub `HTMLMediaElement.prototype.play`/`pause`), `apps/web/src/features/exercises/LetterPickExercise/LetterPickExercise.tsx` (import the asset, `useSound`, call `playErrorSound()` in the wrong branch of `processLetter`), and `LetterPickExercise.test.tsx`.
   - Change: as described in Approach. No change to `hasError`, `complete`, `handleHint`, `handleReset` or `onAnswer`.
   - Tests in `LetterPickExercise.test.tsx`: a new `describe('error sound')` block. A `beforeEach` installs a fake `Audio` (`play: jest.fn(() => Promise.resolve())`, `pause: jest.fn()`, `currentTime` recorded per call), and an `afterEach` calls `jest.restoreAllMocks()`. The existing mocked `buildPool` (word letters plus a `z` distractor) stays.
     - "plays the error sound when a wrong tile is clicked": click `Z`. `Audio` was constructed with `'test-file-stub'` and `play` was called once (AC-5).
     - "plays the error sound when a wrong letter is typed": `user.keyboard('z')` calls `play` once (AC-5).
     - "restarts the sound from the beginning on each wrong pick": click `Z` twice, then type `z`. `play` is called 3 times, `currentTime` is 0 at every call, and the constructor is called once (AC-5).
     - "does not play for a correct pick, hint, Reset, or a character with no tile": click `K`, click Hint, click Reset, type `q`. `play` is never called. A separate run checks the scoring: typing `q` and then clicking `k r u h` still shows "Perfect! No mistakes!", and using the hint and then completing still shows "Completed with errors". The existing tests stay green as the scoring regression net (AC-6).
     - "keeps working when playback fails": `play` returns a rejected promise. Clicking `Z` gives it the `border-destructive` class, completing shows "Completed with errors", and clicking Next calls `onAnswer` with `isCorrect: false`. The same flow runs again with `window.Audio` deleted (AC-7).

3. **Space: prevent scrolling and native button activation while incomplete (test-first)**
   - Files: `apps/web/src/features/exercises/LetterPickExercise/LetterPickExercise.tsx`, `LetterPickExercise.test.tsx`.
   - Change: add `spaceHandledRef`. In `handleKeyDown`, call `preventDefault()` for Space and set the ref. Add a `handleKeyUp` `useEffectEvent` that prevents the default of the paired Space keyup. Register `keydown` and `keyup` on `window` in the existing mount effect, and remove both in its cleanup. No other key changes behaviour.
   - Tests: a new `describe('Space key')` block with the same fake `Audio` setup. Word `"a b"`; the mocked pool is `a`(0), `' '`(1), `b`(2), `z`(999). A helper finds the space tile as the button whose `textContent === ' '`.
     - "prevents the default of Space keydown while incomplete, wherever focus is": for `"kruh"` and `"a b"`, `fireEvent.keyDown(document.body, { key: ' ' })` returns `false`, and it also returns `false` when dispatched on a focused tile. Guards for unchanged keys: `{ key: ' ', ctrlKey: true }` and `{ key: 'k' }` return `true` (AC-1).
     - "Space with a focused tile places exactly one space and does not activate the tile": click `A`, focus `Z` (`act(() => z.focus())`), `user.keyboard(' ')`. Exactly one more slot is filled (the count of `_` slots drops from 2 to 1), `Z` is still in the pool without `border-destructive`, and `play` is not called. Then click `B`, and "Perfect! No mistakes!" is shown (AC-2).
     - "Space with the Hint button focused does not apply the hint": click `A`, focus Hint, `user.keyboard(' ')`. One slot is filled, `B` is still an unused tile, and completing with `B` shows "Perfect! No mistakes!" (AC-2).
     - "cancels the keyup default of a handled Space press (Firefox activation path)": focus `Z`, then `fireEvent.keyDown(z, { key: ' ' })` followed by `fireEvent.keyUp(z, { key: ' ' })`. The keyup returns `false` (AC-2).
     - "Space when a space tile exists but is not expected counts as a wrong pick": on a fresh `"a b"`, `fireEvent.keyDown(document.body, { key: ' ' })` returns `false`, the space tile has `border-destructive`, `play` was called once, and no slot is filled. Then click `a`, space tile, `b`: "Completed with errors" is shown, and Next calls `onAnswer` with `isCorrect: false` (AC-3).
     - "Space with no unused space tile does nothing but still prevents scroll": with `"kruh"`, and with `"a b"` after `a` and the space are placed, the keydown returns `false`, the slot count is unchanged, `play` is not called, and completing shows "Perfect! No mistakes!" (AC-4).
     - "after completion Space is left to the browser": complete `"kruh"` with one wrong click, so that Next is shown. `fireEvent.keyDown(document.body, { key: ' ' })` and the following `fireEvent.keyUp` both return `true`. Then focus Next, `user.keyboard(' ')`, and `onAnswer` is called with `isCorrect: false` (native activation emulated by user-event). The `play` count is unchanged by these presses (AC-8).
     - "removes the window key listeners on unmount": spy on `window.removeEventListener`, then `unmount()`. It was called with `'keydown'` and `'keyup'` (spec constraint).

4. **Documentation**
   - Files: `apps/web/src/features/exercises/LetterPickExercise/LetterPickExercise.tsx` (module JSDoc header: Space types a space and never scrolls or activates the focused button while incomplete; wrong picks play `error.mp3` regardless of the speech setting; `@usedBy LearnWordsSessionPage, DictionaryPracticePage`), `docs/exercises.md` (new subsection "Letter pick: Space key and error sound" after "Mobile keyboard in typed exercises", covering the keydown and keyup prevention and why, the `useSound` hook, the asset location, and the Jest `.mp3` stub).
   - Tests: none (docs only). All four gates must pass: `npm run lint`, `npm run typecheck`, `npm run test`, `npm run build`. The build check also confirms that Vite emits or inlines `error.mp3`.

## Acceptance criteria coverage
| Criterion | Task(s) | Test |
|---|---|---|
| AC-1 | 3 | `LetterPickExercise.test.tsx` > Space key > "prevents the default of Space keydown while incomplete, wherever focus is" |
| AC-2 | 3 | `LetterPickExercise.test.tsx` > Space key > "Space with a focused tile places exactly one space and does not activate the tile", "Space with the Hint button focused does not apply the hint", "cancels the keyup default of a handled Space press (Firefox activation path)"; plus the manual browser check under Risks |
| AC-3 | 2, 3 | `LetterPickExercise.test.tsx` > Space key > "Space when a space tile exists but is not expected counts as a wrong pick" |
| AC-4 | 3 | `LetterPickExercise.test.tsx` > Space key > "Space with no unused space tile does nothing but still prevents scroll" |
| AC-5 | 1, 2 | `useSound.test.ts` > "creates one audio element and restarts playback from 0 on every play"; `LetterPickExercise.test.tsx` > error sound > "plays the error sound when a wrong tile is clicked", "... when a wrong letter is typed", "restarts the sound from the beginning on each wrong pick" |
| AC-6 | 2 | `LetterPickExercise.test.tsx` > error sound > "does not play for a correct pick, hint, Reset, or a character with no tile"; the existing scoring tests stay green |
| AC-7 | 1, 2 | `useSound.test.ts` > "does not throw and handles the rejection when play() rejects", "does not throw when play() throws synchronously, when the Audio constructor throws, or when Audio is undefined"; `LetterPickExercise.test.tsx` > error sound > "keeps working when playback fails" |
| AC-8 | 3 | `LetterPickExercise.test.tsx` > Space key > "after completion Space is left to the browser" |

## Risks and rollback
- **Browser activation differences (AC-2).** jsdom cannot show how each engine maps a prevented keydown or keyup to button activation. user-event only emulates the Chromium/WebKit rule. Mitigation: preventing both the keydown and the paired keyup covers both known activation paths. Required manual check before merge, in desktop Chrome, Safari and Firefox:
  1. Open a Learn Words or Dictionary Practice letter-pick item with a two-word phrase. Click a wrong tile so it keeps focus, then press Space at the space position. Exactly one space is placed, the focused tile does not flash, and the page does not scroll.
  2. Repeat with the Hint button focused.
  3. Press Space when the space is not expected. The space tile flashes, the sound plays, and there is no scroll.
  4. After completion with errors, focus Next and press Space. The exercise advances.
- **Stale `spaceHandledRef`.** If a keyup is lost (for example the window loses focus mid-press), the ref stays true. Only the next Space keyup is then prevented, which is harmless (keyup has no scroll action, and it only cancels a button activation that would start from that press).
- **Autoplay policy.** The sound always plays inside a user-activation event (click or keydown), so browsers should allow it. If a browser still rejects it, the rejection is caught (AC-7) and the user loses only the audio cue.
- **Jest mapper order.** If the `.mp3` entry is placed after `'^@/(.*)$'`, Jest resolves the real binary and fails to parse it. The plan puts it first.
- **Sound with Shift+Space or key repeat.** These behave like the existing letter keys (Shift is allowed, repeats are processed). Holding Space down types repeated spaces or records repeated errors, as holding a letter key does today.
- **Rollback.** No backend, schema or infrastructure changes. Reverting the commit(s) restores the previous behaviour. No Terraform resources are involved.

## Out of scope
- An error sound in other exercises (TextInput, MultipleChoice, Build a Sentence, grammar session, dictionary review), even though `useSound` makes it easy.
- A mute or volume setting for UI sounds, or tying it to `preferences.speechEnabled`.
- Ignoring `KeyboardEvent.repeat` for Space or letter keys.
- Keeping focus on a tile after it is placed (today the focused tile becomes a spacer `div`, and focus falls back to `body`).
