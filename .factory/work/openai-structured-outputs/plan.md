# Plan: Replace Ollama with OpenAI using Structured Outputs; default to the cheapest model

Spec: `spec.md` (approved 2026-12-26)

## Approach
A new, small `LlmModule` in `apps/api/src/llm/` owns the only OpenAI code. It has two parts:

- `OPENAI_CLIENT`: a Nest factory provider. `createOpenAiClient(config)` returns `new OpenAI({ apiKey, timeout: OPENAI_TIMEOUT_MS, maxRetries: OPENAI_MAX_RETRIES })`, or `null` when the key is absent. In this design an absent key means `client === null`, so with no key there is no client to call.
- `LlmService.generateJson(prompt, format)`: the one place that calls `client.responses.create(...)`. It always uses the Responses API with `text.format = { type: "json_schema", name, schema, strict: true }`, the configured model from `ConfigService` (`OPENAI_MODEL`), `max_output_tokens` from the format, `reasoning: { effort: OPENAI_REASONING_EFFORT }`, and no sampling parameters. It sends the prompt as `input: [{ role: "user", content: prompt }]`. It throws one of only two error classes. `LlmNotConfiguredError` means there is no client. `LlmRequestError` (with a `reason`) covers SDK/network/HTTP errors, `status !== "completed"` (including `incomplete` / `max_output_tokens`), a missing `message` output item, a `refusal` content item, and `output_text` that is not a JSON object. On failure it logs one `warn` line built only from safe fields (format name, reason, HTTP status). It never logs the error object, its message or its headers. `warn` rather than `error` keeps OpenAI outages from tripping the `api-error-logs` CloudWatch alarm, which counts `ERROR`.

Each feature keeps its own schema next to its code as a `StructuredOutputFormat` constant (`{ name, schema, maxOutputTokens }`):
- `DictionaryService.getAiTranslation` / `getAiTranslationAdmin` (`apps/api/src/modules/dictionary/dictionary.service.ts`) replace the two `fetch` blocks with `this.llm.generateJson(...)` inside the existing `try/catch`. They keep the existing trim/filter normalisation (`toStringArray`, `toSentenceArray`, `str`), so they still return the same shape and still return empty values on any failure. `LlmService` replaces the `ConfigService` constructor parameter, whose only use was `OLLAMA_*`.
- `ContentService.llmGenerate` (`apps/api/src/modules/content/content.service.ts`) keeps the distractor-set shortcut first, now only for `schema === "distractor_words"`. It then calls `generateJson(dto.prompt, LLM_PROXY_FORMATS[dto.schema])` and returns `{ response: JSON.stringify(parsed) }`. Error mapping: `LlmNotConfiguredError` gives `ServiceUnavailableException('LLM is not configured')` (503) and `LlmRequestError` gives `BadGatewayException('LLM request failed')` (502). Both are `HttpException`s, so `SentryGlobalFilter` ignores them. The `process.env` reads and `InternalServerErrorException` go away. `LlmGenerateDto` becomes `prompt` (`@IsString`) + `schema` (`@IsIn(LLM_PROXY_SCHEMA_NAMES)`). The global `ValidationPipe({ whitelist: true })` in `apps/api/src/main.ts` already strips `model`/`options`.

Env (`apps/api/src/config/env.validation.ts`):
- `DEFAULT_OPENAI_MODEL = 'gpt-6-luna'` is exported here. It is the only occurrence of the id string in `apps/api/src`; tests import the constant.
- `OPENAI_API_KEY`: optional; an empty or whitespace-only value becomes `undefined`.
- `OPENAI_MODEL`: optional; empty becomes `DEFAULT_OPENAI_MODEL`.
- `OLLAMA_*` are removed. zod 4 `z.object` strips unknown keys, so leftover variables are dropped and do not fail validation.

Note: `@nestjs/config`'s `ConfigService.get` falls back to `process.env` when the validated value is `undefined`, so `OPENAI_API_KEY=""` would come back as `""`. For that reason `createOpenAiClient` also trims and treats an empty key as absent.

