import { describe, it, afterEach, mock } from 'node:test';
import * as assert from 'node:assert/strict';

import { Logger } from '@nestjs/common';
import OpenAI from 'openai';

import { LlmService } from '../../llm/llm.service';
import { ContentService } from './content.service';
import { BuildSentenceGenerationService } from './build-sentence-generation.service';
import { BUILD_SENTENCE_BATCH_FORMAT } from './build-sentence-generation.formats';
import {
  BuildSentenceGenerationLimits,
  DEFAULT_BUILD_SENTENCE_GENERATION_LIMITS,
} from './build-sentence-generation.limits';
import { buildSentenceKey } from './build-sentence-text';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type MockFn = ReturnType<typeof mock.fn<any>>;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Body = Record<string, any>;
type Options = { timeout?: number; maxRetries?: number; signal?: AbortSignal } | undefined;
type Handler = (body: Body, options: Options) => unknown;

const TOPIC_ID = '11111111-1111-4111-8111-111111111111';
const COLLECTION_ID = '22222222-2222-4222-8222-222222222222';
const SECRET_KEY = 'sk-test-SECRET123';
const PROMPT = 'PROMPT-SECRET-TEXT: sentences with biti';

const TOPIC = {
  id: TOPIC_ID,
  nameHr: 'Present glagola biti',
  nameRu: 'r',
  nameUk: 'u',
  nameEn: 'e',
  sortOrder: 0,
  isActive: true,
  rulesHtml: null,
  topicTypes: [],
};

const EXISTING = [
  {
    id: 'bs1',
    words: [{ wordHr: 'Ja' }, { wordHr: 'sam' }, { wordHr: 'student' }],
  },
];

interface Collection {
  id: string;
  nameEn: string;
  isPublic: boolean;
  predefinedWords: { wordHr: string }[];
}

function message(content: unknown[]) {
  return { type: 'message', role: 'assistant', status: 'completed', content };
}

function completed(text: string) {
  return {
    status: 'completed',
    output_text: text,
    output: [message([{ type: 'output_text', text }])],
  };
}

function item(sentenceHr: string, collectionWords: { wordHr: string; usedAs: string }[] = []) {
  return {
    sentenceHr,
    translationRu: `ru ${sentenceHr}`,
    translationUk: `uk ${sentenceHr}`,
    translationEn: `en ${sentenceHr}`,
    collectionWords,
  };
}

function batch(...items: ReturnType<typeof item>[]) {
  return completed(JSON.stringify({ items }));
}

function toolTurn(...calls: [string, string][]) {
  return {
    status: 'completed',
    output_text: '',
    output: calls.map(([callId, sentence]) => ({
      type: 'function_call',
      id: `fc_${callId}`,
      call_id: callId,
      name: 'check_sentence_exists',
      arguments: JSON.stringify({ sentence }),
    })),
  };
}

function isBatchCall(body: Body) {
  return body.text?.format?.name === BUILD_SENTENCE_BATCH_FORMAT.name;
}

// Routes sentence calls to `sentences` (by round, counting conversations) and
// everything else to `others`.
function createClient(sentences: Handler, others: Handler = () => completed('{"words":[]}')) {
  const create = mock.fn(async (body: Body, options: Options) =>
    isBatchCall(body) ? sentences(body, options) : others(body, options),
  ) as MockFn;
  return { responses: { create } };
}

function batchCalls(client: ReturnType<typeof createClient>) {
  const calls = client.responses.create.mock.calls as { arguments: [Body, Options] }[];
  return calls
    .map((c) => ({ body: c.arguments[0], options: c.arguments[1] }))
    .filter((c) => isBatchCall(c.body));
}

// A sentence round starts with a call whose input holds only the user message.
function roundStarts(client: ReturnType<typeof createClient>) {
  return batchCalls(client).filter((c) => c.body.input.length === 1);
}

function createPrisma(collections: Collection[] = []) {
  return {
    exerciseTopic: {
      findUnique: mock.fn(async (args: { where: { id: string } }) =>
        args.where.id === TOPIC_ID ? TOPIC : null,
      ) as MockFn,
    },
    buildSentenceItem: {
      findMany: mock.fn(async () => EXISTING) as MockFn,
      create: mock.fn() as MockFn,
    },
    dictionaryCollection: {
      findMany: mock.fn(async (args: { where: { id: { in: string[] }; isPublic: boolean } }) =>
        collections.filter(
          (c) => args.where.id.in.includes(c.id) && c.isPublic === args.where.isPublic,
        ),
      ) as MockFn,
    },
    distractorSet: { findMany: mock.fn(async () => []) as MockFn },
    $transaction: mock.fn() as MockFn,
  };
}

