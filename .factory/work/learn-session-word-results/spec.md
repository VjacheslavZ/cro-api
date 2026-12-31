# Spec: Learn Words results show which words are learned, which are in progress, and their progress percent

## Problem
Learn Words takes 5 to 20 chosen words through four exercises. The results page (`/exercises/vocabulary/learn/results`) then shows only the total score, the earned XP and the streak. The student cannot see which of the words are now learned, which still need work, or how far along each one is. To find out, they have to look the words up in My Dictionary one by one.

## Goal
After a Learn Words session, the results page also lists the words of that session in two groups, "Learned" and "In progress", with the overall progress percent of each word in progress.

**Terms**
- *Session words*: the words that were practised in the session just finished.
- *Overall percent*: the rounded average of the word's four exercise percents, as in My Dictionary. Each passed exercise normally adds 25%.
- *Learned word*: a word with all four exercise percents at 100, as in My Dictionary. Every other word is *in progress*, including one at 0%.

## Non-goals
- No change to the results pages of the practice modes, Speed Quiz, Revision (FSRS) or grammar exercises.
- No totals for the dictionary or collection, and no words from outside the session.
- No percent gained in this session and no per-exercise marks.
- No new actions on the words, such as "continue with unlearned words". "Learn Again" and "Back to Dictionary" work as before.
- No change to how progress, XP, streak or FSRS cards are calculated or saved.
- No fix for the known issue that finishing a session does not check who owns the answered words. This task must only not expose such words (AC-7).

## Acceptance criteria
- AC-1 (two groups): **Given** a finished Learn Words session after which some session words are learned and others are not, **when** the results page opens, **then** it shows a "Learned" group followed by an "In progress" group. Every session word appears exactly once, in the group that matches its progress, with its Croatian form and translation. No other words are listed. The score, XP, streak and both buttons are still shown and work as before.
- AC-2 (percent after the session): **Given** a word in progress, **when** the results page shows it, **then** it has one progress bar and one number with its overall percent, including the answers from all four steps of this session. For example, a new word with two exercises passed shows 50%, and one with none passed shows 0%. Learned words show the "Learned" badge instead of the bar.
- AC-3 (progress from before the session): **Given** a word whose letter-pick and matching exercises were already at 100 before the session, **when** the student passes the other two, **then** the word is in "Learned". **And when** they pass only one of the other two, **then** it is in "In progress" at 75%, even if they answered letter-pick or matching incorrectly this time.
- AC-4 (agreement with My Dictionary): **Given** the results page has just opened, **when** the student goes to My Dictionary, **then** each session word has the same learned state and percent there. A word whose percent rounds to 100 while one exercise is below 100 is in progress in both places.
- AC-5 (empty group): **Given** a session after which all session words are learned, or none are, **when** the results page opens, **then** only the group that has words is shown. The other group's heading and list are absent.
- AC-6 (progress unavailable): **Given** the word progress cannot be obtained (for example a network error or a 500) after the last step was saved, **when** the results page opens, **then** the score, XP, streak and both buttons are shown, with a short message in place of the groups. If progress is missing for only some words, those words are left out. A percent from before the session is never shown as the result. While progress is loading, the score and buttons are already usable.
- AC-7 (own words only): **Given** a finish or progress request that contains the id of another student's word, **when** the API answers, **then** the response contains no text, translation or progress of that word. A request for word progress without a student session gets 401.
- AC-8 (reload and navigation): **Given** an open results page, **when** the student reloads it, or leaves it and returns with the browser's Back button, **then** the score and the same session words are shown again, with the same groups and percents if no progress has changed since. Opening the URL directly, without a finished session, still redirects to the Learn Words setup page.
- AC-9 (long lists and narrow screens): **Given** a session of 20 words, some with long words or translations, **when** the page is viewed at a width of 320 px, **then** all 20 words can be reached by scrolling the page, long text wraps, the bar and percent of each word in progress stay visible, and the page does not scroll horizontally.
- AC-10 (accessibility and languages): **Given** the interface in Russian, Ukrainian or English, **when** the groups are shown, **then** each group has a level-2 heading and is a list. Each progress bar has an accessible name that includes its Croatian word, and exposes the same value as the visible percent. The learned state is conveyed by text, not only by colour. All new text, including the AC-6 message, is in the interface language, and its keys exist in all three locale files.

## Constraints
- **Implementation choice**: whether the API returns progress when a session is finished or the client requests it afterwards is for the plan to decide. The criteria apply to both.
- **Stale data**: the words held by the session page carry the progress from before the session, so their percents and learned state must not be displayed as results.
- **One definition**: the overall percent and the learned state follow the same rule as My Dictionary (`dictionary.service.ts`).
- **API compatibility**: response changes are additive, and clients that ignore the new data keep working. Shared types live in `@cro/shared`.
- **Performance**: reading progress for the session words must not take one database query per word.
- **`fetchMe` side effect**: the last step calls `fetchMe()`, which can unmount and remount the page through `AuthGuard`. The word list must survive this.
- **UI**: existing web components and colour tokens, readable in the light and dark themes. No new runtime dependencies.
- **Data**: no database schema change or migration is expected.
- **Documentation language**: task artifacts, code comments and PR text are in English.
- **Gates**: `npm run lint`, `npm run typecheck`, `npm run test` and `npm run build` pass.

**Assumptions** (defaults chosen for this spec; correct them at approval if they are wrong)
- The groups sit between the score card and the buttons, "Learned" first, and scroll with the page. Within a group, words keep the order in which they were chosen for the session.
- Learned words show the badge without "100%", as in My Dictionary.
- The bar stays visible on narrow screens, unlike in My Dictionary, because this page has no other columns competing for the space.
- If a word's progress changes elsewhere after the session, a reloaded or revisited results page may show either the result at the end of the session or the current progress.

## Affected areas
- **Web**: `apps/web/src/features/exercises/LearnWords/LearnWordsResultsPage.tsx` (has no tests today), `LearnWordsSessionPage.tsx` (data passed to the results page), and tests for both. Possibly `apps/web/src/api/dictionary.ts`.
- **Translations**: `apps/web/src/i18n/locales/{ru,uk,en}.json`, under `exercises.learnWords`.
- **API** (depending on the plan): `apps/api/src/modules/dictionary/` (`dictionary-practice.service.ts` or `dictionary.service.ts`, the controller, DTOs and specs).
- **Shared types** (depending on the plan): `packages/shared/src/types/index.ts`.
- **Docs**: `docs/exercises.md` (Learn Words), `docs/design-web.md` (section 3.12), `docs/user-stories.md` (US-4.5), and `apps/api/CLAUDE.md` if the API changes.

## Open questions
- None