Decisions:
- **Model**: `gpt-6-luna` (per OpenAI docs verified by the coordinator: released 2026-09-22, $0.10/$0.50 per 1M tokens, Responses API).
- **Reasoning effort**: one constant, `OPENAI_REASONING_EFFORT = 'none'`. It is the cheapest and fastest setting, and it is enough for short translations and word lists. It also keeps reasoning tokens from using up `max_output_tokens`.
- **Timeout**: `OPENAI_TIMEOUT_MS = 15_000` with `OPENAI_MAX_RETRIES = 1`. Worst case is about 30 s, and the student chip cannot hang for minutes.
- **Output limits (`maxOutputTokens`)**: `ai_translation` 1500, `ai_translation_admin` 500, `sentence_translation` 800, `distractor_words` 300.
- **Module wiring**: `LlmModule` is not global. `ContentModule` and `DictionaryModule` import it explicitly.

Tests follow the existing `node:test` style (`mock.fn`, objects cast `as never`, see `dictionary.service.spec.ts` / `content.service.spec.ts`). Service tests build a real `LlmService` over a mocked client `{ responses: { create: mock.fn() } }`, so every assertion is about the actual OpenAI request. HTTP behaviour (201/400/502/503, whitelist) is tested in a new controller spec that starts a Nest app on port 0 and calls it with `fetch`. It uses the pattern from `apps/api/src/common/trust-load-balancer.spec.ts` and the real `AdminGuard` with a token signed by `JwtService`. Admin tests use Jest + RTL with `jest.mock('../../../api/client')`, as `AddWordForm.test.tsx` does. No test touches the network.

## Tasks
<!-- Ordered. Each task is small enough to finish and test on its own. -->
1. **Env: add OpenAI variables and the default-model constant**
   - Files: `apps/api/src/config/env.validation.ts`, `apps/api/src/config/env.validation.spec.ts`, `apps/api/.env.example`
   - Change:
     - Export `DEFAULT_OPENAI_MODEL = 'gpt-6-luna'`.
     - Add `OPENAI_API_KEY: z.string().optional().transform((v) => v?.trim() || undefined)` and `OPENAI_MODEL: z.string().optional().transform((v) => v?.trim() || DEFAULT_OPENAI_MODEL)`.
     - Keep `OLLAMA_*` for now: `DictionaryService` still reads them through typed `ConfigService`, and they are removed in Task 3.
     - `.env.example`: add an "OpenAI" block with `OPENAI_API_KEY=""` (optional; the AI features return empty / 503 without it) and a commented `# OPENAI_MODEL=""` (optional; defaults to the cheapest model, `DEFAULT_OPENAI_MODEL` in `env.validation.ts`). Write no model id in this file, so that the constant stays the only source.
   - Tests (new `describe('envSchema OpenAI')` in `env.validation.spec.ts`):
     - With neither variable set, and with `OPENAI_API_KEY: ''` and `'   '`: parse succeeds, `OPENAI_API_KEY === undefined`, and `OPENAI_MODEL === DEFAULT_OPENAI_MODEL`.
     - `OPENAI_MODEL: 'some-model'` gives `'some-model'`.
     - With `OPENAI_API_KEY: 'sk-test-SECRET123'` and an invalid `JWT_SECRET: 'short'`, `safeParse` fails and neither `result.error.message` nor `JSON.stringify(result.error.issues)` contains `sk-test-SECRET123`.
     - Single-source check: read every `*.ts` under `apps/api/src` (`fs.readdirSync(srcDir, { recursive: true })`) and count the quoted occurrences of the `DEFAULT_OPENAI_MODEL` value. Assert exactly 1, in `config/env.validation.ts`.
     - Covers AC-1 (all but the OLLAMA clause) and AC-10 (env part).

