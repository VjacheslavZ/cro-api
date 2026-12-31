import { describe, it, afterEach, mock } from 'node:test';
import * as assert from 'node:assert/strict';

import { buildDistractorPool, pickQuizWords } from './speed-quiz';

function createWords(count: number) {
  return Array.from({ length: count }, (_, i) => ({
    id: `word${i}`,
    translation: `translation${i}`,
  }));
}

function ids(words: { id: string }[]) {
  return words.map((w) => w.id).sort();
}

describe('speed quiz selection', () => {
  afterEach(() => {
    mock.restoreAll();
  });

  describe('pickQuizWords', () => {
    it('should pick 30 different words from a larger set without modifying it', () => {
      const words = createWords(70);
      const before = [...words];

      const picked = pickQuizWords(words);

      assert.equal(picked.length, 30);
      assert.equal(new Set(ids(picked)).size, 30);
      assert.ok(picked.every((w) => words.includes(w)));
      assert.deepEqual(words, before);
    });

    for (const count of [1, 2, 12]) {
      it(`should pick all of ${count} words`, () => {
        const words = createWords(count);

        assert.deepEqual(ids(pickQuizWords(words)), ids(words));
      });
    }

    it('should pick a random set', () => {
      const words = createWords(70);

      mock.method(Math, 'random', () => 0);
      const first = ids(pickQuizWords(words));
      mock.restoreAll();
      mock.method(Math, 'random', () => 0.999);
      const second = ids(pickQuizWords(words));

      assert.notDeepEqual(first, second);
    });
  });

  describe('buildDistractorPool', () => {
    it('should keep every different translation once', () => {
      const words = [
        ...Array.from({ length: 10 }, () => ({ translation: 'house' })),
        { translation: 'bread' },
        { translation: 'water' },
      ];

      assert.deepEqual(buildDistractorPool(words).sort(), ['bread', 'house', 'water']);
    });

    it('should treat translations that differ only in case or spaces as one', () => {
      const pool = buildDistractorPool([
        { translation: 'House' },
        { translation: ' house ' },
        { translation: 'HOUSE' },
        { translation: 'bread' },
      ]);

      assert.equal(pool.length, 2);
    });

    it('should cap the pool at 30 entries without modifying the input', () => {
      const words = createWords(70);
      const before = [...words];

      const pool = buildDistractorPool(words);

      assert.equal(pool.length, 30);
      assert.equal(new Set(pool).size, 30);
      assert.deepEqual(words, before);
    });
  });
});
