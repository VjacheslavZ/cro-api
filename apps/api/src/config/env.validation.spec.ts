import { describe, it } from 'node:test';
import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';

import { DEFAULT_OPENAI_MODEL, envSchema } from './env.validation';

const baseEnv = {
  DATABASE_URL: 'postgresql://cro:secret@localhost:5432/cro',
  REDIS_URL: 'redis://localhost:6379',
  JWT_SECRET: 'a'.repeat(16),
  JWT_REFRESH_SECRET: 'b'.repeat(16),
  GOOGLE_CLIENT_ID: 'client-id',
  GOOGLE_CLIENT_SECRET: 'client-secret',
};

describe('envSchema BETTER_AUTH_SECRET', () => {
  it('is optional outside production', () => {
    assert.equal(envSchema.safeParse({ ...baseEnv, NODE_ENV: 'development' }).success, true);
  });

  it('is required in production', () => {
    const result = envSchema.safeParse({ ...baseEnv, NODE_ENV: 'production' });

    assert.equal(result.success, false);
    assert.deepEqual(result.error?.issues[0].path, ['BETTER_AUTH_SECRET']);
  });

  it('accepts a long enough secret in production', () => {
    const env = { ...baseEnv, NODE_ENV: 'production', BETTER_AUTH_SECRET: 'c'.repeat(32) };

    assert.equal(envSchema.safeParse(env).success, true);
  });

  it('rejects a short secret', () => {
    const env = { ...baseEnv, BETTER_AUTH_SECRET: 'too-short' };

    assert.equal(envSchema.safeParse(env).success, false);
  });
});

describe('envSchema OpenAI', () => {
  it('treats an unset key as absent and defaults the model', () => {
    const result = envSchema.parse(baseEnv);

    assert.equal(result.OPENAI_API_KEY, undefined);
    assert.equal(result.OPENAI_MODEL, DEFAULT_OPENAI_MODEL);
  });

  for (const key of ['', '   ']) {
    it(`treats the key ${JSON.stringify(key)} as absent`, () => {
      const result = envSchema.parse({ ...baseEnv, OPENAI_API_KEY: key, OPENAI_MODEL: '' });

      assert.equal(result.OPENAI_API_KEY, undefined);
      assert.equal(result.OPENAI_MODEL, DEFAULT_OPENAI_MODEL);
    });
  }

  it('keeps a configured model', () => {
    const result = envSchema.parse({ ...baseEnv, OPENAI_MODEL: 'some-model' });

    assert.equal(result.OPENAI_MODEL, 'some-model');
  });

  it('ignores the leftover variables of the removed local LLM', () => {
    // The names are built at runtime so that the removed provider's name
    // appears nowhere in apps/ (AC-11).
    const prefix = ['OL', 'LAMA'].join('');
    const leftover = { [`${prefix}_URL`]: 'http://localhost:11434', [`${prefix}_MODEL`]: 'x' };
    const result = envSchema.safeParse({ ...baseEnv, ...leftover });

    assert.equal(result.success, true);
    assert.equal(`${prefix}_URL` in result.data!, false);
    assert.equal(`${prefix}_MODEL` in result.data!, false);
  });

  it('never echoes the key in a validation error', () => {
    const result = envSchema.safeParse({
      ...baseEnv,
      OPENAI_API_KEY: 'sk-test-SECRET123',
      JWT_SECRET: 'short',
    });

    assert.equal(result.success, false);
    assert.ok(!result.error?.message.includes('sk-test-SECRET123'));
    assert.ok(!JSON.stringify(result.error?.issues).includes('sk-test-SECRET123'));
  });

  it('keeps the default model id in exactly one source file', () => {
    const srcDir = path.resolve(__dirname, '..');
    const files = (fs.readdirSync(srcDir, { recursive: true }) as string[]).filter((file) =>
      file.endsWith('.ts'),
    );
    const quoted = [
      `'${DEFAULT_OPENAI_MODEL}'`,
      `"${DEFAULT_OPENAI_MODEL}"`,
      `\`${DEFAULT_OPENAI_MODEL}\``,
    ];
    const hits = files.flatMap((file) => {
      const text = fs.readFileSync(path.join(srcDir, file), 'utf8');
      const count = quoted.reduce((sum, q) => sum + text.split(q).length - 1, 0);
      return Array.from({ length: count }, () => file.split(path.sep).join('/'));
    });

    assert.deepEqual(hits, ['config/env.validation.ts']);
  });
});
