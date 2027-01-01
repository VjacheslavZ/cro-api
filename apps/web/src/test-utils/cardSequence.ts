/**
 * Describes the children of a card grid in DOM order, so a test can check where the dividers are.
 * @param grid - The grid element that holds the cards and the dividers
 * @param names - Names of the cards; no name may be a part of another one
 * @returns The name of each card and '|' for each separator, for example `['A', 'B', '|', 'C']`.
 *   A child that is neither is returned as its raw text, so it is visible in a failed assertion
 */
export function cardSequence(grid: Element, names: string[]): string[] {
  return Array.from(grid.children, (child) => {
    if (child.getAttribute('role') === 'separator') return '|';
    const text = child.textContent ?? '';
    return names.find((name) => text.includes(name)) ?? text;
  });
}
