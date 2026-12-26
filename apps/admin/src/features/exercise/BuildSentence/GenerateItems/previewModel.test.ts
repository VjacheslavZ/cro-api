import type { GeneratedItem } from '../schema';
import { fromResponseItem, replaceExample, resplitSentence, toBatchPayload } from './previewModel';

function generated(sentence: string, extra: Partial<GeneratedItem> = {}): GeneratedItem {
  const words = sentence.split(' ');
  return {
    sentenceHr: sentence,
    translationRu: `ru ${sentence}`,
    translationUk: `uk ${sentence}`,
    translationEn: `en ${sentence}`,
    collectionWords: [],
    words: words.map((wordHr, position) => ({
      wordHr,
      position,
      distractors: [`${wordHr}1`, `${wordHr}2`, `${wordHr}3`, `${wordHr}4`, `${wordHr}5`],
      distractorSetName: position === 0 ? 'Pronouns' : null,
      distractorOptions: [
        `${wordHr}1`,
        `${wordHr}2`,
        `${wordHr}3`,
        `${wordHr}4`,
        `${wordHr}5`,
        `${wordHr}6`,
      ],
    })),
    ...extra,
  };
}

describe('previewModel', () => {
  it('turns a response item into a checked example with a unique id', () => {
    const a = fromResponseItem(generated('Ja sam student'));
    const b = fromResponseItem(generated('Ti si dobar'));

    expect(a).toMatchObject({ selected: true, duplicate: false, sentenceHr: 'Ja sam student' });
    expect(a.id).not.toBe(b.id);
  });

  it('keeps the distractors of unchanged words when the sentence is edited', () => {
    const example = fromResponseItem(
      generated('Ja sam student', {
        collectionWords: [
          { wordHr: 'student', usedAs: 'student', collectionId: 'c1', collectionName: 'People' },
        ],
      }),
    );

    const edited = resplitSentence(example, ' Ja sam  učitelj. ');

    expect(edited.sentenceHr).toBe('Ja sam učitelj');
    expect(edited.words.map((w) => w.wordHr)).toEqual(['Ja', 'sam', 'učitelj']);
    expect(edited.words[0]).toEqual(example.words[0]);
    expect(edited.words[1].distractors).toEqual(example.words[1].distractors);
    expect(edited.words[2]).toEqual({
      wordHr: 'učitelj',
      position: 2,
      distractors: [],
      distractorSetName: null,
      distractorOptions: [],
    });
    expect(edited.collectionWords).toEqual([]);
  });

  it('gives new words no distractors', () => {
    const edited = resplitSentence(fromResponseItem(generated('Ja sam')), 'Ja sam tu');

    expect(edited.words[2].distractors).toEqual([]);
    expect(edited.words[1].distractors).toHaveLength(5);
  });

  it('replaces only the regenerated example and keeps its selection', () => {
    const first = { ...fromResponseItem(generated('Ja sam student')), selected: false };
    const second = { ...fromResponseItem(generated('Ti si dobar')), translationEn: 'edited' };

    const list = replaceExample([first, second], first.id, generated('On je ovdje'));

    expect(list[0]).toMatchObject({ id: first.id, selected: false, sentenceHr: 'On je ovdje' });
    expect(list[1]).toBe(second);
    expect(list[1].translationEn).toBe('edited');
  });

  it('builds the batch payload from the checked examples only', () => {
    const checked = fromResponseItem(generated('Ja sam'));
    const unchecked = { ...fromResponseItem(generated('Ti si')), selected: false };

    const payload = toBatchPayload([unchecked, checked]);

    expect(payload).toEqual({
      items: [
        {
          translationRu: 'ru Ja sam',
          translationUk: 'uk Ja sam',
          translationEn: 'en Ja sam',
          words: [
            { wordHr: 'Ja', position: 0, distractors: ['Ja1', 'Ja2', 'Ja3', 'Ja4', 'Ja5'] },
            { wordHr: 'sam', position: 1, distractors: ['sam1', 'sam2', 'sam3', 'sam4', 'sam5'] },
          ],
        },
      ],
    });
  });
});
