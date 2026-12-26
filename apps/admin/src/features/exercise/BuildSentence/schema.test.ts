import {
  generateFormSchema,
  previewExampleSchema,
  validateSelectedExamples,
  type PreviewExample,
} from './schema';

const FIVE = ['d1', 'd2', 'd3', 'd4', 'd5'];

function example(
  id: string,
  words: string[],
  overrides: Partial<PreviewExample> = {},
): PreviewExample {
  return {
    id,
    selected: true,
    duplicate: false,
    sentenceHr: words.join(' '),
    translationRu: 'ru',
    translationUk: 'uk',
    translationEn: 'en',
    collectionWords: [],
    words: words.map((wordHr, position) => ({
      wordHr,
      position,
      distractors: [...FIVE],
      distractorSetName: null,
      distractorOptions: [...FIVE],
    })),
    ...overrides,
  };
}

describe('generateFormSchema', () => {
  const valid = { prompt: 'Sentences with biti', amount: 1, collectionIds: [] };

  it.each([
    ['a blank prompt', { ...valid, prompt: '   ' }],
    ['a 2001-character prompt', { ...valid, prompt: 'a'.repeat(2001) }],
    ['amount 0', { ...valid, amount: 0 }],
    ['amount 21', { ...valid, amount: 21 }],
    ['amount 1.5', { ...valid, amount: 1.5 }],
    ['an empty amount', { ...valid, amount: '' }],
    ['11 collections', { ...valid, collectionIds: Array.from({ length: 11 }, (_, i) => `c${i}`) }],
  ])('rejects %s', (_label, input) => {
    expect(generateFormSchema.safeParse(input).success).toBe(false);
  });

  it.each([1, 20, '7'])('accepts amount %p', (amount) => {
    const result = generateFormSchema.safeParse({ ...valid, amount });
    expect(result.success).toBe(true);
  });

  it('accepts 10 collections and a 2000-character prompt, trimmed', () => {
    const result = generateFormSchema.safeParse({
      prompt: ` ${'a'.repeat(2000)} `,
      amount: 3,
      collectionIds: Array.from({ length: 10 }, (_, i) => `c${i}`),
    });
    expect(result.success).toBe(true);
    expect(result.data?.prompt).toHaveLength(2000);
  });
});

describe('previewExampleSchema', () => {
  it('accepts an example with 5 distinct distractors per word', () => {
    expect(previewExampleSchema.safeParse(example('a', ['Ja', 'sam'])).success).toBe(true);
  });

  it.each([
    ['4 distractors', ['d1', 'd2', 'd3', 'd4'], /exactly 5/],
    ['a distractor equal to the word in another case', ['JA', 'd2', 'd3', 'd4', 'd5'], /equals/],
    ['a repeated distractor', ['d1', 'D1', 'd3', 'd4', 'd5'], /repeat/],
  ])('rejects %s', (_label, distractors, message) => {
    const broken = example('a', ['Ja']);
    broken.words[0].distractors = distractors;
    const result = previewExampleSchema.safeParse(broken);
    expect(result.success).toBe(false);
    expect(result.error?.issues[0].message).toMatch(message);
  });

  it('rejects an empty translation and an example without words', () => {
    expect(
      previewExampleSchema.safeParse(example('a', ['Ja'], { translationUk: ' ' })).success,
    ).toBe(false);
    expect(previewExampleSchema.safeParse(example('a', [])).success).toBe(false);
  });
});

describe('validateSelectedExamples', () => {
  it('passes valid checked examples', () => {
    expect(
      validateSelectedExamples([example('a', ['Ja', 'sam']), example('b', ['Ti', 'si'])]),
    ).toEqual({ errors: {}, reason: null });
  });

  it('asks for a selection when nothing is checked', () => {
    const result = validateSelectedExamples([example('a', ['Ja'], { selected: false })]);
    expect(result.reason).toBe('Select at least one example');
  });

  it('reports the first broken checked example and ignores unchecked ones', () => {
    const broken = example('b', ['Ti', 'si']);
    broken.words[1].distractors = ['d1', 'd2', 'd3', 'd4'];

    const result = validateSelectedExamples([example('a', ['Ja']), broken]);
    expect(result.errors).toEqual({ b: expect.stringMatching(/"si" needs exactly 5/) });
    expect(result.reason).toMatch(/"si" needs exactly 5/);

    broken.selected = false;
    expect(validateSelectedExamples([example('a', ['Ja']), broken]).reason).toBeNull();
  });

  it('flags two checked examples with the same sentence', () => {
    const result = validateSelectedExamples([
      example('a', ['Ja', 'sam']),
      example('b', ['ja', 'SAM']),
      example('c', ['Ja', 'sam'], { selected: false }),
    ]);
    expect(Object.keys(result.errors).sort()).toEqual(['a', 'b']);
    expect(result.reason).toBe('Same sentence as another selected example');
  });
});