2. **Add the `openai` SDK and `LlmModule` (client provider + `LlmService`)**
   - Files: `apps/api/package.json`, `package-lock.json`, new `apps/api/src/llm/openai-client.provider.ts`, new `apps/api/src/llm/llm.errors.ts`, new `apps/api/src/llm/llm.service.ts`, new `apps/api/src/llm/llm.module.ts`, new `apps/api/src/llm/openai-client.provider.spec.ts`, new `apps/api/src/llm/llm.service.spec.ts`
   - Change:
     - Dependency: `npm install openai -w cro-api`. No `npm audit fix`. Check that the lockfile diff only adds `openai` and its own dependencies.
     - `openai-client.provider.ts`:
       - Exports `OPENAI_CLIENT` (injection token), `OPENAI_TIMEOUT_MS = 15_000`, `OPENAI_MAX_RETRIES = 1`, and the type `OpenAiClient = Pick<OpenAI, 'responses'>`.
       - Exports `createOpenAiClient(config: ConfigService<EnvConfig, true>): OpenAiClient | null`: it trims `OPENAI_API_KEY` and returns `null` if the result is empty.
       - Exports `openAiClientProvider` (`useFactory`, `inject: [ConfigService]`).
     - `llm.errors.ts`: `LlmNotConfiguredError` and `LlmRequestError(reason: 'api_error' | 'incomplete' | 'not_completed' | 'no_output' | 'refusal' | 'invalid_json', status?: number)`. Messages are fixed strings and never include upstream text.
     - `llm.service.ts`:
       - `StructuredOutputFormat` interface and `OPENAI_REASONING_EFFORT = 'none'`.
       - `@Injectable() LlmService` with constructor `(@Inject(OPENAI_CLIENT) client: OpenAiClient | null, config: ConfigService<EnvConfig, true>)`, an `isConfigured` getter, and `generateJson(prompt, format): Promise<unknown>`. Request and failure handling are as described in the Approach.
       - Private `logFailure(format, error)`, using `new Logger(LlmService.name)`. It reads `status` only from `OpenAI.APIError` instances.
     - `llm.module.ts`: `imports: [ConfigModule]`, `providers: [openAiClientProvider, LlmService]`, `exports: [LlmService]`.
   - Tests:
     - `openai-client.provider.spec.ts`:
       - `null` for an undefined, `''` or `'  '` key.
       - With `'sk-test-x'`, returns a client whose `timeout === OPENAI_TIMEOUT_MS` (≤ 30000) and `maxRetries === OPENAI_MAX_RETRIES`. If the installed SDK makes these private, export and assert the options object instead. Constructing the client makes no request.
     - `llm.service.spec.ts`, with a mocked client:
       - (a) A successful `output_text` gives the parsed object. The request args have exactly the keys `model, input, max_output_tokens, reasoning, text`; `model` comes from the config mock (`'test-model'`); `text.format` deep-equals `{ type: 'json_schema', name, schema, strict: true }`; there is no `temperature`/`top_p`.
       - (b) A `null` client rejects with `LlmNotConfiguredError`.
       - (c) Each of the following rejects with `LlmRequestError`: `create` throws (generic `Error`, and an `OpenAI.APIError`-like 401/429/500, and a timeout error); `status: 'incomplete'` with `incomplete_details.reason: 'max_output_tokens'`; a refusal content item; `output_text: 'not json'`; no message item.
       - (d) The log spy test (`mock.method(Logger.prototype, 'warn')`, plus `error` and `log`): when `create` throws an error whose message contains `sk-test-SECRET123` and whose `headers` has `authorization: 'Bearer sk-test-SECRET123'`, no logged argument (JSON-stringified) contains `sk-test-SECRET123` or `Bearer`.
     - Covers AC-4 (failure classification, no client without key), AC-8 (error classes behind 502/503) and AC-10 (logging).

