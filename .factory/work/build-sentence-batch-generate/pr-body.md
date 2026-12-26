## Summary
Admins could generate Build a Sentence items only one at a time, with a free-form prompt, no duplicate check during generation and distractors added by hand per word. This PR adds a batch **Generate items** flow on the Build a Sentence tab. The admin enters a prompt, an amount (1–20) and optional Dictionary Collections, and gets an editable preview of up to `amount` new sentences:
- each sentence has RU/UK/EN translations and **exactly 5 distractors per word**, Distractor Set words first and LLM suggestions for the rest;
- duplicates are checked twice: by a DB-backed OpenAI function tool (`check_sentence_exists`) during generation, and by the server afterwards.

The admin saves the checked examples in one transaction. This flow replaces the single-sentence `LLMPromptSection`; the manual Add/Edit form stays.

New endpoints (admin only):
- `POST /admin/topics/:topicId/build-sentence-items/generate`: preview only, nothing saved, own throttle of 10 requests a minute.
- `POST /admin/topics/:topicId/build-sentence-items/batch`: all-or-nothing save; 409 with `duplicateIndexes`.

## Acceptance criteria
- [x] AC-1: The generate endpoint rejects invalid input with 400, an unknown topic with 404 and no token with 401, all without calling OpenAI (`build-sentence-generate.controller.spec.ts`, `build-sentence-generation.service.spec.ts`)
- [x] AC-2: The 200 response is `{ requested, items, shortfall }` from a strict `build_sentence_batch` schema, tokenised like the manual form; a malformed answer gives 502 (`build-sentence-generation.service.spec.ts`, `structured-output-formats.spec.ts`)
- [x] AC-3: Every item uses at least one word from the selected collections (any inflection); `wordHr` must come from a sample of at most 300 words and `usedAs` must be a word of the sentence (`build-sentence-generation.service.spec.ts`)
- [x] AC-4: Distractors come from the Distractor Set first, the LLM fills up to exactly 5, never the word itself and never repeated (`build-sentence-distractors.spec.ts`, `build-sentence-generation.service.spec.ts`)
- [x] AC-5: The `check_sentence_exists` tool uses the shared duplicate rule plus `excludeSentences`; a round has at most 5 model turns, the last with `tool_choice: 'none'` (`build-sentence-generation.service.spec.ts`, `llm.service.spec.ts`)
- [x] AC-6: The server re-checks the answer, including duplicates within the batch, for at most 2 extra rounds; a shortfall gives 200 with counts (`build-sentence-generation.service.spec.ts`)
- [x] AC-7: Regenerate replaces only one example, with `amount: 1` and the other preview sentences excluded (`GenerateItemsPanel.test.tsx`, `previewModel.test.ts`)
- [x] AC-8: Batch save is all-or-nothing, with `sortOrder` continuing after the topic's maximum; 400, 409 (`duplicateIndexes`) and 404; the cache is invalidated (`content.service.spec.ts`, `build-sentence-batch.controller.spec.ts`)
- [x] AC-9: The Generate form (Prompt, Amount, Collections) is validated with zod; Generate is disabled while the form is invalid or a request runs (`GenerateItemsForm.test.tsx`, `schema.test.ts`, `BuildSentenceTab.test.tsx`)
- [x] AC-10: The preview is editable, with checkboxes, collection words, distractor multi-selects and a shortfall notice; Save is blocked with a reason while invalid; 409 marks duplicates (`GenerateItemsPanel.test.tsx`, `schema.test.ts`)
- [x] AC-11: 503 without `OPENAI_API_KEY`, 502 when OpenAI fails; no key, prompt or upstream body in the logs; batch save works without a key (service, controller and panel tests)
- [x] AC-12: Existing `generateJson` callers are unchanged; new tools and formats are strict; all tests mock OpenAI and `apiClient` (`llm.service.spec.ts`, `structured-output-formats.spec.ts`)

## How it was built
- Spec and plan approved by the user; full text in `.factory/work/build-sentence-batch-generate/`.
- Gates: lint=pass, typecheck=pass, test=pass (api 509/509, admin 142/142, web 130/130), build=pass, all run without `OPENAI_API_KEY`.
- Review: 8 findings, 0 blocking, 0 major. The minor ones are open for the PR reviewer, see `.factory/work/build-sentence-batch-generate/review.md`:
  - the batch duplicate check can be raced by two parallel saves (no lock);
  - changing a distractor clears the 409 mark;
  - Regenerate does not exclude the example's own sentence;
  - two deadline tests use real timers with a 100 ms margin, which may flake on CI;
  - `skipLlmRef` in `useLlmTranslation` is dead code;
  - the batch DTO has no `words` or translation length caps;
  - there is no server-side cap on sentence length;
  - the throttle is keyed by IP and kept in memory.

## Infrastructure impact
None. No Prisma schema change, no migration and no `infra/` change.

Before taking this PR out of draft:
- **Not checked against the real OpenAI API yet** (the factory run had no key). Run the generate flow with a real key at amount = 1 and amount = 20. This confirms that `gpt-6-luna` accepts tools + `tool_choice: 'none'` + a strict `text.format` together, and measures the latency against the 50 s deadline.
- **The production ALB idle timeout is assumed to be the AWS default of 60 s.** Confirm it with a read-only `aws elbv2 describe-load-balancer-attributes --load-balancer-arn <cro-alb arn>`. The limits are in `apps/api/src/modules/content/build-sentence-generation.limits.ts`.
- **The duplicate check now ignores trailing `.,!?;:` and extra spaces**, also in `GET .../build-sentence-items/check`. This is intended per the spec.

## Reviewer checklist
- [ ] The change matches the approved spec
- [ ] Nothing in "Infrastructure impact" surprises you

🤖 Generated with [Claude Code](https://claude.com/claude-code)
