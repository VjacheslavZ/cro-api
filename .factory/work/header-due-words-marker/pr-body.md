## Summary
Words due for review were visible only on the Vocabulary and home pages. The header now shows an orange dot on every page when there are any: on the "Exercises" button (on the burger button below 850 px) and on the "Vocabulary" item inside the menu. The number stays on the pages.

The header uses the same due-count query as those pages. The count is refreshed after finishing a review or practice, marking a word as learned or deleting it, and, when it is older than 5 minutes, on navigation or on returning to the tab. The query is now keyed by student, so a count never carries over to another account in the same tab.

The "Exercises" dropdown is now as wide as its longest label: the Russian "Vocabulary" label used to wrap.

## Acceptance criteria
- [x] AC-1: dot on the right controls only (`Header.dueWords.test.tsx`)
- [x] AC-2: nothing for 0 due words or a guest (`Header.dueWords.test.tsx`)
- [x] AC-3: loading and failures show no error, a known state is kept (`Header.dueWords.test.tsx`)
- [x] AC-4: follows the student's actions (`dictionary.test.tsx`)
- [x] AC-5: 5-minute rule, no timer (`Header.dueWords.test.tsx`, `dictionary.test.tsx`)
- [x] AC-6: agrees with the pages, one request (`Header.dueWords.test.tsx`)
- [x] AC-7: never another student's count (`Header.dueWords.test.tsx`, `dictionary.test.tsx`)
- [x] AC-8: translated text for screen readers in ru, uk and en (`Header.dueWords.test.tsx`)
- [x] AC-9: no layout shift, contrast, 320 px (one-off browser check with a mocked API, see `review.md`)

## How it was built
- Spec and plan approved by the repository owner; full text in `.factory/work/header-due-words-marker/`.
- Gates: lint=pass, typecheck=pass, test=pass, build=pass.
- Review: 2 minor findings, both fixed; 0 blocking, 0 major. See `.factory/work/header-due-words-marker/review.md`.

## Good to know
- A newly learned word is due at once, so the dot often appears right after a Learn Words session. The number on the Vocabulary page behaves the same way.
- Learn Words sends four small count requests per session, and Speed Quiz one that is not needed.
- Not verified: the real API in a browser, a real screen reader. No automated test covers the layout.

## Infrastructure impact
None. No API change, migration or new dependency.

## Reviewer checklist
- [ ] The change matches the approved spec
- [ ] With words due, check the dot in the header, review them all, and see it disappear

🤖 Generated with [Claude Code](https://claude.com/claude-code)
