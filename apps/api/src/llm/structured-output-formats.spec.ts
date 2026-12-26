import { describe, it } from 'node:test';
import * as assert from 'node:assert/strict';

import {
  BUILD_SENTENCE_BATCH_FORMAT,
  BUILD_SENTENCE_DISTRACTORS_FORMAT,
  CHECK_SENTENCE_EXISTS_PARAMETERS,
  batchMaxOutputTokens,
  buildSentenceInstructions,
} from '../modules/content/build-sentence-generation.formats';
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
  BUILD_SENTENCE_BATCH_FORMAT,
  BUILD_SENTENCE_DISTRACTORS_FORMAT,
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

  it('check_sentence_exists has strict function parameters', () => {
    assert.equal(CHECK_SENTENCE_EXISTS_PARAMETERS.type, 'object');
    assertStrict(CHECK_SENTENCE_EXISTS_PARAMETERS, 'check_sentence_exists');
  });

  it('raises the batch token limit per requested sentence up to 5000', () => {
    assert.equal(batchMaxOutputTokens(1), 800);
    assert.equal(batchMaxOutputTokens(20), 4600);
    assert.equal(batchMaxOutputTokens(100), 5000);
  });

  it('keeps the server rules, vocabulary and avoid list in the instructions', () => {
    const text = buildSentenceInstructions({
      missing: 3,
      avoid: ['Ja sam student'],
      vocabulary: ['kuća', 'pas'],
    });
    assert.match(text, /exactly 3 item/);
    assert.match(text, /check_sentence_exists/);
    assert.match(text, /kuća, pas/);
    assert.match(text, /- Ja sam student/);
    assert.match(
      buildSentenceInstructions({ missing: 1, avoid: [], vocabulary: [] }),
      /collectionWords is always an empty array/,
    );
  });
});
