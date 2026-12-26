import { describe, it } from 'node:test';
import * as assert from 'node:assert/strict';

import {
  assignDistractors,
  cleanDistractors,
  DISTRACTORS_PER_WORD,
  findDistractorSet,
} from './build-sentence-distractors';

const PRONOUNS = { name: 'Pronouns', words: ['Ja', 'Ti', 'On', 'Ona', 'Mi', 'Vi', 'Oni'] };
const SMALL = { name: 'Small', words: ['jesam', 'jesi', 'jest', 'jesmo'] };

function assertValid(word: string, distractors: string[]) {
  const keys = distractors.map((d) => d.toLowerCase());
  assert.equal(new Set(keys).size, keys.length, 'unique');
  for (const d of distractors) {
    assert.equal(d, d.trim());
    assert.ok(d.length > 0);
    assert.notEqual(d.toLowerCase(), word.toLowerCase());
  }
}

describe('findDistractorSet', () => {
  it('matches a set case-insensitively and returns its other words', () => {
    const match = findDistractorSet([SMALL, PRONOUNS], 'ja');

    assert.equal(match?.name, 'Pronouns');
    assert.deepEqual(match?.others, ['Ti', 'On', 'Ona', 'Mi', 'Vi', 'Oni']);
  });

  it('returns null when no set contains the word', () => {
    assert.equal(findDistractorSet([PRONOUNS], 'kuća'), null);
  });
});

describe('cleanDistractors', () => {
  it('trims and removes blanks, the word itself and repeats, case-insensitively', () => {
    const result = cleanDistractors('Kuća', [
      ' kuće ',
      '',
      '   ',
      'KUĆA',
      'kuće',
      'Kući',
      42,
      'x'.repeat(51),
    ]);

    assert.deepEqual(result, ['kuće', 'Kući']);
  });

  it('skips candidates the word already has', () => {
    assert.deepEqual(cleanDistractors('pas', ['psa', 'Psu', 'pse'], ['PSA']), ['Psu', 'pse']);
  });
});

describe('assignDistractors (AC-4)', () => {
  it('takes 5 set words when the set has 5 or more others', () => {
    const match = findDistractorSet([PRONOUNS], 'ja');
    const result = assignDistractors('ja', match, ['kuća', 'pas']);

    assert.equal(result.distractorSetName, 'Pronouns');
    assert.equal(result.distractors.length, DISTRACTORS_PER_WORD);
    for (const d of result.distractors) assert.ok(PRONOUNS.words.includes(d));
    assertValid('ja', result.distractors);
    for (const d of result.distractors) assert.ok(result.distractorOptions.includes(d));
    assert.ok(result.distractorOptions.includes('kuća'));
  });

  it('puts the set words first and fills up with LLM words', () => {
    const match = findDistractorSet([SMALL], 'jesam');
    const result = assignDistractors('jesam', match, ['jeste', 'JESI', 'jesu', 'nisam']);

    assert.equal(result.distractorSetName, 'Small');
    assert.deepEqual(result.distractors.slice(0, 3).sort(), ['jesi', 'jesmo', 'jest']);
    assert.deepEqual(result.distractors.slice(3), ['jeste', 'jesu']);
    assert.deepEqual(result.distractorOptions.slice(3), ['jeste', 'jesu', 'nisam']);
    assertValid('jesam', result.distractors);
  });

  it('uses LLM words without a set', () => {
    const result = assignDistractors('kuća', null, [
      'kuće',
      'Kuća',
      'kući',
      'kuću',
      ' kuće',
      'kućom',
      'kućama',
      'stan',
    ]);

    assert.equal(result.distractorSetName, null);
    assert.deepEqual(result.distractors, ['kuće', 'kući', 'kuću', 'kućom', 'kućama']);
    assert.deepEqual(result.distractorOptions, [...result.distractors, 'stan']);
    assertValid('kuća', result.distractors);
  });

  it('returns fewer than 5 when not enough valid candidates exist', () => {
    const result = assignDistractors('kuća', null, ['kuće', 'kuća']);

    assert.deepEqual(result.distractors, ['kuće']);
  });
});
