# Review: Replace Ollama with OpenAI using Structured Outputs; default to the cheapest model

Reviewed diff: `origin/staging...factory/openai-structured-outputs`

Reviewers: code (`factory:code-reviewer`), security (`factory:security-reviewer`). No Terraform files changed, so no infra review.

## Findings
<!-- One line per finding: severity, reviewer, location, problem, and what was done. -->
| # | Severity | Reviewer | Location | Finding | Resolution |
|---|---|---|---|---|---|
| 1 | minor | code | `apps/api/src/llm/llm.service.ts:22` | `reasoning: { effort: 'none' }` is sent for every model. An `OPENAI_MODEL` override that does not accept `none` (for example `gpt-5-nano`, the fallback named in the spec, or a model without reasoning such as `gpt-4o-mini`) gets HTTP 400 on every call. The dictionary then quietly returns empty values and the proxy returns 502. | open, for the PR reviewer. The plan accepts this as a risk; the effort is one constant. Follow-up: make it configurable, or note it in `.env.example`. |
| 2 | minor | code | `apps/api/src/modules/dictionary/dictionary.service.spec.ts` (`getAiTranslationAdmin`) | The admin dictionary translation is tested only with a `null` client and a throw. The `LLM_FAILURES` table (refusal, invalid JSON, incomplete, 401/429, timeout) runs only for `getAiTranslation`. The behaviour is correct today. | open, for the PR reviewer. Follow-up: run `LLM_FAILURES` against `getAiTranslationAdmin` as well. |
| 3 | minor | code | `package-lock.json` (`undici`, `ws`) | `dev: true` changed to `devOptional: true, peer: true` (optional peers of `openai`). `npm ci --omit=dev` keeps them, so the production image grows slightly. Versions are unchanged. | open, no action needed. Mention it in the PR description. |
| 4 | minor | security | `apps/api/src/modules/dictionary/dictionary.controller.ts:142` | `GET /dictionary/ai-translation` has only the global limit of 100 requests a minute per IP, and no cache. A logged-in user can make about 100 paid OpenAI calls a minute. The cost per call is bounded by the cheap model, the 50-character input and `max_output_tokens`. | open, for the PR reviewer. Follow-up: a per-route `@Throttle`, a cache keyed by (word, language), and a spend limit on the OpenAI project. |
| 5 | minor | security | `apps/api/src/modules/content/dto/llm-generate.dto.ts:8` | `prompt` has no `@MaxLength`. The only bound is the 10 MB body limit, so an admin or a stolen admin token can send very large prompts and pay for the input tokens. The route stays behind `AdminGuard`. | open, for the PR reviewer. Follow-up: `@MaxLength` (about 4000) and `@IsNotEmpty()`. |
| 6 | minor | security | `apps/api/src/llm/openai-client.provider.ts:12` | Worst case is 2 attempts × 15 s, and the retry is billed again on 429 and 5xx. This is acceptable and documented. | open, no change needed. |

No blocking or major findings, so none needed triage.

Also checked and clean (security): the key is never logged, returned, put in error messages or sent to Sentry. Errors are fixed-string `HttpException`s. The admin proxy stays behind `AdminGuard`, with a `schema` enum and the old `model`/`options` stripped. Student input is validated, and the output is used only as structured data. `.env.example` and the tests contain no real secrets, and `openai@7.82.1` comes from the official registry.

## Spec compliance
| Criterion | Met | Evidence |
|---|---|---|
| AC-1 | yes | `apps/api/src/config/env.validation.spec.ts`: an unset, `''` or whitespace key gives `undefined` and the default model; `OPENAI_MODEL=some-model` is kept; leftover legacy variables parse and are absent from the result; a source scan finds the model id exactly once (`env.validation.ts:4`). |
| AC-2 | yes | `dictionary.service.spec.ts` › getAiTranslation: one `responses.create` call with the configured model and a strict schema deep-equal to `AI_TRANSLATION_FORMAT`; the trimmed, filtered result equals the spec's value. `structured-output-formats.spec.ts` checks strictness recursively. |
| AC-3 | yes | `dictionary.service.spec.ts` › getAiTranslationAdmin: the schema's properties and `required` equal the three fields, `additionalProperties: false`, and the result is trimmed. |
| AC-4 | yes | `openai-client.provider.spec.ts` (no client without a key), `llm.service.spec.ts` (every failure becomes `LlmRequestError`), `dictionary.service.spec.ts` (`null` client and the `LLM_FAILURES` table give empty values). For the admin variant, see finding 2. |
| AC-5 | yes | `admin-content.controller.spec.ts`: 201, `{ response }` whose parsed value has the four keys, the prompt reaches OpenAI unchanged, the configured model, and the strict `sentence_translation` format. |
| AC-6 | yes | `content.service.spec.ts` › llmGenerate: the shortcut returns at most 5 words, none equal to `ja`, with no OpenAI call, also with a `null` client; with no match, OpenAI gets the strict `distractor_words` schema. The controller spec covers the shortcut over HTTP with no key (201). |
| AC-7 | yes | `admin-content.controller.spec.ts`: a missing or unknown schema and a missing or numeric prompt give 400 with no call; legacy `model`/`options` give 201, the request keys are exactly `input, max_output_tokens, model, reasoning, text`, and no sampling fields are sent. |
| AC-8 | yes | `admin-content.controller.spec.ts`: no key gives 503 "not configured"; an API error, refusal, invalid JSON or incomplete output gives 502; the key is in neither the response nor the logs. `content.service.spec.ts`: the `fetch` spy is never called. |
| AC-9 | yes | `LLMPromptSection.test.tsx`, `useLlmTranslation.test.ts`, `useDistractorRegen.test.ts`: body keys are exactly `prompt` and `schema` with the right value; parsing is unchanged; on 502/503 the Alert shows or the loading state clears. |
| AC-10 | yes | `llm.service.spec.ts`, `dictionary.service.spec.ts` and `admin-content.controller.spec.ts` spy on the Logger methods and find neither `sk-test-SECRET123` nor `Bearer`; `env.validation.spec.ts` checks a validation error does not echo the key. |
| AC-11 | yes | No `ollama` matches outside `node_modules`/`.factory`; `.env.example` documents `OPENAI_API_KEY` and `OPENAI_MODEL`; `apps/api/package.json` has `openai ^7.82.1`; gates are green with no key (`lint=pass typecheck=pass test=pass build=pass`). |

Notes for the PR reviewer:
- The plan's risk item is still open: strict Structured Outputs support for `gpt-6-luna` is not confirmed on OpenAI's own model page (the model id, its pricing, Responses API support and `reasoning.effort: none` are confirmed). Check this before enabling a production key.
- Production runs without AI features (empty suggestions, 503 on the proxy) until `OPENAI_API_KEY` is added. Add it to the Secrets Manager secret first, then to `infra/ecs/task-definition.json`.
- Old admin builds that send no `schema` get 400 from `POST /admin/llm/generate`. Deploy the API and the admin from the same merge.

## Fix iterations
0 of 2

Verdict: PASS