function createService(
  client: ReturnType<typeof createClient> | null,
  prisma = createPrisma(),
  limits: Partial<BuildSentenceGenerationLimits> = {},
) {
  const llm = new LlmService(client as never, { get: () => 'test-model' } as never);
  const content = new ContentService(prisma as never, {} as never, llm);
  return new BuildSentenceGenerationService(prisma as never, content, llm, {
    ...DEFAULT_BUILD_SENTENCE_GENERATION_LIMITS,
    ...limits,
  });
}

function silenceLogs() {
  const logged: unknown[] = [];
  const capture = (...args: unknown[]) => {
    logged.push(args);
  };
  for (const method of ['warn', 'error', 'log'] as const) {
    mock.method(Logger.prototype, method, capture);
  }
  return logged;
}

function vocabularyOf(body: Body): string[] {
  const lines = (body.instructions as string).split('\n');
  const index = lines.indexOf('Vocabulary:');
  return index === -1 ? [] : lines[index + 1].split(', ');
}

describe('BuildSentenceGenerationService', () => {
  afterEach(() => {
    mock.restoreAll();
  });

  describe('response shape (AC-2)', () => {
    it('returns tokenised items with positions and the requested count', async () => {
      const client = createClient(() => batch(item('Ti si  dobar.')));
      const service = createService(client);

      const result = await service.generate(TOPIC_ID, { prompt: PROMPT, amount: 1 });

      assert.deepEqual(Object.keys(result).sort(), ['items', 'requested', 'shortfall']);
      assert.equal(result.requested, 1);
      assert.deepEqual(result.shortfall, { duplicates: 0, invalid: 0 });
      assert.equal(result.items.length, 1);
      const [generated] = result.items;
      assert.deepEqual(Object.keys(generated).sort(), [
        'collectionWords',
        'sentenceHr',
        'translationEn',
        'translationRu',
        'translationUk',
        'words',
      ]);
      assert.equal(generated.sentenceHr, 'Ti si dobar');
      assert.deepEqual(
        generated.words.map((w) => [w.wordHr, w.position]),
        [
          ['Ti', 0],
          ['si', 1],
          ['dobar', 2],
        ],
      );
      for (const word of generated.words) {
        assert.deepEqual(Object.keys(word).sort(), [
          'distractorOptions',
          'distractorSetName',
          'distractors',
          'position',
          'wordHr',
        ]);
      }
      assert.equal(generated.translationEn, 'en Ti si  dobar.');
      assert.deepEqual(generated.collectionWords, []);
    });

    it('asks for the final answer with the strict build_sentence_batch schema', async () => {
      const client = createClient(() => batch(item('Ti si dobar'), item('On je ovdje')));
      const service = createService(client);

      const result = await service.generate(TOPIC_ID, { prompt: PROMPT, amount: 2 });

      assert.ok(result.items.length <= 2);
      const calls = batchCalls(client);
      const last = calls[calls.length - 1].body;
      assert.deepEqual(last.text.format, {
        type: 'json_schema',
        name: 'build_sentence_batch',
        schema: BUILD_SENTENCE_BATCH_FORMAT.schema,
        strict: true,
      });
      assert.equal(last.max_output_tokens, 1000);
      assert.deepEqual(last.input[0], { role: 'user', content: PROMPT });
      assert.ok(!(last.instructions as string).includes(PROMPT));
    });

    it('ignores extra items beyond the requested amount', async () => {
      const client = createClient(() =>
        batch(item('Ti si dobar'), item('On je ovdje'), item('Mi smo tu')),
      );
      const service = createService(client);

      const result = await service.generate(TOPIC_ID, { prompt: PROMPT, amount: 2 });

      assert.equal(result.items.length, 2);
      assert.deepEqual(result.shortfall, { duplicates: 0, invalid: 0 });
    });

    const BAD_ANSWERS: [string, () => unknown][] = [
      ['without items', () => completed('{"sentences":[]}')],
      [
        'with a non-string translation',
        () => completed(JSON.stringify({ items: [{ ...item('Ti si dobar'), translationRu: 1 }] })),
      ],
      ['with invalid JSON', () => completed('not json')],
    ];

    for (const [label, answer] of BAD_ANSWERS) {
      it(`answers 502 for a model answer ${label}`, async () => {
        silenceLogs();
        const client = createClient(answer);
        const service = createService(client);

        await assert.rejects(service.generate(TOPIC_ID, { prompt: PROMPT, amount: 1 }), {
          name: 'BadGatewayException',
        });
      });
    }

    it('answers 404 for an unknown topic without calling OpenAI', async () => {
      const client = createClient(() => batch(item('Ti si dobar')));
      const service = createService(client);

      await assert.rejects(
        service.generate('33333333-3333-4333-8333-333333333333', { prompt: PROMPT, amount: 1 }),
        { name: 'NotFoundException' },
      );
      assert.equal(client.responses.create.mock.callCount(), 0);
    });
  });

  describe('collection words (AC-3)', () => {
    const COLLECTION: Collection = {
      id: COLLECTION_ID,
      nameEn: 'People',
      isPublic: true,
      predefinedWords: [{ wordHr: 'studentica' }, { wordHr: 'kuća' }],
    };

    it('resolves collection ids and names and accepts inflected forms', async () => {
      const client = createClient(() =>
        batch(
          item('Ti si studentica.', [{ wordHr: 'Studentica', usedAs: 'studentica' }]),
          item('Idem kući.', [{ wordHr: 'kuća', usedAs: 'Kući' }]),
        ),
      );
      const service = createService(client, createPrisma([COLLECTION]));

      const result = await service.generate(TOPIC_ID, {
        prompt: PROMPT,
        amount: 2,
        collectionIds: [COLLECTION_ID],
      });

      assert.equal(result.items.length, 2);
      assert.deepEqual(result.items[0].collectionWords, [
        {
          wordHr: 'studentica',
          usedAs: 'studentica',
          collectionId: COLLECTION_ID,
          collectionName: 'People',
        },
      ]);
      assert.deepEqual(result.items[1].collectionWords, [
        { wordHr: 'kuća', usedAs: 'kući', collectionId: COLLECTION_ID, collectionName: 'People' },
      ]);
      for (const generated of result.items) {
        assert.ok(generated.collectionWords.length >= 1);
        const words = generated.words.map((w) => w.wordHr.toLowerCase());
        for (const entry of generated.collectionWords) {
          assert.ok(words.includes(entry.usedAs.toLowerCase()));
        }
      }
      assert.deepEqual(vocabularyOf(batchCalls(client)[0].body).sort(), ['kuća', 'studentica']);
    });

    it('drops an item that breaks the rule and asks for it again', async () => {
      let round = 0;
      const client = createClient((body) => {
        if (body.input.length === 1) round += 1;
        return round === 1
          ? batch(
              item('Ti si pas', [{ wordHr: 'pas', usedAs: 'pas' }]),
              item('Ja idem', [{ wordHr: 'kuća', usedAs: 'kući' }]),
              item('On je dobar'),
            )
          : batch(item('Ti si studentica', [{ wordHr: 'studentica', usedAs: 'studentica' }]));
      });
      const service = createService(client, createPrisma([COLLECTION]));

      const result = await service.generate(TOPIC_ID, {
        prompt: PROMPT,
        amount: 1,
        collectionIds: [COLLECTION_ID],
      });

      assert.equal(roundStarts(client).length, 2);
      assert.deepEqual(
        result.items.map((i) => i.sentenceHr),
        ['Ti si studentica'],
      );
      assert.deepEqual(result.shortfall, { duplicates: 0, invalid: 0 });
    });

    it('counts an item that is never fixed as invalid', async () => {
      const client = createClient(() =>
        batch(item('Ti si pas', [{ wordHr: 'pas', usedAs: 'pas' }])),
      );
      const service = createService(client, createPrisma([COLLECTION]));

      const result = await service.generate(TOPIC_ID, {
        prompt: PROMPT,
        amount: 1,
        collectionIds: [COLLECTION_ID],
      });

      assert.equal(roundStarts(client).length, 3);
      assert.deepEqual(result.items, []);
      assert.deepEqual(result.shortfall, { duplicates: 0, invalid: 1 });
    });

    it('sends a sample of 300 distinct words and rejects words outside it', async () => {
      const words = Array.from({ length: 350 }, (_, i) => ({ wordHr: `riječ${i}` }));
      const big: Collection = { ...COLLECTION, predefinedWords: words };
      let outside = '';
      let inside = '';
      let round = 0;
      const client = createClient((body) => {
        if (body.input.length === 1) round += 1;
        const sample = vocabularyOf(body);
        inside = sample[0];
        outside = words.map((w) => w.wordHr).find((w) => !sample.includes(w)) ?? '';
        return round === 1
          ? batch(item(`Vidim ${outside}`, [{ wordHr: outside, usedAs: outside }]))
          : batch(item(`Vidim ${inside}`, [{ wordHr: inside, usedAs: inside }]));
      });
      const service = createService(client, createPrisma([big]));

      const result = await service.generate(TOPIC_ID, {
        prompt: PROMPT,
        amount: 1,
        collectionIds: [COLLECTION_ID],
      });

      const sample = vocabularyOf(batchCalls(client)[0].body);
      assert.equal(sample.length, 300);
      assert.equal(new Set(sample).size, 300);
      assert.ok(outside !== '' && !sample.includes(outside));
      assert.equal(roundStarts(client).length, 2);
      assert.deepEqual(
        result.items.map((i) => i.sentenceHr),
        [`Vidim ${inside}`],
      );
    });

    it('returns no collection words without collections, whatever the model sent', async () => {
      const client = createClient(() =>
        batch(item('Ti si studentica', [{ wordHr: 'studentica', usedAs: 'studentica' }])),
      );
      const prisma = createPrisma([COLLECTION]);
      const service = createService(client, prisma);

      const result = await service.generate(TOPIC_ID, { prompt: PROMPT, amount: 1 });

      assert.deepEqual(result.items[0].collectionWords, []);
      assert.equal(prisma.dictionaryCollection.findMany.mock.callCount(), 0);
      assert.deepEqual(vocabularyOf(batchCalls(client)[0].body), []);
    });

    for (const [label, collection] of [
      ['an unknown collection', null],
      ['a collection that is not an admin collection', { ...COLLECTION, isPublic: false }],
    ] as const) {
      it(`answers 400 for ${label} without calling OpenAI`, async () => {
        const client = createClient(() => batch(item('Ti si dobar')));
        const prisma = createPrisma(collection ? [collection] : []);
        const service = createService(client, prisma);

        await assert.rejects(
          service.generate(TOPIC_ID, {
            prompt: PROMPT,
            amount: 1,
            collectionIds: [COLLECTION_ID],
          }),
          { name: 'BadRequestException' },
        );
        assert.equal(client.responses.create.mock.callCount(), 0);
        assert.equal(
          prisma.dictionaryCollection.findMany.mock.calls[0].arguments[0].where.isPublic,
          true,
        );
      });
    }
  });

  describe('check_sentence_exists tool (AC-5)', () => {
    it('reports topic items and excluded sentences as existing', async () => {
      const client = createClient((body) =>
        body.input.length === 1
          ? toolTurn(
              ['c1', 'ja sam student.'],
              ['c2', ' JA SAM STUDENT '],
              ['c3', 'ti si UČITELJ!'],
              ['c4', 'Mi smo ovdje'],
            )
          : batch(item('Mi smo ovdje')),
      );
      const service = createService(client);

      const result = await service.generate(TOPIC_ID, {
        prompt: PROMPT,
        amount: 1,
        excludeSentences: ['Ti si učitelj'],
      });

      assert.equal(result.items.length, 1);
      const second = batchCalls(client)[1].body;
      const outputs = (second.input as Body[])
        .filter((i) => i.type === 'function_call_output')
        .map((i) => [i.call_id, i.output]);
      assert.deepEqual(outputs, [
        ['c1', '{"exists":true}'],
        ['c2', '{"exists":true}'],
        ['c3', '{"exists":true}'],
        ['c4', '{"exists":false}'],
      ]);
      const tool = second.tools[0];
      assert.equal(tool.name, 'check_sentence_exists');
      assert.equal(tool.strict, true);
    });

    it('stops a round after 5 model turns', async () => {
      silenceLogs();
      let n = 0;
      const client = createClient(() => {
        n += 1;
        return toolTurn([`c${n}`, 'Mi smo ovdje']);
      });
      const service = createService(client);

      await assert.rejects(service.generate(TOPIC_ID, { prompt: PROMPT, amount: 1 }), {
        name: 'BadGatewayException',
      });

      assert.equal(client.responses.create.mock.callCount(), 5);
      assert.equal(batchCalls(client)[4].body.tool_choice, 'none');
    });
  });

  describe('re-check and extra rounds (AC-6)', () => {
    it('keeps one copy of each unique sentence and asks only for the missing number', async () => {
      let round = 0;
      const client = createClient((body) => {
        if (body.input.length === 1) round += 1;
        if (round === 1)
          return batch(item('Ja sam student.'), item('Ti si dobar'), item('ti si DOBAR!'));
        if (round === 2) return batch(item('Mi smo tu'), item('Ti si dobar'));
        return batch(item('Ti si dobar'));
      });
      const service = createService(client);

      const result = await service.generate(TOPIC_ID, { prompt: PROMPT, amount: 3 });

      const starts = roundStarts(client);
      assert.equal(starts.length, 3);
      assert.match(starts[0].body.instructions, /exactly 3 item/);
      assert.match(starts[1].body.instructions, /exactly 2 item/);
      assert.match(starts[1].body.instructions, /- Ti si dobar/);
      assert.match(starts[1].body.instructions, /- Ja sam student/);
      assert.match(starts[2].body.instructions, /exactly 1 item/);
      assert.deepEqual(
        result.items.map((i) => i.sentenceHr),
        ['Ti si dobar', 'Mi smo tu'],
      );
      assert.deepEqual(result.shortfall, { duplicates: 1, invalid: 0 });
      assert.equal(
        result.items.length + result.shortfall.duplicates + result.shortfall.invalid,
        result.requested,
      );
    });

    it('answers 200 with no items when every round returns duplicates', async () => {
      const client = createClient(() => batch(item('Ja sam student'), item('Ti si učitelj.')));
      const service = createService(client);

      const result = await service.generate(TOPIC_ID, {
        prompt: PROMPT,
        amount: 2,
        excludeSentences: ['TI SI UČITELJ'],
      });

      assert.equal(roundStarts(client).length, 3);
      assert.deepEqual(result.items, []);
      assert.deepEqual(result.shortfall, { duplicates: 2, invalid: 0 });
    });

    it('never returns a sentence equal to a topic item, an excluded one or another item', async () => {
      const client = createClient(() =>
        batch(
          item('Ja sam student'),
          item('Ti si učitelj'),
          item('On je ovdje'),
          item('on je ovdje.'),
          item('Mi smo tu'),
        ),
      );
      const service = createService(client);

      const result = await service.generate(TOPIC_ID, {
        prompt: PROMPT,
        amount: 4,
        excludeSentences: ['Ti si učitelj'],
      });

      const keys = result.items.map((i) => buildSentenceKey(i.sentenceHr));
      assert.equal(new Set(keys).size, keys.length);
      for (const key of keys) {
        assert.notEqual(key, 'ja sam student');
        assert.notEqual(key, 'ti si učitelj');
      }
      assert.equal(result.items.length + result.shortfall.duplicates + result.shortfall.invalid, 4);
    });

    it('counts items the model left out as invalid', async () => {
      let round = 0;
      const client = createClient((body) => {
        if (body.input.length === 1) round += 1;
        return round === 1 ? batch(item('Ti si dobar')) : batch();
      });
      const service = createService(client);

      const result = await service.generate(TOPIC_ID, { prompt: PROMPT, amount: 3 });

      assert.equal(result.items.length, 1);
      assert.deepEqual(result.shortfall, { duplicates: 0, invalid: 2 });
    });
  });

  describe('request deadline', () => {
    const LIMITS = { deadlineMs: 400, distractorReserveMs: 100, minRoundMs: 50 };

    function hang(_body: Body, options: Options) {
      return new Promise((_resolve, reject) => {
        options?.signal?.addEventListener('abort', () => reject(new Error('aborted')));
      });
    }

    it('answers 502 when the first round runs into the deadline', async () => {
      silenceLogs();
      const client = createClient(hang);
      const service = createService(client, createPrisma(), LIMITS);
      const started = Date.now();

      await assert.rejects(service.generate(TOPIC_ID, { prompt: PROMPT, amount: 2 }), {
        name: 'BadGatewayException',
      });

      assert.ok(Date.now() - started < LIMITS.deadlineMs);
      const [first] = batchCalls(client);
      assert.equal(first.options?.maxRetries, 0);
      assert.ok((first.options?.timeout ?? Infinity) <= 300);
      assert.ok(first.options?.signal instanceof AbortSignal);
    });

    it('returns the first round items when a later round runs into the deadline', async () => {
      silenceLogs();
      let round = 0;
      const client = createClient((body, options) => {
        if (body.input.length === 1) round += 1;
        return round === 1 ? batch(item('Ti si dobar')) : hang(body, options);
      });
      const service = createService(client, createPrisma(), LIMITS);
      const started = Date.now();

      const result = await service.generate(TOPIC_ID, { prompt: PROMPT, amount: 2 });

      assert.ok(Date.now() - started < LIMITS.deadlineMs);
      assert.deepEqual(
        result.items.map((i) => i.sentenceHr),
        ['Ti si dobar'],
      );
      assert.deepEqual(result.shortfall, { duplicates: 0, invalid: 1 });
      const calls = batchCalls(client);
      assert.equal(calls[1].options?.maxRetries, 0);
      assert.ok((calls[1].options?.timeout ?? Infinity) <= (calls[0].options?.timeout ?? 0));
    });

    it('skips an extra round when less than minRoundMs is left', async () => {
      const client = createClient(() => batch(item('Ti si dobar')));
      const service = createService(client, createPrisma(), {
        deadlineMs: 400,
        distractorReserveMs: 100,
        minRoundMs: 1000,
      });

      const result = await service.generate(TOPIC_ID, { prompt: PROMPT, amount: 2 });

      assert.equal(roundStarts(client).length, 1);
      assert.deepEqual(result.shortfall, { duplicates: 0, invalid: 1 });
    });
  });

  describe('LLM failures (AC-11)', () => {
    it('answers 503 without an API key and writes nothing', async () => {
      const prisma = createPrisma();
      const service = createService(null, prisma);

      await assert.rejects(service.generate(TOPIC_ID, { prompt: PROMPT, amount: 1 }), {
        name: 'ServiceUnavailableException',
        message: 'LLM is not configured',
      });
      assert.equal(prisma.buildSentenceItem.create.mock.callCount(), 0);
      assert.equal(prisma.$transaction.mock.callCount(), 0);
    });

    const FAILURES: [string, Handler][] = [
      [
        'an API error',
        () =>
          Promise.reject(
            Object.assign(new Error(`Incorrect API key provided: ${SECRET_KEY}`), {
              status: 401,
              headers: { authorization: `Bearer ${SECRET_KEY}` },
            }),
          ),
      ],
      ['a timeout', () => Promise.reject(new OpenAI.APIConnectionTimeoutError())],
      [
        'an incomplete response',
        () => ({
          status: 'incomplete',
          incomplete_details: { reason: 'max_output_tokens' },
          output_text: '{"items',
          output: [message([{ type: 'output_text', text: '{"items' }])],
        }),
      ],
      [
        'a refusal',
        () => ({
          status: 'completed',
          output_text: '',
          output: [message([{ type: 'refusal', refusal: `refused ${SECRET_KEY}` }])],
        }),
      ],
      ['invalid JSON', () => completed('not json')],
      ['a schema mismatch', () => completed('{"items":[{"sentenceHr":1}]}')],
    ];

    for (const [label, outcome] of FAILURES) {
      it(`answers 502 on ${label} in round 1 without logging secrets`, async () => {
        const logged = silenceLogs();
        const client = createClient(outcome);
        const prisma = createPrisma();
        const service = createService(client, prisma);

        await assert.rejects(service.generate(TOPIC_ID, { prompt: PROMPT, amount: 1 }), {
          name: 'BadGatewayException',
          message: 'LLM request failed',
        });

        assert.ok(logged.length > 0);
        const text = JSON.stringify(logged);
        assert.ok(!text.includes(SECRET_KEY));
        assert.ok(!text.includes('Bearer'));
        assert.ok(!text.includes('Incorrect API key'));
        assert.ok(!text.includes(PROMPT));
        assert.equal(prisma.buildSentenceItem.create.mock.callCount(), 0);
      });
    }

    it('re-throws a database error unchanged instead of a 502', async () => {
      const client = createClient(() => batch(item('Mi smo tu')));
      const prisma = createPrisma();
      const dbError = new Error('database is down');
      prisma.buildSentenceItem.findMany.mock.mockImplementation(async () => {
        throw dbError;
      });
      const service = createService(client, prisma);

      await assert.rejects(service.generate(TOPIC_ID, { prompt: PROMPT, amount: 1 }), dbError);
      assert.equal(client.responses.create.mock.callCount(), 0);
    });
  });

  describe('distractors (AC-4)', () => {
    const PRONOUNS = { name: 'Pronouns', words: ['Ja', 'Ti', 'On', 'Ona', 'Mi', 'Vi', 'Oni'] };
    const BITI = { name: 'Biti', words: ['sam', 'si', 'je', 'smo', 'ste', 'su'] };
    const SMALL = { name: 'Small', words: ['dobar', 'dobra', 'dobro'] };

    function createPrismaWithSets(sets: { name: string; words: string[] }[]) {
      const prisma = createPrisma();
      prisma.distractorSet.findMany.mock.mockImplementation(async () => sets);
      return prisma;
    }

    function callsOf(client: ReturnType<typeof createClient>, format: string) {
      const calls = client.responses.create.mock.calls as { arguments: [Body, Options] }[];
      return calls
        .map((c) => ({ body: c.arguments[0], options: c.arguments[1] }))
        .filter((c) => c.body.text?.format?.name === format);
    }

    function distractorAnswer(words: { position: number; distractors: string[] }[]) {
      return completed(JSON.stringify({ words }));
    }

    it('makes no distractor call for words whose set has 5 or more others', async () => {
      const client = createClient(() => batch(item('Ja sam')));
      const prisma = createPrismaWithSets([PRONOUNS, BITI]);
      const service = createService(client, prisma);

      const result = await service.generate(TOPIC_ID, { prompt: PROMPT, amount: 1 });

      assert.equal(client.responses.create.mock.callCount(), 1);
      assert.equal(prisma.distractorSet.findMany.mock.callCount(), 1);
      const [ja, sam] = result.items[0].words;
      assert.equal(ja.distractorSetName, 'Pronouns');
      assert.equal(sam.distractorSetName, 'Biti');
      for (const word of [ja, sam]) {
        assert.equal(word.distractors.length, 5);
        assert.ok(!word.distractors.some((d) => d.toLowerCase() === word.wordHr.toLowerCase()));
      }
    });

    it('asks once per item for the words that need suggestions and fills them to 5', async () => {
      const client = createClient(
        () => batch(item('Ja vidim psa'), item('Ti imaš mačku')),
        (body) => {
          const prompt = body.input[0].content as string;
          return prompt.includes('psa')
            ? distractorAnswer([
                {
                  position: 1,
                  distractors: ['vidiš', 'VIDIM', 'vidi', 'vidimo', 'vide', 'vidite'],
                },
                { position: 2, distractors: ['pas', 'psu', 'psi', 'pse', 'psom', 'psu'] },
              ])
            : distractorAnswer([
                { position: 1, distractors: ['imam', 'ima', 'imamo', 'imate', 'imaju'] },
                { position: 2, distractors: ['mačka', 'mačke', 'mački', 'mačkom', 'mačaka'] },
              ]);
        },
      );
      const service = createService(client, createPrismaWithSets([PRONOUNS]));

      const result = await service.generate(TOPIC_ID, { prompt: PROMPT, amount: 2 });

      const calls = callsOf(client, 'build_sentence_distractors');
      assert.equal(calls.length, 2);
      assert.equal(callsOf(client, 'distractor_words').length, 0);
      for (const call of calls) {
        assert.equal(call.options?.maxRetries, 0);
        assert.ok((call.options?.timeout ?? Infinity) <= 15_000);
        assert.ok(call.options?.signal instanceof AbortSignal);
        assert.doesNotMatch(call.body.input[0].content, /position 0/);
      }
      for (const generated of result.items) {
        for (const word of generated.words) {
          assert.equal(word.distractors.length, 5, word.wordHr);
          const keys = word.distractors.map((d) => d.toLowerCase());
          assert.equal(new Set(keys).size, 5);
          assert.ok(!keys.includes(word.wordHr.toLowerCase()));
          for (const d of word.distractors) assert.ok(word.distractorOptions.includes(d));
        }
      }
      const vidim = result.items[0].words[1];
      assert.equal(vidim.distractorSetName, null);
      assert.deepEqual(vidim.distractorOptions, ['vidiš', 'vidi', 'vidimo', 'vide', 'vidite']);
    });

    it('uses set words first and LLM words for the rest of a small set', async () => {
      const client = createClient(
        () => batch(item('On je dobar')),
        (body) =>
          body.text.format.name === 'build_sentence_distractors'
            ? distractorAnswer([
                { position: 1, distractors: ['sam', 'si', 'smo', 'ste', 'su'] },
                { position: 2, distractors: ['dobri', 'dobre', 'loš'] },
              ])
            : completed('{"words":[]}'),
      );
      const service = createService(client, createPrismaWithSets([PRONOUNS, SMALL]));

      const result = await service.generate(TOPIC_ID, { prompt: PROMPT, amount: 1 });

      const dobar = result.items[0].words[2];
      assert.equal(dobar.distractorSetName, 'Small');
      assert.deepEqual(dobar.distractors.slice(0, 2).sort(), ['dobra', 'dobro']);
      assert.deepEqual(dobar.distractors.slice(2), ['dobri', 'dobre', 'loš']);
    });

    it('makes exactly one distractor_words call for a word still short and returns it short', async () => {
      const client = createClient(
        () => batch(item('Ja sam dobar')),
        (body) =>
          body.text.format.name === 'build_sentence_distractors'
            ? distractorAnswer([{ position: 2, distractors: ['loš', 'dobar', 'dobra'] }])
            : completed('{"words":["dobro","LOŠ"]}'),
      );
      const service = createService(client, createPrismaWithSets([PRONOUNS, BITI]));

      const result = await service.generate(TOPIC_ID, { prompt: PROMPT, amount: 1 });

      const extra = callsOf(client, 'distractor_words');
      assert.equal(extra.length, 1);
      assert.match(extra[0].body.input[0].content, /^String: "dobar"/);
      assert.match(extra[0].body.input[0].content, /Do not use: loš, dobra/);
      assert.equal(extra[0].options?.maxRetries, 0);
      const dobar = result.items[0].words[2];
      assert.deepEqual(dobar.distractors, ['loš', 'dobra', 'dobro']);
    });

    it('still answers when the distractor calls fail', async () => {
      const logged = silenceLogs();
      const client = createClient(
        () => batch(item('Ja sam dobar')),
        () => Promise.reject(Object.assign(new Error(`upstream ${SECRET_KEY}`), { status: 500 })),
      );
      const service = createService(client, createPrismaWithSets([PRONOUNS, BITI]));

      const result = await service.generate(TOPIC_ID, { prompt: PROMPT, amount: 1 });

      assert.equal(result.items.length, 1);
      assert.deepEqual(result.items[0].words[2].distractors, []);
      assert.equal(result.items[0].words[0].distractors.length, 5);
      assert.equal(callsOf(client, 'distractor_words').length, 1);
      assert.ok(!JSON.stringify(logged).includes(SECRET_KEY));
    });

    it('skips distractor calls once the deadline has passed', async () => {
      let n = 0;
      const client = createClient(
        (body, options) => {
          n += 1;
          // Use up the whole sentence budget, then answer.
          return new Promise((resolve) => {
            options?.signal?.addEventListener('abort', () => undefined);
            setTimeout(() => resolve(batch(item('Ja sam dobar'))), 120);
          });
        },
        () => distractorAnswer([{ position: 2, distractors: ['loš'] }]),
      );
      const service = createService(client, createPrismaWithSets([PRONOUNS, BITI]), {
        deadlineMs: 100,
        distractorReserveMs: 0,
        minRoundMs: 1000,
      });

      const result = await service.generate(TOPIC_ID, { prompt: PROMPT, amount: 1 });

      assert.equal(n, 1);
      assert.equal(callsOf(client, 'build_sentence_distractors').length, 0);
      assert.deepEqual(result.items[0].words[2].distractors, []);
    });
  });
});