3. **Dictionary: move both AI translation methods to `LlmService`; remove `OLLAMA_*`**
   - Files: new `apps/api/src/modules/dictionary/ai-translation.formats.ts`, `apps/api/src/modules/dictionary/dictionary.service.ts`, `apps/api/src/modules/dictionary/dictionary.module.ts`, `apps/api/src/modules/dictionary/dictionary.service.spec.ts`, `apps/api/src/config/env.validation.ts`, `apps/api/src/config/env.validation.spec.ts`, new `apps/api/src/llm/structured-output-formats.spec.ts`
   - Change:
     - `ai-translation.formats.ts` exports two formats:
       - `AI_TRANSLATION_FORMAT` (`name: 'ai_translation'`): `translations` is an array of strings; `sentences` is an array of objects `{ hr, translation }`, both strings, both required, `additionalProperties: false`. The root requires both properties and also has `additionalProperties: false`.
       - `AI_TRANSLATION_ADMIN_FORMAT` (`name: 'ai_translation_admin'`): exactly `translationRu`, `translationUk`, `translationEn` as strings, all required, `additionalProperties: false`.
     - `DictionaryService`:
       - The constructor becomes `(prisma, llm: LlmService, reviewService)`, replacing `ConfigService` in the same position.
       - In the prompts, drop only the "Respond with a JSON object… / Do not add… keys" lines. The translation task text stays unchanged.
       - Replace each `fetch` block with `generateJson` in the existing `try/catch`, keep the normalisation helpers, and return empty values in `catch`.
     - `DictionaryModule` imports `LlmModule`.
     - Env: remove `OLLAMA_URL`/`OLLAMA_MODEL` from `envSchema`.
   - Tests:
     - `dictionary.service.spec.ts`:
       - Replace `createMockConfigService` (`OLLAMA_*` values) with `createMockOpenAi()` and build `new LlmService(client, configMock)`.
       - New `describe('getAiTranslation')`:
         - (AC-2) The client returns the spec's JSON as `output_text`. `create` is called exactly once with `model === 'test-model'` and `text.format.strict === true`, and the `schema` deep-equals `AI_TRANSLATION_FORMAT.schema`. That schema requires `['translations','sentences']`, its `sentences.items.required` is `['hr','translation']`, and every object has `additionalProperties: false`. The result deep-equals `{ translations: ['kuća','house'], sentences: [{ hr: 'Ovo je kuća.', translation: 'This is a house.' }] }`.
         - (AC-4) A `null` client gives `{ translations: [], sentences: [] }` and does not throw. A table-driven test covers: throws `Error('network')`, an `APIError` with 401, 429 and 500, a timeout, a refusal, `'not json'`, and `incomplete`/`max_output_tokens`. Each gives the same empty value.
         - (AC-10) The `Logger.prototype.warn` spy shows no `sk-test-SECRET123`.
       - New `describe('getAiTranslationAdmin')`:
         - (AC-3) The spec's JSON gives `{ translationRu: 'дом', translationUk: 'будинок', translationEn: 'house' }`. The schema properties keys and `required` both deep-equal `['translationRu','translationUk','translationEn']`, and `additionalProperties` is `false`.
         - (AC-4) A `null` client and a throwing client both give empty strings.
     - `env.validation.spec.ts`: with `OLLAMA_URL: 'http://localhost:11434'` and `OLLAMA_MODEL: 'x'` in the input, parse succeeds and the result has neither key (AC-1).
     - `structured-output-formats.spec.ts`: a recursive check over each format in `AI_TRANSLATION_FORMAT` / `AI_TRANSLATION_ADMIN_FORMAT`. Every object node has `additionalProperties: false` and `required` equal to `Object.keys(properties)`. Every `name` matches `/^[a-zA-Z0-9_-]{1,64}$/`. `maxOutputTokens` is a positive integer.
     - Covers AC-1, AC-2, AC-3, AC-4 and AC-10.

