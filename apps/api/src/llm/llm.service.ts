import { Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import OpenAI from 'openai';
import type { ReasoningEffort } from 'openai/resources/shared';
import type { Response } from 'openai/resources/responses/responses';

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
   */
  async generateJson(prompt: string, format: StructuredOutputFormat): Promise<unknown> {
    if (!this.client) throw new LlmNotConfiguredError();

    try {
      const response = await this.client.responses.create({
        model: this.config.get('OPENAI_MODEL', { infer: true }),
        input: [{ role: 'user', content: prompt }],
        max_output_tokens: format.maxOutputTokens,
        reasoning: { effort: OPENAI_REASONING_EFFORT },
        text: {
          format: { type: 'json_schema', name: format.name, schema: format.schema, strict: true },
        },
      });
      return parseStructuredOutput(response);
    } catch (error) {
      const failure =
        error instanceof LlmRequestError
          ? error
          : new LlmRequestError(
              'api_error',
              error instanceof OpenAI.APIError ? error.status : undefined,
            );
      this.logFailure(format, failure);
      throw failure;
    }
  }

  // Built only from safe fields: the upstream error, its message and headers
  // may contain the API key. `warn`, not `error`: the api-error-logs alarm
  // counts ERROR lines, and an OpenAI outage is not an API bug.
  private logFailure(format: StructuredOutputFormat, failure: LlmRequestError): void {
    const status = failure.status === undefined ? '' : ` (HTTP ${failure.status})`;
    this.logger.warn(`OpenAI request for ${format.name} failed: ${failure.reason}${status}`);
  }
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
