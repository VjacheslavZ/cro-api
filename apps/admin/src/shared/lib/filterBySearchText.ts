/**
 * @module filterBySearchText
 * @description Client-side text search shared by the admin lists. It compares letters as typed:
 * case is ignored, diacritics are not ("c" does not find "č").
 * @usedBy useExerciseSearch, TopicsTable, CollectionsTable
 */

/**
 * Keeps the items where at least one text contains the search text, in their original order.
 * Case and spaces at the start and end of the search text are ignored.
 * @param items - Items to filter; undefined while they are still loading
 * @param search - Text typed by the admin; empty or blank text matches every item
 * @param getSearchText - Returns the texts of one item that can be searched
 * @returns The matching items, or an empty list when `items` is undefined
 */
export function filterBySearchText<T>(
  items: T[] | undefined,
  search: string,
  getSearchText: (item: T) => string[],
): T[] {
  const q = search.trim().toLowerCase();
  if (!q || !items) return items ?? [];
  return items.filter((item) => getSearchText(item).some((text) => text.toLowerCase().includes(q)));
}