4. **Admin LLM proxy: `prompt` + `schema` DTO, fixed server schemas, 502/503 mapping**
   - Files: new `apps/api/src/modules/content/llm-proxy.formats.ts`, `apps/api/src/modules/content/dto/llm-generate.dto.ts`, `apps/api/src/modules/content/content.service.ts`, `apps/api/src/modules/content/admin-content.controller.ts`, `apps/api/src/modules/content/content.module.ts`, `apps/api/src/modules/content/content.service.spec.ts`, new `apps/api/src/modules/content/admin-content.controller.spec.ts`, `apps/api/src/llm/structured-output-formats.spec.ts`
   - Change:
     - `llm-proxy.formats.ts` exports:
       - `LLM_PROXY_SCHEMA_NAMES = ['sentence_translation', 'distractor_words'] as const` and the type `LlmProxySchemaName`.
       - `LLM_PROXY_FORMATS: Record<LlmProxySchemaName, StructuredOutputFormat>`. `sentence_translation` has the string properties `sentence`, `translationRu`, `translationUk`, `translationEn`, all required. `distractor_words` has `words`, an array of strings, required. Both have `additionalProperties: false`, and each format's `name` equals its key.
     - DTO: `@ApiProperty() @IsString() prompt: string` and `@ApiProperty({ enum: LLM_PROXY_SCHEMA_NAMES }) @IsIn(LLM_PROXY_SCHEMA_NAMES) schema: LlmProxySchemaName`. `model` and `options` are deleted.
     - `ContentService`:
       - The constructor becomes `(prisma, cache, llm: LlmService)`.
       - `llmGenerate` runs the shortcut only when `dto.schema === 'distractor_words'`, using the same regex and the same `shuffleArray`, before any key check.
       - After that it calls `generateJson(dto.prompt, LLM_PROXY_FORMATS[dto.schema])` and maps errors as in the Approach.
       - Remove `InternalServerErrorException` and both `process.env` reads.
     - Controller: summary `'Generate JSON with OpenAI Structured Outputs for a fixed schema (sentence_translation | distractor_words)'`, plus `@ApiBadGatewayResponse` and `@ApiServiceUnavailableResponse`. `@UseGuards(AdminGuard)` stays unchanged.
     - `ContentModule` imports `LlmModule`.
   - Tests:
     - `content.service.spec.ts`: update the constructor; replace the three `fetch`-based `llmGenerate` tests with:
       - (AC-6) A set with `['Ja','Ti','On','Ona','Mi','Vi','Oni']` and prompt `String: "ja"\n\n<rules>` with `schema: 'distractor_words'`: the result has ≤ 5 words, none equal to `ja` case-insensitively, and `create` is not called. The same holds with a `null` client.
       - (AC-6) No matching set: `create` is called once with `text.format.name === 'distractor_words'` and the schema `LLM_PROXY_FORMATS.distractor_words.schema`, and the response is `JSON.stringify({ words: [...] })`.
       - The shortcut is not applied for `schema: 'sentence_translation'` even when the prompt starts with `String: "ja"`: OpenAI is called.
       - (AC-8) `mock.method(global, 'fetch')` that throws, with no-key and failure cases: `fetch` call count is 0 (no Ollama request).
     - `admin-content.controller.spec.ts`:
       - Setup: a Nest testing module with `AdminContentController`, the real `ContentService` and `LlmService`, mocked `PrismaService` / `ContentCacheService`, `OPENAI_CLIENT` set per test (mock or `null`), a `ConfigService` mock (`JWT_SECRET`, `OPENAI_MODEL: 'test-model'`), `JwtService`, and `app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }))`. The app listens on port 0, and requests carry a `Bearer` token signed with `{ type: 'admin' }`.
       - (AC-5) `sentence_translation` with a mocked JSON answer: 201, the body has exactly the key `response`, and `JSON.parse(response)` has exactly `sentence, translationRu, translationUk, translationEn`. `create` args have `input[0].content === prompt` (unchanged), `model === 'test-model'`, and the strict `sentence_translation` schema.
       - (AC-7) Each of these gives 400 with `create` not called: a missing `schema`, `schema: 'free_text'`, a missing `prompt`, and `prompt: 42`.
       - (AC-7) A body with `options: { repeat_penalty: 1.2 }` and `model: 'gpt-4o'` gives 201. `create` args keys are exactly `model, input, max_output_tokens, reasoning, text`, with `model === 'test-model'` and no `repeat_penalty`/`top_p`/`temperature` anywhere in `JSON.stringify(args)`.
       - (AC-6) Distractor shortcut over HTTP with a `null` client: 201.
       - (AC-8) A `null` client with `sentence_translation` gives 503, and the message contains `not configured`. The client throwing an error with `sk-test-SECRET123` in its message gives 502; so do a refusal, `'not json'` and `incomplete`. No response text contains `sk-test-SECRET123`.
       - (AC-10) The `Logger.prototype` spies show no `sk-test-SECRET123` or `Bearer` during the 502 case.
       - Without a token: 401 (the guard is still in place).
     - `structured-output-formats.spec.ts`: add both `LLM_PROXY_FORMATS` entries to the recursive strictness check.
     - Covers AC-5, AC-6, AC-7, AC-8 and AC-10.

