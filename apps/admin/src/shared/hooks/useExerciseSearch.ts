/**
 * @module useExerciseSearch
 * @description Search state and filtered list for one exercise items tab. The text lives in the
 * hook, so it is lost when the tab unmounts.
 * @usedBy FillInBlank, Flashcards, BuildSentence, TypeTheAnswer
 */
import { useMemo, useState } from 'react';

import { filterBySearchText } from '../lib/filterBySearchText';

/**
 * Holds the search text and filters the items with it.
 * @param items - Items to filter; undefined while they are still loading
 * @param getSearchText - Returns the searchable texts of one item; must be a stable reference
 * @returns The search text, its setter and the matching items
 */
export function useExerciseSearch<T>(
  items: T[] | undefined,
  getSearchText: (item: T) => string[],
): { search: string; setSearch: (s: string) => void; filteredItems: T[] } {
  const [search, setSearch] = useState('');

  const filteredItems = useMemo(
    () => filterBySearchText(items, search, getSearchText),
    [items, search, getSearchText],
  );

  return { search, setSearch, filteredItems };
}
