# cro-admin — React Admin Panel

English-only UI (no i18n). Vite + React + Material UI (MUI).

For exercise type definitions and domain models, see `packages/shared/CLAUDE.md`.

---

## Authentication

### Overview

The admin panel uses a separate email/password authentication system, independent of student OAuth. Admin credentials are stored in a dedicated `Admin` table (not the `User` table). There is no self-registration — new admin accounts can only be created by an already authenticated admin.

### Login flow

1. Admin enters email + password on the login page
2. `POST /admin/auth/login` → backend verifies credentials (bcrypt compare)
3. On success, backend returns JWT access + refresh tokens with `type: "admin"` claim
4. `AdminGuard` checks the `type: "admin"` claim on every protected admin endpoint
5. Refresh flow works identically to student auth (`POST /admin/auth/refresh`), with tokens stored in Redis

### Adding new admins

Authenticated admins can add new admin accounts via the "Add Admin" form in the admin panel:

- **Fields**: email, password, confirm password
- **Validation**: valid email format, password min 8 characters, passwords match
- **Endpoint**: `POST /admin/admins` (protected by `AdminGuard`)

### Default credentials

| Email            | Password   | Notes                                  |
| ---------------- | ---------- | -------------------------------------- |
| test@gmail.com   | zxcv1234   | Seeded via `prisma db seed`            |

The default admin account is created automatically when running the seed script. Change credentials in production.

### Security notes

- Passwords are hashed with **bcrypt** (cost factor 10) before storage
- `@nestjs/throttler` rate-limits login attempts to prevent brute force
- Refresh tokens are stored in **Redis** with 30-day TTL (same as student tokens)
- Admin JWTs include `type: "admin"` claim — `AdminGuard` rejects tokens without this claim

---

## Content Management UI

### Content structure

Admin manages content as flat **ExerciseTopic** entities. Each topic can have multiple exercise types enabled, and each exercise type has its own dedicated item table with type-specific fields.

### Topic management

- **List view**: table with columns — Name (RU), Name (HR), Name (UA), Name (EN), enabled exercise types (chip badges), `sortOrder`, `isActive` (Yes / No chip), edit/delete actions. Clicking a row navigates to the exercise items page for that topic.
- **Search**: the field above the table filters the rows while typing by any of the four names (see "Name search" below)
- **Create/Edit form**: `nameHr`, `nameRu`, `nameUk`, `nameEn`, `sortOrder` (number input), `isActive` (checkbox, default: true)
- **Delete**: block deletion if topic has any items (show error)

#### Name search (topic and collection lists)

- Client-side only: both endpoints return the full list. `filterBySearchText` (`src/shared/lib/`) ignores case and outer spaces, but not diacritics ("c" does not find "č"). The exercise item tabs use the same filter through `useExerciseSearch`.
- The search text lives in the page (`TopicsPage`, `DictionaryCollectionsPage`), not in the table, because the table unmounts when the tab changes. So it survives tab switches, deletes and saved edits, and is lost when the admin leaves the page.
- When no row matches, the table shows "No topics found" / "No collections found", and the field stays available.
- `ExerciseSearchField` uses its placeholder as the accessible name, so always pass a descriptive placeholder.

### Exercise items management

- **Route**: `/topics/:topicId/items` — tabbed interface with one tab per exercise type
- **Exercise type toggles**: switch controls at the top of the page to enable/disable each exercise type for the topic (maps to `ExerciseTopicType` records via `PATCH /admin/topics/:id/exercise-types`)
- **Tabs**: Type the Answer, Flashcards, Fill in the Blank, Build a Sentence — each tab shows a table of items with inline create/edit forms

#### Type the Answer items
- Fields: `baseForm`, `answer`, `translationRu`, `translationUk`, `translationEn`, `sortOrder`

#### Flashcard items
- Fields: `frontText`, `translationRu`, `translationUk`, `translationEn`, `sortOrder`

#### Fill in the Blank items
- Fields: `sentenceHr` (with `{{BLANK}}` placeholder), `blankAnswer`, `translationRu`, `translationUk`, `translationEn`, `sortOrder`

#### Build a Sentence items
- **Manual form** ("Add Item" / edit, `AddBuildSentenceItem`): Croatian sentence split into word slots on blur (duplicate check against the topic via `GET .../build-sentence-items/check`), RU/UK/EN auto-translation through `POST /admin/llm/generate` (`sentence_translation`), and per-word distractors with an LLM regenerate button. The old single-sentence "Generate with LLM" section and its editable format prompt (`bsa_fixed_prompt` in localStorage) were removed; the batch flow below replaces them (amount 1 covers one sentence).
- **Generate items** (`GenerateItems/GenerateItemsPanel`): a react-hook-form + zod form with `Prompt` (required, ≤2000 characters, remembered per topic in localStorage `bsa_prompt_<topicId>`), `Amount` (1–20, default 1) and `Dictionary Collections` (optional multi-select of `GET /admin/dictionary-collections` by `nameEn`, ≤10). Generate is disabled while the form is invalid or a request runs. It calls `POST /admin/topics/:id/build-sentence-items/generate`; each run replaces the preview, and a warning shows "Generated X of N: D duplicates, I invalid" when the API reports a shortfall.
- **Preview**: per example a checkbox (checked by default), the editable Croatian sentence (re-split on blur: unchanged words keep their distractors, changed words start with none), editable translations, the collection words used, per-word distractors (multi-select of `distractorOptions`, own words can be typed) and the Distractor Set name. "Regenerate" asks for one sentence with the current prompt and collections and the other examples' sentences as `excludeSentences`, and replaces only that example; when nothing comes back the example stays and a notice is shown.
- **Save selected** posts the checked examples to `POST /admin/topics/:id/build-sentence-items/batch` (one transaction). It is disabled, with the reason shown, when nothing is checked or a checked example is invalid (translations required, ≥1 word, exactly 5 distractors per word, none equal to the word, no repeats, no two checked examples with the same sentence). On success the panel stays open with its form values, the saved examples leave the preview (unchecked ones stay), a "Saved N items" message is shown and `['build-sentence-items', topicId]` is invalidated; on 409 the examples named by `duplicateIndexes` are marked as duplicates and nothing is saved. Errors (502, 503, …) show in an Alert and keep the form values and the preview.