5. **Admin panel: send `schema`, drop `options`/`model`**
   - Files: `apps/admin/src/features/exercise/BuildSentence/LLMPromptSection.tsx`, `apps/admin/src/features/exercise/BuildSentence/AddBuildSentenceItem/useLlmTranslation.ts`, `apps/admin/src/features/exercise/BuildSentence/AddBuildSentenceItem/useDistractorRegen.ts`, new `apps/admin/src/features/exercise/BuildSentence/LLMPromptSection.test.tsx`, new `apps/admin/src/features/exercise/BuildSentence/AddBuildSentenceItem/useLlmTranslation.test.ts`, new `apps/admin/src/features/exercise/BuildSentence/AddBuildSentenceItem/useDistractorRegen.test.ts`
   - Change:
     - Request bodies become `{ prompt, schema: 'sentence_translation' }` for the first two files and `{ prompt, schema: 'distractor_words' }` for the third. Delete the `options` lines, including the commented one in `useDistractorRegen.ts`.
     - Parsing and error handling stay unchanged.
   - Tests (Jest + RTL, `jest.mock` of `api/client`):
     - `LLMPromptSection`:
       - Type a prompt and click "Generate sentence". `post` is called with `'/admin/llm/generate'` and a body whose keys are exactly `['prompt','schema']`, with `schema === 'sentence_translation'`. `onGenerate` receives the parsed sentence and translations.
       - When `post` rejects with `Error('Request failed with status code 502')` and again with `…503`, the error `Alert` shows and the button is enabled again.
     - `useLlmTranslation` (`renderHook`, `debouncedSentence: 'Ja idem kući'`): the body keys are `['prompt','schema']` with `sentence_translation`, and `setValue` is called with the three translations. When `post` rejects (502), `isLlmLoading` goes back to `false` and nothing throws.
     - `useDistractorRegen` (`renderHook`, `act(() => handleRegenerate(0, 'ja'))`): the body keys are `['prompt','schema']` with `distractor_words`, the prompt starts with `String: "ja"`, and `setValue('words.0.distractors', …)` is called. When `post` rejects (503), `regeneratingPositions` is empty afterwards and nothing throws.
     - Covers AC-9.

6. **Remove the remaining Ollama references; docs; final check**
   - Files: `apps/e2e/tests/admin-golden-path.spec.ts` (comment, lines 12-16), `docs/design-web.md` (line ~853), `docs/plan-test-coverage-plan.md` (line ~117), `apps/api/CLAUDE.md`
   - Change:
     - Reword the e2e comment and the coverage-plan line to "a live OpenAI-backed service (`OPENAI_API_KEY` in `apps/api/.env`)".
     - `design-web.md`: the chip "calls `GET /dictionary/ai-translation`, which uses OpenAI Structured Outputs (default model in `DEFAULT_OPENAI_MODEL`, overridable with `OPENAI_MODEL`); absent if `OPENAI_API_KEY` is not set, the call fails, or the word is invalid".
     - `apps/api/CLAUDE.md`: add a short "LLM (OpenAI)" note under Dictionary design notes or Critical Files. It covers: `src/llm/` with `LlmService`; strict schemas only; `OPENAI_API_KEY` optional (dictionary returns empty values, the proxy answers 503); `OPENAI_MODEL` defaults to `DEFAULT_OPENAI_MODEL`; `POST /admin/llm/generate` body `{ prompt, schema: sentence_translation | distractor_words }`.
     - Do not edit the root `CLAUDE.md`: it has local uncommitted changes and no Ollama mention.
   - Tests:
     - Run `rg -i ollama apps docs AGENTS.md --glob '**/CLAUDE.md' --glob '!**/node_modules/**' --glob '!**/dist/**'` and also `rg -i ollama -g 'CLAUDE.md' .`. Both must return no matches.
     - Check that `apps/api/package.json` has `openai` in `dependencies` and that `apps/api/.env.example` has `OPENAI_API_KEY`/`OPENAI_MODEL`.
     - Run `npm run lint`, `npm run typecheck`, `npm test` and `npm run build` with `OPENAI_API_KEY` unset.
     - Covers AC-11.

