import { describe, it } from 'node:test';
import * as assert from 'node:assert/strict';

import { buildSentenceKey, tokenizeBuildSentence } from './build-sentence-text';

describe('tokenizeBuildSentence', () => {
  it('splits on whitespace and strips trailing punctuation', () => {
    assert.deepEqual(tokenizeBuildSentence('Ja, sam'), ['Ja', 'sam']);
    assert.deepEqual(tokenizeBuildSentence('  Ja  sam\tstudent!  '), ['Ja', 'sam', 'student']);
  });

  it('drops empty and punctuation-only tokens', () => {
    assert.deepEqual(tokenizeBuildSentence('Ja sam . student ?!'), ['Ja', 'sam', 'student']);
    assert.deepEqual(tokenizeBuildSentence('   '), []);
    assert.deepEqual(tokenizeBuildSentence(''), []);
  });

  it('keeps inner punctuation', () => {
    assert.deepEqual(tokenizeBuildSentence('e-mail je.'), ['e-mail', 'je']);
  });
});

describe('buildSentenceKey', () => {
  it('gives one key for case, spacing and trailing punctuation variants', () => {
    for (const text of ['ja sam student.', ' JA SAM STUDENT ', 'Ja  sam student!']) {
      assert.equal(buildSentenceKey(text), 'ja sam student');
    }
  });

  it('accepts a list of words', () => {
    assert.equal(buildSentenceKey(['Ja', 'sam', 'student']), 'ja sam student');
    assert.equal(buildSentenceKey(['Ja ', ' SAM', 'student.']), 'ja sam student');
  });

  it('gives an empty key for an empty sentence', () => {
    assert.equal(buildSentenceKey(' . '), '');
    assert.equal(buildSentenceKey([]), '');
  });
});
