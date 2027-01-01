import { render, screen } from '@testing-library/react';

import { cardSequence } from '../test-utils/cardSequence';
import { SortOrderGroups } from './SortOrderGroups';

const NAMES = ['Card A', 'Card B', 'Card C', 'Card D'];

/** Renders one card per sort order and returns the sequence of cards and dividers. */
function renderCards(sortOrders: (number | undefined)[]) {
  const items = sortOrders.map((sortOrder, i) => ({
    id: String(i),
    name: NAMES[i],
    // An API without the field sends undefined although the type says number.
    sortOrder: sortOrder as number,
  }));
  render(
    <div data-testid="grid">
      <SortOrderGroups items={items} renderItem={(item) => <p>{item.name}</p>} />
    </div>,
  );
  return cardSequence(screen.getByTestId('grid'), NAMES);
}

describe('SortOrderGroups', () => {
  it('puts one divider between neighbouring groups', () => {
    expect(renderCards([1, 1, 2, 5])).toEqual(['Card A', 'Card B', '|', 'Card C', '|', 'Card D']);
  });

  it('treats sort order 0 as a group like any other', () => {
    expect(renderCards([0, 0, 1])).toEqual(['Card A', 'Card B', '|', 'Card C']);
  });

  it.each([
    ['one item', [3], ['Card A']],
    ['equal values', [2, 2, 2], ['Card A', 'Card B', 'Card C']],
    ['no items', [], []],
  ])('has no divider for %s', (_case, sortOrders, expected) => {
    expect(renderCards(sortOrders)).toEqual(expected);
  });

  it('renders one group when sortOrder is missing', () => {
    expect(renderCards([undefined, undefined])).toEqual(['Card A', 'Card B']);
  });

  it('the divider spans the whole grid row', () => {
    renderCards([1, 2]);

    expect(screen.getByRole('separator')).toHaveClass('col-span-full');
  });
});
