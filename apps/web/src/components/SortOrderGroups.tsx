/**
 * @module SortOrderGroups
 * @description Cards of a grid, with a full-width divider between neighbouring groups of items
 * that have different `sortOrder` values. It renders no container: put it directly inside a grid.
 * The divider takes a whole grid row, so each group starts on a new row, and the grid gap gives the
 * space above and below it.
 * @usedBy ExercisesPage, WordSetsPage, CollectionsPage
 */
import { Fragment, type ReactNode } from 'react';

import { Separator } from '@/components/ui/separator';

interface SortOrderGroupsProps<T> {
  items: T[];
  renderItem: (item: T) => ReactNode;
}

/**
 * Renders the items in the given order with dividers between the groups.
 * @param props.items - Items already sorted by `sortOrder`; the API returns them so, and they are
 *   not sorted again here
 * @param props.renderItem - Renders the card of one item; the React key is set here
 */
export function SortOrderGroups<T extends { id: string; sortOrder: number }>({
  items,
  renderItem,
}: SortOrderGroupsProps<T>) {
  // An older API may not send `sortOrder`. Then every value is undefined, so all items are equal
  // and form one group without dividers.
  return items.map((item, index) => (
    <Fragment key={item.id}>
      {index > 0 && item.sortOrder !== items[index - 1].sortOrder && (
        <Separator className="col-span-full" />
      )}
      {renderItem(item)}
    </Fragment>
  ));
}