## Acceptance criteria coverage
| Criterion | Task(s) | Test |
|---|---|---|
| AC-1 | 1, 3 | `apps/api/src/config/env.validation.spec.ts`. Covers: key unset, `''` or whitespace gives `undefined`; the default model equals `DEFAULT_OPENAI_MODEL`; `OPENAI_MODEL=some-model` is respected; leftover `OLLAMA_*` input parses and is absent from the result; the default-model literal appears exactly once in `apps/api/src`. |
| AC-2 | 3 | `apps/api/src/modules/dictionary/dictionary.service.spec.ts` › `getAiTranslation`. Asserts exactly one `responses.create` call with the configured model and a strict schema (`translations` and `sentences` required, `hr`/`translation` required, `additionalProperties: false`), and a trimmed, filtered result equal to the spec's expected value. Also `apps/api/src/llm/structured-output-formats.spec.ts` (recursive strictness check). |
| AC-3 | 3 | `dictionary.service.spec.ts` › `getAiTranslationAdmin`. Asserts the schema has exactly the properties and `required` `translationRu`/`translationUk`/`translationEn`, `additionalProperties: false`, and the trimmed result. |
| AC-4 | 2, 3 | `apps/api/src/llm/openai-client.provider.spec.ts`: no client exists without a key. `apps/api/src/llm/llm.service.spec.ts`: throw, 401/429/5xx, timeout, refusal, invalid JSON and incomplete all become `LlmRequestError`. `dictionary.service.spec.ts`: both methods return the exact empty values and do not throw, with a `null` client and in every failure case. |
| AC-5 | 4 | `apps/api/src/modules/content/admin-content.controller.spec.ts`. Asserts 201, a `{ response }` body whose parsed keys are exactly the four, and a request with the prompt unchanged, the configured model and the strict `sentence_translation` schema. |
| AC-6 | 4 | `apps/api/src/modules/content/content.service.spec.ts` › `llmGenerate`: shortcut gives ≤ 5 words without `ja`, the client is not called, also with a `null` client; with no matching set the client is called with the strict `distractor_words` schema. `admin-content.controller.spec.ts`: shortcut over HTTP with no key gives 201. |
| AC-7 | 4 | `admin-content.controller.spec.ts`: a missing or invalid `schema` and a missing or non-string `prompt` give 400 with no client call; legacy `model`/`options` give 201, with request keys exactly `model,input,max_output_tokens,reasoning,text`, the configured model and no sampling fields. |
| AC-8 | 2, 4 | `admin-content.controller.spec.ts`: no key gives 503 with "not configured"; throw, refusal, invalid JSON and incomplete give 502; no response contains the key. `content.service.spec.ts`: the `global.fetch` spy is never called (no Ollama). |
| AC-9 | 5 | `apps/admin/src/features/exercise/BuildSentence/LLMPromptSection.test.tsx`, `.../AddBuildSentenceItem/useLlmTranslation.test.ts`, `.../AddBuildSentenceItem/useDistractorRegen.test.ts`. Assert the body keys are exactly `prompt`,`schema` with the right schema value, parsing works, and on 502/503 the `Alert` shows or loading stops without a throw. |
| AC-10 | 1, 2, 3, 4 | `env.validation.spec.ts`: env error text has no key. `llm.service.spec.ts`, `dictionary.service.spec.ts` and `admin-content.controller.spec.ts`: `Logger.prototype` spies show no `sk-test-SECRET123` or `Bearer` on failure. |
| AC-11 | 6 (all) | Final check in task 6: `rg -i ollama` over `apps/` (excluding `node_modules`), `docs/`, `AGENTS.md` and the `CLAUDE.md` files is empty; `openai` is in `apps/api/package.json`; `.env.example` has both vars; the four gates (`npm run lint`, `npm run typecheck`, `npm test`, `npm run build`) pass with no `OPENAI_API_KEY` and no network. |

