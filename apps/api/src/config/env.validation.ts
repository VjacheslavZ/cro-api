import { z } from 'zod';

// The cheapest OpenAI model; OPENAI_MODEL overrides it. Keep the id only here.
export const DEFAULT_OPENAI_MODEL = 'gpt-6-luna';

export const envSchema = z
  .object({
    DATABASE_URL: z.string().url(),
    REDIS_URL: z.string().url(),
    JWT_SECRET: z.string().min(16),
    JWT_REFRESH_SECRET: z.string().min(16),
    BETTER_AUTH_SECRET: z.string().min(32).optional(),
    JWT_ACCESS_EXPIRY_SECONDS: z.coerce.number().default(900),
    JWT_REFRESH_EXPIRY_SECONDS: z.coerce.number().default(2592000),
    GOOGLE_CLIENT_ID: z.string().min(1),
    GOOGLE_CLIENT_SECRET: z.string().min(1),
    API_URL: z.string().url().default('http://localhost:3000'),
    WEB_URL: z.string().url().default('http://localhost:5173'),
    ADMIN_URL: z.string().url().default('http://localhost:5174'),
    // Grafana of the otel-lgtm container from docker-compose.yml.
    GRAFANA_URL: z.string().url().default('http://localhost:3001'),
    // Sentry is read before Nest starts (src/instrumentation.ts); validated
    // here so that a mistyped DSN stops the API instead of silently losing errors.
    SENTRY_DSN: z.string().url().optional().or(z.literal('')),
    PORT: z.coerce.number().default(3000),
    NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
    OLLAMA_URL: z.string().url().default('http://localhost:11434'),
    OLLAMA_MODEL: z.string().default('translategemma:12b'),
    // Optional: without a key the AI features return empty values (dictionary)
    // or 503 (admin LLM proxy).
    OPENAI_API_KEY: z
      .string()
      .optional()
      .transform((v) => v?.trim() || undefined),
    OPENAI_MODEL: z
      .string()
      .optional()
      .transform((v) => v?.trim() || DEFAULT_OPENAI_MODEL),
  })
  .superRefine((env, ctx) => {
    // better-auth reads this variable itself and refuses to start in production without it.
    if (env.NODE_ENV === 'production' && !env.BETTER_AUTH_SECRET) {
      ctx.addIssue({
        code: 'custom',
        path: ['BETTER_AUTH_SECRET'],
        message: 'Required in production: it signs user sessions',
      });
    }
  });

export type EnvConfig = z.infer<typeof envSchema>;
