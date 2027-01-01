import { filterBySearchText } from './filterBySearchText';

interface Item {
  id: string;
  texts: string[];
}

const ITEMS: Item[] = [
  { id: 'verbs', texts: ['Глаголы', 'Glagoli', 'Verbs'] },
  { id: 'frequent', texts: ['Частые слова', 'česti izrazi', 'Frequent words'] },
  { id: 'places', texts: ['Места', 'Šuma, đak, žaba, ćup', 'Places and words'] },
];

const search = (text: string) =>
  filterBySearchText(ITEMS, text, (item) => item.texts).map((item) => item.id);

describe('filterBySearchText', () => {
  it('finds items by any of their texts and keeps the order', () => {
    expect(search('Глаг')).toEqual(['verbs']);
    expect(search('Glag')).toEqual(['verbs']);
    expect(search('Verb')).toEqual(['verbs']);
    expect(search('words')).toEqual(['frequent', 'places']);
    expect(search('nothing like this')).toEqual([]);
  });

  it('ignores case for Latin, Croatian and Cyrillic letters', () => {
    expect(search('vERBS')).toEqual(['verbs']);
    expect(search('ČEST')).toEqual(['frequent']);
    expect(search('šUMA, ĐAK, ŽABA, ĆUP')).toEqual(['places']);
    expect(search('ГЛАГ')).toEqual(['verbs']);
  });

  it('ignores spaces at the start and end', () => {
    expect(search('  Frequent words ')).toEqual(['frequent']);
  });

  it('returns all items for empty or blank text, and an empty list for missing items', () => {
    expect(search('')).toEqual(['verbs', 'frequent', 'places']);
    expect(search('   ')).toEqual(['verbs', 'frequent', 'places']);
    expect(filterBySearchText<Item>(undefined, '', (item) => item.texts)).toEqual([]);
    expect(filterBySearchText<Item>(undefined, 'a', (item) => item.texts)).toEqual([]);
  });
});
