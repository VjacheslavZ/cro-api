# Spec: Header marker when there are words to review

## Problem
When a student has words due for review, the number is shown only on the Vocabulary page (`/exercises/vocabulary`, "Revision" card) and on the home page. From any other page the student cannot tell that reviews are waiting. The "Vocabulary" link itself is hidden inside the "Exercises" menu, or inside the burger menu on phones.

## Goal
A signed-in student sees an orange dot in the header, on every page and without opening a menu, whenever they have words to review. The dot leads them to the "Vocabulary" item.

**Terms**
- *Due count*: the number of the student's words due for review now, as returned by `GET /dictionary/review/due-count`.
- *Marker*: an orange dot without a number, together with its text for screen readers.
- *Marked controls*: the "Exercises" button (from 850 px), the burger button (below 850 px), and the "Vocabulary" item in both menus.

## Non-goals
- No number in the header. The number stays on the Vocabulary and home pages, whose look does not change.
- No marker on other items, such as "Grammar" or "Dictionary", or on the "Exercises" heading inside the burger menu.
- No background timer, push notification, sound, or browser tab badge.
- No change to the API, the database, or the rules that decide when a word is due.
- No new click behaviour: marked controls open the same menus and the same page as before, and do not start a review.
- No general rework of cached data at logout. Only the due count is in scope, though clearing the whole cache is an acceptable way to do it.

## Acceptance criteria
- AC-1 (marker shown): **Given** a signed-in student with a due count of 1 or more, **when** any page with the header is open, **then** the marker is on the "Exercises" button from 850 px up and on the burger button below 850 px, without opening a menu. **And when** either menu is opened, **then** the "Vocabulary" item has the marker and no other item does. Following it opens `/exercises/vocabulary` as before.
- AC-2 (no marker): **Given** a due count of 0, **when** the header and its menus are shown, **then** there is no dot and no marker text, and the controls keep their current accessible names. **And given** a guest, **then** there is no marker and no due-count request is sent.
- AC-3 (loading and failure): **Given** the first due-count request is still running or has failed (for example a network error or a 500), **when** the header is shown, **then** there is no marker and no error message, and both menus work. **And given** a count is already known, **when** a later refresh is running or has failed, **then** the marker keeps its last known state, and the next refresh occasion in AC-5 tries again.
- AC-4 (after the student's actions): **Given** an open app, **when** one of these actions succeeds, **then** the marker matches the new due count without a page reload, even if the previous count is less than 5 minutes old:
  - finishing a review session: the marker disappears if no due words are left, and stays if some are;
  - finishing Learn Words or dictionary practice that makes a word fully learned: the word is due at once, so the marker appears;
  - marking a word as learned in My Dictionary: the same;
  - deleting a word: the marker disappears if it was the last due word.
- AC-5 (after time passes): **Given** an open app whose due count is more than 5 minutes old, **when** the student goes to another page or returns to the browser tab, **then** the count is requested again and the marker follows the result. **And when** the count is less than 5 minutes old and no action from AC-4 has happened, **then** neither event sends a request. An app left open and idle sends no due-count requests.
- AC-6 (agreement and one request): **Given** the Vocabulary or home page is open, **when** it shows a due count, **then** the marker is present, and when it shows none, the marker is absent, including after every refresh. Opening either page together with the header sends one due-count request, not one per component.
- AC-7 (change of student): **Given** student A with due words logs out, **when** student B signs in in the same tab without a page reload, **then** the marker and the numbers on the Vocabulary and home pages never show A's count, not even briefly or from a request of A's that finishes late. B's own count is requested at once.
- AC-8 (accessibility and languages): **Given** the interface in Russian, Ukrainian or English and a due count of 1 or more, **when** a screen reader reaches a marked control, **then** its accessible name contains its usual label followed by a short text in the interface language that there are words to review. The dot itself is hidden from screen readers. The text has a key in all three locale files.
- AC-9 (appearance): **Given** the light or dark theme, **when** the marker appears or disappears, **then** the header and menu items do not move or change size. The dot is orange, has a contrast of at least 3:1 with the background of the control at rest, and remains visible when the control is hovered, focused or active. At a width of 320 px it does not cover the burger icon's lines so that the icon is unreadable, is not cut off, and causes no horizontal scrolling.

## Constraints
- **One source**: the header uses the same due-count query as the Vocabulary and home pages (`useDictionaryReviewDueCount`), with no second endpoint or separately stored count.
- **Refresh on navigation**: the header stays mounted when the route changes, so navigation alone does not refresh the count today. The plan chooses the means; AC-5 sets the behaviour.
- **Session expiry**: a 401 from the due-count request signs the student out and opens the login page, as for any other request. AC-3 does not change this.
- **Colour**: use the existing design tokens, not hard-coded palette classes. In the light theme `--streak` (#f97316) has only about 2.8:1 contrast on white, below AC-9, while `--warning` (#d97706) has about 3.2:1. The plan chooses the token.
- **Dependencies**: no new runtime dependencies.
- **Documentation language**: task artifacts, documentation, code comments and PR text are in English.
- **Gates**: `npm run lint`, `npm run typecheck`, `npm run test` and `npm run build` pass.

**Assumptions** (defaults chosen for this spec; correct them at approval if they are wrong)
- A newly learned word is due for its first review immediately (current API behaviour), so the dot often appears right after a Learn Words session. This is accepted, because the Vocabulary page shows the same number.
- Resetting a word's progress does not change the due count: the API keeps the word's review card. The marker therefore stays, in agreement with the Vocabulary page. Speed Quiz, adding or editing words, and changes to collections do not change the count either.
- The 5-minute limit applies both to navigation and to returning to the tab.
- Reviews done on another device appear at the next refresh from AC-5, not immediately.
- The marker stays visible while the student is on the Vocabulary page or in a session. It reflects the due count, not whether the student has seen it.
- The dot does not blink or animate, and its appearance is not announced by screen readers on its own.

## Affected areas
- **Header**: `apps/web/src/components/Header.tsx`, `header/ExercisesMenu.tsx`, `header/MobileNav.tsx`, possibly `header/navLinks.ts`, and `Header.test.tsx`.
- **Data**: `apps/web/src/api/dictionary.ts` (due-count query; finish practice, mark as learned and delete word do not refresh the count today) and its tests.
- **Logout**: `apps/web/src/components/header/UserMenu.tsx`, and the other places that clear the signed-in user (`apps/web/src/app/guards.tsx`, `apps/web/src/api/client.ts`) as far as AC-7 needs.
- **Translations**: `apps/web/src/i18n/locales/{ru,uk,en}.json`.
- **Docs**: `docs/design-web.md` (section 2.1 and "Header — Mobile"), `docs/exercises.md` (Revision), `apps/web/CLAUDE.md` (Header / navigation).
- **Read only, no change expected**: `apps/api/src/modules/dictionary/`, `VocabularyPage.tsx`, `HomePage.tsx`.

## Open questions
- None
