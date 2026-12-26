## Summary
The API's LLM features (the student AI translation chip, admin auto-translation of dictionary words, and the admin Build a Sentence helpers) called a local Ollama instance, which does not exist in production, and used plain JSON mode with no guarantee about the response shape. This PR switches every LLM call to the OpenAI Responses API through the official `openai` SDK, using Structured Outputs with strict JSON schemas. The default model is `gpt-6-luna`, the cheapest, set in one constant and overridable with `OPENAI_MODEL`. Ollama is removed completely, and without `OPENAI_API_KEY` the API still starts and the AI features return the same empty or error results they return today when the LLM fails.

## Acceptance criteria
- [x] AC-1: The API starts without `OPENAI_API_KEY`. `OPENAI_MODEL` falls back to the single `DEFAULT_OPENAI_MODEL` constant, and leftover `OLLAMA_*` values are ignored (`env.validation.spec.ts`)
- [x] AC-2: `GET /dictionary/ai-translation` uses a strict `translations` / `sentences` schema and keeps its response shape (`dictionary.service.spec.ts` › getAiTranslation)
- [x] AC-3: The admin dictionary translation uses a strict `translationRu` / `translationUk` / `translationEn` schema (`dictionary.service.spec.ts` › getAiTranslationAdmin)
- [x] AC-4: Both dictionary endpoints return 200 with empty values when there is no key or the call fails, refuses, returns invalid JSON or is cut off (`llm.service.spec.ts`, `openai-client.provider.spec.ts`, `dictionary.service.spec.ts`)
- [x] AC-5: `POST /admin/llm/generate` with `schema: "sentence_translation"` keeps the `{ response: string }` contract and sends the prompt unchanged (`admin-content.controller.spec.ts`)
- [x] AC-6: The distractor-set shortcut still answers without OpenAI, even with no key; otherwise the request uses the strict `distractor_words` schema (`content.service.spec.ts`, `admin-content.controller.spec.ts`)
- [x] AC-7: A missing or unknown schema, or a missing `prompt`, gets 400; old `model`/`options` fields are ignored and no sampling parameters are sent (`admin-content.controller.spec.ts`)
- [x] AC-8: The admin proxy returns 503 without a key and 502 when OpenAI fails; the key is never in a response (`admin-content.controller.spec.ts`)
- [x] AC-9: The admin Build a Sentence screens send `sentence_translation` / `distractor_words` and handle errors as before (`LLMPromptSection.test.tsx`, `useLlmTranslation.test.ts`, `useDistractorRegen.test.ts`)
- [x] AC-10: The API key and the Authorization header never appear in logs or env validation errors (`llm.service.spec.ts`, `dictionary.service.spec.ts`, `admin-content.controller.spec.ts`, `env.validation.spec.ts`)
- [x] AC-11: No Ollama references remain; `.env.example` documents `OPENAI_API_KEY` / `OPENAI_MODEL`; `openai` is added to `apps/api`; gates pass without a key (search + gates)

## How it was built
- Spec and plan approved by the user; full text in `.factory/work/openai-structured-outputs/`.
- Gates: lint=pass, typecheck=pass, test=pass (api 377/377, admin 101/101), build=pass, all run with no `OPENAI_API_KEY`.
- Review: 6 findings, 0 blocking, 0 major. 6 minor findings are left open for the PR reviewer, see `.factory/work/openai-structured-outputs/review.md`:
  - `reasoning.effort: 'none'` is hard-coded, so an `OPENAI_MODEL` override that doesn't accept it (for example `gpt-5-nano`) fails every call.
  - `getAiTranslationAdmin` isn't run against the full `LLM_FAILURES` test table.
  - There's no per-route throttle or cache on `GET /dictionary/ai-translation`, so cost is limited only by the global rate limit.
  - `prompt` in the admin proxy DTO has no `@MaxLength`.
  - `undici`/`ws` lockfile entries changed to `devOptional`/`peer` (versions unchanged). They are now kept by `npm ci --omit=dev`.
  - Worst-case latency is 2 × 15 s.

## Infrastructure impact
No changes to `infra/`, Prisma or the database.

Deploy notes:
- **Production runs without AI features** (empty suggestions, 503 on the admin proxy) until a key is added. Follow-up: store `OPENAI_API_KEY` in the `cro/prod/api` Secrets Manager secret **first**, then add the `secrets` reference to `infra/ecs/task-definition.json`. A reference to a missing key stops the ECS task from starting.
- **Model support not confirmed:** strict Structured Outputs support for `gpt-6-luna` is not confirmed on OpenAI's model page yet; the model id, its pricing and `reasoning.effort: none` are. Check this before adding the production key.
- **Old admin builds get 400:** they send no `schema`, so `POST /admin/llm/generate` rejects their Build a Sentence AI helpers. Deploy the API and the admin from the same merge.

## Reviewer checklist
- [ ] The change matches the approved spec
- [ ] Nothing in "Infrastructure impact" surprises you

🤖 Generated with [Claude Code](https://claude.com/claude-code)
