import { Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import OpenAI from 'openai';
import type { RequestOptions } from 'openai/internal/request-options';
import { toResponseInputItems } from 'openai/lib/responses/ResponseInputItems';
import type { ReasoningEffort } from 'openai/resources/shared';
import type {
  FunctionTool,
  Response,
  ResponseFunctionToolCall,
  ResponseInputItem,
} from 'openai/resources/responses/responses';

import { EnvConfig } from '../config/env.validation';
import { LlmNotConfiguredError, LlmRequestError } from './llm.errors';
import { OPENAI_CLIENT, OpenAiClient } from './openai-client.provider';

/** A strict JSON schema for OpenAI Structured Outputs. */
export interface StructuredOutputFormat {
  /** Schema name sent to OpenAI: letters, digits, `_` and `-`, at most 64 characters. */
  name: string;
  /** Every object lists all its properties in `required` and has `additionalProperties: false`. */
  schema: Record<string, unknown>;
  maxOutputTokens: number;
}

/**
 * Per-call limits. Only the callers that pass them change the client defaults
 * of `openai-client.provider.ts` (15 s timeout, 1 retry).
 */
export interface LlmCallOptions {
  /** Request timeout in milliseconds. */
  timeoutMs?: number;
  /** Retries of a failed request; 0 disables retries. */
  maxRetries?: number;
  /** Aborts the request, for example at a request deadline. */
  signal?: AbortSignal;
}

/** A function tool the model may call; `parameters` is a strict JSON schema. */
export interface LlmFunctionTool {
  name: string;
  description: string;
  /** Every object lists all its properties in `required` and has `additionalProperties: false`. */
  parameters: Record<string, unknown>;
  /** Gets the parsed arguments; its result is sent back as JSON. Errors are re-thrown unchanged. */
  handler(args: Record<string, unknown>): Promise<unknown>;
}

/** Parameters of `LlmService.generateJsonWithTools`. */
export interface GenerateJsonWithToolsParams {
  /** Server-owned rules, sent as the top-level `instructions`. */
  instructions: string;
  /** The user's text, sent as the only `user` message. */
  prompt: string;
  /** The strict schema of the final answer. */
  format: StructuredOutputFormat;
  tools: LlmFunctionTool[];
  /** Model turns at most; the last one is sent with tools disabled. Defaults to MAX_TOOL_TURNS. */
  maxTurns?: number;
  options?: LlmCallOptions;
}

/** Model turns per tool conversation; the last turn has `tool_choice: 'none'`. */
export const MAX_TOOL_TURNS = 5;

const INVALID_ARGUMENTS = { error: 'invalid_arguments' };

// Cheapest and fastest setting; it also keeps reasoning tokens from using up
// max_output_tokens.
export const OPENAI_REASONING_EFFORT: ReasoningEffort = 'none';

@Injectable()
export class LlmService {
  private readonly logger = new Logger(LlmService.name);

  constructor(
    @Inject(OPENAI_CLIENT) private readonly client: OpenAiClient | null,
    private readonly config: ConfigService<EnvConfig, true>,
  ) {}

  get isConfigured(): boolean {
    return this.client !== null;
  }

  /**
   * Sends the prompt with a strict JSON schema and returns the parsed object.
   * Throws only LlmNotConfiguredError or LlmRequestError.
   * @param prompt - The user message
   * @param format - The strict schema of the answer
   * @param options - Optional per-call timeout, retries and abort signal; without
   *   them `responses.create` gets one argument and the client defaults apply
   * @returns The parsed JSON object
   */
  async generateJson(
    prompt: string,
    format: StructuredOutputFormat,
    options?: LlmCallOptions,
  ): Promise<unknown> {
    if (!this.client) throw new LlmNotConfiguredError();

    try {
      const body = {
        model: this.config.get('OPENAI_MODEL', { infer: true }),
        input: [{ role: 'user' as const, content: prompt }],
        max_output_tokens: format.maxOutputTokens,
        reasoning: { effort: OPENAI_REASONING_EFFORT },
        text: {
          format: {
            type: 'json_schema' as const,
            name: format.name,
            schema: format.schema,
            strict: true,
          },
        },
      };
      const response = options
        ? await this.client.responses.create(body, toRequestOptions(options))
        : await this.client.responses.create(body);
      return parseStructuredOutput(response);
    } catch (error) {
      throw this.toFailure(format, error);
    }
  }

  /**
   * Runs a bounded Responses API function-calling conversation and returns the
   * parsed final answer. Each turn sends the strict tools and the strict
   * `text.format`; the model's function calls are answered with the handlers'
   * results. The last of `maxTurns` turns has `tool_choice: 'none'`, so the
   * model has to answer. Bad arguments or an unknown tool give the model
   * `{"error":"invalid_arguments"}`. Throws LlmNotConfiguredError, LlmRequestError
   * (also when the last turn still calls tools) or a handler's own error.
   * @param params - Instructions, prompt, format, tools, turn limit and call options
   * @returns The parsed JSON object of the final answer
   */
  async generateJsonWithTools(params: GenerateJsonWithToolsParams): Promise<unknown> {
    if (!this.client) throw new LlmNotConfiguredError();
    const { instructions, prompt, format, tools, options } = params;
    const maxTurns = Math.max(1, params.maxTurns ?? MAX_TOOL_TURNS);
    const toolDefinitions: FunctionTool[] = tools.map((tool) => ({
      type: 'function',
      name: tool.name,
      description: tool.description,
      parameters: tool.parameters,
      strict: true,
    }));
    const input: ResponseInputItem[] = [{ role: 'user', content: prompt }];

    for (let turn = 1; turn <= maxTurns; turn++) {
      const lastTurn = turn === maxTurns;
      let calls: ResponseFunctionToolCall[];
      try {
        const body = {
          model: this.config.get('OPENAI_MODEL', { infer: true }),
          instructions,
          input: [...input],
          tools: toolDefinitions,
          tool_choice: lastTurn ? ('none' as const) : ('auto' as const),
          max_output_tokens: format.maxOutputTokens,
          reasoning: { effort: OPENAI_REASONING_EFFORT },
          text: {
            format: {
              type: 'json_schema' as const,
              name: format.name,
              schema: format.schema,
              strict: true,
            },
          },
        };
        const response = options
          ? await this.client.responses.create(body, toRequestOptions(options))
          : await this.client.responses.create(body);

        calls = response.output.filter(
          (item): item is ResponseFunctionToolCall => item.type === 'function_call',
        );
        if (calls.length === 0) return parseStructuredOutput(response);
        if (response.status !== 'completed') {
          throw new LlmRequestError(
            response.status === 'incomplete' ? 'incomplete' : 'not_completed',
          );
        }
        if (lastTurn) throw new LlmRequestError('no_output');
        input.push(...toResponseInputItems(response.output));
      } catch (error) {
        throw this.toFailure(format, error);
      }

      // Outside the try: a handler error (for example Prisma) is not an
      // OpenAI failure and must not turn into a 502.
      for (const call of calls) {
        const result = await runTool(tools, call);
        input.push({
          type: 'function_call_output',
          call_id: call.call_id,
          output: JSON.stringify(result),
        });
      }
    }
    // Unreachable: the last turn either returns or throws.
    throw this.toFailure(format, new LlmRequestError('no_output'));
  }

  private toFailure(format: StructuredOutputFormat, error: unknown): LlmRequestError {
    const failure =
      error instanceof LlmRequestError
        ? error
        : new LlmRequestError(
            'api_error',
            error instanceof OpenAI.APIError ? error.status : undefined,
          );
    this.logFailure(format, failure);
    return failure;
  }

  // Built only from safe fields: the upstream error, its message and headers
  // may contain the API key. `warn`, not `error`: the api-error-logs alarm
  // counts ERROR lines, and an OpenAI outage is not an API bug.
  private logFailure(format: StructuredOutputFormat, failure: LlmRequestError): void {
    const status = failure.status === undefined ? '' : ` (HTTP ${failure.status})`;
    this.logger.warn(`OpenAI request for ${format.name} failed: ${failure.reason}${status}`);
  }
}

function toRequestOptions(options: LlmCallOptions): RequestOptions {
  const requestOptions: RequestOptions = {};
  if (options.timeoutMs !== undefined) requestOptions.timeout = options.timeoutMs;
  if (options.maxRetries !== undefined) requestOptions.maxRetries = options.maxRetries;
  if (options.signal !== undefined) requestOptions.signal = options.signal;
  return requestOptions;
}

async function runTool(tools: LlmFunctionTool[], call: ResponseFunctionToolCall): Promise<unknown> {
  const tool = tools.find((candidate) => candidate.name === call.name);
  if (!tool) return INVALID_ARGUMENTS;
  let args: unknown;
  try {
    args = JSON.parse(call.arguments);
  } catch {
    return INVALID_ARGUMENTS;
  }
  if (typeof args !== 'object' || args === null || Array.isArray(args)) return INVALID_ARGUMENTS;
  return tool.handler(args as Record<string, unknown>);
}

function parseStructuredOutput(response: Response): Record<string, unknown> {
  if (response.status === 'incomplete') throw new LlmRequestError('incomplete');
  if (response.status !== 'completed') throw new LlmRequestError('not_completed');

  const message = response.output.find((item) => item.type === 'message');
  if (!message) throw new LlmRequestError('no_output');
  if (message.content.some((part) => part.type === 'refusal')) {
    throw new LlmRequestError('refusal');
  }

  const text = message.content
    .map((part) => (part.type === 'output_text' ? part.text : ''))
    .join('');
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new LlmRequestError('invalid_json');
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new LlmRequestError('invalid_json');
  }
  return parsed as Record<string, unknown>;
}
