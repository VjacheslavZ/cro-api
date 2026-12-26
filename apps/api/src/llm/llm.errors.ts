/** OPENAI_API_KEY is not set, so there is no OpenAI client. */
export class LlmNotConfiguredError extends Error {
  constructor() {
    super('LLM is not configured');
    this.name = 'LlmNotConfiguredError';
  }
}

export type LlmFailureReason =
  'api_error' | 'incomplete' | 'not_completed' | 'no_output' | 'refusal' | 'invalid_json';

/**
 * The OpenAI request failed or gave no usable structured output. The message
 * is a fixed string and never contains upstream text, which may echo the key.
 */
export class LlmRequestError extends Error {
  constructor(
    readonly reason: LlmFailureReason,
    readonly status?: number,
  ) {
    super(`LLM request failed: ${reason}`);
    this.name = 'LlmRequestError';
  }
}
