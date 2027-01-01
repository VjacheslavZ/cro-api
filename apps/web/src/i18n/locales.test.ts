import en from './locales/en.json';
import ru from './locales/ru.json';
import uk from './locales/uk.json';

type Tree = { [key: string]: string | Tree };

function lookup(tree: Tree, path: string): unknown {
  return path
    .split('.')
    .reduce<unknown>(
      (node, part) =>
        node && typeof node === 'object' ? (node as Record<string, unknown>)[part] : undefined,
      tree,
    );
}

function placeholders(value: string): string[] {
  return [...value.matchAll(/\{\{\s*(\w+)\s*\}\}/g)].map((m) => m[1]).sort();
}

const CYCLE_PROGRESS_KEYS = ['percent', 'count', 'valueText', 'typeLabel', 'topicLabel'].map(
  (key) => `exercises.cycleProgress.${key}`,
);

const SPEED_QUIZ_RESET_KEYS = [
  'exercises.speedQuiz.cycleExhaustedTitle',
  'exercises.speedQuiz.cycleExhausted',
  'exercises.cycle.resetAndStart',
  'exercises.cycle.back',
  'common.error',
];

const LEARN_WORDS_RESULT_KEYS = [
  'learned',
  'inProgress',
  'wordProgressLabel',
  'wordProgressUnavailable',
].map((key) => `exercises.learnWords.${key}`);

const HEADER_KEYS = ['header.wordsToReview'];

describe('locale files', () => {
  // fallbackLng is 'en', so a key missing in ru/uk would silently show English at runtime.
  it.each([
    ...CYCLE_PROGRESS_KEYS,
    ...SPEED_QUIZ_RESET_KEYS,
    ...LEARN_WORDS_RESULT_KEYS,
    ...HEADER_KEYS,
  ])('%s exists in en, ru and uk with the same placeholders', (key) => {
    const reference = lookup(en as Tree, key);
    expect(typeof reference).toBe('string');
    expect((reference as string).trim()).not.toBe('');

    for (const [lng, tree] of Object.entries({ ru, uk })) {
      const value = lookup(tree as Tree, key);
      expect({ lng, type: typeof value }).toEqual({ lng, type: 'string' });
      expect((value as string).trim()).not.toBe('');
      expect({ lng, placeholders: placeholders(value as string) }).toEqual({
        lng,
        placeholders: placeholders(reference as string),
      });
    }
  });

  it.each([
    ['en', en, /learned words/i],
    ['ru', ru, /выученные слова/i],
    ['uk', uk, /вивчені слова/i],
  ])('the Speed Quiz reset text in %s is about learned words, not a topic', (_lng, tree, words) => {
    const { cycleExhaustedTitle, cycleExhausted } = tree.exercises.speedQuiz;

    for (const text of [cycleExhaustedTitle, cycleExhausted]) {
      expect(text).not.toMatch(/topic|(?<![а-яіїє])тем(а|у|ы|и|е|і|ой|ою)(?![а-яіїє])/i);
    }
    expect(cycleExhaustedTitle).toMatch(/words|слова/i);
    expect(cycleExhausted).toMatch(words);
  });
});