### Dictionary collection management (admin)

- **Route**: `/dictionary-collections` — table with columns: Name (RU), Name (UA), Name (EN), description, word count, sortOrder, edit/delete actions
- **Search**: the field above the table filters the rows while typing by any of the three names, not by description (see "Name search" above)
- **Create/Edit form**: `name`, `description` (optional), `sortOrder`
- Admin-created collections have `isPublic: true` and are visible to all users as predefined collections

#### Word management (`/dictionary-collections/:collectionId/words`)

Clicking a collection opens its word list. An **Add Word** button toggles the inline `AddWordForm` above the table.

**`AddWordForm` behaviour**:
- Fields: `wordHr`, `sortOrder`, `translationRu`, `translationUk`, `translationEn`
- **AI auto-population**: after the admin stops typing in `wordHr` for 2 seconds, `GET /admin/dictionary-collections/ai-translation?word=X` is called. The response auto-fills all three translation fields via react-hook-form `setValue`. A `CircularProgress` spinner appears next to the translation fields while the request is in flight.
- **Label float fix**: translation fields use `InputLabelProps={{ shrink: !!value || undefined }}` so MUI labels float correctly after programmatic `setValue` (MUI doesn't detect value changes from `setValue` without this).
- **After submit**: the form stays visible and resets to blank create mode (all fields cleared). The parent remounts `AddWordForm` via a `key` increment on each successful mutation — this resets both form fields and the AI debounce timer.
- **Edit mode**: clicking a row's edit action pre-populates the form; on successful update the form resets back to create mode.
- **Prompt injection protection**: `word` is validated server-side with `@Matches(/^[\p{L}\-\s]+$/u)` + `@MaxLength(50)` — requests with special characters are rejected with 422 before reaching the LLM.

**CSV import** (`ImportWordsDialog`, opened by the **Import CSV** button in `WordsToolbar`):
- Code lives in `words/csv-import/`: pure parsing/validation in `csvImport.ts`; `useImportRows` (file → editable, validated rows) and `useWordsImport` (batched upload, progress, result); `ImportWordsDialog` only composes the step components (`CsvFormatHint`, `CsvFilePicker`, `ImportPreview` + `ImportPreviewTable`, `ImportProgressBar`, `ImportResultAlert`, `ImportDialogActions`).
- Columns in fixed order: `Hrvatski, Русский, Українська, English`. Header row optional (detected by first cell `Hrvatski`/`Croatian`/… or fourth cell `English`); extra columns ignored; blank lines dropped.
- Parsed in the browser (`csvImport.ts`): delimiter auto-detected (tab / `;` / `,`), RFC 4180 quoting, UTF-8 (BOM ok) or UTF-16 with BOM; any other encoding is rejected with a "save as CSV UTF-8" message. No file size limit on our side.
- Preview is an editable, paginated table (`ImportPreviewTable`). Each row is `ok`, `skip` (word already in the collection, or repeats an earlier line — exact match) or `error` (empty / too long, same limits as the API). Errors block the import; "Remove rows with errors" and "Show only rows with issues" help with big files.
- Import sends `ok` rows in sequential batches of 500 to `POST /admin/dictionary-collections/:id/words/import`, with a progress bar. A failed batch stops the run; already-sent batches stay, and re-importing skips them. Invalidates both collection query keys on settle.

---

## Feature Modules

All features live in `src/features/`:

| Folder | Manages |
|--------|---------|
| `auth/` | Login page, token storage, JWT refresh logic |
| `topics/` | Topic list (`TopicsPage`), create/edit form (`CreateTopicForm`), table (`TopicsTable`) |
| `exercise/` | Exercise item tabs per topic (Type the Answer, Flashcards, Fill in the Blank) |
| `admins/` | Admin user list, add-admin form |
| `dictionary-collections/` | Predefined dictionary collection CRUD + word management |
| `lessons/` | Lesson CRUD + lesson item management (`LessonsPage`, `LessonsTable`, `CreateLessonForm`) |

### Lessons management

- **Route**: `/lessons` — two-tab layout (list + create/edit), same pattern as Topics
- **Create/Edit form**: `title`, `description` (multiline), `sortOrder`, `isActive`
- **Items section** (edit mode only): list of current items with remove button; two `<Select>` dropdowns to add an Exercise Topic or Dictionary Collection; items are added one at a time via `POST /admin/lessons/:id/items`; populated by `GET /admin/topics` and `GET /admin/dictionary-collections`
- **API**: `GET|POST /admin/lessons`, `PATCH|DELETE /admin/lessons/:id`, `POST /admin/lessons/:id/items`, `DELETE /admin/lessons/:id/items/:itemId`

Shared components (RichTextEditor, etc.) live in `src/shared/components/`.

---

**Coding patterns** (forms, mutations, queries, query key conventions): see `.claude/skills/admin-form-query-patterns/SKILL.md` — auto-loads when editing `src/features/**` files.
