import { normalizeAnswer } from '@cro/shared';

import { buildOptions } from './buildOptions';

const RUNS = 50;

describe('buildOptions', () => {
  it('gives three different options with the correct one, without modifying the pool', () => {
    const pool = ['bread', 'milk', 'water', 'house'];

    for (let i = 0; i < RUNS; i += 1) {
      const options = buildOptions('bread', pool);
      expect(options).toHaveLength(3);
      expect(new Set(options).size).toBe(3);
      expect(options).toContain('bread');
    }
    expect(pool).toEqual(['bread', 'milk', 'water', 'house']);
  });

  it('gives two wrong options when the pool does not contain the correct one', () => {
    const options = buildOptions('bread', ['milk', 'water']);

    expect([...options].sort()).toEqual(['bread', 'milk', 'water']);
  });

  it('never offers the correct answer again in another case or with spaces', () => {
    for (let i = 0; i < RUNS; i += 1) {
      const options = buildOptions('Bread', ['bread', ' BREAD ', 'milk', 'water']);
      expect(options.filter((o) => normalizeAnswer(o) === 'bread')).toEqual(['Bread']);
      expect(options).toHaveLength(3);
    }
  });

  it('gives fewer options instead of repeating a wrong one', () => {
    const options = buildOptions('bread', ['bread', 'milk', 'milk', ' Milk']);

    expect(options.map(normalizeAnswer).sort()).toEqual(['bread', 'milk']);
    expect(buildOptions('bread', [])).toEqual(['bread']);
  });
});
