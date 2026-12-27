## Summary
In every typed exercise (Dictionary Practice, Learn Words, Type the Answer, Fill in the Blank) the answer input lost focus on each new item in development, so the student had to click it before typing. Cause: under `React.StrictMode` the simulated unmount ran the layout cleanup that parks focus on the hidden keyboard-keeper input, and `autoFocus` does not run again on the remount, so focus ended on `body` (first item) or on the keeper (next items). `TextInputExercise` now focuses the input in its mount-only `useLayoutEffect` instead of `autoFocus`; production timing is unchanged (same commit phase), so the mobile keyboard still stays open from item to item.

## Acceptance criteria
- [x] AC-1: Under StrictMode the first item's input is focused and typing works without a click, in all four typed exercises (`TextInputExercise.test.tsx` "focuses the first item's input on mount…", page tests)
- [x] AC-2: After a correct answer auto-advances, the next input is focused ("focuses the next item's input after a correct answer auto-advances")
- [x] AC-3: After a wrong answer and Enter or Next, the next input is focused ("…after a wrong answer and Enter" / "…and the Next button")
- [x] AC-4: Learn Words step 2 (after Letter Pick) and step 3 (through the spinner) start focused (`LearnWordsSessionPage.test.tsx`)
- [x] AC-5: All of the above also hold without StrictMode (every scenario runs in both render modes)
- [x] AC-6: Focus goes old input → keeper → new input in the same commit, never via `body` or a timer ("hands focus from the old input to the keeper…", synchronous)
- [x] AC-7: Focus is not left on the keeper on non-typed screens or results; an unarmed keeper takes no focus; existing keyboard-keeper tests pass
- [x] AC-8: Re-rendering the same item does not pull focus back ("does not pull focus back when the same item re-renders")

## How it was built
- Spec and plan approved by the user; full text in `.factory/work/keep-input-focus-next-word/`.
- Root cause confirmed first: the StrictMode tests failed before the fix (commit f152478).
- Gates: lint=pass, typecheck=pass, test=pass, build=pass
- Review: 2 findings (1 major, 1 minor; both test-only), 0 blocking, all resolved in one fix round. See `.factory/work/keep-input-focus-next-word/review.md`.
- Production change is one line in `TextInputExercise.tsx`; the rest is tests (new `test-utils/focus.ts`, new `SessionPage.test.tsx`) and docs.

## Infrastructure impact
None

## Reviewer checklist
- [ ] The change matches the approved spec
- [ ] Nothing in "Infrastructure impact" surprises you
- [ ] Manual check on an iPhone: in Dictionary Practice the keyboard stays open on the next word (jsdom cannot test this)

🤖 Generated with [Claude Code](https://claude.com/claude-code)
