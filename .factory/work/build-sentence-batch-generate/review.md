# Review: Admin: batch-generate Build a Sentence items with an LLM (amount, dictionary collections, distractor sets, duplicate check via tools, preview before saving)

Reviewed diff: `origin/staging...factory/build-sentence-batch-generate`

Reviewers: code (`factory:code-reviewer`), security (`factory:security-reviewer`). No Terraform files changed, so no infra review.

## Findings
<!-- One line per finding: severity, reviewer, location, problem, and what was done. -->
| # | Severity | Reviewer | Location | Finding | Resolution |
|---|---|---|---|---|---|
| 1 | minor | code | `apps/api/src/modules/content/content.service.ts:351-369` | The batch save checks duplicates and reads max `sortOrder` inside `$transaction`, but at READ COMMITTED with no lock. Two parallel saves for the same topic (two tabs or two admins) can both pass, leaving a duplicate sentence and repeated `sortOrder`. A double-click is covered because the button is disabled while saving. | open, for the PR reviewer. Follow-up: lock the topic (`SELECT … FOR UPDATE` or `pg_advisory_xact_lock`) or use Serializable and map the failure to 409. |
| 2 | minor | code | `apps/admin/src/features/exercise/BuildSentence/GenerateItems/PreviewExampleCard.tsx:139` | Changing distractors clears the 409 duplicate mark, but distractors are not part of the duplicate key. "Save selected" is re-enabled, and the next save gets the same 409. The server still blocks it. | open, for the PR reviewer. Follow-up: clear the mark only when the sentence changes. |
| 3 | minor | code | `apps/admin/src/features/exercise/BuildSentence/GenerateItems/GenerateItemsPanel.tsx:96` | Regenerate does not exclude the example's own current sentence, so the model may return the same sentence. This is within AC-7 as written. | open, for the PR reviewer. Follow-up: add the example's own sentence to `excludeSentences` (still at most 20). |
| 4 | minor | code | `apps/api/src/modules/content/build-sentence-generation.service.spec.ts:611, :630` | Two deadline tests use real timers with a 100 ms margin, which can fail on a loaded CI runner. | open, for the PR reviewer. Follow-up: widen the margin or use `mock.timers`. If CI fails here, fix this first. |
| 5 | minor | code | `apps/admin/src/features/exercise/BuildSentence/AddBuildSentenceItem/useLlmTranslation.ts:64,84-87,116` | `skipLlmRef` is dead code after `LLMPromptSection` was removed. The manual Add form works unchanged. | open, cosmetic. |
| 6 | minor | security | `apps/api/src/modules/content/dto/create-build-sentence-batch.dto.ts:64-92` | Batch DTO: no upper bound on `words` per item and no `MaxLength` on translations. An admin token can send very large bodies (up to the 10 MB limit), causing many nested creates in one transaction. Admin-only. | open, for the PR reviewer. Follow-up: `@ArrayMaxSize(~15)` on `words`, `@MaxLength(~500)` on translations, reject whitespace in `wordHr`. |
| 7 | minor | security | `apps/api/src/modules/content/build-sentence-generation.service.ts:206-219, 316-358` | The 3–10 word rule exists only in the prompt. Long model sentences mean more `distractor_words` calls. The cost is bounded by the 50 s deadline, concurrency 10 and per-call timeouts. | open, for the PR reviewer. Follow-up: drop sentences over about 12 words or with tokens over 50 characters, and cap distractor calls per request. |
| 8 | minor | security | `apps/api/src/modules/content/admin-content.controller.ts:207-210` | The 10/min throttle is keyed by IP, not by admin, and storage is in memory per task. Admins behind one NAT share the budget, and with several tasks the real limit is 10 × the task count. | open, accepted for the MVP. Optional: a `getTracker` keyed by admin id. |

No blocking or major findings, so none needed triage.

Also checked and clean:
- **AuthZ:** both routes sit behind the class-level `AdminGuard`. `topicId` goes through `ParseUUIDPipe`. `collectionIds` are loaded only with `isPublic: true`, so no private user collections or words reach prompts or responses.
- **Tool loop:** strict tools and a strict format; `function_call_output` items are sent with their `call_id`; at most 5 turns, the last with `tool_choice: 'none'`. Malformed tool arguments get `invalid_arguments`. The tool only reads an in-memory Set.
- **Secrets:** no key, prompt or upstream body in logs or responses (fixed messages).
- **Batch save:** whitelisted DTOs; `topicId` from the route; `sortOrder` set server-side; all-or-nothing.
- **Admin UI:** no `dangerouslySetInnerHTML`.
- **Dependencies:** no new ones.

