import { FactoryProvider } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import OpenAI from 'openai';

import { EnvConfig } from '../config/env.validation';

export const OPENAI_CLIENT = Symbol('OPENAI_CLIENT');

// Short timeout and a single retry: the student suggestion chip must not hang
// for minutes (worst case is about 2 × 15 s).
export const OPENAI_TIMEOUT_MS = 15_000;
export const OPENAI_MAX_RETRIES = 1;

export type OpenAiClient = Pick<OpenAI, 'responses'>;

/** Returns null when OPENAI_API_KEY is absent, so there is no client to call. */
export function createOpenAiClient(config: ConfigService<EnvConfig, true>): OpenAI | null {
  // ConfigService falls back to process.env for undefined values, so an empty
  // OPENAI_API_KEY="" comes back as '' and is trimmed here as well.
  const apiKey = config.get('OPENAI_API_KEY', { infer: true })?.trim();
  if (!apiKey) return null;

  return new OpenAI({ apiKey, timeout: OPENAI_TIMEOUT_MS, maxRetries: OPENAI_MAX_RETRIES });
}

export const openAiClientProvider: FactoryProvider<OpenAiClient | null> = {
  provide: OPENAI_CLIENT,
  useFactory: createOpenAiClient,
  inject: [ConfigService],
};
