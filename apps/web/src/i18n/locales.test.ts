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

describe('locale files', () => {
  // fallbackLng is 'en', so a key missing in ru/uk would silently show English at runtime.
  it.each([...CYCLE_PROGRESS_KEYS, ...SPEED_QUIZ_RESET_KEYS])(
    '%s exists in en, ru and uk with the same placeholders',
    (key) => {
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
    },
  );
});