## Spec compliance
| Criterion | Met | Evidence |
|---|---|---|
| AC-1 | yes | `build-sentence-generate.controller.spec.ts`: a looped `answers 400 <label> and does not call OpenAI` (prompt blank or 2001 characters; amount missing, "5", 1.5, 0 or 21; collectionIds not an array, non-UUID or 11; 21 or 301-character excludeSentences), plus 400 for a non-UUID topic, 404 for an unknown topic, 400 for an unknown or non-admin collection, and 401 without a token. The service spec checks the `isPublic: true` filter. |
| AC-2 | yes | `build-sentence-generation.service.spec.ts`: `returns tokenised items with positions and the requested count`, `asks for the final answer with the strict build_sentence_batch schema`, `answers 502 for a model answer <label>`. Controller spec: `answers 200 with the preview items`. `structured-output-formats.spec.ts` covers the strictness. |
| AC-3 | yes | Service spec: `resolves collection ids and names and accepts inflected forms`, `drops an item that breaks the rule and asks for it again`, `counts an item that is never fixed as invalid`, `sends a sample of 300 distinct words and rejects words outside it`. |
| AC-4 | yes | `build-sentence-distractors.spec.ts`. Service spec: `asks once per item for the words that need suggestions and fills them to 5`, `uses set words first and LLM words for the rest of a small set`, `makes exactly one distractor_words call for a word still short and returns it short`. |
| AC-5 | yes | Service spec: `reports topic items and excluded sentences as existing`, `stops a round after 5 model turns` (the 5th with `tool_choice: 'none'`). `llm.service.spec.ts`: `stops after MAX_TOOL_TURNS calls and disables tools on the last one`. |
| AC-6 | yes | Service spec: `keeps one copy of each unique sentence and asks only for the missing number` (3 → 2 → 1, shortfall arithmetic), `answers 200 with no items when every round returns duplicates`, `never returns a sentence equal to a topic item, an excluded one or another item`. |
| AC-7 | yes | `GenerateItemsPanel.test.tsx`: `replaces only that example and keeps the selection and other edits`, `leaves the example unchanged and shows a notice when nothing comes back`. `previewModel.test.ts`. |
| AC-8 | yes | `content.service.spec.ts` › `createBuildSentenceItemsBatch`: one transaction, sortOrder after max (or 0), 409 for existing and in-batch duplicates with no writes, 400 cases, 404. `build-sentence-batch.controller.spec.ts`: 201 without a key, looped 400s (including 4 and 6 distractors), 409 `duplicateIndexes`, 404, 401. For the race under parallel saves, see finding 1. |
| AC-9 | yes | `GenerateItemsForm.test.tsx`: fields and defaults, Generate disabled while invalid or pending, collections sent. `schema.test.ts`. `BuildSentenceTab.test.tsx`: the panel opens and there is no single-sentence generator. |
| AC-10 | yes | `GenerateItemsPanel.test.tsx`: fields, collection words and distractors render; the shortfall notice; re-split keeps the distractors of unchanged words; save disabled with a reason; saves only checked examples, then closes and refreshes; 409 marks duplicates. `schema.test.ts`, `previewModel.test.ts`. |
| AC-11 | yes | Service spec: `answers 503 without an API key and writes nothing`; looped 502 in round 1 with no key, Bearer, upstream message or prompt in the logs. Controller spec: 503 and 502 without leaking the key. Batch spec: 201 without a key. Panel error `it.each`. |
| AC-12 | yes | `llm.service.spec.ts`: `calls create with a single argument when no options are given`, `passes per-call options as SDK request options`; the existing generateJson, proxy and structured-output specs pass unchanged; all new tests mock `OPENAI_CLIENT` and `apiClient`. |

Notes for the PR reviewer:
- **Not yet checked against the real OpenAI API** (no key in the factory run). Before taking the PR out of draft, run the generate flow with a real key at amount = 1 and amount = 20. This confirms that `gpt-6-luna` accepts tools + `tool_choice: 'none'` + strict `text.format` together, and measures the latency against the 50 s deadline.
- **The ALB idle timeout of 60 s is assumed**, not confirmed. Check it with `aws elbv2 describe-load-balancer-attributes` (read-only). The limits are in `build-sentence-generation.limits.ts`.
- **The duplicate check now ignores trailing `.,!?;:` and extra spaces**, also in `GET .../build-sentence-items/check`. This is intended per AC-5.
- **New deep imports** `openai/internal/request-options` and `openai/lib/responses/ResponseInputItems` may break on an SDK upgrade.
- **Distractor-phase OpenAI failures do not fail the request.** Those words come back short and the preview marks them invalid. Only round-1 failures give 502.

## Fix iterations
0 of 2

Verdict: PASS