## Risks and rollback
- **Model capability is not fully confirmed.** The coordinator verified `gpt-6-luna` as a model id, its price and Responses API support, but did not find an explicit statement that it supports Structured Outputs with strict JSON schemas. Before Task 1 is committed, the implementer confirms this on https://developers.openai.com/api/docs/models/gpt-6-luna. If it is unsupported, stop and ask the user; the fallback is `gpt-5-nano`, a one-line change of `DEFAULT_OPENAI_MODEL`. `OPENAI_MODEL` overrides at runtime either way.
- **`reasoning.effort: 'none'`.** Per the coordinator's docs check, GPT-6 Luna accepts it. If the installed SDK's types or a model set via `OPENAI_MODEL` reject it (for example a model without reasoning support, or with no `none` level), change the single `OPENAI_REASONING_EFFORT` constant (`'low'`), or omit `reasoning` for that model as a follow-up. The default path is not blocked.
- **Incomplete outputs.** Reasoning tokens count against `max_output_tokens`. With effort `none` the chosen limits (300–1500) leave headroom; an incomplete answer is treated as a failure (empty values or 502), never as a partial answer.
- **`ConfigService` falls back to `process.env`.** An empty `OPENAI_API_KEY=""` returns `""` rather than `undefined`. `createOpenAiClient` trims and treats empty as absent, and the provider spec covers it.
- **Contract change for old admin builds.** An old admin build sends no `schema`, so it now gets 400 from `POST /admin/llm/generate`. Only the three Build a Sentence LLM helpers are affected, and the item form keeps working by hand. Deploy the API and the admin from the same merge to keep this window short. The ECS API deploys through CodeBuild on push to `main`; the admin has its own deploy.
- **Production stays in degraded mode** (empty AI suggestions, 503 on the admin proxy) until a key is added. Follow-up, outside this task: store `OPENAI_API_KEY` in the `cro/prod/api` Secrets Manager secret first, then add the `secrets` reference to `infra/ecs/task-definition.json`. A reference to a missing JSON key stops the ECS task from starting. Cost exposure is bounded by `max_output_tokens`, the existing global rate limit (`RateLimitModule`), and the student input validation (`GetAiTranslationQueryDto`).
- **Latency.** Worst case for the student chip is about 15 s × 2 attempts. That is acceptable under the spec, and the web chip simply does not appear.
- **Lockfile.** `npm install openai -w cro-api` must change only the `openai` entries; review the `package-lock.json` diff before committing. Per the repo notes, never run `npm audit fix`.
- **No infrastructure, Prisma or data changes.** Nothing is created, changed, replaced or destroyed in `infra/` or the database. Rollback is reverting the PR; the old Ollama code needs no data migration.

## Out of scope
- Adding `OPENAI_API_KEY` to production (Secrets Manager + `infra/ecs/task-definition.json`). This is the follow-up above.
- Rewording the admin's stored or default prompts (`DEFAULT_FIXED_PROMPT`, `DEFAULT_REGEN_PROMPT`, the localStorage copies), which still ask for "valid JSON". They are harmless with strict schemas.
- Capping `distractor_words` to 5 server-side with `maxItems`. The admin already slices to 5.
- Caching LLM answers, per-call model choice, cost dashboards, streaming, other providers.
- Sentry for web/admin (a separate observability follow-up).
