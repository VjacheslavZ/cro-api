import { describe, it } from 'node:test';
import * as assert from 'node:assert/strict';

import { LLM_PROXY_FORMATS } from '../modules/content/llm-proxy.formats';
import {
  AI_TRANSLATION_ADMIN_FORMAT,
  AI_TRANSLATION_FORMAT,
} from '../modules/dictionary/ai-translation.formats';
import { StructuredOutputFormat } from './llm.service';

const FORMATS: StructuredOutputFormat[] = [
  AI_TRANSLATION_FORMAT,
  AI_TRANSLATION_ADMIN_FORMAT,
  ...Object.values(LLM_PROXY_FORMATS),
];

// OpenAI strict mode: every object lists all its properties in `required`
// and forbids additional properties.
function assertStrict(node: unknown, path: string): void {
  if (Array.isArray(node)) {
    node.forEach((item, index) => assertStrict(item, `${path}[${index}]`));
    return;
  }
  if (typeof node !== 'object' || node === null) return;

  const record = node as Record<string, unknown>;
  if (record.type === 'object') {
    const properties = record.properties as Record<string, unknown> | undefined;
    assert.ok(properties, `${path} has properties`);
    assert.equal(record.additionalProperties, false, `${path}.additionalProperties`);
    assert.deepEqual(record.required, Object.keys(properties), `${path}.required`);
  }
  for (const [key, value] of Object.entries(record)) assertStrict(value, `${path}.${key}`);
}

describe('Structured Outputs formats', () => {
  it('names each admin proxy format after its key', () => {
    for (const [key, format] of Object.entries(LLM_PROXY_FORMATS)) assert.equal(format.name, key);
  });

  for (const format of FORMATS) {
    it(`${format.name} is a strict schema`, () => {
      assert.match(format.name, /^[a-zA-Z0-9_-]{1,64}$/);
      assert.ok(Number.isInteger(format.maxOutputTokens) && format.maxOutputTokens > 0);
      assert.equal(format.schema.type, 'object');
      assertStrict(format.schema, format.name);
    });
  }
});
