# Review: Header marker when there are words to review

Reviewed diff: `origin/staging...factory/header-due-words-marker`

## Findings
| # | Severity | Reviewer | Location | Finding | Resolution |
|---|---|---|---|---|---|
| 1 | minor | code | `packages/shared/CLAUDE.md` | Said that the Revision card is hidden when the count is 0; the card is always shown. Existed before this branch. | Fixed in 0eb2558 |
| 2 | minor | orchestrator | `apps/web/src/components/header/ExercisesMenu.tsx` | The Russian "Vocabulary" label wrapped in the desktop menu, which left the dot about 31 px away from the text. | Fixed in 36255c3, before the review: the menu is as wide as its longest label |

The security review had no findings. No blocking or major findings.

## Browser check (AC-9)
A throwaway script (not committed) ran Chromium against the Vite dev server with a mocked API, on the code of 36255c3: 330 checks, 0 problems. Russian at 320, 849, 850 and 1280 px in both themes; English and Ukrainian at 320 and 1280 px in the light theme.
- Positions and sizes in the header and menus are equal with a count of 0 and 3.
- The dot is on the burger at 320 and 849 px and on "Exercises" at 850 and 1280 px; in the menus only "Vocabulary" has it.
- The dot is not clipped, does not cover the label or the icon lines, and causes no horizontal scrolling.
- Each page load sent one due-count request.

The orchestrator viewed the Russian screenshots at 320 and 1280 px in both themes. Contrast was computed from the colour tokens: 4.7:1 or more.

Not covered: the real API in a browser, a real screen reader, browsers other than Chromium.

## Spec compliance
| Criterion | Met | Evidence |
|---|---|---|
| AC-1 | yes | `Header.dueWords.test.tsx`: marked buttons, only "Vocabulary" in both menus |
| AC-2 | yes | `Header.dueWords.test.tsx`: nothing due, guest |
| AC-3 | yes | `Header.dueWords.test.tsx`: first request running or failed, later refresh running or failed |
| AC-4 | yes | `dictionary.test.tsx`: four mutations, an older answer does not win |
| AC-5 | yes | `Header.dueWords.test.tsx`: 5-minute rule, idle header; `dictionary.test.tsx`: stale count, reconnect |
| AC-6 | yes | `Header.dueWords.test.tsx`: one request and agreement with both pages |
| AC-7 | yes | `Header.dueWords.test.tsx` and `dictionary.test.tsx`: change of student |
| AC-8 | yes | `Header.dueWords.test.tsx` in en, ru and uk; `locales.test.ts` |
| AC-9 | yes | Browser check above; `Header.dueWords.test.tsx` checks the classes |

## Fix iterations
0 of 2 (no blocking or major findings)

Verdict: PASS
